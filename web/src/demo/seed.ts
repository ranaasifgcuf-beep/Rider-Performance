// Sample data for demo mode. Fictional companies and people; dates are
// relative to "today" so the demo always shows the current month.

import { calculateRun, approveRun, postRun, createRun, type DemoDb, type DemoEmployee } from './engine';

const FIRST = ['Ahmed', 'Bilal', 'Imran', 'Ravi', 'Suresh', 'Joseph', 'Kamal', 'Faisal', 'Arjun', 'Nabil', 'Omar', 'Prakash',
  'Tariq', 'Usman', 'Vijay', 'Yasir', 'Zain', 'Hamza', 'Kiran', 'Rizwan', 'Sanjay', 'Asif', 'Noman', 'Dinesh', 'Waqas', 'Jamal',
  'Anil', 'Saad', 'Manoj', 'Hassan'];
const LAST = ['Khan', 'Ahmed', 'Kumar', 'Perera', 'Ali', 'Thomas', 'Hussain', 'Nair', 'Shah', 'Iqbal', 'Raza', 'Das', 'Malik',
  'Sharma', 'Mirza', 'Fernando', 'Qureshi', 'Menon', 'Butt', 'Pillai', 'Rana', 'Siddiqui', 'Reddy', 'Javed', 'Bose', 'Akhtar',
  'Gupta', 'Sheikh', 'Varma', 'Chaudhry'];
const NAT = ['Pakistan', 'India', 'Sri Lanka', 'Bangladesh', 'Nepal'];
const PROJECTS = ['Talabat Dubai', 'Noon Food', 'Careem Quik', 'Amazon Last Mile'];
const CITIES = ['Dubai', 'Sharjah', 'Abu Dhabi', 'Ajman'];

function ymd(d: Date) {
  return d.toISOString().slice(0, 10);
}
function addMonths(month: string, n: number) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

export function currentMonth(today = new Date()) {
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
}

