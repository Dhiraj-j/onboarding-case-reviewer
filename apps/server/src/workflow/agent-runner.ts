import type {
  AgentErrorCode,
  AgentExecution,
  AgentId,
  AgentOutputs,
  AgentResult,
} from '@ocr/shared';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import type { Agent, AgentContext } from '../agents';
import type { NewEvent } from '../db/run-repository';
import type { LlmProvider } from '../llm/provider';
import { ProviderError } from '../llm/provider';

export interface RunJournal {
  execution(entry: Omit<AgentExecution, 'id'>): void;
  event(event: NewEvent): void;
}

export interface RetryPolicy {
  maxAttempts: number;
  timeoutMs: number;
  backoffMs: number;
}

class AttemptError extends Error {
  constructor(
    readonly code: AgentErrorCode,
    message: string,
    readonly retryable = true,
  ) {
    super(message);
  }
}

export class AgentRunner {
  constructor(
    private readonly provider: LlmProvider,
    private readonly policy: RetryPolicy,
    private readonly journal: RunJournal,
  ) {}

  /** Never throws for an agent failure. The caller gets `unavailable` and decides what to do. */
  async run<K extends AgentId>(
    agent: Agent<K>,
    context: AgentContext,
    pass: number,
    deadline: AbortSignal,
  ): Promise<AgentResult<AgentOutputs[K]>> {
    const input = agent.buildInput(context);
    let previousError: string | null = null;

    for (let attempt = 1; ; attempt += 1) {
      const startedAt = new Date();
      const record = (
        result: Pick<AgentExecution, 'status' | 'output' | 'errorCode' | 'errorMessage'>,
      ) =>
        this.journal.execution({
          agent: agent.id,
          agentVersion: agent.version,
          pass,
          attempt,
          input,
          startedAt: startedAt.toISOString(),
          durationMs: Date.now() - startedAt.getTime(),
          ...result,
        });

      try {
        const output = await this.attempt(agent, input, previousError, deadline);
        record({ status: 'succeeded', output, errorCode: null, errorMessage: null });
        this.journal.event({
          type: 'agent_succeeded',
          actor: agent.id,
          message: 'summary' in output ? output.summary : describe(output),
          data: { pass, attempt },
        });
        return { status: 'ok', output };
      } catch (error) {
        const failure = toAttemptError(error);
        record({
          status: 'failed',
          output: null,
          errorCode: failure.code,
          errorMessage: failure.message,
        });

        const canRetry =
          failure.retryable && attempt < this.policy.maxAttempts && !deadline.aborted;
        this.journal.event({
          type: 'agent_attempt_failed',
          actor: agent.id,
          message: `Attempt ${attempt} of ${this.policy.maxAttempts} failed: ${failure.message}`,
          data: { pass, attempt, code: failure.code, willRetry: canRetry },
        });
        if (!canRetry) return { status: 'unavailable', reason: failure.message };

        previousError = failure.message;
        await sleep(this.policy.backoffMs * 2 ** (attempt - 1));
      }
    }
  }

  private async attempt<K extends AgentId>(
    agent: Agent<K>,
    input: Parameters<Agent<K>['verify']>[1],
    previousError: string | null,
    deadline: AbortSignal,
  ): Promise<AgentOutputs[K]> {
    const signal = AbortSignal.any([deadline, AbortSignal.timeout(this.policy.timeoutMs)]);
    const raw = await Promise.race([
      this.provider.generate({
        agent: agent.id,
        goal: agent.goal,
        instructions: agent.instructions,
        outputSchema: agent.outputSchema,
        input,
        previousError,
        signal,
      }),
      // Covers a provider that ignores the signal.
      rejectOnAbort(signal),
    ]);

    const parsed = agent.outputSchema.safeParse(raw);
    if (!parsed.success) {
      const [issue] = parsed.error.issues;
      const where = issue?.path.join('.') || 'output';
      throw new AttemptError(
        'invalid_output',
        `Output did not match the contract at ${where}: ${issue?.message ?? 'invalid'}`,
      );
    }
    const problems = agent.verify(parsed.data, input);
    if (problems.length > 0) {
      throw new AttemptError(
        'rejected_output',
        `Output contradicts the case facts: ${problems.join('; ')}`,
      );
    }
    return parsed.data;
  }
}

function rejectOnAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    const abort = () => reject(new AttemptError('timeout', 'The agent took too long to respond'));
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
}

function toAttemptError(error: unknown): AttemptError {
  if (error instanceof AttemptError) return error;
  if (error instanceof ProviderError) {
    return new AttemptError('provider_error', error.message, error.retryable);
  }
  if (error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name)) {
    return new AttemptError('timeout', 'The agent took too long to respond');
  }
  if (error instanceof z.ZodError) {
    return new AttemptError('provider_error', 'The model API returned an unexpected response');
  }
  throw error;
}

function describe(output: AgentOutputs['recommendation']): string {
  return output.kind === 'follow_up'
    ? `Asked for a follow-up: ${output.question}`
    : `Recommended outcome: ${output.outcome}. ${output.rationale}`;
}
