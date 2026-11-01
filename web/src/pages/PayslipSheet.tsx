import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Minus, PauseCircle, PlayCircle, Plus, Printer, Trash2 } from 'lucide-react';
import { useSession, useToast } from '../app';
import type { PayComponent, Payslip } from '../api';
import { money, monthLabel, PAY_MODE_LABEL, splitWarnings } from '../lib/format';
import { Badge, ErrorBox, Loading, Money, Sheet } from '../components/ui';

export function PayslipSheet({ lineId, onClose, onChanged }: { lineId: number | null; onClose: () => void; onChanged: () => void }) {
  const { api, can } = useSession();
  const toast = useToast();
  const [slip, setSlip] = useState<Payslip | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [components, setComponents] = useState<PayComponent[]>([]);

  useEffect(() => {
    if (lineId == null) return;
    setSlip(null);
    setError(null);
    api.payslip(lineId).then(setSlip).catch((e: Error) => setError(e.message));
  }, [api, lineId]);

  useEffect(() => { api.components().then(setComponents).catch(() => {}); }, [api]);

  const editable = !!slip && can('PAYROLL_PROCESS') && (slip.line.runStatus === 'DRAFT' || slip.line.runStatus === 'CALCULATED');

  async function change(fn: () => Promise<Payslip>, ok: string) {
    setBusy(true);
    try {
      setSlip(await fn());
      onChanged();
      toast(ok);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={lineId != null}
      onClose={onClose}
      title={slip ? slip.line.name : 'Payslip'}
      footer={slip && (
        <>
          <Link className="btn btn-ghost" to={`/payslip/${slip.line.lineId}`}>
            <Printer size={16} /> Print payslip
          </Link>
          <button className="btn btn-primary" onClick={onClose}>Done</button>
        </>
      )}
    >
      {error && <ErrorBox message={error} />}
      {!slip && !error && <Loading />}
      {slip && (
        <div className="stack">
          <PayslipBody slip={slip} editable={editable} busy={busy}
            onDeleteItem={(itemId) => change(() => api.deleteItem(itemId), 'Adjustment removed')} />

          {editable && (
            <>
              <DaysEditor
                eligible={slip.line.eligibleDays}
                value={slip.line.unpaidDays}
                busy={busy}
                onSave={(d) => change(() => api.updateLine(slip.line.lineId, { unpaidDays: d }), 'Unpaid days updated')}
              />
              <AddAdjustment
                components={components.filter((c) => c.manual)}
                busy={busy}
                onAdd={(code, amount, note) => change(() => api.addItem(slip.line.lineId, code, amount, note), 'Adjustment added')}
              />
              <HoldControl
                hold={slip.line.hold}
                reason={slip.line.holdReason}
                busy={busy}
                onChange={(hold, reason) => change(() => api.updateLine(slip.line.lineId, { hold, holdReason: reason }), hold ? 'Salary put on hold' : 'Hold released')}
              />
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}

export function PayslipBody({ slip, editable = false, busy = false, onDeleteItem }: {
  slip: Payslip; editable?: boolean; busy?: boolean; onDeleteItem?: (itemId: number) => void;
}) {
  const l = slip.line;
  const earnings = slip.items.filter((i) => i.type === 'EARNING');
  const deductions = slip.items.filter((i) => i.type === 'DEDUCTION');
  const notes = splitWarnings(l.warnings);

  return (
    <div className="payslip">
      <div className="payslip-net">
        <span className="muted">Take-home pay · {monthLabel(l.month, 'short')}</span>
        <strong><Money value={l.net} /></strong>
        <span className="muted small">
          {l.paidDays} of {l.daysInPeriod} days paid
          {l.unpaidDays > 0 && ` · ${l.unpaidDays} unpaid`}
          {l.eligibleDays < l.daysInPeriod && ` · active ${l.eligibleDays} days`}
        </span>
        <span className="muted small">
          {l.payMode ? `${PAY_MODE_LABEL[l.payMode] ?? l.payMode}${l.account ? ` ${l.account}` : ''}` : 'No payment method'}
          {l.inSif ? ' · in WPS file' : ''}
        </span>
      </div>

      {notes.length > 0 && (
        <ul className="notes">
          {notes.map((n) => <li key={n}><Badge tone={n.startsWith('Salary on hold') ? 'bad' : 'warn'}>{n}</Badge></li>)}
        </ul>
      )}

      <h3 className="section-label">Earnings</h3>
      <ItemTable items={earnings} editable={editable} busy={busy} onDelete={onDeleteItem} empty="No earnings" />
      <div className="sum-row"><span>Total earnings</span><Money value={l.gross} /></div>

      <h3 className="section-label">Deductions</h3>
      <ItemTable items={deductions} editable={editable} busy={busy} onDelete={onDeleteItem} empty="No deductions" minus />
      <div className="sum-row"><span>Total deductions</span><span>− <Money value={l.deductions} /></span></div>
    </div>
  );
}

function ItemTable({ items, editable, busy, onDelete, empty, minus }: {
  items: Payslip['items']; editable: boolean; busy: boolean; onDelete?: (id: number) => void; empty: string; minus?: boolean;
}) {
  if (!items.length) return <p className="muted small">{empty}</p>;
  return (
    <ul className="items">
      {items.map((i) => (
        <li key={i.itemId} className={i.amount === 0 && i.deferred > 0 ? 'deferred' : ''}>
          <span className="item-desc">
            {i.description}
            {i.manual && <Badge tone="info">added by hand</Badge>}
            {i.deferred > 0 && <span className="muted small"> · {money(i.deferred)} moved to next month</span>}
          </span>
          <span className="num">{minus && i.amount ? '− ' : ''}{money(i.amount)}</span>
          {editable && i.manual && onDelete && (
            <button className="icon-btn" aria-label={`Remove ${i.description}`} disabled={busy} onClick={() => onDelete(i.itemId)}>
              <Trash2 size={16} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function DaysEditor({ eligible, value, busy, onSave }: { eligible: number; value: number; busy: boolean; onSave: (d: number) => void }) {
  const [d, setD] = useState(value);
  useEffect(() => setD(value), [value]);
  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Unpaid days</h3>
        <span className="muted small">absence, unpaid leave</span>
      </div>
      <div className="row gap-sm">
        <div className="stepper-input">
          <button className="icon-btn" aria-label="Fewer unpaid days" onClick={() => setD(Math.max(0, d - 1))} disabled={busy || d <= 0}><Minus size={18} /></button>
          <input
            inputMode="numeric"
            aria-label="Unpaid days"
            value={d}
            onChange={(e) => setD(Math.min(eligible, Math.max(0, Number(e.target.value.replace(/\D/g, '')) || 0)))}
          />
          <button className="icon-btn" aria-label="More unpaid days" onClick={() => setD(Math.min(eligible, d + 1))} disabled={busy || d >= eligible}><Plus size={18} /></button>
        </div>
        {d !== value && (
          <button className="btn btn-primary btn-sm" onClick={() => onSave(d)} disabled={busy}>
            {busy && <Loader2 className="spin" size={14} />} Save
          </button>
        )}
      </div>
    </div>
  );
}

function AddAdjustment({ components, busy, onAdd }: {
  components: PayComponent[]; busy: boolean; onAdd: (code: string, amount: number, note: string) => void;
}) {
  const [code, setCode] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const comp = components.find((c) => c.code === code);
  const quick = components.filter((c) => ['INCENTIVE', 'BONUS', 'OVERTIME', 'FINE'].includes(c.code));

  return (
    <div className="panel">
      <div className="panel-head">
        <h3>Add bonus, incentive or fine</h3>
      </div>
      <div className="chips">
        {quick.map((c) => (
          <button key={c.code} className={`chip ${code === c.code ? 'chip-on' : ''}`} onClick={() => setCode(c.code)}>
            {c.type === 'EARNING' ? '+' : '−'} {c.name}
          </button>
        ))}
        <select className="chip-select" value={quick.some((c) => c.code === code) ? '' : code} onChange={(e) => setCode(e.target.value)} aria-label="Other adjustment type">
          <option value="">Other…</option>
          {components.filter((c) => !quick.includes(c)).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select>
      </div>
      {comp && (
        <form
          className="adj-form"
          onSubmit={(e) => {
            e.preventDefault();
            const n = Number(amount);
            if (n > 0) { onAdd(code, n, note); setAmount(''); setNote(''); setCode(''); }
          }}
        >
          <div className="input-affix">
            <span>AED</span>
            <input inputMode="decimal" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} autoFocus aria-label="Amount" />
          </div>
          <input placeholder="Note (optional), e.g. 'Top rider of the week'" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
          <button className="btn btn-primary btn-sm" disabled={busy || !(Number(amount) > 0)}>
            {busy && <Loader2 className="spin" size={14} />} Add {comp.type === 'EARNING' ? 'to pay' : 'deduction'}
          </button>
        </form>
      )}
    </div>
  );
}

function HoldControl({ hold, reason, busy, onChange }: {
  hold: boolean; reason: string | null; busy: boolean; onChange: (hold: boolean, reason?: string) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState('');
  if (hold) {
    return (
      <div className="panel panel-bad">
        <div className="panel-head"><h3><PauseCircle size={18} /> Salary on hold</h3></div>
        <p>{reason}</p>
        <button className="btn btn-ghost btn-sm" onClick={() => onChange(false)} disabled={busy}><PlayCircle size={16} /> Release hold</button>
      </div>
    );
  }
  return (
    <div className="panel">
      {!asking ? (
        <button className="btn btn-text" onClick={() => setAsking(true)} disabled={busy}><PauseCircle size={16} /> Hold this salary</button>
      ) : (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onChange(true, text.trim()); setAsking(false); setText(''); } }}>
          <label className="field">
            <span>Why hold it? (e.g. absconded, bike not returned)</span>
            <input value={text} onChange={(e) => setText(e.target.value)} autoFocus />
          </label>
          <div className="row gap-sm">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAsking(false)}>Cancel</button>
            <button className="btn btn-danger btn-sm" disabled={!text.trim() || busy}>Hold salary</button>
          </div>
          <p className="muted small">They won't be in the WPS file, and their charges and EMIs stay open for next month.</p>
        </form>
      )}
    </div>
  );
}
