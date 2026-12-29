import type {
  AgentId,
  AgentResults,
  FollowUpRequest,
  OnboardingCase,
  Recommendation,
  RunSummary,
} from '@ocr/shared';
import type { AgentRegistry } from '../agents';
import type { AgentRunner, RunJournal } from './agent-runner';
import type { WorkflowLimits } from './planner';
import { planNextStep, withDependents } from './planner';

export interface SupervisorResult {
  recommendation: Recommendation;
  source: NonNullable<RunSummary['recommendationSource']>;
  results: AgentResults;
  followUps: FollowUpRequest[];
}

/**
 * Coordinates the agents. Agents never call each other: every hand-off goes through here, which is
 * also where budgets are enforced. It returns a recommendation and cannot change a case.
 */
export class Supervisor {
  constructor(
    private readonly agents: AgentRegistry,
    private readonly runner: AgentRunner,
    private readonly journal: RunJournal,
    private readonly limits: WorkflowLimits,
  ) {}

  async review(onboardingCase: OnboardingCase): Promise<SupervisorResult> {
    const startedAt = Date.now();
    const deadline = AbortSignal.timeout(this.limits.deadlineMs);
    const results: AgentResults = {};
    const followUps: FollowUpRequest[] = [];
    const runs: Record<AgentId, number> = {
      'document-completeness': 0,
      'identity-consistency': 0,
      'risk-indicator': 0,
      recommendation: 0,
    };

    const runAgent = async <K extends AgentId>(id: K) => {
      runs[id] += 1;
      const result = await this.runner.run(
        this.agents[id],
        {
          case: onboardingCase,
          results,
          followUp: followUps.findLast((f) => f.targetAgent === id) ?? null,
          followUpsRemaining: this.limits.maxFollowUps - followUps.length,
        },
        runs[id],
        deadline,
      );
      if (result.status === 'unavailable') {
        this.journal.event({
          type: 'agent_unavailable',
          actor: 'supervisor',
          message: `Continuing without ${this.agents[id].name.toLowerCase()}. The case will go to a person.`,
          data: { agent: id, reason: result.reason },
        });
      }
      Object.assign(results, { [id]: result });
    };

    for (;;) {
      const elapsedMs = Date.now() - startedAt;
      const step = planNextStep({ results, runs, followUps, elapsedMs }, this.agents, this.limits);

      switch (step.kind) {
        case 'run_agents':
          this.journal.event({
            type: 'agents_assigned',
            actor: 'supervisor',
            message: `Assigned ${step.agents.map((id) => this.agents[id].name.toLowerCase()).join(' and ')}.`,
            data: { agents: step.agents },
          });
          await Promise.all(step.agents.map((id) => runAgent(id)));
          break;

        case 'follow_up': {
          const { targetAgent, question, evidenceDocumentIds } = step.request;
          const repeat = withDependents(targetAgent, this.agents);
          followUps.push(step.request);
          for (const id of repeat) Reflect.deleteProperty(results, id);
          this.journal.event({
            type: 'follow_up_accepted',
            actor: 'supervisor',
            message: `Released ${evidenceDocumentIds.join(', ')} to ${this.agents[targetAgent].name.toLowerCase()} and reopened the assessments that depend on it.`,
            data: { question, evidenceDocumentIds, reopened: repeat },
          });
          break;
        }

        case 'finish':
          this.journal.event({
            type: 'recommendation_ready',
            actor: 'supervisor',
            message:
              step.source === 'agent'
                ? `Accepted the recommendation to ${step.recommendation.outcome}.`
                : step.recommendation.rationale,
            data: { outcome: step.recommendation.outcome, source: step.source },
          });
          return { ...step, results, followUps };
      }
    }
  }
}
