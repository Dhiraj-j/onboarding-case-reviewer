import type { AgreementMetrics } from '@ocr/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../App';
import { api } from '../lib/api';

export function HomePage() {
  const { info, cases } = useApp();
  const [metrics, setMetrics] = useState<AgreementMetrics | null>(null);

  useEffect(() => {
    api
      .agreement()
      .then(setMetrics)
      .catch(() => setMetrics(null));
  }, []);

  if (cases?.length === 0) {
    return (
      <section className="panel">
        <h1>No cases yet</h1>
        <p>
          Run <code>npm run seed</code> to load the sample cases, or{' '}
          <Link to="/cases/new">create one</Link>.
        </p>
      </section>
    );
  }

  return (
    <>
      <h1>Choose a case to review</h1>
      <p className="lead">
        Four agents assess each case and a supervisor passes work between them. They only recommend:
        a reviewer or a fixed policy makes the decision.
      </p>
      <dl className="agent-list">
        {info?.agents.map((agent) => (
          <div key={agent.id}>
            <dt>{agent.name}</dt>
            <dd>{agent.goal}</dd>
          </div>
        ))}
      </dl>
      {metrics && metrics.humanDecisions + metrics.policyDecisions > 0 && (
        <section className="panel">
          <h2>How far reviewers agree with the agents</h2>
          <p>
            Reviewers followed the recommendation in {metrics.agreed} of {metrics.humanDecisions}{' '}
            decisions. Policy applied {metrics.policyDecisions} automatically.
          </p>
        </section>
      )}
    </>
  );
}
