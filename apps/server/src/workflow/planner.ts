import { AgentId } from '@ocr/shared';
import type {
  AgentProfile,
  AgentResults,
  FollowUpRequest,
  Recommendation,
  RunSummary,
} from '@ocr/shared';

export interface WorkflowLimits {
  /** Agent runs across the whole workflow, not counting retries. */
  maxAgentRuns: number;
  maxFollowUps: number;
  deadlineMs: number;
}

export const DEFAULT_LIMITS: WorkflowLimits = {
  // Four agents, plus the three that repeat after the one allowed follow-up.
  maxAgentRuns: 7,
  maxFollowUps: 1,
  deadlineMs: 180_000,
};

export interface WorkflowState {
  results: AgentResults;
  runs: Record<AgentId, number>;
  followUps: FollowUpRequest[];
  elapsedMs: number;
}

export type Step =
  | { kind: 'run_agents'; agents: AgentId[] }
  | { kind: 'follow_up'; request: FollowUpRequest }
  | {
      kind: 'finish';
      recommendation: Recommendation;
      source: NonNullable<RunSummary['recommendationSource']>;
    };

type Dependencies = Record<AgentId, Pick<AgentProfile, 'dependsOn'>>;

/**
 * Chooses the next step from the current state. It has no side effects, and every path ends:
 * each step uses up either an unfinished agent, a follow-up or the run budget.
 */
export function planNextStep(
  state: WorkflowState,
  agents: Dependencies,
  limits: WorkflowLimits,
): Step {
  const final = state.results.recommendation;

  if (final?.status === 'unavailable') {
    return fallback(state, 'The recommendation agent could not finish.');
  }
  if (final?.status === 'ok') {
    if (final.output.kind === 'recommendation') {
      return { kind: 'finish', recommendation: final.output, source: 'agent' };
    }
    return state.followUps.length < limits.maxFollowUps
      ? { kind: 'follow_up', request: final.output }
      : fallback(state, 'Specialists still disagreed after the allowed follow-up.');
  }

  if (state.elapsedMs >= limits.deadlineMs) {
    return fallback(state, 'The review ran out of time.');
  }

  const ready = AgentId.options.filter(
    (id) => !state.results[id] && agents[id].dependsOn.every((dep) => state.results[dep]),
  );
  const used = Object.values(state.runs).reduce((sum, n) => sum + n, 0);
  if (ready.length === 0 || used + ready.length > limits.maxAgentRuns) {
    return fallback(state, 'The review used its full allowance of agent runs.');
  }
  return { kind: 'run_agents', agents: ready };
}

/** An agent's result is stale once anything it depends on has to run again. */
export function withDependents(target: AgentId, agents: Dependencies): AgentId[] {
  const stale = new Set<AgentId>([target]);
  for (let size = 0; size !== stale.size;) {
    size = stale.size;
    for (const id of AgentId.options) {
      if (agents[id].dependsOn.some((dep) => stale.has(dep))) stale.add(id);
    }
  }
  return [...stale];
}

function fallback({ results }: WorkflowState, reason: string): Step {
  const basis: Recommendation['basis'] = [];
  for (const agent of [
    'document-completeness',
    'identity-consistency',
    'risk-indicator',
  ] as const) {
    const result = results[agent];
    if (result?.status === 'ok') basis.push({ agent, statement: result.output.summary });
  }
  return {
    kind: 'finish',
    source: 'supervisor',
    recommendation: {
      kind: 'recommendation',
      outcome: 'refer',
      rationale: `${reason} The case has been referred so that a person can review it.`,
      basis,
      nextSteps: ['Review the available findings and decide the case by hand.'],
      confidence: 0,
    },
  };
}
