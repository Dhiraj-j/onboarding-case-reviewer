import type { Outcome, RunDetail } from '@ocr/shared';
import { Outcome as Outcomes } from '@ocr/shared';
import type { FormEvent } from 'react';
import { useState } from 'react';
import { api, errorMessage } from '../lib/api';
import { modeLabel, outcomeLabel } from '../lib/format';

interface Props {
  run: RunDetail;
  onDecided: () => void;
}

export function OutcomePanel({ run, onDecided }: Props) {
  const { recommendation, autonomy, decision } = run;

  if (run.status === 'failed') {
    return (
      <p className="alert" role="alert">
        {run.error}
      </p>
    );
  }
  if (!recommendation) {
    return (
      <section className="panel" aria-live="polite">
        <h2>Review in progress</h2>
        <p>The recommendation appears here once the agents finish.</p>
      </section>
    );
  }

  return (
    <section className={`panel outcome outcome-${recommendation.outcome}`} aria-live="polite">
      <h2>
        {run.recommendationSource === 'supervisor' ? 'Default outcome' : 'Agents recommend'}:{' '}
        {outcomeLabel[recommendation.outcome].toLowerCase()}
      </h2>
      <p>{recommendation.rationale}</p>
      {recommendation.nextSteps.length > 0 && (
        <>
          <h3>What to do next</h3>
          <ul>
            {recommendation.nextSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
        </>
      )}

      {run.recommendationSource === 'agent' && (
        <p className="hint">Model confidence: {Math.round(recommendation.confidence * 100)}%</p>
      )}

      {autonomy && run.mode === 'human_review_on_exception' && (
        <>
          <h3>{autonomy.autoApply ? 'Why no reviewer was needed' : 'Why a reviewer is needed'}</h3>
          <ul>
            {autonomy.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </>
      )}

      {decision ? (
        <div className="decision">
          <h3>
            Decision: {outcomeLabel[decision.action].toLowerCase()}
            {decision.overrodeRecommendation && ', against the recommendation'}
          </h3>
          <p>
            {decision.source === 'policy'
              ? 'Applied automatically by the autonomy policy.'
              : `Made by ${decision.decidedBy}.`}{' '}
            {decision.source === 'human' && decision.rationale}
          </p>
        </div>
      ) : (
        <DecisionForm run={run} recommended={recommendation.outcome} onDecided={onDecided} />
      )}
      <p className="hint">Mode: {modeLabel[run.mode].toLowerCase()}</p>
    </section>
  );
}

function DecisionForm({
  run,
  recommended,
  onDecided,
}: {
  run: RunDetail;
  recommended: Outcome;
  onDecided: () => void;
}) {
  const [action, setAction] = useState<Outcome>(recommended);
  const [reviewer, setReviewer] = useState('');
  const [rationale, setRationale] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const overriding = action !== recommended;

  function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    api
      .decide(run.id, { action, reviewer, rationale })
      .then(onDecided)
      .catch((e: unknown) => setError(errorMessage(e)))
      .finally(() => setBusy(false));
  }

  return (
    <form className="decision" onSubmit={submit}>
      <h3>Your decision</h3>
      <div className="segmented" role="radiogroup" aria-label="Decision">
        {Outcomes.options.map((option) => (
          <label key={option}>
            <input
              type="radio"
              name="action"
              checked={action === option}
              onChange={() => setAction(option)}
            />
            <span>{outcomeLabel[option]}</span>
          </label>
        ))}
      </div>
      <div className="row">
        <label className="field">
          Your name
          <input
            required
            minLength={2}
            value={reviewer}
            onChange={(e) => setReviewer(e.target.value)}
            autoComplete="name"
          />
        </label>
        <label className="field field-wide">
          {overriding ? 'Why you disagree with the recommendation' : 'Reason (optional)'}
          <input
            required={overriding}
            value={rationale}
            onChange={(e) => setRationale(e.target.value)}
          />
        </label>
      </div>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      <button className="button" disabled={busy}>
        Record decision
      </button>
    </form>
  );
}
