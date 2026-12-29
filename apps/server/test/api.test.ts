import type { CaseDetail, OnboardingCase, RunDetail, StartRunRequest } from '@ocr/shared';
import { pino } from 'pino';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Config } from '../src/config';
import { buildContainer } from '../src/container';
import type { Db } from '../src/db/database';
import { openDatabase } from '../src/db/database';
import { sample } from './fixtures';

const config: Config = {
  PORT: 0,
  HOST: '127.0.0.1',
  LOG_LEVEL: 'silent',
  DATABASE_PATH: ':memory:',
  LLM_PROVIDER: 'mock',
  MOCK_LATENCY_MS: 0,
  AGENT_TIMEOUT_MS: 1000,
  AGENT_MAX_ATTEMPTS: 1,
  RUN_DEADLINE_MS: 10_000,
  AUTO_DECISIONS_ENABLED: true,
  AUTO_APPROVE_MIN_CONFIDENCE: 0.85,
  FAULT_INJECTION_ENABLED: true,
};

let db: Db;
let container: ReturnType<typeof buildContainer>;

function build(overrides: Partial<Config> = {}) {
  db = openDatabase(':memory:');
  container = buildContainer({ ...config, ...overrides }, db, pino({ level: 'silent' }));
}

beforeEach(() => build());

async function createCase(payload: OnboardingCase): Promise<CaseDetail> {
  const res = await request(container.app).post('/api/cases').send(payload).expect(201);
  return res.body as CaseDetail;
}

async function review(name: string, body: StartRunRequest): Promise<RunDetail> {
  const { id } = await createCase(sample(name));
  const res = await request(container.app).post(`/api/cases/${id}/runs`).send(body).expect(202);
  await container.reviews.drain();
  return getRun((res.body as RunDetail).id);
}

async function getRun(id: string): Promise<RunDetail> {
  return (await request(container.app).get(`/api/runs/${id}`).expect(200)).body as RunDetail;
}

const decide = (runId: string, body: object) =>
  request(container.app).post(`/api/runs/${runId}/decision`).send(body);

const statusOf = (caseId: string) => container.cases.get(caseId).status;

describe('human approval required', () => {
  it('waits for a person even when the case is clean', async () => {
    const run = await review('clean-salaried', { mode: 'human_approval_required' });
    expect(run).toMatchObject({ status: 'awaiting_decision', decision: null });
    expect(statusOf(run.caseId)).toBe('awaiting_decision');

    await decide(run.id, { action: 'approve', reviewer: 'Asha Rao' }).expect(200);
    expect(statusOf(run.caseId)).toBe('approved');
    expect((await getRun(run.id)).decision).toMatchObject({
      source: 'human',
      decidedBy: 'Asha Rao',
      overrodeRecommendation: false,
    });
  });
});

describe('human review on exception', () => {
  const mode = 'human_review_on_exception';

  it('approves a clean case without a person', async () => {
    const run = await review('clean-salaried', { mode });
    expect(run).toMatchObject({ status: 'completed', decision: { source: 'policy' } });
    expect(statusOf(run.caseId)).toBe('approved');
  });

  it.each([
    'missing-proof-of-address',
    'name-change',
    'sanctions-match',
    'self-employed-pep',
    'identity-mismatch',
  ])('sends %s to a person', async (name) => {
    const run = await review(name, { mode });
    expect(run).toMatchObject({ status: 'awaiting_decision', autonomy: { autoApply: false } });
  });

  it('sends a clean case to a person when an agent fails', async () => {
    const run = await review('clean-salaried', {
      mode,
      fault: { agent: 'document-completeness', type: 'provider_error', failures: 1 },
    });
    expect(run.status).toBe('awaiting_decision');
    expect(run.autonomy?.reasons).toContain('At least one assessment is unavailable.');
  });

  it('respects the switch that turns automatic decisions off', async () => {
    build({ AUTO_DECISIONS_ENABLED: false });
    const run = await review('clean-salaried', { mode });
    expect(run.status).toBe('awaiting_decision');
  });
});

describe('decisions', () => {
  it('never approves a confirmed sanctions match, whoever asks', async () => {
    const run = await review('sanctions-match', { mode: 'human_approval_required' });
    await decide(run.id, {
      action: 'approve',
      reviewer: 'Asha Rao',
      rationale: 'I know them',
    }).expect(422);
    expect(statusOf(run.caseId)).toBe('awaiting_decision');
  });

  it('needs a reason to override the recommendation', async () => {
    const run = await review('clean-salaried', { mode: 'human_approval_required' });
    await decide(run.id, { action: 'reject', reviewer: 'Asha Rao' }).expect(422);
    await decide(run.id, {
      action: 'reject',
      reviewer: 'Asha Rao',
      rationale: 'Duplicate application',
    }).expect(200);

    const metrics = await request(container.app).get('/api/metrics/agreement').expect(200);
    expect(metrics.body).toEqual({ humanDecisions: 1, agreed: 0, policyDecisions: 0 });
  });

  it('accepts only one decision per run', async () => {
    const run = await review('clean-salaried', { mode: 'human_approval_required' });
    const body = { action: 'approve', reviewer: 'Asha Rao' };
    await decide(run.id, body).expect(200);
    await decide(run.id, body).expect(409);
  });
});

describe('runs', () => {
  it('allows one open review per case', async () => {
    const run = await review('clean-salaried', { mode: 'human_approval_required' });
    await request(container.app)
      .post(`/api/cases/${run.caseId}/runs`)
      .send({ mode: 'human_approval_required' })
      .expect(409);
  });

  it('closes a run that was interrupted by a restart', async () => {
    const { id } = await createCase(sample('clean-salaried'));
    const runId = container.runs.create(id, 'human_approval_required', 'mock');
    container.reviews.closeInterrupted();
    expect(container.runs.get(runId).status).toBe('failed');
    expect(statusOf(id)).toBe('submitted');
  });

  it('refuses simulated faults unless they are enabled', async () => {
    build({ FAULT_INJECTION_ENABLED: false });
    const { id } = await createCase(sample('clean-salaried'));
    await request(container.app)
      .post(`/api/cases/${id}/runs`)
      .send({
        mode: 'human_approval_required',
        fault: { agent: 'recommendation', type: 'provider_error', failures: 1 },
      })
      .expect(403);
  });

  it('keeps the audit trail append-only', async () => {
    await review('clean-salaried', { mode: 'human_review_on_exception' });
    expect(() => db.exec('DELETE FROM run_events')).toThrow(/append-only/);
    expect(() => db.exec(`UPDATE decisions SET decided_by = 'x'`)).toThrow(/append-only/);
  });
});

describe('cases', () => {
  it('reports each invalid field by path', async () => {
    const payload = sample('clean-salaried');
    const res = await request(container.app)
      .post('/api/cases')
      .send({ ...payload, customer: { ...payload.customer, dateOfBirth: '31/12/1990' } })
      .expect(400);
    expect(res.body).toMatchObject({ error: { issues: [{ path: 'customer.dateOfBirth' }] } });
  });

  it('refuses a duplicate reference and masks the document number', async () => {
    const created = await createCase(sample('clean-salaried'));
    expect(created.payload.identity.documentNumber).toMatch(/^•+021$/);
    await request(container.app).post('/api/cases').send(sample('clean-salaried')).expect(409);
  });
});
