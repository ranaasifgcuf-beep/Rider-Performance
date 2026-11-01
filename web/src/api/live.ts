import {
  Api, ApiError, Dashboard, EmployeeDetail, EmployeePage, LineFilter, Org, PayComponent,
  Payslip, Run, RunAction, RunLine, RunSummary, User,
} from './types';

const TOKEN_KEY = 'hrms.token';

function readToken(): string | null {
  try { return sessionStorage.getItem(TOKEN_KEY); } catch { return null; }
}
function writeToken(token: string | null) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch { /* private mode: token lives in memory only */ }
}

/** Talks to the ORDS module defined in db/ords/hrms_api_ords.sql. */
export class LiveApi implements Api {
  readonly mode = 'live' as const;
  private token: string | null = readToken();

  constructor(private readonly base: string, private readonly onUnauthorized: () => void) {
    this.base = base.replace(/\/+$/, '');
  }

  private async request<T>(method: string, path: string, body?: unknown, raw = false): Promise<T> {
    const headers: Record<string, string> = { Accept: raw ? 'text/plain' : 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.token) headers.Authorization = `Bearer ${this.token}`;

    let res: Response;
    try {
      res = await fetch(`${this.base}/${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError('Cannot reach the server. Check your internet connection.', 0);
    }

    if (res.status === 401 && !path.startsWith('auth/')) {
      this.token = null;
      writeToken(null);
      this.onUnauthorized();
    }
    if (!res.ok) {
      let message = `Request failed (${res.status}).`;
      try {
        const data = await res.json();
        if (data?.error) message = data.error;
      } catch { /* not JSON */ }
      throw new ApiError(message, res.status);
    }
    if (raw) {
      const fileName =
        res.headers.get('X-File-Name') ??
        /filename="?([^"]+)"?/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ??
        'payroll.SIF';
      return { fileName, content: await res.text() } as T;
    }
    return (await res.json()) as T;
  }

  async login(username: string, password: string): Promise<User> {
    const data = await this.request<{ token: string; user: User }>('POST', 'auth/login', { username, password });
    this.token = data.token;
    writeToken(data.token);
    return data.user;
  }
  async logout() {
    try { await this.request('POST', 'auth/logout'); } catch { /* ignore */ }
    this.token = null;
    writeToken(null);
  }
  me() {
    if (!this.token) return Promise.reject(new ApiError('Not signed in', 401));
    return this.request<User>('GET', 'me');
  }
  dashboard() { return this.request<Dashboard>('GET', 'dashboard'); }
  orgs() { return this.request<Org[]>('GET', 'orgs'); }
  components() { return this.request<PayComponent[]>('GET', 'pay-components'); }
  employees(q: string, status: string, offset: number, limit: number) {
    const p = new URLSearchParams({ q, status, offset: String(offset), limit: String(limit) });
    return this.request<EmployeePage>('GET', `employees?${p}`);
  }
  employee(empId: number) { return this.request<EmployeeDetail>('GET', `employees/${empId}`); }
  saveSalary(empId: number, effectiveFrom: string, components: { code: string; amount: number }[]) {
    return this.request<EmployeeDetail>('PUT', `employees/${empId}/salary`, { effectiveFrom, components });
  }
  runs() { return this.request<RunSummary[]>('GET', 'payroll/runs'); }
  createRun(orgId: number, month: string, employerRoutingCode?: string) {
    return this.request<Run>('POST', 'payroll/runs', { orgId, month, employerRoutingCode });
  }
  run(runId: number) { return this.request<Run>('GET', `payroll/runs/${runId}`); }
  runLines(runId: number, q: string, filter: LineFilter) {
    const p = new URLSearchParams({ q, filter });
    return this.request<RunLine[]>('GET', `payroll/runs/${runId}/lines?${p}`);
  }
  runAction(runId: number, action: RunAction, extra: { reason?: string; employerRoutingCode?: string } = {}) {
    return this.request<Run>('POST', `payroll/runs/${runId}/actions`, { action, ...extra });
  }
  downloadSif(runId: number) {
    return this.request<{ fileName: string; content: string }>('GET', `payroll/runs/${runId}/sif`, undefined, true);
  }
  payslip(lineId: number) { return this.request<Payslip>('GET', `payroll/lines/${lineId}`); }
  updateLine(lineId: number, patch: { unpaidDays?: number; hold?: boolean; holdReason?: string }) {
    return this.request<Payslip>('PUT', `payroll/lines/${lineId}`, patch);
  }
  addItem(lineId: number, code: string, amount: number, description?: string) {
    return this.request<Payslip>('POST', `payroll/lines/${lineId}/items`, { code, amount, description });
  }
  deleteItem(itemId: number) { return this.request<Payslip>('DELETE', `payroll/items/${itemId}`); }
}
