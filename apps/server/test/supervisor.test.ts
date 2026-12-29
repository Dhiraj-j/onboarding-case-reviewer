import type { AgentExecution, AgentId, FaultPlan, OnboardingCase } from '@ocr/shared';
import { describe, expect, it } from 'vitest';
import { agents } from '../src/agents';
import type { NewEvent } from '../src/db/run-repository';
import { FaultInjectingProvider } from '../src/llm/fault-injection';
import { MockProvider } from '../src/llm/mock/mock-provider';
import type { GenerateRequest, LlmProvider } from '../src/llm/provider';
import { ProviderError } from '../src/llm/provider';
import { AgentRunner } from '../src/workflow/agent-runner';
import { DEFAULT_LIMITS } from '../src/workflow/planner';
import { Supervisor } from '../src/workflow/supervisor';
import { sample } from './fixtures';

async function review(
  onboardingCase: OnboardingCase,
  provider: LlmProvider = new MockProvider(),
  { timeoutMs = 1000, limits = DEFAULT_LIMITS } = {},
) {
  const executions: Omit<AgentExecution, 'id'>[] = [];
  const events: NewEvent[] = [];
  const journal = {
    execution: (e: Omit<AgentExecution, 'id'>) => void executions.push(e),
    event: (e: NewEvent) => void events.push(e),
  };
  const runner = new AgentRunner(provider, { maxAttempts: 3, timeoutMs, backoffMs: 1 }, journal);
  const result = await new Supervisor(agents, runner, journal, limits).review(onboardingCase);
  return { ...result, executions, events };
}

const withFault = (plan: FaultPlan) => new FaultInjectingProvider(new MockProvider(), plan);

/** Behaves like the mock except where `overrides` supplies a reply. */
function scripted(
  overrides: Partial<Record<AgentId, (request: GenerateRequest) => unknown>>,
): LlmProvider {
  const mock = new MockProvider();
  return {
    name: 'scripted',
    generate: async (request) => overrides[request.agent]?.(request) ?? mock.generate(request),
  };
}

describe('outcomes for the sample cases', () => {
  it.each([
    ['clean-salaried', 'approve'],
    ['missing-proof-of-address', 'refer'],
    ['name-change', 'approve'],
    ['sanctions-match', 'reject'],
    ['self-employed-pep', 'refer'],
    ['identity-mismatch', 'reject'],
  ])('%s: %s', async (name, outcome) => {
    const { recommendation, source } = await review(sample(name));
    expect(recommendation.outcome).toBe(outcome);
    expect(source).toBe('agent');
    expect(recommendation.basis).toHaveLength(3);
  });
});

describe('hand-offs', () => {
  it('releases the certificate only after a follow-up, then repeats what depends on it', async () => {
    const { executions, followUps } = await review(sample('name-change'));
    const passes = (id: AgentId) => executions.filter((e) => e.agent === id);

    expect(followUps).toHaveLength(1);
    expect(passes('document-completeness')).toHaveLength(1);
    expect(passes('identity-consistency')).toHaveLength(2);
    expect(passes('risk-indicator').map((e) => e.output)).toMatchObject([
      { level: 'medium' },
      { level: 'low' },
    ]);

    const [first, second] = passes('identity-consistency');
    expect(JSON.stringify(first?.input)).not.toContain('doc-4');
    expect(JSON.stringify(second?.input)).toContain('doc-4');
  });

  it('keeps the document number and email away from every agent', async () => {
    const c = sample('clean-salaried');
    const { executions } = await review(c);
    const inputs = JSON.stringify(executions.map((e) => e.input));
    expect(inputs).not.toContain(c.identity.documentNumber);
    expect(inputs).not.toContain(c.customer.email);
  });
});

