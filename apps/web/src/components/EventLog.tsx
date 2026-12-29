import type { AgentProfile, RunEvent } from '@ocr/shared';
import { sentence, time } from '../lib/format';

export function EventLog({ events, agents }: { events: RunEvent[]; agents: AgentProfile[] }) {
  const actorName = (actor: string) =>
    agents.find((a) => a.id === actor)?.name ?? sentence(actor.replaceAll('-', ' '));

  return (
    <section className="panel">
      <h2>Audit trail</h2>
      <table className="events">
        <thead>
          <tr>
            <th scope="col">Time</th>
            <th scope="col">Who</th>
            <th scope="col">What happened</th>
          </tr>
        </thead>
        <tbody>
          {events.map((e) => (
            <tr key={e.id} className={e.type === 'agent_attempt_failed' ? 'event-failed' : ''}>
              <td>{time(e.at)}</td>
              <td>{actorName(e.actor)}</td>
              <td>{e.message}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
