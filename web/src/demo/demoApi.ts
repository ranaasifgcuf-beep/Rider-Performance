import {
  Api, ApiError, Dashboard, EmployeeDetail, EmployeePage, EmployeeRow, LineFilter, Org, PayComponent,
  Payslip, Run, RunAction, RunLine, RunSummary, User,
} from '../api/types';
import * as E from './engine';
import { buildSeed, currentMonth } from './seed';

const STORE_KEY = 'hrms.demo.v1';
const USER_KEY = 'hrms.demo.user';

const STATUS_NAMES: Record<string, string> = {
  ACTIVE: 'Active', ONBOARDING: 'Onboarding', OFFBOARD: 'Offboard', ON_HOLD: 'On Hold',
};
const PAY_NAMES: Record<string, string> = { BANK: 'Bank transfer', C3: 'C3 card', CSH: 'Cash' };

const DEMO_USER: User = {
  userId: 1,
  username: 'DEMO',
  fullName: 'Demo HR Manager',
  email: null,
  perms: ['HR_UI_VIEW', 'PAYROLL_VIEW', 'PAYROLL_PROCESS', 'PAYROLL_APPROVE', 'PAYROLL_SALARY_EDIT'],
};

const wait = (ms = 120) => new Promise((r) => setTimeout(r, ms));
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

/** Fully in-browser backend with sample data. Same contract as LiveApi. */
export class DemoApi implements Api {
  readonly mode = 'demo' as const;
  private db: E.DemoDb;
  private signedIn: boolean;

  constructor() {
    this.db = this.load() ?? buildSeed();
    this.signedIn = this.read(USER_KEY) === '1';
  }

