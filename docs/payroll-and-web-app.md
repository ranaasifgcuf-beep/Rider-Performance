# Payroll + WPS module and the HRMS web app

This closes gap #1 in `gap-analysis.md` (no payroll engine). It also adds a friendly web
front-end (`web/`) over an ORDS REST API.

```
 web/ (React, static)  ──HTTPS + Bearer token──▶  ORDS module hrms.v1
                                                      │ one-line handlers
                                                      ▼
                                              hrms_api_pkg  (auth, perms, org scope, JSON)
                                                      │
                                                      ▼
                                              hr_payroll_pkg (engine + WPS SIF)
                                                      │ reads / posts to
     HR_EMPLOYEES · HR_EMP_STATUS_HIST · HR_EMP_LEGAL_PROFILE · HR_EMP_PAY_MODES
     HR_EMP_IDENTIFIERS · HR_EMP_CHARGES(+_INSTALLMENTS) · HR_EMP_LOANS(+_TXNS)
```

## New objects

| Object | Purpose |
|---|---|
| `HR_PAY_COMPONENTS` | Earnings and deductions master (BASIC, HOUSING, INCENTIVE, FINE, ...). Each is FIXED or VARIABLE for WPS and has a prorate flag. |
| `HR_EMP_SALARY_LINES` | Effective-dated salary structure per employee |
| `HR_PAYROLL_RUNS` | One run per company (legal org) per month. Status DRAFT → CALCULATED → APPROVED → POSTED (or CANCELLED). |
| `HR_PAYROLL_LINES` | One payslip per employee per run |
| `HR_PAYROLL_LINE_ITEMS` | Payslip breakdown, linked to the source charge installment or loan |
| `HR_WPS_ROUTING_CODES` | Bank/C3 agent routing codes, looked up from the IBAN bank code |
| `HR_API_SESSIONS` | Web sessions. Stores only the SHA-256 of the token. |
| `hr_payroll_pkg` | The engine: create, calculate, approve, reopen, post, cancel, line edits, `generate_sif` |
| `hrms_api_pkg` + `db/ords/hrms_api_ords.sql` | The REST API |

## Install

1. Edit `web_origin` at the top of `db/ords/hrms_api_ords.sql`.
2. REST-enable the schema once, if it isn't already (snippet in that file's header).
3. Run `@db/payroll/install_payroll.sql` as the schema owner.
4. Grant `PAYROLL_VIEW`, `PAYROLL_PROCESS`, `PAYROLL_APPROVE` and `PAYROLL_SALARY_EDIT` to
   roles. Make sure users have `SEC_USER_ORGS` rows for the companies they run payroll for,
   and `SEC_USER_PROJECTS` rows for the riders they can see.
5. **Before the first real WPS file:**
   - put real 9-digit routing codes into `HR_WPS_ROUTING_CODES` and set `IS_ACTIVE='Y'`;
   - fill `HR_ORGS.WPS_EMPLOYER_ID`;
   - store each rider's MOL personal number in `HR_EMP_IDENTIFIERS`, using an `ID_TYPE` listed
     in `hr_payroll_pkg.c_sif_id_types` (by default `MOL_PERSON_CODE`, `LABOUR_CARD` or
     `WORK_PERMIT`; change the constant to match your doc type codes);
   - have your bank confirm the SIF layout. Banks differ slightly.

## Payroll rules (in plain words)

- **Who is paid:** riders whose legal profile company is the run's company, with worker type
  DIRECT and at least one ACTIVE day in the month. Subcontract riders are paid by their
  supplier.
- **Days:** paid days = ACTIVE days in the month − unpaid days (entered per payslip). Fixed
  components are prorated on calendar days. Variable components are not prorated.
- **Salary source:** `HR_EMP_SALARY_LINES`. If none is set up, `WPS_CONTRACT_SALARY` is used
  as BASIC and the payslip is flagged.
- **Deductions:** charge installments due by month end (oldest first, whole installments
  only), one-time charges with no installment plan, then loan EMIs (may be partial). Together
  these are capped at **50% of gross** (`c_max_deduction_pct`). The rest stays open for next
  month and is never lost. Manual fines and adjustments are not capped, but can never take net
  pay below zero.
- **No double-dipping:** an installment that another live run has already claimed is skipped.
  Only one live run is allowed per company and month (unique index). An employee is never in
  two live runs for the same month.
- **Holds:** a held salary stays out of the WPS file and its deductions are not consumed on
  posting.
- **WPS file:** includes riders who need WPS, have WPS status ACTIVE, are paid by BANK or C3,
  and have a MOL number, routing code and account. Riders with any of these missing are
  **left out and flagged**, so they don't block everyone else. Cash riders are listed
  separately. On each EDR line, deductions come off fixed income first, so fixed + variable =
  net pay, and the SCR total equals the sum of the EDR lines.
- **Posting** (after the bank accepts the file) marks installments `PROCESSED` with the run
  number, sets `PAYROLL_PROCESSED_YN` on one-time charges, inserts `PAYROLL_DEDUCTION` loan
  transactions, and completes fully repaid loans. Before posting, it re-checks that nothing
  changed since approval.
- **Audit:** every create, calculate, edit, approve, post and cancel action, and every salary
  change, is written to `SEC_AUDIT_LOG` (module `PAYROLL`) with the real user, not the ORDS
  database user.

## API security

- Login uses the existing `sec_auth_pkg.authenticate` and returns a random 256-bit token.
  Sessions last 12 hours.
- After 5 failed logins in 15 minutes the account is temporarily blocked (HTTP 429).
- Every procedure checks the permission and company scope itself (`SEC_USER_ORGS`). Employee
  visibility follows `SEC_USER_PROJECTS`. This is defense in depth, not only UI gating.
- IBANs and card numbers are masked in API responses.

## Not yet covered

- Leave and attendance feeding unpaid days automatically (they are entered by hand for now).
- Rider performance incentives. The `INCENTIVE` component is ready for a future import from
  orders/KPI data.
- End-of-service gratuity and final settlement.
- APEX pages for payroll. The web app is the UI for payroll today. APEX can call the same
  `hr_payroll_pkg` procedures if wanted.
