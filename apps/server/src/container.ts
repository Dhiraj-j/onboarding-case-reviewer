import type { Logger } from 'pino';
import type { Config } from './config';
import { CaseRepository } from './db/case-repository';
import type { Db } from './db/database';
import { RunRepository } from './db/run-repository';
import { DecisionService } from './decisions/decision-service';
import { createApp } from './http/app';
import { AnthropicProvider } from './llm/anthropic-provider';
import { MockProvider } from './llm/mock/mock-provider';
import type { LlmProvider } from './llm/provider';
import { ReviewService } from './workflow/review-service';

export function buildContainer(
  config: Config,
  db: Db,
  logger: Logger,
  provider = createProvider(config),
) {
  const cases = new CaseRepository(db);
  const runs = new RunRepository(db);
  const decisions = new DecisionService(db, cases, runs);
  const reviews = new ReviewService(db, cases, runs, decisions, provider, config, logger);
  const app = createApp({
    config,
    providerName: provider.name,
    cases,
    runs,
    reviews,
    decisions,
    logger,
  });
  return { app, cases, runs, reviews };
}

function createProvider(config: Config): LlmProvider {
  if (config.LLM_PROVIDER === 'anthropic' && config.ANTHROPIC_API_KEY && config.ANTHROPIC_MODEL) {
    return new AnthropicProvider(config.ANTHROPIC_API_KEY, config.ANTHROPIC_MODEL);
  }
  return new MockProvider(config.MOCK_LATENCY_MS);
}
