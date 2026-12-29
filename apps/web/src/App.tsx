import type { AppInfo, CaseSummary } from '@ocr/shared';
import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useOutletContext } from 'react-router-dom';
import { api, errorMessage } from './lib/api';
import { caseStatusLabel } from './lib/format';

interface AppContext {
  info: AppInfo | null;
  cases: CaseSummary[] | null;
  reloadCases: () => void;
}

export const useApp = () => useOutletContext<AppContext>();

export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [cases, setCases] = useState<CaseSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reloadCases = useCallback(() => {
    api
      .listCases()
      .then((list) => {
        setCases(list);
        setError(null);
      })
      .catch((e: unknown) => setError(errorMessage(e)));
  }, []);

  useEffect(() => {
    reloadCases();
    api
      .info()
      .then(setInfo)
      .catch((e: unknown) => setError(errorMessage(e)));
  }, [reloadCases]);

  return (
    <div className="shell">
      <aside className="sidebar">
        <Link to="/" className="brand">
          Onboarding case reviewer
        </Link>
        <Link to="/cases/new" className="button button-on-dark">
          New case
        </Link>
        <nav aria-label="Cases">
          {cases?.map((c) => (
            <NavLink key={c.id} to={`/cases/${c.id}`} className="case-link">
              <span className="case-name">{c.customerName}</span>
              <span className="case-reference">{c.reference}</span>
              <span className={`status status-${c.status}`}>{caseStatusLabel[c.status]}</span>
            </NavLink>
          ))}
        </nav>
        <p className="sidebar-note">Synthetic data only.{info && ` Model: ${info.provider}.`}</p>
      </aside>
      <main>
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
        <Outlet context={{ info, cases, reloadCases } satisfies AppContext} />
      </main>
    </div>
  );
}
