import { z } from 'zod';
import { AgentId, Outcome } from './agents';
import type { AgentOutputs, AgentProfile, Recommendation } from './agents';
import type { CaseStatus, OnboardingCase } from './case';

export const AutonomyMode = z.enum(['human_approval_required', 'human_review_on_exception']);
export type AutonomyMode = z.infer<typeof AutonomyMode>;

export type RunStatus = 'running' | 'awaiting_decision' | 'completed' | 'failed';

export type AgentErrorCode = 'timeout' | 'provider_error' | 'invalid_output' | 'rejected_output';

export const FaultPlan = z.object({
  agent: AgentId,
  type: z.enum(['provider_error', 'malformed_output']),
  /** Number of calls that fail before the agent recovers. */
  failures: z.number().int().min(1).max(10),
});
export type FaultPlan = z.infer<typeof FaultPlan>;

export const StartRunRequest = z.object({
  mode: AutonomyMode,
  fault: FaultPlan.optional(),
});
export type StartRunRequest = z.infer<typeof StartRunRequest>;

export const DecisionRequest = z.object({
  action: Outcome,
  reviewer: z.string().trim().min(2, 'Enter your name').max(80),
  rationale: z.string().trim().max(1000).default(''),
});
export type DecisionRequest = z.infer<typeof DecisionRequest>;

export interface AgentExecution<K extends AgentId = AgentId> {
  id: string;
  agent: K;
  agentVersion: string;
  /** 1 for the first time the agent runs, 2 when it is re-run after a follow-up. */
  pass: number;
  attempt: number;
  status: 'succeeded' | 'failed';
  input: unknown;
  output: AgentOutputs[K] | null;
  errorCode: AgentErrorCode | null;
  errorMessage: string | null;
  startedAt: string;
  durationMs: number;
}

export type RunEventType =
  | 'run_started'
  | 'agents_assigned'
  | 'agent_succeeded'
  | 'agent_attempt_failed'
  | 'agent_unavailable'
  | 'follow_up_accepted'
  | 'recommendation_ready'
  | 'autonomy_evaluated'
  | 'decision_applied'
  | 'run_failed';

export interface RunEvent {
  id: number;
  type: RunEventType;
  actor: string;
  message: string;
  data: Record<string, unknown>;
  at: string;
}

/** Whether a recommendation may be acted on without a person, and why. */
export interface AutonomyDecision {
  autoApply: boolean;
  reasons: string[];
}

export interface Decision {
  action: Outcome;
  source: 'human' | 'policy';
  decidedBy: string;
  rationale: string;
  overrodeRecommendation: boolean;
  at: string;
}

export interface RunSummary {
  id: string;
  caseId: string;
  mode: AutonomyMode;
  status: RunStatus;
  provider: string;
  recommendation: Recommendation | null;
  /** `supervisor` means the recommendation agent could not finish and the safe default was used. */
  recommendationSource: 'agent' | 'supervisor' | null;
  autonomy: AutonomyDecision | null;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface RunDetail extends RunSummary {
  executions: AgentExecution[];
  events: RunEvent[];
  decision: Decision | null;
}

export interface CaseSummary {
  id: string;
  reference: string;
  customerName: string;
  status: CaseStatus;
  submittedOn: string;
}

export interface CaseDetail {
  id: string;
  status: CaseStatus;
  payload: OnboardingCase;
  runs: RunSummary[];
}

export interface AgreementMetrics {
  humanDecisions: number;
  agreed: number;
  policyDecisions: number;
}

export interface AppInfo {
  provider: string;
  faultInjection: boolean;
  autoDecisionsEnabled: boolean;
  agents: AgentProfile[];
}

export interface ApiError {
  error: { code: string; message: string; issues?: { path: string; message: string }[] };
}
