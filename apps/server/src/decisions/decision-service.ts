import type { CaseStatus, Decision, DecisionRequest, Outcome } from '@ocr/shared';
import type { CaseRepository } from '../db/case-repository';
import type { Db } from '../db/database';
import type { RunRepository } from '../db/run-repository';
import { conflict, unprocessable } from '../errors';

const STATUS_AFTER: Record<Outcome, CaseStatus> = {
  approve: 'approved',
  reject: 'rejected',
  refer: 'manual_review',
};

export const POLICY_ACTOR = 'autonomy-policy';

/** The only code that can approve, reject or refer a case. Agents have no reference to it. */
export class DecisionService {
  constructor(
    private readonly db: Db,
    private readonly cases: CaseRepository,
    private readonly runs: RunRepository,
  ) {}

  decideAsReviewer(runId: string, { action, reviewer, rationale }: DecisionRequest): void {
    this.apply(runId, { action, source: 'human', decidedBy: reviewer, rationale });
  }

  applyPolicyApproval(runId: string): void {
    this.apply(runId, {
      action: 'approve',
      source: 'policy',
      decidedBy: POLICY_ACTOR,
      rationale: 'Applied automatically because no exception was raised.',
    });
  }

  private apply(runId: string, request: Omit<Decision, 'at' | 'overrodeRecommendation'>): void {
    this.db
      .transaction(() => {
        const run = this.runs.get(runId);
        if (run.status !== 'awaiting_decision' || !run.recommendation) {
          throw conflict('This run is not waiting for a decision');
        }
        if (request.source === 'policy' && !run.autonomy?.autoApply) {
          throw conflict('This run was not cleared for an automatic decision');
        }

        const { payload } = this.cases.get(run.caseId);
        if (
          request.action === 'approve' &&
          payload.riskIndicators.sanctionsScreening === 'confirmed_match'
        ) {
          throw unprocessable('A case with a confirmed sanctions match cannot be approved');
        }

        const overrodeRecommendation = request.action !== run.recommendation.outcome;
        if (overrodeRecommendation && !request.rationale) {
          throw unprocessable('Give a reason when you go against the recommendation');
        }

        this.runs.addDecision(run, { ...request, overrodeRecommendation });
        this.runs.setStatus(runId, 'completed');
        this.cases.setStatus(run.caseId, STATUS_AFTER[request.action]);
        this.runs.addEvent(runId, {
          type: 'decision_applied',
          actor: request.decidedBy,
          message: `Case ${payload.reference} is now ${STATUS_AFTER[request.action].replace('_', ' ')}.`,
          data: { action: request.action, source: request.source, overrodeRecommendation },
        });
      })
      .immediate();
  }
}
