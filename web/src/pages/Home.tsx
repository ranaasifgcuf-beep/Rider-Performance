import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle, ArrowRight, BadgeCheck, CalendarClock, CreditCard, FileWarning, HandCoins, PlayCircle, UserPlus, Users,
} from 'lucide-react';
import { useSession } from '../app';
import { useAsync } from '../lib/useAsync';
import { greeting, monthLabel, moneyShort } from '../lib/format';
import { ErrorBox, Loading, Money, RunStatusBadge, Stat } from '../components/ui';

export function HomePage() {
  const { api, user, can } = useSession();
  const nav = useNavigate();
  const { data, error, loading, reload } = useAsync(() => api.dashboard(), [api]);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return null;

  const p = data.people;
  const thisMonthRuns = data.payrolls.filter((r) => r.month === data.month);
  const attention = [
    p.noPayMethod > 0 && { icon: CreditCard, text: `${p.noPayMethod} active rider${p.noPayMethod > 1 ? 's have' : ' has'} no payment method`, to: '/people?status=ACTIVE' },
    p.wpsNotReady > 0 && { icon: FileWarning, text: `${p.wpsNotReady} active rider${p.wpsNotReady > 1 ? 's are' : ' is'} not WPS-ready yet`, to: '/people?status=ACTIVE' },
    p.noSalary > 0 && { icon: HandCoins, text: `${p.noSalary} active rider${p.noSalary > 1 ? 's have' : ' has'} no salary set up`, to: '/people?status=ACTIVE' },
    p.idsExpiring30d > 0 && { icon: CalendarClock, text: `${p.idsExpiring30d} ID document${p.idsExpiring30d > 1 ? 's expire' : ' expires'} in the next 30 days`, to: '/people' },
  ].filter(Boolean) as { icon: typeof Users; text: string; to: string }[];

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">{monthLabel(data.month)}</p>
          <h1>{greeting()}, {user?.fullName.split(' ')[0]}</h1>
        </div>
      </header>

      {can('PAYROLL_VIEW') && (
        <section className="card hero">
          <div className="hero-head">
            <div>
              <h2>{monthLabel(data.month, 'long')} payroll</h2>
              <p className="muted">
                {thisMonthRuns.length === 0
                  ? 'Not started yet. It takes about a minute to prepare.'
                  : 'Pick up where you left off.'}
              </p>
            </div>
            {can('PAYROLL_PROCESS') && (
              <button className="btn btn-primary" onClick={() => nav('/payroll?new=1')}>
                <PlayCircle size={18} /> Run payroll
              </button>
            )}
          </div>

          {(thisMonthRuns.length > 0 || data.alerts.length > 0) && (
            <ul className="run-list">
              {thisMonthRuns.map((r) => (
                <li key={r.runId}>
                  <Link to={`/payroll/${r.runId}`} className="run-row">
                    <div className="run-row-main">
                      <strong>{r.orgName}</strong>
                      <span className="muted">{r.empCount} people{r.warningCount ? ` · ${r.warningCount} to check` : ''}</span>
                    </div>
                    <Money value={r.totalNet} />
                    <RunStatusBadge status={r.status} />
                    <ArrowRight size={18} className="muted" />
                  </Link>
                </li>
              ))}
              {data.alerts.filter((a) => a.kind === 'PAYROLL_NOT_STARTED').map((a) => (
                <li key={a.orgId}>
                  <Link to={`/payroll?new=1&org=${a.orgId}`} className="run-row run-row-todo">
                    <div className="run-row-main">
                      <strong>{a.message.split(' - ')[0]}</strong>
                      <span className="muted">Not started</span>
                    </div>
                    <span className="link-like">Start <ArrowRight size={16} /></span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="stats-grid">
        <Link to="/people?status=ACTIVE" className="stat-link"><Stat label="Active riders" value={p.active} tone="good" hint={<><Users size={14} /> working now</>} /></Link>
        <Link to="/people?status=ONBOARDING" className="stat-link"><Stat label="Onboarding" value={p.onboarding} tone="info" hint={<><UserPlus size={14} /> joining soon</>} /></Link>
        <Stat label="On hold / leaving" value={p.onHold + p.offboarding} tone="warn" hint="needs follow-up" />
        <Stat label="Loans outstanding" value={<><span className="cur">AED</span> {moneyShort(p.openLoanBalance)}</>} hint="recovered through payroll" />
      </section>

      <section className="card">
        <h2 className="card-title">Needs your attention</h2>
        {attention.length === 0 ? (
          <p className="all-good"><BadgeCheck size={20} /> Everything looks good.</p>
        ) : (
          <ul className="attention">
            {attention.map((a) => (
              <li key={a.text}>
                <Link to={a.to}>
                  <span className="attention-icon"><a.icon size={18} /></span>
                  <span>{a.text}</span>
                  <ArrowRight size={16} className="muted" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {can('PAYROLL_VIEW') && data.payrolls.some((r) => r.month !== data.month) && (
        <section className="card">
          <h2 className="card-title">Recent payrolls</h2>
          <ul className="run-list">
            {data.payrolls.filter((r) => r.month !== data.month).map((r) => (
              <li key={r.runId}>
                <Link to={`/payroll/${r.runId}`} className="run-row">
                  <div className="run-row-main">
                    <strong>{monthLabel(r.month, 'short')} · {r.orgName}</strong>
                    <span className="muted">{r.empCount} people</span>
                  </div>
                  <Money value={r.totalNet} />
                  <RunStatusBadge status={r.status} />
                  <ArrowRight size={18} className="muted" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!can('PAYROLL_VIEW') && (
        <p className="muted small"><AlertCircle size={14} /> Payroll is hidden because your role does not include payroll access.</p>
      )}
    </div>
  );
}
