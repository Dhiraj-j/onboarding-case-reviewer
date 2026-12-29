import type {
  AgentId,
  AgentOutputs,
  AgentProfile,
  AgentResults,
  FollowUpRequest,
  OnboardingCase,
} from '@ocr/shared';
import type { z } from 'zod';
import type { DocumentAgentInput } from './document-completeness';
import type { IdentityAgentInput } from './identity-consistency';
import type { RecommendationAgentInput } from './recommendation';
import type { RiskAgentInput } from './risk-indicator';

export interface AgentInputs {
  'document-completeness': DocumentAgentInput;
  'identity-consistency': IdentityAgentInput;
  'risk-indicator': RiskAgentInput;
  recommendation: RecommendationAgentInput;
}

export interface AgentContext {
  case: OnboardingCase;
  results: AgentResults;
  followUp: FollowUpRequest | null;
  followUpsRemaining: number;
}

export interface Agent<K extends AgentId> extends AgentProfile {
  id: K;
  instructions: string;
  outputSchema: z.ZodType<AgentOutputs[K]>;
  /** Selects only the case data this agent needs, plus facts computed in code. */
  buildInput(context: AgentContext): AgentInputs[K];
  /**
   * Compares well-formed output with the facts in the input. Any problem returned here is sent back
   * to the model as a reason to try again.
   */
  verify(output: AgentOutputs[K], input: AgentInputs[K]): string[];
}

export type AgentRegistry = { [K in AgentId]: Agent<K> };
