import type { ApiError, AppInfo, CaseDetail } from '@ocr/shared';
import { DecisionRequest, OnboardingCase, StartRunRequest } from '@ocr/shared';
import type { ErrorRequestHandler, Express } from 'express';
import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Logger } from 'pino';
import { z } from 'zod';
import { agentProfiles } from '../agents';
import type { Config } from '../config';
import { paths } from '../config';
import type { CaseRepository, StoredCase } from '../db/case-repository';
import type { RunRepository } from '../db/run-repository';
import type { DecisionService } from '../decisions/decision-service';
import { HttpError, notFound } from '../errors';
import type { ReviewService } from '../workflow/review-service';

export interface AppDependencies {
  config: Config;
  providerName: string;
  cases: CaseRepository;
  runs: RunRepository;
  reviews: ReviewService;
  decisions: DecisionService;
  logger: Logger;
}

export function createApp(deps: AppDependencies): Express {
  const { config, cases, runs, reviews, decisions, logger } = deps;
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  const api = express.Router();

  api.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  api.get('/info', (_req, res) => {
    const info: AppInfo = {
      provider: deps.providerName,
      faultInjection: config.FAULT_INJECTION_ENABLED,
      autoDecisionsEnabled: config.AUTO_DECISIONS_ENABLED,
      agents: agentProfiles,
    };
    res.json(info);
  });

  api.get('/cases', (_req, res) => {
    res.json(cases.list());
  });

  api.post('/cases', (req, res) => {
    const created = cases.create(OnboardingCase.parse(req.body));
    res.status(201).json(toDetail(created, runs));
  });

  api.get('/cases/:id', (req, res) => {
    res.json(toDetail(cases.get(req.params.id), runs));
  });

  api.post('/cases/:id/runs', (req, res) => {
    const runId = reviews.start(req.params.id, StartRunRequest.parse(req.body));
    res.status(202).json(runs.getDetail(runId));
  });

  api.get('/runs/:id', (req, res) => {
    res.json(runs.getDetail(req.params.id));
  });

  api.post('/runs/:id/decision', (req, res) => {
    decisions.decideAsReviewer(req.params.id, DecisionRequest.parse(req.body));
    res.json(runs.getDetail(req.params.id));
  });

  api.get('/metrics/agreement', (_req, res) => {
    res.json(runs.agreement());
  });

  api.use(() => {
    throw notFound('Endpoint');
  });

  app.use('/api', api);

  // In production one process serves both. In development Vite serves the frontend.
  if (existsSync(paths.webDist)) {
    app.use(express.static(paths.webDist));
    app.get('/{*path}', (_req, res) => {
      res.sendFile(join(paths.webDist, 'index.html'));
    });
  }

  app.use(errorHandler(logger));
  return app;
}

function toDetail(stored: StoredCase, runs: RunRepository): CaseDetail {
  const { payload } = stored;
  return {
    id: stored.id,
    status: stored.status,
    payload: {
      ...payload,
      identity: { ...payload.identity, documentNumber: mask(payload.identity.documentNumber) },
    },
    runs: runs.listForCase(stored.id),
  };
}

const mask = (value: string) => value.slice(-3).padStart(value.length, '•');

function errorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const { status, body } = describeError(error);
    if (status >= 500) logger.error({ err: error, path: req.path }, 'request failed');
    res.status(status).json(body);
  };
}

function describeError(error: unknown): { status: number; body: ApiError } {
  if (error instanceof z.ZodError) {
    const issues = error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    return {
      status: 400,
      body: { error: { code: 'invalid_request', message: 'Some details are not valid', issues } },
    };
  }
  if (error instanceof HttpError) {
    return { status: error.status, body: { error: { code: error.code, message: error.message } } };
  }
  // Raised by express.json for bad JSON and oversized bodies.
  const status = z.object({ status: z.number().min(400).max(499) }).safeParse(error).data?.status;
  if (status) {
    return {
      status,
      body: { error: { code: 'invalid_request', message: 'The request body could not be read' } },
    };
  }
  return {
    status: 500,
    body: { error: { code: 'internal_error', message: 'Something went wrong on the server' } },
  };
}
