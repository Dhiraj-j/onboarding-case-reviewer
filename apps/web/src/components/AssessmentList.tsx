import type { AgentExecution, AgentProfile, Finding, RunDetail } from '@ocr/shared';
import { sentence } from '../lib/format';

interface Props {
  run: RunDetail;
  agents: AgentProfile[];
}

function verdict(execution: AgentExecution): string {
  const { output } = execution;
  if (!output) return 'Unavailable';
  if ('verdict' in output) return sentence(output.verdict);
  if ('level' in output) return `${sentence(output.level)} risk, score ${output.score}`;
  if ('status' in output) return sentence(output.status);
  return '';
}

export function AssessmentList({ run, agents }: Props) {
  const specialists = agents.filter((a) => a.id !== 'recommendation');
  if (run.executions.length === 0) return null;

  return (
    <section className="panel">
      <h2>What the specialists found</h2>
      {specialists.map((agent) => {
        const latest = run.executions.findLast((e) => e.agent === agent.id);
        const output = latest?.output;
        const findings: Finding[] = output && 'findings' in output ? output.findings : [];
        return (
          <article key={agent.id} className="assessment">
            <header>
              <h3>{agent.name}</h3>
              {latest && <span className="verdict">{verdict(latest)}</span>}
            </header>
            <p>
              {output && 'summary' in output
                ? output.summary
                : (latest?.errorMessage ?? 'Not assessed yet.')}
            </p>
            {findings.length > 0 && (
              <ul className="findings">
                {findings.map((f) => (
                  <li key={`${f.code}-${f.message}`} className={`finding finding-${f.severity}`}>
                    <span className="severity">{sentence(f.severity)}</span>
                    <span>
                      {f.message}
                      <span className="evidence">Evidence: {f.evidence.join(', ')}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </article>
        );
      })}
    </section>
  );
}
