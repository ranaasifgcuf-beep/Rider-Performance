# Rider HRMS — web front-end

A simple, mobile-friendly web app on top of the Oracle HRMS schema. It sits next to the APEX
app and does not replace it.

- **Home**: this month's payroll status per company, headcount, and the things that need
  attention (no payment method, not WPS-ready, no salary, IDs expiring).
- **People**: search riders by name, code or mobile. Each profile shows payment method, WPS
  status, salary structure (editable), payslips, loans and charges.
- **Payroll**: a guided flow of **Prepare → Check → Approve → Pay**.
  - One click gathers everyone ACTIVE this month, with their salary, charges and loan EMIs.
  - Tap a rider to add a bonus, incentive or fine, set unpaid days, or hold the salary.
  - Plain-language notes flag problems ("MOL personal number missing", "AED 1800.00 of
    deductions moved to next month (50% salary cap)", and so on).
  - Approve, download the **WPS SIF file**, then **Mark as paid**, which records charges and
    EMIs as recovered.
  - Printable payslips.

## Try it now (demo mode)

```bash
cd web
npm install
npm run dev
```

With no server configured, the app runs fully in the browser on **sample data**. Any
username and password works. The demo uses `src/demo/engine.ts`, a TypeScript mirror of
`db/packages/hr_payroll_pkg.pkb`, so it follows the same rules as the database.

## Connect to your Oracle database

1. Install the backend: run `db/payroll/install_payroll.sql` (see `docs/payroll-and-web-app.md`).
2. Point the app at ORDS. Use **one** of these:
   - at build time: `VITE_API_BASE=https://<host>/ords/<alias>/hrms/v1 npm run build`
   - at run time: on the sign-in screen, open **Connect to your database** and paste the URL.
3. Sign in with the same username and password as the APEX app.

## Build and host

```bash
npm run build
```

`dist/` is a static site with relative paths and hash routing. Host it anywhere: OCI Object
Storage, Nginx, Netlify, or an APEX/ORDS static-files path. Add that site's origin to
`web_origin` in `db/ords/hrms_api_ords.sql` so the browser may call the API (CORS).

## Checks

```bash
npm test          # payroll rules: proration, 50% cap, holds, posting, SIF totals
npm run build     # type-check + production build
```
