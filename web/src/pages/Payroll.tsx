import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Loader2, PlayCircle, Wallet } from 'lucide-react';
import { useSession, useToast } from '../app';
import type { Org, RunSummary } from '../api';
import { useAsync } from '../lib/useAsync';
import { monthLabel, thisMonth } from '../lib/format';
import { Empty, ErrorBox, Loading, Money, RunStatusBadge, Sheet } from '../components/ui';

export function PayrollPage() {
  const { api, can } = useSession();
  const [params, setParams] = useSearchParams();
  const { data, error, loading, reload } = useAsync(() => api.runs(), [api]);
  const open = params.get('new') === '1';

  const close = () => {
    const next = new URLSearchParams(params);
    next.delete('new');
    next.delete('org');
    setParams(next, { replace: true });
  };

  const byMonth = new Map<string, RunSummary[]>();
  for (const r of data ?? []) byMonth.set(r.month, [...(byMonth.get(r.month) ?? []), r]);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Payroll</h1>
          <p className="muted">Prepare, check and pay salaries, then download the WPS file for the bank.</p>
        </div>
        {can('PAYROLL_PROCESS') && (
          <button className="btn btn-primary" onClick={() => setParams({ new: '1' })}>
            <PlayCircle size={18} /> Run payroll
          </button>
        )}
      </header>

      {loading && !data && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && data.length === 0 && (
        <Empty icon={<Wallet size={28} />} title="No payrolls yet">
          Press <strong>Run payroll</strong> to prepare your first one. Nothing is paid until you approve it.
        </Empty>
      )}

      {[...byMonth.entries()].map(([month, runs]) => (
        <section key={month} className="card">
          <h2 className="card-title">{monthLabel(month)}</h2>
          <ul className="run-list">
            {runs.map((r) => (
              <li key={r.runId}>
                <Link to={`/payroll/${r.runId}`} className="run-row">
                  <div className="run-row-main">
                    <strong>{r.orgName}</strong>
                    <span className="muted">
                      {r.runNo} · {r.empCount} people{r.warningCount ? ` · ${r.warningCount} to check` : ''}
                    </span>
                  </div>
                  <Money value={r.totalNet} />
                  <RunStatusBadge status={r.status} />
                  <ArrowRight size={18} className="muted" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <NewRunSheet open={open} onClose={close} presetOrg={Number(params.get('org')) || undefined} />
    </div>
  );
}

function NewRunSheet({ open, onClose, presetOrg }: { open: boolean; onClose: () => void; presetOrg?: number }) {
  const { api } = useSession();
  const toast = useToast();
  const nav = useNavigate();
  const [orgs, setOrgs] = useState<Org[] | null>(null);
  const [orgId, setOrgId] = useState<number | ''>('');
  const [month, setMonth] = useState(thisMonth());
  const [routing, setRouting] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    api.orgs().then((o) => {
      setOrgs(o);
      setOrgId(presetOrg ?? (o.length === 1 ? o[0].orgId : ''));
    }).catch((e: Error) => setError(e.message));
  }, [open, api, presetOrg]);

  async function start() {
    if (!orgId) { setError('Pick a company.'); return; }
    setBusy(true);
    setError(null);
    try {
      const run = await api.createRun(orgId, month, routing || undefined);
      toast(`Payroll prepared for ${run.empCount} people`);
      onClose();
      nav(`/payroll/${run.runId}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Run payroll"
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn btn-primary" onClick={start} disabled={busy || !orgs}>
            {busy ? <Loader2 className="spin" size={16} /> : <PlayCircle size={16} />} Prepare payroll
          </button>
        </>
      }
    >
      <div className="stack">
        <p className="muted">
          We'll gather everyone who was active this month, their salary, unpaid charges and loan EMIs.
          You'll be able to check and change everything before anything is approved.
        </p>
        {!orgs && !error && <Loading />}
        {orgs && (
          <>
            <label className="field">
              <span>Company</span>
              <select value={orgId} onChange={(e) => setOrgId(Number(e.target.value) || '')}>
                <option value="">Choose…</option>
                {orgs.map((o) => <option key={o.orgId} value={o.orgId}>{o.orgName}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Month</span>
              <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
            </label>
            <label className="field">
              <span>Company bank routing code <em className="muted">(optional)</em></span>
              <input inputMode="numeric" value={routing} onChange={(e) => setRouting(e.target.value)} placeholder="Reused from last month if empty" />
              <small>Needed for the WPS file. You can add it later.</small>
            </label>
          </>
        )}
        {error && <ErrorBox message={error} />}
      </div>
    </Sheet>
  );
}
