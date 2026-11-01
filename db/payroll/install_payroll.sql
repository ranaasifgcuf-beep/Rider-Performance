-- ============================================================
-- Payroll + WPS module and HRMS web API -- install / upgrade.
-- Run in SQL Developer / SQLcl / SQL Workshop (script mode) as the
-- application schema owner, AFTER scripts/deploy_full.sql.
--
--   @db/payroll/install_payroll.sql
--
-- Needs: EXECUTE on DBMS_CRYPTO (already required by sec_auth_pkg).
-- ============================================================
whenever sqlerror exit failure

prompt ---- tables
@@../tables/hr_pay_components.sql
@@../tables/hr_emp_salary_lines.sql
@@../tables/hr_payroll_runs.sql
@@../tables/hr_payroll_lines.sql
@@../tables/hr_payroll_line_items.sql
@@../tables/hr_wps_routing_codes.sql
@@../tables/hr_api_sessions.sql

prompt ---- constraints and indexes
@@../constraints/hr_payroll_fk.sql
@@../indexes/ix_payroll_objects.sql

whenever sqlerror continue
prompt ---- packages
@@../packages/hr_payroll_pkg.pks
@@../packages/hr_payroll_pkg.pkb
@@../packages/hrms_api_pkg.pks
@@../packages/hrms_api_pkg.pkb
show errors package body hr_payroll_pkg
show errors package body hrms_api_pkg

prompt ---- reference data
@@seed_payroll.sql

prompt ---- REST endpoints (edit web_origin inside first)
@@../ords/hrms_api_ords.sql

prompt Done. Grant PAYROLL_* permissions to roles and SEC_USER_ORGS rows to users.
