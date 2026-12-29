import type { StartRunRequest } from '@ocr/shared';
import type { Logger } from 'pino';
import { agents } from '../agents';
import type { Config } from '../config';
import type { CaseRepository, StoredCase } from '../db/case-repository';
import type { Db } from '../db/database';
import type { RunRepository } from '../db/run-repository';
import { evaluateAutonomy } from '../decisions/autonomy-policy';
import type { DecisionService } from '../decisions/decision-service';
import { conflict, HttpError } from '../errors';
import { FaultInjectingProvider } from '../llm/fault-injection';
import type { LlmProvider } from '../llm/provider';
import type { RunJournal } from './agent-runner';
import { AgentRunner } from './agent-runner';
import { DEFAULT_LIMITS } from './planner';
import { Supervisor } from './supervisor';

export class ReviewService {
  private readonly active = new Set<Promise<void>>();

  constructor(
    private readonly db: Db,
    private readonly cases: CaseRepository,
    private readonly runs: RunRepository,
    private readonly decisions: DecisionService,
    private readonly provider: LlmProvider,
    private readonly config: Config,
    private readonly logger: Logger,
  ) {}

  /** Records the run and returns at once. The review continues in the background. */
  start(caseId: string, { mode, fault }: StartRunRequest): string {
    if (fault && !this.config.FAULT_INJECTION_ENABLED) {
      throw new HttpError(403, 'fault_injection_disabled', 'Fault injection is switched off');
    }
    const stored = this.cases.get(caseId);

    const runId = this.db
      .transaction(() => {
        if (this.runs.hasOpenRun(caseId)) throw conflict('This case already has an open review');
        if (stored.status === 'approved' || stored.status === 'rejected') {
          throw conflict(`This case is already ${stored.status}`);
        }
        const id = this.runs.create(caseId, mode, this.provider.name);
        this.cases.setStatus(caseId, 'in_review');
        this.runs.addEvent(id, {
          type: 'run_started',
          actor: 'supervisor',
          message: `Started a review of ${stored.payload.reference}.`,
          data: { mode, provider: this.provider.name, ...(fault && { simulatedFault: fault }) },
        });
        return id;
      })
      .immediate();

    const provider = fault ? new FaultInjectingProvider(this.provider, fault) : this.provider;
    const task = this.execute(runId, stored, mode, provider)
      .catch((error: unknown) => this.fail(runId, caseId, error))
      .finally(() => this.active.delete(task));
    this.active.add(task);
    return runId;
  }

  /** Resolves when every background review has settled. Used on shutdown and in tests. */
  async drain(): Promise<void> {
    await Promise.all(this.active);
  }

  /** Runs that were in flight when the process stopped can't be resumed, so close them. */
  closeInterrupted(): void {
    for (const run of this.runs.listInterrupted()) {
      this.fail(run.id, run.caseId, new Error('Interrupted by a restart'));
    }
  }

  private async execute(
    runId: string,
    { payload, id: caseId }: StoredCase,
    mode: StartRunRequest['mode'],
    provider: LlmProvider,
  ): Promise<void> {
    const journal: RunJournal = {
      execution: (entry) => this.runs.addExecution(runId, entry),
      event: (event) => this.runs.addEvent(runId, event),
    };
    const runner = new AgentRunner(
      provider,
      {
        maxAttempts: this.config.AGENT_MAX_ATTEMPTS,
        timeoutMs: this.config.AGENT_TIMEOUT_MS,
        backoffMs: 250,
      },
      journal,
    );
    const limits = { ...DEFAULT_LIMITS, deadlineMs: this.config.RUN_DEADLINE_MS };
    const result = await new Supervisor(agents, runner, journal, limits).review(payload);

    const autonomy = evaluateAutonomy(mode, result, {
      autoDecisionsEnabled: this.config.AUTO_DECISIONS_ENABLED,
      minConfidence: this.config.AUTO_APPROVE_MIN_CONFIDENCE,
    });

    this.db.transaction(() => {
      this.runs.saveRecommendation(runId, result.recommendation, result.source, autonomy);
      this.runs.setStatus(runId, 'awaiting_decision');
      this.cases.setStatus(caseId, 'awaiting_decision');
      this.runs.addEvent(runId, {
        type: 'autonomy_evaluated',
        actor: 'autonomy-policy',
        message: autonomy.autoApply
          ? 'No exceptions. The recommendation can be applied automatically.'
          : `A person needs to decide. ${autonomy.reasons.join(' ')}`,
        data: { ...autonomy, mode },
      });
      if (autonomy.autoApply) this.decisions.applyPolicyApproval(runId);
    })();
  }

  private fail(runId: string, caseId: string, error: unknown): void {
    this.logger.error({ err: error, runId }, 'review failed');
    const message = 'The review stopped unexpectedly. No decision was made; start it again.';
    this.db.transaction(() => {
      this.runs.setStatus(runId, 'failed', message);
      this.cases.setStatus(caseId, 'submitted');
      this.runs.addEvent(runId, { type: 'run_failed', actor: 'supervisor', message });
    })();
  }
}
