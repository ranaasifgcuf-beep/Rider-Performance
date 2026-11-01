import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, Banknote, Check, CheckCircle2, Download, Lock, PauseCircle, RefreshCw, RotateCcw, Search, Users, XCircle,
} from 'lucide-react';
import { useSession, useToast } from '../app';
import type { LineFilter, Run, RunAction, RunLine } from '../api';
import { useAsync } from '../lib/useAsync';
import { dateTimeLabel, monthLabel, PAY_MODE_LABEL, splitWarnings } from '../lib/format';
import { saveTextFile } from '../lib/download';
import { Badge, Confirm, Empty, ErrorBox, Loading, Money, RunStatusBadge, Stat } from '../components/ui';
import { PayslipSheet } from './PayslipSheet';

const STEPS = [
  { key: 'prepare', label: 'Prepare' },
  { key: 'check', label: 'Check' },
  { key: 'approve', label: 'Approve' },
  { key: 'pay', label: 'Pay' },
] as const;

function stepIndex(run: Run) {
  return { DRAFT: 0, CALCULATED: 1, APPROVED: 2, POSTED: 4, CANCELLED: -1 }[run.status];
}

type Pending = { action: RunAction; title: string; body: React.ReactNode; confirm: string; danger?: boolean; reason?: string } | null;

