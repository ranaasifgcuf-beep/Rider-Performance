import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronRight, MapPin, Search, Users } from 'lucide-react';
import { useSession } from '../app';
import type { EmployeeRow } from '../api';
import { Avatar, Empty, ErrorBox, Loading, PersonStatusBadge } from '../components/ui';

const FILTERS = [
  { code: '', label: 'Everyone' },
  { code: 'ACTIVE', label: 'Active' },
  { code: 'ONBOARDING', label: 'Onboarding' },
  { code: 'ON_HOLD', label: 'On hold' },
  { code: 'OFFBOARD', label: 'Offboard' },
];
const PAGE = 40;

export function PeoplePage() {
  const { api } = useSession();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const [q, setQ] = useState(params.get('q') ?? '');
  const [debounced, setDebounced] = useState(q);
  const [items, setItems] = useState<EmployeeRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    api.employees(debounced, status, 0, PAGE)
      .then((p) => { if (live) { setItems(p.items); setTotal(p.total); } })
      .catch((e: Error) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [api, debounced, status]);

  async function more() {
    setLoading(true);
    try {
      const p = await api.employees(debounced, status, items.length, PAGE);
      setItems((x) => [...x, ...p.items]);
      setTotal(p.total);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>People</h1>
          <p className="muted">{loading && !items.length ? 'Loading…' : `${total} ${total === 1 ? 'person' : 'people'}`}</p>
        </div>
      </header>

      <div className="toolbar">
        <label className="search">
          <Search size={18} />
          <input
            type="search"
            placeholder="Search name, rider code or mobile"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search people"
          />
        </label>
        <div className="chips" role="group" aria-label="Filter by status">
          {FILTERS.map((f) => (
            <button
              key={f.code}
              className={`chip ${status === f.code ? 'chip-on' : ''}`}
              aria-pressed={status === f.code}
              onClick={() => {
                const next = new URLSearchParams(params);
                if (f.code) next.set('status', f.code); else next.delete('status');
                setParams(next, { replace: true });
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {error && <ErrorBox message={error} />}

      {!loading && !error && items.length === 0 ? (
        <Empty icon={<Users size={28} />} title="Nobody found">
          Try a different spelling, or clear the filter.
        </Empty>
      ) : (
        <ul className="people-list">
          {items.map((e) => (
            <li key={e.empId}>
              <Link to={`/people/${e.empId}`} className="person-row">
                <Avatar initials={e.initials} />
                <div className="person-main">
                  <strong>{e.name}</strong>
                  <span className="muted">
                    {e.empCode}{e.job ? ` · ${e.job}` : ''}
                  </span>
                </div>
                <div className="person-meta hide-sm">
                  <span><MapPin size={14} /> {[e.project, e.city].filter(Boolean).join(', ') || '—'}</span>
                  <span className="muted">{e.payMode ?? 'No payment method'}</span>
                </div>
                <PersonStatusBadge code={e.statusCode} name={e.statusName} />
                <ChevronRight size={18} className="muted" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {loading && items.length > 0 && <Loading />}
      {!loading && items.length < total && (
        <div className="center">
          <button className="btn btn-ghost" onClick={more}>Show more</button>
        </div>
      )}
      {loading && !items.length && <Loading />}
    </div>
  );
}
