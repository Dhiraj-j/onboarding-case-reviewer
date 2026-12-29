import type { CaseDetail, RunDetail } from '@ocr/shared';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useApp } from '../App';
import { AssessmentList } from '../components/AssessmentList';
import { CaseFacts } from '../components/CaseFacts';
import { EventLog } from '../components/EventLog';
import { ExecutionTrace } from '../components/ExecutionTrace';
import { OutcomePanel } from '../components/OutcomePanel';
import { StartReview } from '../components/StartReview';
import { api, errorMessage } from '../lib/api';
import { caseStatusLabel, date, modeLabel, time } from '../lib/format';

const POLL_MS = 600;

export function CasePage() {
  const { caseId = '' } = useParams();
  // Remounting per case drops the previous case's run and polling.
  return <CaseView key={caseId} caseId={caseId} />;
}

function CaseView({ caseId }: { caseId: string }) {
  const { info, reloadCases } = useApp();
  const [detail, setDetail] = useState<CaseDetail | null>(null);
  const [run, setRun] = useState<RunDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (runId?: string) => {
      const next = await api.getCase(caseId);
      const selected = runId ?? next.runs[0]?.id;
      const nextRun = selected ? await api.getRun(selected) : null;
      return { next, nextRun };
    },
    [caseId],
  );

  const refresh = useCallback(
    (runId?: string) =>
      load(runId)
        .then(({ next, nextRun }) => {
          setDetail(next);
          setRun(nextRun);
          setError(null);
          reloadCases();
        })
        .catch((e: unknown) => setError(errorMessage(e))),
    [load, reloadCases],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const runningId = run?.status === 'running' ? run.id : null;
  useEffect(() => {
    if (!runningId) return;
    let cancelled = false;
    const timer = setInterval(() => {
      api
        .getRun(runningId)
        .then((next) => {
          if (cancelled) return;
          setError(null);
          if (next.status === 'running') setRun(next);
          else void refresh(next.id);
        })
        .catch((e: unknown) => {
          if (!cancelled) setError(errorMessage(e));
        });
    }, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [runningId, refresh]);

  if (!detail) {
    return error ? (
      <p className="alert" role="alert">
        {error}
      </p>
    ) : (
      <p>Loading case</p>
    );
  }

  const { payload, status, runs } = detail;
  const canStart = status === 'submitted' || status === 'manual_review';

  return (
    <>
      <header className="case-header">
        <div>
          <h1>{payload.customer.fullName}</h1>
          <p>
            {payload.reference}, submitted {date(payload.submittedOn)}
          </p>
        </div>
        <span className={`status status-${status}`}>{caseStatusLabel[status]}</span>
      </header>

      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}

      <div className="case-layout">
        <div className="case-main">
          {canStart && (
            <StartReview
              caseId={caseId}
              info={info}
              again={runs.length > 0}
              onStarted={(started) => void refresh(started.id)}
            />
          )}
          {run && (
            <>
              {runs.length > 1 && (
                <label className="field run-picker">
                  Review
                  <select value={run.id} onChange={(e) => void refresh(e.target.value)}>
                    {runs.map((r) => (
                      <option key={r.id} value={r.id}>
                        {date(r.startedAt)} {time(r.startedAt)}, {modeLabel[r.mode].toLowerCase()}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <OutcomePanel key={run.id} run={run} onDecided={() => void refresh(run.id)} />
              <ExecutionTrace key={`trace-${run.id}`} run={run} agents={info?.agents ?? []} />
              <AssessmentList run={run} agents={info?.agents ?? []} />
              <EventLog events={run.events} agents={info?.agents ?? []} />
            </>
          )}
        </div>
        <CaseFacts payload={payload} />
      </div>
    </>
  );
}
