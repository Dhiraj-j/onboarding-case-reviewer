import type { AgentId, AppInfo, AutonomyMode, FaultPlan, RunDetail } from '@ocr/shared';
import { AutonomyMode as Modes } from '@ocr/shared';
import type { FormEvent } from 'react';
import { useState } from 'react';
import { api, errorMessage } from '../lib/api';
import { modeLabel } from '../lib/format';

const modeHint: Record<AutonomyMode, string> = {
  human_approval_required: 'A reviewer decides every case.',
  human_review_on_exception:
    'Clean, low-risk approvals are applied automatically. Everything else goes to a reviewer.',
};

const faults = {
  recovers: {
    label: 'returns bad output once, then recovers',
    type: 'malformed_output',
    failures: 1,
  },
  down: { label: 'stays unavailable', type: 'provider_error', failures: 10 },
} satisfies Record<string, { label: string } & Omit<FaultPlan, 'agent'>>;

interface Props {
  caseId: string;
  info: AppInfo | null;
  again: boolean;
  onStarted: (run: RunDetail) => void;
}

export function StartReview({ caseId, info, again, onStarted }: Props) {
  const [mode, setMode] = useState<AutonomyMode>('human_approval_required');
  const [faultAgent, setFaultAgent] = useState<AgentId | ''>('');
  const [faultKind, setFaultKind] = useState<keyof typeof faults>('recovers');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function start(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const { type, failures } = faults[faultKind];
    api
      .startRun(caseId, {
        mode,
        ...(faultAgent && { fault: { agent: faultAgent, type, failures } }),
      })
      .then(onStarted)
      .catch((e: unknown) => setError(errorMessage(e)))
      .finally(() => setBusy(false));
  }

  return (
    <form className="panel start-review" onSubmit={start}>
      <fieldset>
        <legend>Who decides?</legend>
        {Modes.options.map((option) => (
          <label key={option} className="choice">
            <input
              type="radio"
              name="mode"
              checked={mode === option}
              onChange={() => setMode(option)}
            />
            <span>
              <strong>{modeLabel[option]}</strong>
              {modeHint[option]}
            </span>
          </label>
        ))}
        {info && !info.autoDecisionsEnabled && (
          <p className="hint">Automatic decisions are switched off on this server.</p>
        )}
      </fieldset>

      {info?.faultInjection && (
        <details>
          <summary>Simulate an agent failure</summary>
          <div className="row">
            <label className="field">
              Agent
              <select
                value={faultAgent}
                onChange={(e) => setFaultAgent(e.target.value as AgentId | '')}
              >
                <option value="">None</option>
                {info.agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              What happens
              <select
                value={faultKind}
                disabled={!faultAgent}
                onChange={(e) => setFaultKind(e.target.value as keyof typeof faults)}
              >
                {Object.entries(faults).map(([key, fault]) => (
                  <option key={key} value={key}>
                    It {fault.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </details>
      )}

      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      <button className="button" disabled={busy}>
        {again ? 'Review again' : 'Start review'}
      </button>
    </form>
  );
}
