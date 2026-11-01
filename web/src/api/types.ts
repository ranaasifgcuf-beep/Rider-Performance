// Shapes returned by db/packages/hrms_api_pkg.pkb. Keep both in sync.

export type Perm =
  | 'HR_UI_VIEW'
  | 'PAYROLL_VIEW'
  | 'PAYROLL_PROCESS'
  | 'PAYROLL_APPROVE'
  | 'PAYROLL_SALARY_EDIT'
  | (string & {});

export interface User {
  userId: number;
  username: string;
  fullName: string;
  email?: string | null;
  perms: Perm[];
}

export type RunStatus = 'DRAFT' | 'CALCULATED' | 'APPROVED' | 'POSTED' | 'CANCELLED';

export interface RunSummary {
  runId: number;
  runNo: string;
  orgId?: number;
  orgName: string;
  month: string; // YYYY-MM
  status: RunStatus;
  empCount: number;
  warningCount: number;
  holdCount?: number;
  totalNet: number;
}

export interface Run extends RunSummary {
  orgId: number;
  wpsEmployerId: string | null;
  periodStart: string;
  periodEnd: string;
  employerRoutingCode: string | null;
  holdCount: number;
  sifCount: number;
  cashCount: number;
  totalGross: number;
  totalDeductions: number;
  calculatedBy: string | null;
  calculatedAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  postedBy: string | null;
  postedAt: string | null;
  cancelReason: string | null;
  sifFileName: string | null;
  createdBy: string | null;
  remarks: string | null;
}

export interface RunLine {
  lineId: number;
  empId: number;
  empCode: string;
  name: string;
  eligibleDays: number;
  daysInPeriod: number;
  unpaidDays: number;
  paidDays: number;
  gross: number;
  deductions: number;
  net: number;
  payMode: string | null;
  inSif: boolean;
  hold: boolean;
  holdReason: string | null;
  warnings: string | null;
}

export interface PayslipHeader extends Omit<RunLine, 'empCode'> {
  empCode: string;
  runId: number;
  runNo: string;
  runStatus: RunStatus;
  month: string;
  periodStart: string;
  periodEnd: string;
  orgName: string;
  job: string | null;
  fixed: number;
  variable: number;
  bank: string | null;
  account: string | null;
}

export interface PayItem {
  itemId: number;
  code: string;
  type: 'EARNING' | 'DEDUCTION';
  description: string;
  baseAmount: number | null;
  amount: number;
  deferred: number;
  manual: boolean;
}

export interface Payslip {
  line: PayslipHeader;
  items: PayItem[];
}

export interface Dashboard {
  month: string;
  people: {
    active: number;
    onboarding: number;
    onHold: number;
    offboarding: number;
    total: number;
    noPayMethod: number;
    wpsNotReady: number;
    noSalary: number;
    idsExpiring30d: number;
    openLoanBalance: number;
  };
  payrolls: RunSummary[];
  alerts: { kind: string; orgId: number; message: string }[];
  user: User;
}

export interface EmployeeRow {
  empId: number;
  empCode: string;
  name: string;
  initials: string | null;
  mobile: string | null;
  job: string | null;
  project: string | null;
  city: string | null;
  statusCode: string | null;
  statusName: string | null;
  payMode: string | null;
  workerType: string;
  joinDate: string | null;
}

export interface EmployeePage {
  items: EmployeeRow[];
  total: number;
  offset: number;
  limit: number;
}

export interface SalaryLine {
  code: string;
  name: string;
  type: 'EARNING' | 'DEDUCTION';
  amount: number;
  effectiveFrom: string;
}

export interface EmployeeDetail {
  employee: EmployeeRow & {
    email: string | null;
    nationality: string | null;
    supplier: string | null;
    legalStatus: string | null;
    wps: {
      required: string | null;
      status: string | null;
      mode: string | null;
      contractSalary: number | null;
      company: string | null;
    };
    payMethod: { mode: string; bank: string | null; iban: string | null; c3Card: string | null } | null;
  };
  salary: SalaryLine[];
  payslips: {
    lineId: number;
    runNo: string;
    month: string;
    status: RunStatus;
    gross: number;
    deductions: number;
    net: number;
    hold: boolean;
  }[];
  loans: { loanNo: string; type: string; amount: number; emi: number | null; balance: number }[];
  pendingCharges: number;
}

export interface Org {
  orgId: number;
  orgCode: string;
  orgName: string;
  wpsEmployerId: string | null;
}

export interface PayComponent {
  code: string;
  name: string;
  type: 'EARNING' | 'DEDUCTION';
  wpsIncomeType: 'FIXED' | 'VARIABLE' | null;
  prorate: boolean;
  manual: boolean;
  inStructure: boolean;
  description?: string | null;
}

export type RunAction = 'CALCULATE' | 'APPROVE' | 'REOPEN' | 'POST' | 'CANCEL' | 'SET_ROUTING';
export type LineFilter = 'ALL' | 'WARNINGS' | 'HOLD' | 'CASH';

export interface Api {
  readonly mode: 'live' | 'demo';
  login(username: string, password: string): Promise<User>;
  logout(): Promise<void>;
  me(): Promise<User>;
  dashboard(): Promise<Dashboard>;
  orgs(): Promise<Org[]>;
  components(): Promise<PayComponent[]>;
  employees(q: string, status: string, offset: number, limit: number): Promise<EmployeePage>;
  employee(empId: number): Promise<EmployeeDetail>;
  saveSalary(empId: number, effectiveFrom: string, components: { code: string; amount: number }[]): Promise<EmployeeDetail>;
  runs(): Promise<RunSummary[]>;
  createRun(orgId: number, month: string, employerRoutingCode?: string): Promise<Run>;
  run(runId: number): Promise<Run>;
  runLines(runId: number, q: string, filter: LineFilter): Promise<RunLine[]>;
  runAction(runId: number, action: RunAction, extra?: { reason?: string; employerRoutingCode?: string }): Promise<Run>;
  downloadSif(runId: number): Promise<{ fileName: string; content: string }>;
  payslip(lineId: number): Promise<Payslip>;
  updateLine(lineId: number, patch: { unpaidDays?: number; hold?: boolean; holdReason?: string }): Promise<Payslip>;
  addItem(lineId: number, code: string, amount: number, description?: string): Promise<Payslip>;
  deleteItem(itemId: number): Promise<Payslip>;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}
