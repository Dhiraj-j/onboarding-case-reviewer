import type { AgentId } from '@ocr/shared';
import type { z } from 'zod';

export interface GenerateRequest {
  agent: AgentId;
  goal: string;
  instructions: string;
  input: unknown;
  outputSchema: z.ZodType;
  /** Why the previous attempt was refused, so the model can correct itself. */
  previousError: string | null;
  signal: AbortSignal;
}

export interface LlmProvider {
  readonly name: string;
  /** Returns whatever the model produced. Callers must validate it. */
  generate(request: GenerateRequest): Promise<unknown>;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}
