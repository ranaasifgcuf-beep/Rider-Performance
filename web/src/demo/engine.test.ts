import { describe, expect, it } from 'vitest';
import * as E from './engine';
import { buildSeed, currentMonth } from './seed';

const TODAY = new Date(2026, 10, 15); // 15 Nov 2026
const MONTH = currentMonth(TODAY);    // 2026-11 (30 days)

function freshRun() {
  const db = buildSeed(TODAY);
  const run = E.createRun(db, 1, MONTH, undefined, 'TEST');
  E.calculateRun(db, run.runId, 'TEST');
  const line = (empId: number) => db.lines.find((l) => l.runId === run.runId && l.empId === empId)!;
  const items = (empId: number) => db.items.filter((i) => i.lineId === line(empId).lineId);
  return { db, run, line, items };
}

describe('payroll calculation', () => {
  it('pays a full month from the salary structure', () => {
    const { line } = freshRun();
    const l = line(1); // 1500 + 500 + 300 + 200
    expect(l.paidDays).toBe(30);
    expect(l.gross).toBe(2500);
    expect(l.net).toBe(2500);
    expect(l.warnings).toBeNull();
  });

  it('prorates fixed pay for a mid-month joiner but not variable pay', () => {
    const { line, items } = freshRun();
    const l = line(4); // joined on the 12th -> 19 of 30 days
    expect(l.eligibleDays).toBe(19);
    expect(items(4).find((i) => i.code === 'BASIC')!.amount).toBe(950); // 1500*19/30
  });

  it('leaves out people who are not active, subcontractors and other companies', () => {
    const { db, run } = freshRun();
    const inRun = new Set(db.lines.filter((l) => l.runId === run.runId).map((l) => l.empId));
    expect(inRun.has(19)).toBe(false); // onboarding
    expect(inRun.has(21)).toBe(false); // subcontract
    expect(inRun.has(25)).toBe(false); // company 2
    expect(inRun.has(6)).toBe(true);   // left on the 18th: still paid 18 days
  });

  it('falls back to the WPS contract salary when no structure exists', () => {
    const { line } = freshRun();
    expect(line(17).gross).toBe(1800);
    expect(line(17).warnings).toContain('using WPS contract salary');
  });

  it('caps system deductions at 50% of gross and defers the rest', () => {
    const { line, items } = freshRun();
    // rider 8: gross 2500 with 300 accommodation deduction; cap 1250
    // -> bike charge 1800 deferred, loan EMI 750 taken
    const charge = items(8).find((i) => i.code === 'CHARGE')!;
    expect(charge.amount).toBe(0);
    expect(charge.deferred).toBe(1800);
    expect(items(8).find((i) => i.code === 'LOAN_EMI')!.amount).toBe(750);
    expect(line(8).net).toBe(1450);
    expect(line(8).warnings).toContain('moved to next month');
  });

  it('includes overdue installments from earlier months', () => {
    const { items } = freshRun();
    // rider 3: installment 1 was due last month and was deducted there; installment 2 is this month
    const charges = items(3).filter((i) => i.code === 'CHARGE');
    expect(charges).toHaveLength(1);
    expect(charges[0].amount).toBe(250);
  });

  it('keeps manual items and unpaid days when recalculating', () => {
    const { db, run, line, items } = freshRun();
    E.addManualItem(db, line(1).lineId, 'BONUS', 300, 'Top rider');
    E.setUnpaidDays(db, line(1).lineId, 3);
    E.calculateRun(db, run.runId, 'TEST');
    expect(items(1).some((i) => i.manual && i.code === 'BONUS')).toBe(true);
    expect(line(1).unpaidDays).toBe(3);
    expect(line(1).paidDays).toBe(27);
    expect(line(1).gross).toBe(2250 + 300); // 2500 * 27/30 + bonus
  });

  it('refuses a manual deduction bigger than earnings and leaves data unchanged', () => {
    const { db, line } = freshRun();
    const before = line(1).net;
    expect(() => E.addManualItem(db, line(1).lineId, 'FINE', 99999)).toThrow(E.RuleError);
    expect(line(1).net).toBe(before);
    expect(db.items.filter((i) => i.lineId === line(1).lineId && i.manual)).toHaveLength(0);
  });

  it('flags WPS problems in plain words', () => {
    const { line } = freshRun();
    expect(line(11).warnings).toContain('No payment method on file');
    expect(line(13).warnings).toContain('WPS status is SETUP PENDING');
    expect(line(15).warnings).toContain('MOL personal number missing');
    expect(line(15).inSif).toBe(false); // left out of the WPS file, not blocking it
    expect(line(7).inSif).toBe(false); // cash
  });

  it('blocks a second live run for the same company and month', () => {
    const { db } = freshRun();
    expect(() => E.createRun(db, 1, MONTH, undefined, 'TEST')).toThrow(/already exists/);
  });
});

describe('lifecycle and WPS file', () => {
  it('posts deductions once and builds a consistent SIF', () => {
    const { db, run, line } = freshRun();
    expect(() => E.generateSif(db, run.runId)).toThrow(/while it is CALCULATED/);
    E.approveRun(db, run.runId, 'BOSS');
    const { fileName, content } = E.generateSif(db, run.runId, new Date(2026, 11, 1, 9, 5, 7));

    const rows = content.trim().split('\r\n');
    const edr = rows.filter((r) => r.startsWith('EDR'));
    const scr = rows[rows.length - 1].split(',');
    expect(fileName).toBe('1000012345678261201090507.SIF');
    expect(scr[0]).toBe('SCR');
    expect(scr[5]).toBe('112026');
    expect(Number(scr[6])).toBe(edr.length);

    // fixed + variable on every EDR equals the net actually paid
    const total = edr.reduce((s, r) => {
      const f = r.split(',');
      return s + Number(f[7]) + Number(f[8]);
    }, 0);
    expect(total.toFixed(2)).toBe(scr[7]);
    expect(edr.every((r) => r.split(',')[1].length === 14)).toBe(true);
    expect(edr.some((r) => r.includes(String(line(15).iban)))).toBe(false); // MOL missing -> not in file

    E.postRun(db, run.runId, 'BOSS');
    expect(db.loans.find((l) => l.loanId === 2)!.paid).toBe(1500); // October (seed) + November
    expect(db.charges.find((c) => c.id === 6)!.status).toBe('PROCESSED');   // rider 10 uniform
    expect(db.charges.find((c) => c.id === 5)!.status).toBe('PENDING');     // rider 8 deferred
    expect(line(8).net).toBe(1450);
  });

  it('does not consume deductions for salaries on hold', () => {
    const { db, run, line } = freshRun();
    E.setHold(db, line(10).lineId, true, 'Bike not returned');
    E.approveRun(db, run.runId, 'BOSS');
    E.postRun(db, run.runId, 'BOSS');
    expect(db.charges.find((c) => c.id === 6)!.status).toBe('PENDING');
  });

  it('requires a reason to cancel and to hold', () => {
    const { db, run, line } = freshRun();
    expect(() => E.cancelRun(db, run.runId, ' ')).toThrow(/reason/);
    expect(() => E.setHold(db, line(1).lineId, true, '')).toThrow(/reason/);
  });
});