describe('failures', () => {
  it('retries malformed output and recovers', async () => {
    const { recommendation, executions } = await review(
      sample('clean-salaried'),
      withFault({ agent: 'risk-indicator', type: 'malformed_output', failures: 2 }),
    );
    const risk = executions.filter((e) => e.agent === 'risk-indicator');
    expect(risk.map((e) => e.errorCode)).toEqual(['invalid_output', 'invalid_output', null]);
    expect(recommendation.outcome).toBe('approve');
  });

  it('refers the case when a specialist never recovers', async () => {
    const { recommendation, results, events } = await review(
      sample('clean-salaried'),
      withFault({ agent: 'identity-consistency', type: 'provider_error', failures: 10 }),
    );
    expect(results['identity-consistency']?.status).toBe('unavailable');
    expect(recommendation.outcome).toBe('refer');
    expect(recommendation.basis.map((b) => b.agent)).not.toContain('identity-consistency');
    expect(events.some((e) => e.type === 'agent_unavailable')).toBe(true);
  });

  it('falls back to a referral when the recommendation agent fails', async () => {
    const { recommendation, source } = await review(
      sample('clean-salaried'),
      withFault({ agent: 'recommendation', type: 'provider_error', failures: 10 }),
    );
    expect(source).toBe('supervisor');
    expect(recommendation.outcome).toBe('refer');
    expect(recommendation.basis).toHaveLength(3);
  });

  it('times out a provider that ignores the abort signal', async () => {
    const hang = scripted({ 'document-completeness': () => new Promise(() => undefined) });
    const { executions, recommendation } = await review(sample('clean-salaried'), hang, {
      timeoutMs: 20,
    });
    const documents = executions.filter((e) => e.agent === 'document-completeness');
    expect(documents.map((e) => e.errorCode)).toEqual(['timeout', 'timeout', 'timeout']);
    expect(recommendation.outcome).toBe('refer');
  });

  it('does not retry an error that cannot succeed', async () => {
    const provider = scripted({
      'risk-indicator': () => {
        throw new ProviderError('Model API returned 401', false);
      },
    });
    const { executions } = await review(sample('clean-salaried'), provider);
    expect(executions.filter((e) => e.agent === 'risk-indicator')).toHaveLength(1);
  });
});

describe('a model that gets it wrong', () => {
  it('is refused when it plays down a sanctions match, and told why', async () => {
    const reasons: (string | null)[] = [];
    const provider = scripted({
      'risk-indicator': ({ previousError }) => {
        reasons.push(previousError);
        return {
          level: 'low',
          score: 0,
          drivers: [],
          findings: [],
          summary: 'Nothing to see',
          confidence: 1,
        };
      },
    });
    const { recommendation, executions } = await review(sample('sanctions-match'), provider);
    const risk = executions.filter((e) => e.agent === 'risk-indicator');
    expect(risk.every((e) => e.errorCode === 'rejected_output')).toBe(true);
    expect(reasons[1]).toMatch(/below the baseline of prohibited/);
    expect(recommendation.outcome).toBe('refer');
  });

  it('cannot approve a case with missing documents', async () => {
    const provider = scripted({
      recommendation: () => ({
        kind: 'recommendation',
        outcome: 'approve',
        rationale: 'Looks fine',
        basis: [{ agent: 'risk-indicator', statement: 'Low risk' }],
        nextSteps: [],
        confidence: 1,
      }),
    });
    const { recommendation, source } = await review(sample('missing-proof-of-address'), provider);
    expect(recommendation.outcome).toBe('refer');
    expect(source).toBe('supervisor');
  });
});

describe('termination', () => {
  it('stops with a referral when follow-ups are not allowed', async () => {
    const { followUps, recommendation } = await review(sample('name-change'), new MockProvider(), {
      limits: { ...DEFAULT_LIMITS, maxFollowUps: 0 },
    });
    expect(followUps).toHaveLength(0);
    expect(recommendation.outcome).toBe('refer');
  });

  it('stops with a referral when the run budget is spent', async () => {
    const { executions, source } = await review(sample('clean-salaried'), new MockProvider(), {
      limits: { ...DEFAULT_LIMITS, maxAgentRuns: 3 },
    });
    expect(executions).toHaveLength(3);
    expect(source).toBe('supervisor');
  });

  it('stops with a referral when the deadline passes', async () => {
    const { source, recommendation } = await review(
      sample('clean-salaried'),
      new MockProvider(200),
      { limits: { ...DEFAULT_LIMITS, deadlineMs: 30 } },
    );
    expect(source).toBe('supervisor');
    expect(recommendation.outcome).toBe('refer');
  });
});
