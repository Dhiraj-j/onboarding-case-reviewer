import type {
  AgentExecution,
  AgreementMetrics,
  AutonomyDecision,
  AutonomyMode,
  Decision,
  Recommendation,
  RunDetail,
  RunEvent,
  RunEventType,
  RunStatus,
  RunSummary,
} from '@ocr/shared';
import { randomUUID } from 'node:crypto';
import { notFound } from '../errors';
import type { Db } from './database';

interface RunRow {
  id: string;
  case_id: string;
  mode: AutonomyMode;
  status: RunStatus;
  provider: string;
  recommendation: string | null;
  recommendation_source: RunSummary['recommendationSource'];
  autonomy: string | null;
  error: string | null;
  started_at: string;
  finished_at: string | null;
}

interface ExecutionRow {
  id: string;
  agent: AgentExecution['agent'];
  agent_version: string;
  pass: number;
  attempt: number;
  status: AgentExecution['status'];
  input: string;
  output: string | null;
  error_code: AgentExecution['errorCode'];
  error_message: string | null;
  started_at: string;
  duration_ms: number;
}

interface DecisionRow {
  action: Decision['action'];
  source: Decision['source'];
  decided_by: string;
  rationale: string;
  overrode_recommendation: 0 | 1;
  at: string;
}

export interface NewEvent {
  type: RunEventType;
  actor: string;
  message: string;
  data?: Record<string, unknown>;
}

const now = () => new Date().toISOString();
const parse = <T>(json: string | null) => (json === null ? null : (JSON.parse(json) as T));

export class RunRepository {
  constructor(private readonly db: Db) {}

  create(caseId: string, mode: AutonomyMode, provider: string): string {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO workflow_runs (id, case_id, mode, status, provider, started_at)
         VALUES (?, ?, ?, 'running', ?, ?)`,
      )
      .run(id, caseId, mode, provider, now());
    return id;
  }

  hasOpenRun(caseId: string): boolean {
    return Boolean(
      this.db
        .prepare(
          `SELECT 1 FROM workflow_runs
           WHERE case_id = ? AND status IN ('running', 'awaiting_decision')`,
        )
        .get(caseId),
    );
  }

  get(id: string): RunSummary {
    const row = this.db.prepare('SELECT * FROM workflow_runs WHERE id = ?').get(id);
    if (!row) throw notFound('Run');
    return toSummary(row as RunRow);
  }

  getDetail(id: string): RunDetail {
    const executions = this.db
      .prepare('SELECT * FROM agent_executions WHERE run_id = ? ORDER BY started_at, rowid')
      .all(id) as ExecutionRow[];
    const events = this.db
      .prepare(
        'SELECT id, type, actor, message, data, at FROM run_events WHERE run_id = ? ORDER BY id',
      )
      .all(id) as (Omit<RunEvent, 'data'> & { data: string })[];
    const decision = this.db.prepare('SELECT * FROM decisions WHERE run_id = ?').get(id) as
      DecisionRow | undefined;

    return {
      ...this.get(id),
      executions: executions.map(toExecution),
      events: events.map((e) => ({ ...e, data: JSON.parse(e.data) as RunEvent['data'] })),
      decision: decision ? toDecision(decision) : null,
    };
  }

  listForCase(caseId: string): RunSummary[] {
    const rows = this.db
      .prepare('SELECT * FROM workflow_runs WHERE case_id = ? ORDER BY started_at DESC, rowid DESC')
      .all(caseId) as RunRow[];
    return rows.map(toSummary);
  }

  listInterrupted(): RunSummary[] {
    const rows = this.db.prepare(`SELECT * FROM workflow_runs WHERE status = 'running'`).all();
    return (rows as RunRow[]).map(toSummary);
  }

  saveRecommendation(
    id: string,
    recommendation: Recommendation,
    source: NonNullable<RunSummary['recommendationSource']>,
    autonomy: AutonomyDecision,
  ): void {
    this.db
      .prepare(
        `UPDATE workflow_runs
         SET recommendation = ?, recommendation_source = ?, autonomy = ? WHERE id = ?`,
      )
      .run(JSON.stringify(recommendation), source, JSON.stringify(autonomy), id);
  }

  setStatus(id: string, status: RunStatus, error: string | null = null): void {
    const finishedAt = status === 'completed' || status === 'failed' ? now() : null;
    this.db
      .prepare('UPDATE workflow_runs SET status = ?, error = ?, finished_at = ? WHERE id = ?')
      .run(status, error, finishedAt, id);
  }

  addExecution(runId: string, e: Omit<AgentExecution, 'id'>): void {
    this.db
      .prepare(
        `INSERT INTO agent_executions
           (id, run_id, agent, agent_version, pass, attempt, status, input, output,
            error_code, error_message, started_at, duration_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        runId,
        e.agent,
        e.agentVersion,
        e.pass,
        e.attempt,
        e.status,
        JSON.stringify(e.input),
        e.output === null ? null : JSON.stringify(e.output),
        e.errorCode,
        e.errorMessage,
        e.startedAt,
        e.durationMs,
      );
  }

  addEvent(runId: string, event: NewEvent): void {
    this.db
      .prepare(
        'INSERT INTO run_events (run_id, type, actor, message, data, at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(runId, event.type, event.actor, event.message, JSON.stringify(event.data ?? {}), now());
  }

  addDecision(run: RunSummary, decision: Omit<Decision, 'at'>): void {
    this.db
      .prepare(
        `INSERT INTO decisions
           (id, run_id, case_id, action, source, decided_by, rationale, overrode_recommendation, at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        run.id,
        run.caseId,
        decision.action,
        decision.source,
        decision.decidedBy,
        decision.rationale,
        decision.overrodeRecommendation ? 1 : 0,
        now(),
      );
  }

  agreement(): AgreementMetrics {
    return this.db
      .prepare(
        `SELECT
           COUNT(*) FILTER (WHERE source = 'human') AS humanDecisions,
           COUNT(*) FILTER (WHERE source = 'human' AND overrode_recommendation = 0) AS agreed,
           COUNT(*) FILTER (WHERE source = 'policy') AS policyDecisions
         FROM decisions`,
      )
      .get() as AgreementMetrics;
  }
}

const toSummary = (row: RunRow): RunSummary => ({
  id: row.id,
  caseId: row.case_id,
  mode: row.mode,
  status: row.status,
  provider: row.provider,
  recommendation: parse<Recommendation>(row.recommendation),
  recommendationSource: row.recommendation_source,
  autonomy: parse<AutonomyDecision>(row.autonomy),
  error: row.error,
  startedAt: row.started_at,
  finishedAt: row.finished_at,
});

const toExecution = (row: ExecutionRow): AgentExecution => ({
  id: row.id,
  agent: row.agent,
  agentVersion: row.agent_version,
  pass: row.pass,
  attempt: row.attempt,
  status: row.status,
  input: JSON.parse(row.input) as unknown,
  output: parse<AgentExecution['output'] & object>(row.output),
  errorCode: row.error_code,
  errorMessage: row.error_message,
  startedAt: row.started_at,
  durationMs: row.duration_ms,
});

const toDecision = (row: DecisionRow): Decision => ({
  action: row.action,
  source: row.source,
  decidedBy: row.decided_by,
  rationale: row.rationale,
  overrodeRecommendation: row.overrode_recommendation === 1,
  at: row.at,
});
