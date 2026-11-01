// In-browser mirror of db/packages/hr_payroll_pkg.pkb, used by demo mode
// and by the unit tests. Same rules, same wording, so what people try in
// the demo is what the real database will do.

import type { PayComponent, RunStatus } from '../api/types';

export const MAX_DEDUCTION_PCT = 0.5;

export interface DemoOrg { orgId: number; orgCode: string; orgName: string; wpsEmployerId: string | null }

export interface DemoEmployee {
  empId: number;
  empCode: string;
  firstName: string;
  lastName: string;
  mobile: string;
  email: string | null;
  nationality: string;
  job: string;
  project: string;
  city: string;
  statusCode: string;
  joinDate: string;
  /** Days with status ACTIVE: from..to (inclusive, to = null means still active). */
  activeFrom: string | null;
  activeTo: string | null;
  workerType: 'DIRECT' | 'SUBCONTRACT';
  supplier: string | null;
  orgId: number;
  molId: string | null;
  wps: { required: 'Y' | 'N'; status: string; mode: string; contractSalary: number | null };
  payMethod: { mode: 'BANK' | 'C3' | 'CSH'; bank: string | null; iban: string | null; c3: string | null } | null;
}

export interface DemoSalary { empId: number; code: string; amount: number; effectiveFrom: string; effectiveTo: string | null }
export interface DemoCharge { id: number; empId: number; type: string; installmentNo: number; dueDate: string; amount: number; status: 'PENDING' | 'PROCESSED' }
export interface DemoLoan { loanId: number; loanNo: string; empId: number; type: string; amount: number; emi: number; paid: number; status: 'ACTIVE' | 'COMPLETED'; deductedMonths: string[] }
export interface DemoRouting { payMode: 'BANK' | 'C3'; bankCode: string | null; code: string }

export interface DemoRun {
  runId: number;
  runNo: string;
  orgId: number;
  month: string;
  status: RunStatus;
  employerRoutingCode: string | null;
  calculatedBy: string | null; calculatedAt: string | null;
  approvedBy: string | null; approvedAt: string | null;
  postedBy: string | null; postedAt: string | null;
  cancelReason: string | null;
  sifFileName: string | null;
  createdBy: string;
}

export interface DemoLine {
  lineId: number;
  runId: number;
  empId: number;
  daysInPeriod: number;
  eligibleDays: number;
  unpaidDays: number;
  paidDays: number;
  fixed: number;
  variable: number;
  gross: number;
  deductions: number;
  net: number;
  payMode: string | null;
  iban: string | null;
  c3: string | null;
  bank: string | null;
  routingCode: string | null;
  wpsEmployeeId: string | null;
  inSif: boolean;
  hold: boolean;
  holdReason: string | null;
  warnings: string | null;
}

export interface DemoItem {
  itemId: number;
  lineId: number;
  code: string;
  type: 'EARNING' | 'DEDUCTION';
  wpsIncomeType: 'FIXED' | 'VARIABLE' | null;
  description: string;
  baseAmount: number | null;
  amount: number;
  deferred: number;
  sourceTable: 'CHARGE' | 'LOAN' | null;
  sourceId: number | null;
  manual: boolean;
}

export interface DemoDb {
  seq: number;
  orgs: DemoOrg[];
  components: (PayComponent & { seq: number; system: boolean })[];
  employees: DemoEmployee[];
  salary: DemoSalary[];
  charges: DemoCharge[];
  loans: DemoLoan[];
  routing: DemoRouting[];
  runs: DemoRun[];
  lines: DemoLine[];
  items: DemoItem[];
}

export class RuleError extends Error {}

