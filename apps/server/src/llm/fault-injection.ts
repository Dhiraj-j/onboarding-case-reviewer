import type { FaultPlan } from '@ocr/shared';
import type { GenerateRequest, LlmProvider } from './provider';
import { ProviderError } from './provider';

/** Wraps a provider for one run and makes one agent's first calls fail. */
export class FaultInjectingProvider implements LlmProvider {
  readonly name: string;
  private remaining: number;

  constructor(
    private readonly inner: LlmProvider,
    private readonly plan: FaultPlan,
  ) {
    this.name = inner.name;
    this.remaining = plan.failures;
  }

  async generate(request: GenerateRequest): Promise<unknown> {
    const output = await this.inner.generate(request);
    if (request.agent !== this.plan.agent || this.remaining === 0) return output;

    this.remaining -= 1;
    if (this.plan.type === 'provider_error') {
      throw new ProviderError('Simulated provider outage (503)', true);
    }
    return { summary: 'Simulated truncated resp' };
  }
}
