import type { AgentExecution, AgentId, AgentProfile, RunDetail } from '@ocr/shared';
import type { CSSProperties } from 'react';
import { useState } from 'react';
import { duration } from '../lib/format';

interface Props {
  run: RunDetail;
  agents: AgentProfile[];
}

const start = (e: AgentExecution) => Date.parse(e.startedAt);

function barLabel({ status, output, pass }: AgentExecution): string {
  if (status === 'failed') return 'Failed';
  if (output && 'kind' in output && output.kind === 'follow_up') return 'Asked';
  return pass > 1 ? 'Again' : 'Done';
}

/** Agents assigned in the latest step that have not reported back yet. */
function workingAgents(run: RunDetail): Set<AgentId> {
  if (run.status !== 'running') return new Set();
  const index = run.events.findLastIndex((e) => e.type === 'agents_assigned');
  const assigned = run.events[index];
  if (!assigned) return new Set();
  const settled = new Set(
    run.events
      .slice(index + 1)
      .filter((e) => e.type === 'agent_succeeded' || e.type === 'agent_unavailable')
      .map((e) => (e.type === 'agent_unavailable' ? e.data.agent : e.actor)),
  );
  return new Set((assigned.data.agents as AgentId[]).filter((id) => !settled.has(id)));
}

export function ExecutionTrace({ run, agents }: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { executions } = run;
  const selected = executions.find((e) => e.id === selectedId);
  const working = workingAgents(run);

  const from = Math.min(...executions.map(start));
  const to = Math.max(...executions.map((e) => start(e) + e.durationMs));
  const span = Math.max(to - from, 1);
  const percent = (ms: number) => `${(ms / span) * 100}%`;
  const followUps = run.events.filter((e) => e.type === 'follow_up_accepted');

  return (
    <section className="panel">
      <h2>How the agents worked</h2>
      <p className="hint">
        {executions.length === 0
          ? 'Each attempt appears here as it finishes.'
          : `${executions.length} attempts in ${duration(span)}. Select one to see what it received and returned.`}
      </p>

      <div className="trace">
        {agents.map((agent) => (
          <div key={agent.id} className="lane">
            <span className="lane-name">
              {agent.name}
              {working.has(agent.id) && <span className="working">Working</span>}
            </span>
            <div className="lane-track">
              {executions
                .filter((e) => e.agent === agent.id)
                .map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    className={`bar bar-${e.status}`}
                    style={
                      {
                        left: percent(start(e) - from),
                        width: percent(e.durationMs),
                      } as CSSProperties
                    }
                    aria-pressed={e.id === selectedId}
                    aria-label={`${agent.name}, pass ${e.pass}, attempt ${e.attempt}, ${e.status}`}
                    onClick={() => setSelectedId(e.id === selectedId ? null : e.id)}
                  >
                    {barLabel(e)}
                  </button>
                ))}
              {followUps.map((e) => (
                <span
                  key={e.id}
                  className="follow-up-mark"
                  style={{ left: percent(Date.parse(e.at) - from) }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      {followUps.map((e) => (
        <p key={e.id} className="follow-up-note">
          Follow-up: {String(e.data.question)}
        </p>
      ))}

      {selected && (
        <div className="execution">
          <h3>
            {agents.find((a) => a.id === selected.agent)?.name}, pass {selected.pass}, attempt{' '}
            {selected.attempt}
          </h3>
          <p>
            {selected.status === 'succeeded'
              ? `Succeeded in ${duration(selected.durationMs)}.`
              : selected.errorMessage}
          </p>
          <div className="payloads">
            <figure>
              <figcaption>Received</figcaption>
              <pre>{JSON.stringify(selected.input, null, 2)}</pre>
            </figure>
            <figure>
              <figcaption>Returned</figcaption>
              <pre>
                {selected.output
                  ? JSON.stringify(selected.output, null, 2)
                  : 'Nothing that could be used'}
              </pre>
            </figure>
          </div>
        </div>
      )}
    </section>
  );
}