// ---------------------------------------------------------------------------
// dates (all as YYYY-MM-DD strings, compared lexically)
// ---------------------------------------------------------------------------
export const monthStart = (month: string) => `${month}-01`;
export function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(d).padStart(2, '0')}`;
}
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
}
const maxDate = (a: string, b: string) => (a > b ? a : b);
const minDate = (a: string, b: string) => (a < b ? a : b);
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const fmtAmt = (n: number) => round2(n).toFixed(2);
const nowIso = () => new Date().toISOString().slice(0, 19);
const titleCase = (s: string) => s.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

function nextId(db: DemoDb) {
  db.seq += 1;
  return db.seq;
}

// ---------------------------------------------------------------------------
// salary structure
// ---------------------------------------------------------------------------
export function setSalaryComponent(db: DemoDb, empId: number, code: string, amount: number, effectiveFrom: string) {
  const comp = db.components.find((c) => c.code === code && c.inStructure);
  if (!comp) throw new RuleError(`"${code}" is not a salary component you can set up.`);
  if (!(amount >= 0)) throw new RuleError('Amount must be zero or more.');
  db.salary = db.salary.filter((s) => !(s.empId === empId && s.code === code && s.effectiveFrom >= effectiveFrom));
  const prevDay = new Date(Date.parse(effectiveFrom) - 86_400_000).toISOString().slice(0, 10);
  for (const s of db.salary) {
    if (s.empId === empId && s.code === code && s.effectiveFrom < effectiveFrom && (!s.effectiveTo || s.effectiveTo >= effectiveFrom)) {
      s.effectiveTo = prevDay;
    }
  }
  if (amount > 0) db.salary.push({ empId, code, amount: round2(amount), effectiveFrom, effectiveTo: null });
}

export function currentSalary(db: DemoDb, empId: number, onDate: string) {
  return db.salary.filter((s) => s.empId === empId && s.effectiveFrom <= onDate && (!s.effectiveTo || s.effectiveTo >= onDate));
}

// ---------------------------------------------------------------------------
// runs
// ---------------------------------------------------------------------------
function getRun(db: DemoDb, runId: number) {
  const run = db.runs.find((r) => r.runId === runId);
  if (!run) throw new RuleError('Payroll not found.');
  return run;
}
function requireStatus(run: DemoRun, allowed: RunStatus[], action: string) {
  if (!allowed.includes(run.status)) {
    throw new RuleError(`Cannot ${action} run ${run.runNo} while it is ${run.status}.`);
  }
}

export function createRun(db: DemoDb, orgId: number, month: string, routing: string | undefined, actor: string): DemoRun {
  const org = db.orgs.find((o) => o.orgId === orgId);
  if (!org) throw new RuleError('Pick an active company.');
  if (!/^\d{4}-\d{2}$/.test(month)) throw new RuleError('Pick the payroll month.');
  if (db.runs.some((r) => r.orgId === orgId && r.month === month && r.status !== 'CANCELLED')) {
    throw new RuleError(`A payroll for ${org.orgCode} ${month} already exists. Open it instead of creating a new one.`);
  }
  const earlier = db.runs.filter((r) => r.orgId === orgId && r.employerRoutingCode).sort((a, b) => b.month.localeCompare(a.month))[0];
  const sameMonth = db.runs.filter((r) => r.orgId === orgId && r.month === month).length;
  const run: DemoRun = {
    runId: nextId(db),
    runNo: `PR-${org.orgCode}-${month.replace('-', '')}${sameMonth ? `-${sameMonth + 1}` : ''}`,
    orgId,
    month,
    status: 'DRAFT',
    employerRoutingCode: routing?.trim() || earlier?.employerRoutingCode || null,
    calculatedBy: null, calculatedAt: null, approvedBy: null, approvedAt: null,
    postedBy: null, postedAt: null, cancelReason: null, sifFileName: null,
    createdBy: actor,
  };
  db.runs.push(run);
  return run;
}

function eligibleDays(emp: DemoEmployee, start: string, end: string): number {
  if (!emp.activeFrom) return 0;
  const from = maxDate(emp.activeFrom, start);
  const to = minDate(emp.activeTo ?? end, end);
  return to < from ? 0 : daysBetween(from, to);
}

function claimedElsewhere(db: DemoDb, runId: number, table: 'CHARGE' | 'LOAN', id: number) {
  return db.items
    .filter((i) => i.sourceTable === table && i.sourceId === id && i.amount > 0)
    .map((i) => db.lines.find((l) => l.lineId === i.lineId)!)
    .some((l) => {
      const r = db.runs.find((x) => x.runId === l.runId)!;
      return r.runId !== runId && ['DRAFT', 'CALCULATED', 'APPROVED'].includes(r.status);
    });
}

function loanPendingElsewhere(db: DemoDb, runId: number, loanId: number) {
  return db.items
    .filter((i) => i.sourceTable === 'LOAN' && i.sourceId === loanId)
    .filter((i) => {
      const l = db.lines.find((x) => x.lineId === i.lineId)!;
      const r = db.runs.find((x) => x.runId === l.runId)!;
      return r.runId !== runId && ['DRAFT', 'CALCULATED', 'APPROVED'].includes(r.status);
    })
    .reduce((s, i) => s + i.amount, 0);
}

export function recalcLine(db: DemoDb, lineId: number) {
  const line = db.lines.find((l) => l.lineId === lineId)!;
  const run = getRun(db, line.runId);
  const emp = db.employees.find((e) => e.empId === line.empId)!;
  const start = monthStart(run.month);
  const end = monthEnd(run.month);
  const warn: string[] = [];

  db.items = db.items.filter((i) => !(i.lineId === lineId && !i.manual));
  const add = (i: Omit<DemoItem, 'itemId' | 'lineId' | 'manual'>) =>
    db.items.push({ ...i, amount: round2(i.amount), itemId: nextId(db), lineId, manual: false });

  line.unpaidDays = Math.min(line.unpaidDays, line.eligibleDays);
  line.paidDays = Math.max(line.eligibleDays - line.unpaidDays, 0);
  if (line.eligibleDays === 0) warn.push('Not active this month (kept only because of manual items)');

  // earnings / fixed deductions from structure: latest row per component
  const rows = new Map<string, DemoSalary>();
  for (const s of db.salary) {
    if (s.empId !== emp.empId || s.effectiveFrom > end || (s.effectiveTo && s.effectiveTo < start)) continue;
    const prev = rows.get(s.code);
    if (!prev || s.effectiveFrom > prev.effectiveFrom) rows.set(s.code, s);
  }
  const structure = [...rows.values()]
    .map((s) => ({ s, c: db.components.find((c) => c.code === s.code)! }))
    .sort((a, b) => a.c.seq - b.c.seq);

  for (const { s, c } of structure) {
    let amt: number;
    if (line.paidDays === 0) amt = 0;
    else if (c.prorate && line.paidDays < line.daysInPeriod) amt = round2((s.amount * line.paidDays) / line.daysInPeriod);
    else amt = s.amount;
    add({
      code: c.code, type: c.type, wpsIncomeType: c.wpsIncomeType,
      description: c.name + (amt !== s.amount ? ` (${line.paidDays} of ${line.daysInPeriod} days)` : ''),
      baseAmount: s.amount, amount: amt, deferred: 0, sourceTable: null, sourceId: null,
    });
  }
  if (structure.length === 0) {
    const contract = emp.wps.contractSalary ?? 0;
    if (contract > 0) {
      const amt = line.paidDays >= line.daysInPeriod ? contract : round2((contract * line.paidDays) / line.daysInPeriod);
      add({ code: 'BASIC', type: 'EARNING', wpsIncomeType: 'FIXED', description: 'Basic salary (from WPS contract salary)',
            baseAmount: contract, amount: amt, deferred: 0, sourceTable: null, sourceId: null });
      warn.push('No salary structure yet - using WPS contract salary as basic');
    } else {
      warn.push('No salary set up');
    }
  }

  const sum = (type: 'EARNING' | 'DEDUCTION') =>
    db.items.filter((i) => i.lineId === lineId && i.type === type).reduce((s, i) => s + i.amount, 0);
  let gross = sum('EARNING');
  let available = Math.max(Math.min(round2(gross * MAX_DEDUCTION_PCT), gross - sum('DEDUCTION')), 0);
  let deferredTotal = 0;

  for (const ch of db.charges
    .filter((c) => c.empId === emp.empId && c.status === 'PENDING' && c.dueDate <= end)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id)) {
    if (claimedElsewhere(db, run.runId, 'CHARGE', ch.id)) continue;
    const take = ch.amount <= available ? ch.amount : 0;
    available -= take;
    deferredTotal += ch.amount - take;
    add({
      code: 'CHARGE', type: 'DEDUCTION', wpsIncomeType: null,
      description: `${titleCase(ch.type)} - installment ${ch.installmentNo} (due ${ch.dueDate})${take === 0 ? ' - deferred' : ''}`,
      baseAmount: ch.amount, amount: take, deferred: ch.amount - take, sourceTable: 'CHARGE', sourceId: ch.id,
    });
  }

  for (const loan of db.loans.filter((l) => l.empId === emp.empId && l.status === 'ACTIVE' && !l.deductedMonths.includes(run.month))) {
    const balance = round2(loan.amount - loan.paid);
    if (balance <= 0) continue;
    const due = Math.min(loan.emi || balance, balance - loanPendingElsewhere(db, run.runId, loan.loanId));
    if (due <= 0) continue;
    const take = Math.min(due, available);
    available -= take;
    deferredTotal += due - take;
    add({
      code: 'LOAN_EMI', type: 'DEDUCTION', wpsIncomeType: null,
      description: `${titleCase(loan.type)} loan ${loan.loanNo} - EMI (balance ${fmtAmt(balance)})${take < due ? ' - partly deferred' : ''}`,
      baseAmount: due, amount: take, deferred: round2(due - take), sourceTable: 'LOAN', sourceId: loan.loanId,
    });
  }
  if (deferredTotal > 0) warn.push(`AED ${fmtAmt(deferredTotal)} of deductions moved to next month (50% salary cap)`);

  const mine = db.items.filter((i) => i.lineId === lineId);
  line.fixed = round2(mine.filter((i) => i.type === 'EARNING' && i.wpsIncomeType === 'FIXED').reduce((s, i) => s + i.amount, 0));
  line.variable = round2(mine.filter((i) => i.type === 'EARNING' && i.wpsIncomeType !== 'FIXED').reduce((s, i) => s + i.amount, 0));
  line.deductions = round2(mine.filter((i) => i.type === 'DEDUCTION').reduce((s, i) => s + i.amount, 0));
  gross = round2(line.fixed + line.variable);
  line.gross = gross;
  if (line.deductions > gross) warn.push('Deductions are more than earnings - remove an adjustment');
  line.net = round2(Math.max(gross - line.deductions, 0));

  // payment readiness
  const pm = emp.payMethod;
  line.payMode = pm?.mode ?? null;
  line.bank = pm?.bank ?? null;
  line.iban = pm?.iban?.replace(/\s/g, '').toUpperCase() ?? null;
  line.c3 = pm?.c3 ?? null;
  line.wpsEmployeeId = emp.molId;
  line.routingCode =
    pm?.mode === 'BANK' ? db.routing.find((r) => r.payMode === 'BANK' && r.bankCode === line.iban?.slice(4, 7))?.code ?? null
    : pm?.mode === 'C3' ? db.routing.find((r) => r.payMode === 'C3')?.code ?? null
    : null;

  if (!pm) warn.push('No payment method on file');
  else if (pm.mode === 'BANK' && !line.iban) warn.push('Bank IBAN missing');
  else if (pm.mode === 'C3' && !line.c3) warn.push('C3 card number missing');

  line.inSif = false;
  if (emp.wps.required === 'Y' && emp.wps.mode === 'INTERNAL_WPS') {
    if (emp.wps.status !== 'ACTIVE') {
      warn.push(`WPS status is ${emp.wps.status.replace(/_/g, ' ')} - not included in the WPS file`);
    } else if (pm && (pm.mode === 'BANK' || pm.mode === 'C3')) {
      // incomplete WPS details leave this person out of the file instead of blocking it
      if (!line.routingCode) warn.push('WPS routing code not found for this bank / card - not included in the WPS file');
      if (!line.wpsEmployeeId) warn.push('MOL personal number missing - not included in the WPS file');
      const account = pm.mode === 'C3' ? line.c3 : line.iban;
      line.inSif = Boolean(line.routingCode && line.wpsEmployeeId && account);
    }
  }
  if (line.hold) warn.push(`Salary on hold: ${line.holdReason}`);
  line.warnings = warn.length ? warn.join('; ') : null;
}

export function calculateRun(db: DemoDb, runId: number, actor: string) {
  const run = getRun(db, runId);
  requireStatus(run, ['DRAFT', 'CALCULATED'], 'recalculate');
  const start = monthStart(run.month);
  const end = monthEnd(run.month);
  const days = daysBetween(start, end);

  const otherRunEmp = new Set(
    db.lines
      .filter((l) => {
        const r = db.runs.find((x) => x.runId === l.runId)!;
        return r.runId !== runId && r.month === run.month && r.status !== 'CANCELLED';
      })
      .map((l) => l.empId),
  );

  for (const l of db.lines) if (l.runId === runId) l.eligibleDays = 0;

  for (const emp of db.employees) {
    if (emp.orgId !== run.orgId || emp.workerType !== 'DIRECT' || otherRunEmp.has(emp.empId)) continue;
    const eligible = eligibleDays(emp, start, end);
    if (eligible === 0) continue;
    const existing = db.lines.find((l) => l.runId === runId && l.empId === emp.empId);
    if (existing) {
      existing.eligibleDays = eligible;
      existing.daysInPeriod = days;
    } else {
      db.lines.push({
        lineId: nextId(db), runId, empId: emp.empId, daysInPeriod: days, eligibleDays: eligible,
        unpaidDays: 0, paidDays: 0, fixed: 0, variable: 0, gross: 0, deductions: 0, net: 0,
        payMode: null, iban: null, c3: null, bank: null, routingCode: null, wpsEmployeeId: null,
        inSif: false, hold: false, holdReason: null, warnings: null,
      });
    }
  }

  const manualLines = new Set(db.items.filter((i) => i.manual).map((i) => i.lineId));
  const drop = new Set(db.lines.filter((l) => l.runId === runId && l.eligibleDays === 0 && !manualLines.has(l.lineId)).map((l) => l.lineId));
  db.lines = db.lines.filter((l) => !drop.has(l.lineId));
  db.items = db.items.filter((i) => !drop.has(i.lineId));

  for (const l of db.lines.filter((x) => x.runId === runId)) recalcLine(db, l.lineId);

  run.status = 'CALCULATED';
  run.calculatedBy = actor;
  run.calculatedAt = nowIso();
}

export function runTotals(db: DemoDb, runId: number) {
  const lines = db.lines.filter((l) => l.runId === runId);
  return {
    empCount: lines.length,
    holdCount: lines.filter((l) => l.hold).length,
    warningCount: lines.filter((l) => l.warnings).length,
    totalGross: round2(lines.reduce((s, l) => s + l.gross, 0)),
    totalDeductions: round2(lines.reduce((s, l) => s + l.deductions, 0)),
    totalNet: round2(lines.filter((l) => !l.hold).reduce((s, l) => s + l.net, 0)),
    sifCount: lines.filter((l) => l.inSif && !l.hold && l.net > 0).length,
    cashCount: lines.filter((l) => l.payMode === 'CSH' && !l.hold).length,
  };
}

export function approveRun(db: DemoDb, runId: number, actor: string) {
  const run = getRun(db, runId);
  requireStatus(run, ['CALCULATED'], 'approve');
  const lines = db.lines.filter((l) => l.runId === runId);
  if (lines.length === 0) throw new RuleError('This payroll has nobody in it. Check that employees are ACTIVE and linked to this company.');
  const bad = lines.filter((l) => l.deductions > l.gross).length;
  if (bad) throw new RuleError(`${bad} employee(s) have more deductions than earnings. Fix them before approving.`);
  run.status = 'APPROVED';
  run.approvedBy = actor;
  run.approvedAt = nowIso();
}

export function reopenRun(db: DemoDb, runId: number) {
  const run = getRun(db, runId);
  requireStatus(run, ['APPROVED'], 'reopen');
  Object.assign(run, { status: 'CALCULATED', approvedBy: null, approvedAt: null, sifFileName: null });
}

export function postRun(db: DemoDb, runId: number, actor: string) {
  const run = getRun(db, runId);
  requireStatus(run, ['APPROVED'], 'post');
  for (const line of db.lines.filter((l) => l.runId === runId && !l.hold)) {
    for (const i of db.items.filter((x) => x.lineId === line.lineId && !x.manual && x.amount > 0)) {
      if (i.sourceTable === 'CHARGE') {
        const ch = db.charges.find((c) => c.id === i.sourceId)!;
        if (ch.status !== 'PENDING') throw new RuleError(`Installment ${ch.id} changed after approval. Reopen and recalculate the payroll.`);
        ch.status = 'PROCESSED';
      } else if (i.sourceTable === 'LOAN') {
        const loan = db.loans.find((l) => l.loanId === i.sourceId)!;
        loan.paid = round2(loan.paid + i.amount);
        loan.deductedMonths.push(run.month);
        if (loan.paid >= loan.amount) loan.status = 'COMPLETED';
      }
    }
  }
  run.status = 'POSTED';
  run.postedBy = actor;
  run.postedAt = nowIso();
}

export function cancelRun(db: DemoDb, runId: number, reason: string | undefined) {
  if (!reason?.trim()) throw new RuleError('Please give a reason for cancelling.');
  const run = getRun(db, runId);
  requireStatus(run, ['DRAFT', 'CALCULATED', 'APPROVED'], 'cancel');
  run.status = 'CANCELLED';
  run.cancelReason = reason.trim();
}

// ---------------------------------------------------------------------------
// line edits
// ---------------------------------------------------------------------------
function editableLine(db: DemoDb, lineId: number) {
  const line = db.lines.find((l) => l.lineId === lineId);
  if (!line) throw new RuleError('Payslip not found.');
  requireStatus(getRun(db, line.runId), ['DRAFT', 'CALCULATED'], 'edit');
  return line;
}
function assertLineOk(line: DemoLine) {
  if (line.deductions > line.gross) {
    throw new RuleError(`That would make deductions (${fmtAmt(line.deductions)}) more than earnings (${fmtAmt(line.gross)}).`);
  }
}
/** Runs fn on a copy of the line state and rolls back on a rule error. */
function transactional(db: DemoDb, fn: () => void) {
  const snapshot = JSON.stringify(db);
  try {
    fn();
  } catch (e) {
    Object.assign(db, JSON.parse(snapshot));
    throw e;
  }
}

export function setUnpaidDays(db: DemoDb, lineId: number, days: number) {
  transactional(db, () => {
    const line = editableLine(db, lineId);
    if (!(days >= 0 && days <= line.eligibleDays)) throw new RuleError(`Unpaid days must be between 0 and ${line.eligibleDays}.`);
    line.unpaidDays = days;
    recalcLine(db, lineId);
    assertLineOk(line);
  });
}

export function setHold(db: DemoDb, lineId: number, hold: boolean, reason?: string) {
  const line = editableLine(db, lineId);
  if (hold && !reason?.trim()) throw new RuleError('Please give a reason for holding this salary.');
  line.hold = hold;
  line.holdReason = hold ? reason!.trim() : null;
  recalcLine(db, lineId);
}

export function addManualItem(db: DemoDb, lineId: number, code: string, amount: number, description?: string) {
  let id = 0;
  transactional(db, () => {
    const line = editableLine(db, lineId);
    if (!(amount > 0)) throw new RuleError('Amount must be more than zero.');
    const comp = db.components.find((c) => c.code === code && c.manual && !c.system);
    if (!comp) throw new RuleError(`"${code}" cannot be added by hand.`);
    id = nextId(db);
    db.items.push({
      itemId: id, lineId, code, type: comp.type, wpsIncomeType: comp.wpsIncomeType,
      description: description?.trim() || comp.name, baseAmount: round2(amount), amount: round2(amount),
      deferred: 0, sourceTable: null, sourceId: null, manual: true,
    });
    recalcLine(db, lineId);
    assertLineOk(db.lines.find((l) => l.lineId === line.lineId)!);
  });
  return id;
}

export function deleteManualItem(db: DemoDb, itemId: number) {
  const item = db.items.find((i) => i.itemId === itemId && i.manual);
  if (!item) throw new RuleError('Only adjustments added by hand can be removed.');
  transactional(db, () => {
    const line = editableLine(db, item.lineId);
    db.items = db.items.filter((i) => i.itemId !== itemId);
    recalcLine(db, line.lineId);
    assertLineOk(db.lines.find((l) => l.lineId === line.lineId)!);
  });
  return item.lineId;
}

// ---------------------------------------------------------------------------
// WPS SIF
// ---------------------------------------------------------------------------
export function generateSif(db: DemoDb, runId: number, now = new Date()) {
  const run = getRun(db, runId);
  requireStatus(run, ['APPROVED', 'POSTED'], 'create the WPS file for');
  const org = db.orgs.find((o) => o.orgId === run.orgId)!;
  const employerId = (org.wpsEmployerId ?? '').replace(/\D/g, '');
  if (!employerId) throw new RuleError('This company has no WPS Employer ID (MOL establishment number). Add it on the company record.');
  if (!run.employerRoutingCode) throw new RuleError("Add the company's bank routing code to this payroll first.");

  const emp = (id: number) => db.employees.find((e) => e.empId === id)!;
  const paid = db.lines
    .filter((l) => l.runId === runId && l.inSif && !l.hold && l.net > 0)
    .sort((a, b) => emp(a.empId).empCode.localeCompare(emp(b.empId).empCode));

  const bad = paid.filter((l) => !l.wpsEmployeeId || !l.routingCode || !(l.iban || l.c3));
  if (bad.length) {
    const codes = bad.slice(0, 10).map((l) => emp(l.empId).empCode).join(', ');
    throw new RuleError(`${bad.length} employee(s) are missing WPS details (MOL number, routing code or account): ${codes}${bad.length > 10 ? ' ...' : ''}`);
  }
  if (!paid.length) throw new RuleError('Nobody in this payroll is paid through WPS.');

  const start = monthStart(run.month);
  const end = monthEnd(run.month);
  const rows: string[] = [];
  let total = 0;
  for (const l of paid) {
    const sifFixed = Math.max(l.fixed - l.deductions, 0);
    const sifVar = round2(l.net - sifFixed);
    const account = l.payMode === 'C3' ? l.c3 ?? l.iban : l.iban ?? l.c3;
    rows.push(['EDR', l.wpsEmployeeId!.replace(/\D/g, '').padStart(14, '0'), l.routingCode, account, start, end,
      Math.round(l.paidDays), fmtAmt(sifFixed), fmtAmt(sifVar), Math.round(l.unpaidDays)].join(','));
    total += l.net;
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  const ymd = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const hhmi = `${pad(now.getHours())}${pad(now.getMinutes())}`;
  const [y, m] = run.month.split('-');
  rows.push(['SCR', employerId.padStart(13, '0'), run.employerRoutingCode, ymd, hhmi, `${m}${y}`, paid.length,
    fmtAmt(total), 'AED', run.runNo].join(','));

  const fileName = `${employerId.padStart(13, '0')}${ymd.slice(2).replace(/-/g, '')}${hhmi}${pad(now.getSeconds())}.SIF`;
  run.sifFileName = fileName;
  return { fileName, content: rows.join('\r\n') + '\r\n' };
}
