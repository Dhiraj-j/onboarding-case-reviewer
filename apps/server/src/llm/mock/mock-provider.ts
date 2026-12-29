import { setTimeout as sleep } from 'node:timers/promises';
import type { GenerateRequest, LlmProvider } from '../provider';
import { mockRules } from './rules';

export class MockProvider implements LlmProvider {
  readonly name = 'mock';

  constructor(private readonly latencyMs = 0) {}

  async generate({ agent, input, signal }: GenerateRequest): Promise<unknown> {
    // Spread the delays a little so parallel agents do not finish in lockstep.
    await sleep(this.latencyMs * (0.7 + Math.random() * 0.6), undefined, { signal });
    const rule = mockRules[agent] as (input: unknown) => unknown;
    return rule(input);
  }
}