export function RunPage() {
  const { runId } = useParams();
  const id = Number(runId);
  const { api, can } = useSession();
  const toast = useToast();
  const { data: run, error, loading, reload, setData: setRun } = useAsync(() => api.run(id), [api, id]);

  const [filter, setFilter] = useState<LineFilter>('ALL');
  const [q, setQ] = useState('');
  const [lines, setLines] = useState<RunLine[] | null>(null);
  const [linesError, setLinesError] = useState<string | null>(null);
  const [openLine, setOpenLine] = useState<number | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const loadLines = useCallback(() => {
    setLinesError(null);
    api.runLines(id, q, filter).then(setLines).catch((e: Error) => setLinesError(e.message));
  }, [api, id, q, filter]);

  useEffect(() => {
    const t = setTimeout(loadLines, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [loadLines, q]);

  const refreshAll = useCallback(() => { reload(); loadLines(); }, [reload, loadLines]);

  async function act(action: RunAction, extra?: { reason?: string; employerRoutingCode?: string }, okText?: string) {
    setBusy(action);
    try {
      const next = await api.runAction(id, action, extra);
      setRun(next);
      loadLines();
      if (okText) toast(okText);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
      setPending(null);
    }
  }

  async function downloadSif() {
    setBusy('SIF');
    try {
      const f = await api.downloadSif(id);
      saveTextFile(f.fileName, f.content);
      toast(`Downloaded ${f.fileName}`);
      reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  }

  if (loading && !run) return <Loading />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!run) return null;

  const editable = run.status === 'DRAFT' || run.status === 'CALCULATED';
  const idx = stepIndex(run);

  return (
    <div className="page">
      <Link to="/payroll" className="back"><ArrowLeft size={16} /> Payroll</Link>

      <header className="page-head">
        <div>
          <p className="eyebrow">{run.orgName}</p>
          <h1>{monthLabel(run.month)} payroll</h1>
          <p className="muted small">{run.runNo}</p>
        </div>
        <RunStatusBadge status={run.status} />
      </header>

      {run.status !== 'CANCELLED' && (
        <ol className="stepper" aria-label="Payroll progress">
          {STEPS.map((s, i) => (
            <li key={s.key} className={i < idx ? 'done' : i === idx ? 'current' : ''} aria-current={i === idx ? 'step' : undefined}>
              <span className="step-dot">{i < idx ? <Check size={14} /> : i + 1}</span>
              <span className="step-label">{s.label}</span>
            </li>
          ))}
        </ol>
      )}

      <NextStep
        run={run}
        busy={busy}
        canProcess={can('PAYROLL_PROCESS')}
        canApprove={can('PAYROLL_APPROVE')}
        onRecalc={() => act('CALCULATE', undefined, 'Recalculated with the latest data')}
        onApprove={() => setPending({
          action: 'APPROVE',
          title: 'Approve this payroll?',
          confirm: 'Approve',
          body: (
            <>
              <p>{run.empCount} people, <strong><Money value={run.totalNet} /></strong> to pay.</p>
              {run.warningCount > 0 && (
                <p className="warn-text"><AlertTriangle size={16} /> {run.warningCount} people still have notes. You can approve anyway — people with WPS problems are simply left out of the WPS file.</p>
              )}
              <p className="muted">After approving, numbers are locked. You can reopen it if you need to change something.</p>
            </>
          ),
        })}
        onReopen={() => setPending({ action: 'REOPEN', title: 'Reopen for changes?', confirm: 'Reopen', body: <p>The approval is removed and you can edit payslips again.</p> })}
        onPost={() => setPending({
          action: 'POST',
          title: 'Mark as paid?',
          confirm: 'Yes, mark as paid',
          body: (
            <>
              <p>Do this after the bank has accepted the WPS file and cash salaries have been handed over.</p>
              <p>Charges and loan EMIs on these payslips will be recorded as recovered. <strong>This cannot be undone.</strong></p>
            </>
          ),
        })}
        onCancel={() => setPending({
          action: 'CANCEL', title: 'Cancel this payroll?', confirm: 'Cancel payroll', danger: true, reason: 'Why are you cancelling it?',
          body: <p>Nothing has been paid. You can start a new payroll for this month afterwards.</p>,
        })}
        onDownload={downloadSif}
        onSetRouting={(code) => act('SET_ROUTING', { employerRoutingCode: code }, 'Routing code saved')}
      />

      <section className="stats-grid">
        <Stat label="People" value={run.empCount} hint={<><Users size={14} /> in this payroll</>} />
        <Stat label="Total to pay" value={<Money value={run.totalNet} />} tone="good" hint={`after ${new Intl.NumberFormat('en-AE').format(run.totalDeductions)} deductions`} />
        <Stat label="Need a look" value={run.warningCount} tone={run.warningCount ? 'warn' : undefined} hint="see notes on each person" />
        <Stat label="Paid through" value={<span className="split-val">{run.sifCount} <small>WPS</small> · {run.cashCount} <small>cash</small></span>} hint={run.holdCount ? `${run.holdCount} on hold` : 'none on hold'} />
      </section>

      <section className="card flush">
        <div className="toolbar toolbar-in-card">
          <label className="search">
            <Search size={18} />
            <input type="search" placeholder="Search name or code" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search payslips" />
          </label>
          <div className="chips" role="group" aria-label="Filter">
            {([['ALL', 'Everyone'], ['WARNINGS', `Needs a look (${run.warningCount})`], ['HOLD', `On hold (${run.holdCount})`], ['CASH', `Cash (${run.cashCount})`]] as const).map(([k, label]) => (
              <button key={k} className={`chip ${filter === k ? 'chip-on' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>
            ))}
          </div>
        </div>

        {linesError && <ErrorBox message={linesError} onRetry={loadLines} />}
        {!lines && !linesError && <Loading />}
        {lines && lines.length === 0 && (
          <Empty icon={<CheckCircle2 size={26} />} title={filter === 'ALL' && !q ? 'Nobody in this payroll' : 'Nothing here'}>
            {filter === 'ALL' && !q
              ? 'Only riders who were ACTIVE this month and are linked to this company (legal profile) are included.'
              : 'Try another filter.'}
          </Empty>
        )}
        {lines && lines.length > 0 && (
          <div className="lines" role="table" aria-label="Payslips">
            <div className="line line-head" role="row">
              <span role="columnheader">Person</span>
              <span role="columnheader" className="num">Days</span>
              <span role="columnheader" className="num hide-sm">Earnings</span>
              <span role="columnheader" className="num hide-sm">Deductions</span>
              <span role="columnheader" className="num">Net pay</span>
              <span role="columnheader" className="hide-sm">Paid via</span>
            </div>
            {lines.map((l) => {
              const notes = splitWarnings(l.warnings).filter((w) => !w.startsWith('Salary on hold'));
              return (
                <button key={l.lineId} className={`line ${l.hold ? 'line-hold' : ''}`} role="row" onClick={() => setOpenLine(l.lineId)}>
                  <span role="cell" className="line-person">
                    <strong>{l.name}</strong>
                    <span className="muted small">{l.empCode}</span>
                    {(notes.length > 0 || l.hold) && (
                      <span className="line-notes">
                        {l.hold && <Badge tone="bad"><PauseCircle size={12} /> On hold</Badge>}
                        {notes.slice(0, 2).map((w) => <Badge key={w} tone="warn">{w}</Badge>)}
                        {notes.length > 2 && <Badge tone="warn">+{notes.length - 2} more</Badge>}
                      </span>
                    )}
                  </span>
                  <span role="cell" className="num">
                    {l.paidDays}<span className="muted">/{l.daysInPeriod}</span>
                  </span>
                  <span role="cell" className="num hide-sm">{new Intl.NumberFormat('en-AE', { minimumFractionDigits: 2 }).format(l.gross)}</span>
                  <span role="cell" className="num hide-sm">{l.deductions ? `− ${new Intl.NumberFormat('en-AE', { minimumFractionDigits: 2 }).format(l.deductions)}` : '—'}</span>
                  <span role="cell" className="num strong"><Money value={l.net} /></span>
                  <span role="cell" className="hide-sm">
                    {l.payMode ? PAY_MODE_LABEL[l.payMode] ?? l.payMode : <span className="muted">—</span>}
                    {l.inSif && <span className="muted small"> · WPS</span>}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {!editable && run.status !== 'CANCELLED' && (
        <p className="muted small center"><Lock size={14} /> Payslips are locked{run.status === 'APPROVED' ? ' — reopen to make changes' : ''}.</p>
      )}

      <PayslipSheet lineId={openLine} onClose={() => setOpenLine(null)} onChanged={refreshAll} />

      <Confirm
        open={pending !== null}
        title={pending?.title ?? ''}
        body={pending?.body}
        confirmLabel={pending?.confirm ?? ''}
        tone={pending?.danger ? 'danger' : 'primary'}
        reasonLabel={pending?.reason}
        onClose={() => setPending(null)}
        onConfirm={(reason) => act(pending!.action, reason ? { reason } : undefined, {
          APPROVE: 'Payroll approved', REOPEN: 'Payroll reopened', POST: 'Marked as paid', CANCEL: 'Payroll cancelled',
          CALCULATE: '', SET_ROUTING: '',
        }[pending!.action])}
      />
    </div>
  );
}

function NextStep(props: {
  run: Run; busy: string | null; canProcess: boolean; canApprove: boolean;
  onRecalc: () => void; onApprove: () => void; onReopen: () => void; onPost: () => void; onCancel: () => void;
  onDownload: () => void; onSetRouting: (code: string) => void;
}) {
  const { run, busy, canProcess, canApprove } = props;
  const [routing, setRouting] = useState(run.employerRoutingCode ?? '');
  useEffect(() => setRouting(run.employerRoutingCode ?? ''), [run.employerRoutingCode]);
  const b = (key: string) => busy === key;

  const routingField = run.status !== 'POSTED' && canProcess && (
    <form className="routing" onSubmit={(e) => { e.preventDefault(); props.onSetRouting(routing); }}>
      <label className="field field-inline">
        <span>Company bank routing code</span>
        <input value={routing} onChange={(e) => setRouting(e.target.value)} inputMode="numeric" placeholder="9 digits from your bank" />
      </label>
      {routing !== (run.employerRoutingCode ?? '') && <button className="btn btn-ghost btn-sm" disabled={b('SET_ROUTING')}>Save</button>}
    </form>
  );

  if (run.status === 'CANCELLED') {
    return (
      <section className="card next next-bad">
        <XCircle size={22} />
        <div><h2>Cancelled</h2><p>{run.cancelReason}</p></div>
      </section>
    );
  }

  if (run.status === 'DRAFT' || run.status === 'CALCULATED') {
    return (
      <section className="card next">
        <div className="next-text">
          <h2>Check everyone's pay</h2>
          <p>
            Tap a person to see their payslip, add a bonus or fine, set unpaid days, or hold their salary.
            {run.warningCount > 0 && <> <strong>{run.warningCount}</strong> people have notes worth a look.</>}
          </p>
          <p className="muted small">Last calculated {dateTimeLabel(run.calculatedAt)}{run.calculatedBy ? ` by ${run.calculatedBy}` : ''}.</p>
          {routingField}
        </div>
        <div className="next-actions">
          {canApprove && (
            <button className="btn btn-primary btn-lg" onClick={props.onApprove} disabled={!!busy || run.status === 'DRAFT'}>
              <CheckCircle2 size={18} /> Approve payroll
            </button>
          )}
          {canProcess && (
            <button className="btn btn-ghost" onClick={props.onRecalc} disabled={!!busy}>
              <RefreshCw size={16} className={b('CALCULATE') ? 'spin' : ''} /> Refresh numbers
            </button>
          )}
          {canProcess && <button className="btn btn-text danger" onClick={props.onCancel} disabled={!!busy}>Cancel payroll</button>}
          {!canApprove && <p className="muted small">Someone with approval rights needs to approve this.</p>}
        </div>
      </section>
    );
  }

  if (run.status === 'APPROVED') {
    return (
      <section className="card next next-brand">
        <div className="next-text">
          <h2>Pay your people</h2>
          <ol className="howto">
            <li>Download the WPS file and upload it on your bank's WPS portal ({run.sifCount} people).</li>
            {run.cashCount > 0 && <li>Hand over cash salaries ({run.cashCount} people).</li>}
            <li>When done, press <strong>Mark as paid</strong>.</li>
          </ol>
          <p className="muted small">Approved {dateTimeLabel(run.approvedAt)} by {run.approvedBy}.</p>
          {routingField}
        </div>
        <div className="next-actions">
          {canApprove && (
            <button className="btn btn-primary btn-lg" onClick={props.onDownload} disabled={!!busy || run.sifCount === 0}>
              <Download size={18} /> Download WPS file
            </button>
          )}
          {canApprove && (
            <button className="btn btn-success" onClick={props.onPost} disabled={!!busy}>
              <Banknote size={18} /> Mark as paid
            </button>
          )}
          {canApprove && (
            <button className="btn btn-text" onClick={props.onReopen} disabled={!!busy}><RotateCcw size={16} /> Reopen for changes</button>
          )}
          {run.sifFileName && <p className="muted small">Last file: <span className="mono">{run.sifFileName}</span></p>}
        </div>
      </section>
    );
  }

  return (
    <section className="card next next-good">
      <div className="next-text">
        <h2><CheckCircle2 size={22} /> Paid</h2>
        <p>Marked as paid {dateTimeLabel(run.postedAt)} by {run.postedBy}. Charges and loan EMIs were recorded as recovered.</p>
      </div>
      <div className="next-actions">
        {canApprove && run.sifCount > 0 && (
          <button className="btn btn-ghost" onClick={props.onDownload} disabled={!!busy}><Download size={16} /> Download WPS file again</button>
        )}
      </div>
    </section>
  );
}
