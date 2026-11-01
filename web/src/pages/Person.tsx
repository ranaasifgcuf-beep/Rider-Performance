import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Building2, CreditCard, Loader2, Mail, Pencil, Phone, ShieldCheck } from 'lucide-react';
import { useSession, useToast } from '../app';
import type { EmployeeDetail, PayComponent } from '../api';
import { useAsync } from '../lib/useAsync';
import { dateLabel, money, monthLabel, PAY_MODE_LABEL, thisMonth, titleCase } from '../lib/format';
import { Avatar, Badge, Empty, ErrorBox, Loading, Money, PersonStatusBadge, RunStatusBadge } from '../components/ui';

export function PersonPage() {
  const { empId } = useParams();
  const { api, can } = useSession();
  const { data, error, loading, reload, setData } = useAsync(() => api.employee(Number(empId)), [api, empId]);
  const [editing, setEditing] = useState(false);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return null;

  const e = data.employee;
  const earnings = data.salary.filter((s) => s.type === 'EARNING').reduce((s, x) => s + x.amount, 0);
  const deductions = data.salary.filter((s) => s.type === 'DEDUCTION').reduce((s, x) => s + x.amount, 0);
  const wpsTone = e.wps.status === 'ACTIVE' ? 'good' : e.wps.status === 'NOT_REQUIRED' ? 'neutral' : 'warn';

  return (
    <div className="page">
      <Link to="/people" className="back"><ArrowLeft size={16} /> People</Link>

      <section className="card profile">
        <Avatar initials={e.initials} size={64} />
        <div className="profile-main">
          <h1>{e.name}</h1>
          <p className="muted">{e.empCode} · {e.job ?? 'No job'} · {[e.project, e.city].filter(Boolean).join(', ')}</p>
          <div className="row gap-sm wrap">
            <PersonStatusBadge code={e.statusCode} name={e.statusName} />
            {e.workerType === 'SUBCONTRACT' && <Badge tone="info">Subcontract · {e.supplier}</Badge>}
          </div>
        </div>
        <div className="profile-contact">
          {e.mobile && <a href={`tel:${e.mobile.replace(/\s/g, '')}`}><Phone size={16} /> {e.mobile}</a>}
          {e.email && <a href={`mailto:${e.email}`}><Mail size={16} /> {e.email}</a>}
          <span className="muted">Joined {dateLabel(e.joinDate)}</span>
        </div>
      </section>

      <div className="grid-2">
        <section className="card">
          <h2 className="card-title"><CreditCard size={18} /> How they get paid</h2>
          {e.payMethod ? (
            <dl className="facts">
              <dt>Method</dt><dd>{PAY_MODE_LABEL[e.payMethod.mode] ?? e.payMethod.mode}</dd>
              {e.payMethod.bank && (<><dt>Bank</dt><dd>{e.payMethod.bank}</dd></>)}
              {e.payMethod.iban && (<><dt>IBAN</dt><dd className="mono">{e.payMethod.iban}</dd></>)}
              {e.payMethod.c3Card && (<><dt>C3 card</dt><dd className="mono">{e.payMethod.c3Card}</dd></>)}
            </dl>
          ) : (
            <p className="warn-text">No payment method yet. Add one in the APEX app before payroll.</p>
          )}
        </section>

        <section className="card">
          <h2 className="card-title"><ShieldCheck size={18} /> WPS</h2>
          <dl className="facts">
            <dt>Status</dt><dd><Badge tone={wpsTone}>{titleCase(e.wps.status) || 'Not set'}</Badge></dd>
            <dt>Paid through</dt><dd>{titleCase(e.wps.mode) || '—'}</dd>
            <dt><Building2 size={14} /> Company</dt><dd>{e.wps.company ?? '—'}</dd>
            <dt>Contract salary</dt><dd>{e.wps.contractSalary ? <Money value={e.wps.contractSalary} /> : '—'}</dd>
          </dl>
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">Monthly salary</h2>
          {can('PAYROLL_SALARY_EDIT') && !editing && (
            <button className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}><Pencil size={16} /> Change</button>
          )}
        </div>
        {editing ? (
          <SalaryEditor data={data} onCancel={() => setEditing(false)} onSaved={(d) => { setData(d); setEditing(false); }} />
        ) : data.salary.length === 0 ? (
          <p className="muted">
            No salary structure yet.
            {e.wps.contractSalary ? <> Payroll will use the WPS contract salary of <strong>AED {money(e.wps.contractSalary)}</strong> as basic.</> : ' Payroll will flag this rider.'}
          </p>
        ) : (
          <table className="table compact">
            <tbody>
              {data.salary.map((s) => (
                <tr key={s.code}>
                  <td>{s.name}<div className="muted small">since {dateLabel(s.effectiveFrom)}</div></td>
                  <td className="num">{s.type === 'DEDUCTION' ? '− ' : ''}{money(s.amount)}</td>
                </tr>
              ))}
              <tr className="total">
                <td>Total per month</td>
                <td className="num"><Money value={earnings - deductions} /></td>
              </tr>
            </tbody>
          </table>
        )}
      </section>

      <div className="grid-2">
        {can('PAYROLL_VIEW') && (
          <section className="card">
            <h2 className="card-title">Payslips</h2>
            {data.payslips.length === 0 ? (
              <Empty icon={<CreditCard size={24} />} title="No payslips yet" />
            ) : (
              <ul className="slip-list">
                {data.payslips.map((p) => (
                  <li key={p.lineId}>
                    <Link to={`/payslip/${p.lineId}`} className="slip-row">
                      <span>{monthLabel(p.month, 'short')}</span>
                      <RunStatusBadge status={p.status} />
                      <Money value={p.net} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <section className="card">
          <h2 className="card-title">Loans & charges</h2>
          {data.loans.length === 0 && data.pendingCharges === 0 ? (
            <p className="muted">Nothing owed.</p>
          ) : (
            <dl className="facts">
              {data.loans.map((l) => (
                <div key={l.loanNo} className="contents">
                  <dt>{titleCase(l.type)} <span className="muted small">{l.loanNo}</span></dt>
                  <dd><Money value={l.balance} /> left{l.emi ? <span className="muted small"> · {money(l.emi)}/month</span> : null}</dd>
                </div>
              ))}
              {data.pendingCharges > 0 && (<><dt>Pending charges</dt><dd><Money value={data.pendingCharges} /></dd></>)}
            </dl>
          )}
        </section>
      </div>
    </div>
  );
}

function SalaryEditor({ data, onCancel, onSaved }: {
  data: EmployeeDetail; onCancel: () => void; onSaved: (d: EmployeeDetail) => void;
}) {
  const { api } = useSession();
  const toast = useToast();
  const [components, setComponents] = useState<PayComponent[] | null>(null);
  const [from, setFrom] = useState(thisMonth());
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(data.salary.map((s) => [s.code, String(s.amount)])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { api.components().then(setComponents).catch((e: Error) => setError(e.message)); }, [api]);

  const structural = useMemo(() => (components ?? []).filter((c) => c.inStructure), [components]);
  const total = structural.reduce((s, c) => s + (c.type === 'DEDUCTION' ? -1 : 1) * (Number(values[c.code]) || 0), 0);

  async function save() {
    const before = Object.fromEntries(data.salary.map((s) => [s.code, s.amount]));
    const changes = structural
      .map((c) => ({ code: c.code, amount: Number(values[c.code] || 0) }))
      .filter((c) => (before[c.code] ?? 0) !== c.amount);
    if (changes.some((c) => !(c.amount >= 0))) { setError('Amounts must be zero or more.'); return; }
    if (!changes.length) { onCancel(); return; }
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.saveSalary(data.employee.empId, `${from}-01`, changes));
      toast(`Salary updated from ${monthLabel(from)}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!components) return error ? <ErrorBox message={error} /> : <Loading />;

  return (
    <div className="stack">
      <label className="field field-inline">
        <span>Starting from</span>
        <input type="month" value={from} onChange={(e) => setFrom(e.target.value)} required />
      </label>
      <div className="salary-grid">
        {structural.map((c) => (
          <label key={c.code} className="field">
            <span>{c.name}{c.type === 'DEDUCTION' && <em className="muted"> (deduction)</em>}</span>
            <div className="input-affix">
              <span>AED</span>
              <input
                inputMode="decimal"
                value={values[c.code] ?? ''}
                placeholder="0"
                onChange={(e) => setValues((v) => ({ ...v, [c.code]: e.target.value.replace(/[^0-9.]/g, '') }))}
              />
            </div>
          </label>
        ))}
      </div>
      <p className="total-line">Monthly total: <Money value={total} /></p>
      {error && <ErrorBox message={error} />}
      <div className="row gap-sm end">
        <button className="btn btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
        <button className="btn btn-primary" onClick={save} disabled={busy}>
          {busy && <Loader2 className="spin" size={16} />} Save salary
        </button>
      </div>
    </div>
  );
}