export function buildSeed(today = new Date()): DemoDb {
  const month = currentMonth(today);
  const prev = addMonths(month, -1);
  const day = (n: number, m = month) => `${m}-${String(n).padStart(2, '0')}`;

  const db: DemoDb = {
    seq: 1000,
    orgs: [
      { orgId: 1, orgCode: 'SRD', orgName: 'Swift Riders Delivery LLC', wpsEmployerId: '1000012345678' },
      { orgId: 2, orgCode: 'DEL', orgName: 'Desert Express Logistics', wpsEmployerId: null },
    ],
    components: [
      { code: 'BASIC', name: 'Basic salary', type: 'EARNING', wpsIncomeType: 'FIXED', prorate: true, manual: false, inStructure: true, seq: 10, system: false },
      { code: 'HOUSING', name: 'Housing allowance', type: 'EARNING', wpsIncomeType: 'FIXED', prorate: true, manual: false, inStructure: true, seq: 20, system: false },
      { code: 'TRANSPORT', name: 'Transport allowance', type: 'EARNING', wpsIncomeType: 'FIXED', prorate: true, manual: false, inStructure: true, seq: 30, system: false },
      { code: 'FOOD', name: 'Food allowance', type: 'EARNING', wpsIncomeType: 'FIXED', prorate: true, manual: false, inStructure: true, seq: 40, system: false },
      { code: 'MOBILE', name: 'Mobile allowance', type: 'EARNING', wpsIncomeType: 'FIXED', prorate: true, manual: false, inStructure: true, seq: 50, system: false },
      { code: 'OTHER_ALW', name: 'Other allowance', type: 'EARNING', wpsIncomeType: 'FIXED', prorate: true, manual: false, inStructure: true, seq: 60, system: false },
      { code: 'FIXED_INCENTIVE', name: 'Fixed monthly incentive', type: 'EARNING', wpsIncomeType: 'VARIABLE', prorate: false, manual: false, inStructure: true, seq: 90, system: false },
      { code: 'OVERTIME', name: 'Overtime', type: 'EARNING', wpsIncomeType: 'VARIABLE', prorate: false, manual: true, inStructure: false, seq: 100, system: false },
      { code: 'INCENTIVE', name: 'Delivery incentive', type: 'EARNING', wpsIncomeType: 'VARIABLE', prorate: false, manual: true, inStructure: false, seq: 110, system: false },
      { code: 'BONUS', name: 'Bonus', type: 'EARNING', wpsIncomeType: 'VARIABLE', prorate: false, manual: true, inStructure: false, seq: 120, system: false },
      { code: 'ARREARS', name: 'Arrears / back pay', type: 'EARNING', wpsIncomeType: 'VARIABLE', prorate: false, manual: true, inStructure: false, seq: 130, system: false },
      { code: 'ACCOM_DED', name: 'Accommodation deduction', type: 'DEDUCTION', wpsIncomeType: null, prorate: false, manual: false, inStructure: true, seq: 200, system: false },
      { code: 'FINE', name: 'Fine / penalty', type: 'DEDUCTION', wpsIncomeType: null, prorate: false, manual: true, inStructure: false, seq: 210, system: false },
      { code: 'OTHER_DED', name: 'Other deduction', type: 'DEDUCTION', wpsIncomeType: null, prorate: false, manual: true, inStructure: false, seq: 220, system: false },
      { code: 'CHARGE', name: 'Charges (bike, fines, damages)', type: 'DEDUCTION', wpsIncomeType: null, prorate: false, manual: false, inStructure: false, seq: 300, system: true },
      { code: 'LOAN_EMI', name: 'Loan / advance EMI', type: 'DEDUCTION', wpsIncomeType: null, prorate: false, manual: false, inStructure: false, seq: 310, system: true },
    ],
    employees: [],
    salary: [],
    charges: [],
    loans: [],
    routing: [
      { payMode: 'BANK', bankCode: '033', code: '803320101' },
      { payMode: 'BANK', bankCode: '035', code: '803520101' },
      { payMode: 'C3', bankCode: null, code: '740810000' },
    ],
    runs: [],
    lines: [],
    items: [],
  };

  const joinedLongAgo = ymd(new Date(today.getFullYear() - 1, (today.getMonth() + 3) % 12, 5));

  for (let i = 0; i < 30; i++) {
    const empId = i + 1;
    const orgId = i < 24 ? 1 : 2;
    const bank = i % 3 === 0 ? 'C3' : 'BANK';
    const emp: DemoEmployee = {
      empId,
      empCode: `R${String(1001 + i)}`,
      firstName: FIRST[i],
      lastName: LAST[(i * 7) % LAST.length],
      mobile: `+971 5${i % 6} ${String(100 + i * 37).padStart(3, '0')} ${String(4000 + i * 113).slice(0, 4)}`,
      email: null,
      nationality: NAT[i % NAT.length],
      job: i % 10 === 9 ? 'Team Leader' : 'Delivery Rider',
      project: PROJECTS[i % PROJECTS.length],
      city: CITIES[i % CITIES.length],
      statusCode: 'ACTIVE',
      joinDate: joinedLongAgo,
      activeFrom: joinedLongAgo,
      activeTo: null,
      workerType: 'DIRECT',
      supplier: null,
      orgId,
      molId: `${84100000000000 + i * 7919}`,
      wps: { required: 'Y', status: 'ACTIVE', mode: 'INTERNAL_WPS', contractSalary: 1500 },
      payMethod:
        bank === 'C3'
          ? { mode: 'C3', bank: null, iban: null, c3: `52${String(10000000000000 + i * 104729)}` }
          : { mode: 'BANK', bank: i % 2 ? 'Emirates NBD' : 'First Abu Dhabi Bank', iban: `AE07${i % 2 ? '033' : '035'}${String(1000000000000000 + i * 15485863).slice(0, 16)}`, c3: null },
    };
    db.employees.push(emp);

    const basic = emp.job === 'Team Leader' ? 2500 : 1500;
    const struct: [string, number][] = [['BASIC', basic], ['HOUSING', 500], ['TRANSPORT', 300], ['FOOD', 200]];
    if (i % 4 === 1) struct.push(['FIXED_INCENTIVE', 250]);
    if (i % 5 === 2) struct.push(['ACCOM_DED', 300]);
    for (const [code, amount] of struct) {
      db.salary.push({ empId, code, amount, effectiveFrom: joinedLongAgo, effectiveTo: null });
    }
  }

  const e = (id: number) => db.employees[id - 1];
  // Story cases the demo should show:
  Object.assign(e(4), { joinDate: day(12), activeFrom: day(12) });                       // joined mid-month -> prorated
  Object.assign(e(9), { joinDate: day(20), activeFrom: day(20) });
  Object.assign(e(6), { statusCode: 'OFFBOARD', activeTo: day(18) });                     // left mid-month
  e(7).payMethod = { mode: 'CSH', bank: null, iban: null, c3: null };                     // paid in cash
  e(7).wps = { required: 'N', status: 'NOT_REQUIRED', mode: 'NOT_REQUIRED', contractSalary: 1500 };
  e(11).payMethod = null;                                                                 // no payment method
  e(13).wps.status = 'SETUP_PENDING';                                                     // WPS not ready
  e(15).molId = null;                                                                     // MOL number missing
  db.salary = db.salary.filter((s) => s.empId !== 17);                                    // contract salary fallback
  e(17).wps.contractSalary = 1800;
  for (const id of [19, 20]) Object.assign(e(id), { statusCode: 'ONBOARDING', activeFrom: null, joinDate: day(25) });
  for (const id of [21, 22]) Object.assign(e(id), { workerType: 'SUBCONTRACT', supplier: 'Falcon Manpower Supply' });
  e(23).wps.status = 'BLOCKED';

  // Charges (bike damage, traffic fines, Salik) and loans
  let cid = 1;
  const charge = (empId: number, type: string, amount: number, due: string, n = 1) =>
    db.charges.push({ id: cid++, empId, type, installmentNo: n, dueDate: due, amount, status: 'PENDING' });
  charge(2, 'TRAFFIC_FINE', 400, day(5));
  charge(3, 'BIKE_DAMAGE', 250, day(10, prev), 1);
  charge(3, 'BIKE_DAMAGE', 250, day(10), 2);
  charge(5, 'SALIK', 85, day(28));
  charge(8, 'BIKE_DAMAGE', 1800, day(3));            // too big -> deferred by the 50% cap
  charge(10, 'UNIFORM', 120, day(1));
  charge(12, 'TRAFFIC_FINE', 600, day(15));

  db.loans.push(
    { loanId: 1, loanNo: 'LOAN-2026-000041', empId: 2, type: 'SALARY_ADVANCE', amount: 1500, emi: 500, paid: 500, status: 'ACTIVE', deductedMonths: [] },
    { loanId: 2, loanNo: 'LOAN-2026-000057', empId: 8, type: 'PERSONAL', amount: 3000, emi: 750, paid: 0, status: 'ACTIVE', deductedMonths: [] },
    { loanId: 3, loanNo: 'LOAN-2026-000063', empId: 14, type: 'VISA_COST', amount: 2400, emi: 400, paid: 1200, status: 'ACTIVE', deductedMonths: [] },
  );

  // Last month already paid, so history and payslips have something in them.
  const last = createRun(db, 1, prev, '803320101', 'HR.MANAGER');
  calculateRun(db, last.runId, 'HR.MANAGER');
  approveRun(db, last.runId, 'FINANCE.HEAD');
  postRun(db, last.runId, 'FINANCE.HEAD');

  return db;
}