  // ---- persistence (best effort) -----------------------------------------
  private read(key: string) {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  private load(): E.DemoDb | null {
    const raw = this.read(STORE_KEY);
    if (!raw) return null;
    try {
      const db = JSON.parse(raw) as E.DemoDb;
      // a stored demo from an earlier month would look stale: start fresh
      return db.runs.some((r) => r.month >= addMonthsStr(currentMonth(), -1)) ? db : null;
    } catch { return null; }
  }
  private save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(this.db)); } catch { /* ignore */ }
  }
  reset() {
    this.db = buildSeed();
    this.save();
  }

  private async exec<T>(fn: () => T): Promise<T> {
    await wait();
    if (!this.signedIn) throw new ApiError('Please sign in again.', 401);
    try {
      const out = fn();
      this.save();
      return clone(out);
    } catch (e) {
      if (e instanceof E.RuleError) throw new ApiError(e.message, 400);
      if (e instanceof ApiError) throw e;
      console.error(e);
      throw new ApiError('Something went wrong in demo mode.', 500);
    }
  }

  // ---- mapping helpers ----------------------------------------------------
  private emp(empId: number) {
    const emp = this.db.employees.find((e) => e.empId === empId);
    if (!emp) throw new ApiError('Employee not found.', 404);
    return emp;
  }
  private empRow(e: E.DemoEmployee): EmployeeRow {
    return {
      empId: e.empId, empCode: e.empCode, name: `${e.firstName} ${e.lastName}`,
      initials: (e.firstName[0] + (e.lastName[0] ?? '')).toUpperCase(),
      mobile: e.mobile, job: e.job, project: e.project, city: e.city,
      statusCode: e.statusCode, statusName: STATUS_NAMES[e.statusCode] ?? e.statusCode,
      payMode: e.payMethod ? PAY_NAMES[e.payMethod.mode] : null,
      workerType: e.workerType, joinDate: e.joinDate,
    };
  }
  private runOut(r: E.DemoRun): Run {
    const org = this.db.orgs.find((o) => o.orgId === r.orgId)!;
    return {
      ...E.runTotals(this.db, r.runId),
      runId: r.runId, runNo: r.runNo, orgId: r.orgId, orgName: org.orgName, wpsEmployerId: org.wpsEmployerId,
      month: r.month, periodStart: E.monthStart(r.month), periodEnd: E.monthEnd(r.month), status: r.status,
      employerRoutingCode: r.employerRoutingCode,
      calculatedBy: r.calculatedBy, calculatedAt: r.calculatedAt, approvedBy: r.approvedBy, approvedAt: r.approvedAt,
      postedBy: r.postedBy, postedAt: r.postedAt, cancelReason: r.cancelReason, sifFileName: r.sifFileName,
      createdBy: r.createdBy, remarks: null,
    };
  }
  private lineOut(l: E.DemoLine): RunLine {
    const e = this.emp(l.empId);
    return {
      lineId: l.lineId, empId: l.empId, empCode: e.empCode, name: `${e.firstName} ${e.lastName}`,
      eligibleDays: l.eligibleDays, daysInPeriod: l.daysInPeriod, unpaidDays: l.unpaidDays, paidDays: l.paidDays,
      gross: l.gross, deductions: l.deductions, net: l.net, payMode: l.payMode, inSif: l.inSif,
      hold: l.hold, holdReason: l.holdReason, warnings: l.warnings,
    };
  }
  private payslipOut(lineId: number): Payslip {
    const l = this.db.lines.find((x) => x.lineId === lineId);
    if (!l) throw new ApiError('Payslip not found.', 404);
    const r = this.db.runs.find((x) => x.runId === l.runId)!;
    const e = this.emp(l.empId);
    const comp = (code: string) => this.db.components.find((c) => c.code === code)!;
    const items = this.db.items
      .filter((i) => i.lineId === lineId)
      .sort((a, b) => (a.type === b.type ? comp(a.code).seq - comp(b.code).seq || a.itemId - b.itemId : a.type === 'EARNING' ? -1 : 1))
      .map((i) => ({ itemId: i.itemId, code: i.code, type: i.type, description: i.description, baseAmount: i.baseAmount, amount: i.amount, deferred: i.deferred, manual: i.manual }));
    const mask = l.iban ? `${l.iban.slice(0, 4)} **** ${l.iban.slice(-4)}` : l.c3 ? `**** ${l.c3.slice(-4)}` : null;
    return {
      line: {
        ...this.lineOut(l), runId: r.runId, runNo: r.runNo, runStatus: r.status, month: r.month,
        periodStart: E.monthStart(r.month), periodEnd: E.monthEnd(r.month),
        orgName: this.db.orgs.find((o) => o.orgId === r.orgId)!.orgName, job: e.job,
        fixed: l.fixed, variable: l.variable, bank: l.bank, account: mask,
      },
      items,
    };
  }

  // ---- Api ------------------------------------------------------------------
  async login(username: string, password: string): Promise<User> {
    await wait(300);
    if (!username.trim() || !password) throw new ApiError('Enter your username and password.', 400);
    this.signedIn = true;
    try { localStorage.setItem(USER_KEY, '1'); } catch { /* ignore */ }
    return { ...DEMO_USER, fullName: username.trim() ? `${username.trim()} (demo)` : DEMO_USER.fullName };
  }
  async logout() {
    this.signedIn = false;
    try { localStorage.removeItem(USER_KEY); } catch { /* ignore */ }
  }
  me() { return this.exec(() => DEMO_USER); }

  dashboard(): Promise<Dashboard> {
    return this.exec(() => {
      const month = currentMonth();
      const today = new Date().toISOString().slice(0, 10);
      const emps = this.db.employees;
      const active = emps.filter((e) => e.statusCode === 'ACTIVE');
      const hasSalary = (id: number) => E.currentSalary(this.db, id, today).length > 0 || (this.emp(id).wps.contractSalary ?? 0) > 0;
      const runs = this.db.runs.filter((r) => r.status !== 'CANCELLED' && r.month >= addMonthsStr(month, -2));
      return {
        month,
        people: {
          active: active.length,
          onboarding: emps.filter((e) => e.statusCode === 'ONBOARDING').length,
          onHold: emps.filter((e) => e.statusCode === 'ON_HOLD').length,
          offboarding: emps.filter((e) => e.statusCode.startsWith('OFFBOARD')).length,
          total: emps.length,
          noPayMethod: active.filter((e) => !e.payMethod).length,
          wpsNotReady: active.filter((e) => e.wps.required === 'Y' && e.wps.status !== 'ACTIVE').length,
          noSalary: active.filter((e) => !hasSalary(e.empId)).length,
          idsExpiring30d: 2,
          openLoanBalance: this.db.loans.filter((l) => l.status === 'ACTIVE').reduce((s, l) => s + l.amount - l.paid, 0),
        },
        payrolls: runs
          .sort((a, b) => b.month.localeCompare(a.month))
          .map((r) => this.summary(r)),
        alerts: this.db.orgs
          .filter((o) => !this.db.runs.some((r) => r.orgId === o.orgId && r.month === month && r.status !== 'CANCELLED'))
          .map((o) => ({ kind: 'PAYROLL_NOT_STARTED', orgId: o.orgId, message: `${o.orgName} - ${monthName(month)} payroll not started` })),
        user: DEMO_USER,
      };
    });
  }
  private summary(r: E.DemoRun): RunSummary {
    const t = E.runTotals(this.db, r.runId);
    return {
      runId: r.runId, runNo: r.runNo, orgId: r.orgId, orgName: this.db.orgs.find((o) => o.orgId === r.orgId)!.orgName,
      month: r.month, status: r.status, empCount: t.empCount, warningCount: t.warningCount, holdCount: t.holdCount, totalNet: t.totalNet,
    };
  }

  orgs(): Promise<Org[]> { return this.exec(() => this.db.orgs); }
  components(): Promise<PayComponent[]> {
    return this.exec(() => [...this.db.components].sort((a, b) => a.seq - b.seq)
      .map(({ seq: _s, system, ...c }) => ({ ...c, manual: c.manual && !system })));
  }

  employees(q: string, status: string, offset: number, limit: number): Promise<EmployeePage> {
    return this.exec(() => {
      const needle = q.trim().toUpperCase();
      const rows = this.db.employees
        .filter((e) => !status || e.statusCode === status)
        .filter((e) => !needle || `${e.firstName} ${e.lastName}`.toUpperCase().includes(needle)
          || e.empCode.toUpperCase().includes(needle) || e.mobile.replace(/\s/g, '').includes(needle.replace(/\s/g, '')))
        .sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`));
      return { items: rows.slice(offset, offset + limit).map((e) => this.empRow(e)), total: rows.length, offset, limit };
    });
  }

  employee(empId: number): Promise<EmployeeDetail> {
    return this.exec(() => this.employeeDetail(empId));
  }
  private employeeDetail(empId: number): EmployeeDetail {
    const e = this.emp(empId);
    const today = new Date().toISOString().slice(0, 10);
    const comp = (code: string) => this.db.components.find((c) => c.code === code)!;
    const org = this.db.orgs.find((o) => o.orgId === e.orgId);
    return {
      employee: {
        ...this.empRow(e), email: e.email, nationality: e.nationality, supplier: e.supplier,
        legalStatus: e.workerType === 'DIRECT' ? 'Visa active' : 'Supplier sponsored',
        wps: { ...e.wps, company: org?.orgName ?? null },
        payMethod: e.payMethod && {
          mode: e.payMethod.mode, bank: e.payMethod.bank,
          iban: e.payMethod.iban ? `${e.payMethod.iban.slice(0, 4)} **** ${e.payMethod.iban.slice(-4)}` : null,
          c3Card: e.payMethod.c3 ? `**** ${e.payMethod.c3.slice(-4)}` : null,
        },
      },
      salary: E.currentSalary(this.db, empId, today)
        .map((s) => ({ code: s.code, name: comp(s.code).name, type: comp(s.code).type, amount: s.amount, effectiveFrom: s.effectiveFrom }))
        .sort((a, b) => comp(a.code).seq - comp(b.code).seq),
      payslips: this.db.lines
        .filter((l) => l.empId === empId)
        .map((l) => ({ l, r: this.db.runs.find((r) => r.runId === l.runId)! }))
        .filter(({ r }) => r.status !== 'CANCELLED')
        .sort((a, b) => b.r.month.localeCompare(a.r.month))
        .map(({ l, r }) => ({ lineId: l.lineId, runNo: r.runNo, month: r.month, status: r.status, gross: l.gross, deductions: l.deductions, net: l.net, hold: l.hold })),
      loans: this.db.loans
        .filter((l) => l.empId === empId && l.status === 'ACTIVE')
        .map((l) => ({ loanNo: l.loanNo, type: l.type, amount: l.amount, emi: l.emi, balance: l.amount - l.paid })),
      pendingCharges: this.db.charges.filter((c) => c.empId === empId && c.status === 'PENDING').reduce((s, c) => s + c.amount, 0),
    };
  }

  saveSalary(empId: number, effectiveFrom: string, components: { code: string; amount: number }[]) {
    return this.exec(() => {
      this.emp(empId);
      if (!components.length) throw new E.RuleError('Nothing to save.');
      for (const c of components) E.setSalaryComponent(this.db, empId, c.code, c.amount, effectiveFrom);
      return this.employeeDetail(empId);
    });
  }

  runs(): Promise<RunSummary[]> {
    return this.exec(() => [...this.db.runs]
      .sort((a, b) => b.month.localeCompare(a.month) || b.runId - a.runId)
      .map((r) => this.summary(r)));
  }
  createRun(orgId: number, month: string, employerRoutingCode?: string): Promise<Run> {
    return this.exec(() => {
      const run = E.createRun(this.db, orgId, month, employerRoutingCode, DEMO_USER.username);
      E.calculateRun(this.db, run.runId, DEMO_USER.username);
      return this.runOut(run);
    });
  }
  run(runId: number): Promise<Run> {
    return this.exec(() => {
      const r = this.db.runs.find((x) => x.runId === runId);
      if (!r) throw new ApiError('Payroll not found.', 404);
      return this.runOut(r);
    });
  }
  runLines(runId: number, q: string, filter: LineFilter): Promise<RunLine[]> {
    return this.exec(() => {
      const needle = q.trim().toUpperCase();
      return this.db.lines
        .filter((l) => l.runId === runId)
        .map((l) => this.lineOut(l))
        .filter((l) => !needle || l.name.toUpperCase().includes(needle) || l.empCode.toUpperCase().includes(needle))
        .filter((l) => filter === 'ALL' || (filter === 'WARNINGS' && l.warnings) || (filter === 'HOLD' && l.hold) || (filter === 'CASH' && l.payMode === 'CSH'))
        .sort((a, b) => a.name.localeCompare(b.name));
    });
  }
  runAction(runId: number, action: RunAction, extra: { reason?: string; employerRoutingCode?: string } = {}): Promise<Run> {
    return this.exec(() => {
      const actor = DEMO_USER.username;
      switch (action) {
        case 'CALCULATE': E.calculateRun(this.db, runId, actor); break;
        case 'APPROVE': E.approveRun(this.db, runId, actor); break;
        case 'REOPEN': E.reopenRun(this.db, runId); break;
        case 'POST': E.postRun(this.db, runId, actor); break;
        case 'CANCEL': E.cancelRun(this.db, runId, extra.reason); break;
        case 'SET_ROUTING': {
          const r = this.db.runs.find((x) => x.runId === runId)!;
          if (!['DRAFT', 'CALCULATED', 'APPROVED'].includes(r.status)) throw new E.RuleError('The routing code can no longer be changed on this payroll.');
          r.employerRoutingCode = (extra.employerRoutingCode ?? '').replace(/[^0-9A-Za-z]/g, '').slice(0, 20) || null;
          break;
        }
      }
      return this.runOut(this.db.runs.find((x) => x.runId === runId)!);
    });
  }
  downloadSif(runId: number) { return this.exec(() => E.generateSif(this.db, runId)); }
  payslip(lineId: number) { return this.exec(() => this.payslipOut(lineId)); }
  updateLine(lineId: number, patch: { unpaidDays?: number; hold?: boolean; holdReason?: string }) {
    return this.exec(() => {
      if (patch.unpaidDays !== undefined) E.setUnpaidDays(this.db, lineId, patch.unpaidDays);
      if (patch.hold !== undefined) E.setHold(this.db, lineId, patch.hold, patch.holdReason);
      return this.payslipOut(lineId);
    });
  }
  addItem(lineId: number, code: string, amount: number, description?: string) {
    return this.exec(() => {
      E.addManualItem(this.db, lineId, code, amount, description);
      return this.payslipOut(lineId);
    });
  }
  deleteItem(itemId: number) {
    return this.exec(() => this.payslipOut(E.deleteManualItem(this.db, itemId)));
  }
}

function addMonthsStr(month: string, n: number) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}
function monthName(month: string) {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' });
}
