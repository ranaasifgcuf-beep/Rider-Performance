-- ============================================================
-- Reference data for the payroll module. Safe to re-run (MERGE).
-- ============================================================

merge into hr_pay_components t
using (
    --       code          name                          type        wps         prorate system manual struct seq
    select 'BASIC'      c, 'Basic salary'           n, 'EARNING'   t, 'FIXED'    w, 'Y' p, 'N' s, 'N' m, 'Y' st, 10  q from dual union all
    select 'HOUSING',      'Housing allowance',        'EARNING',     'FIXED',      'Y',    'N',    'N',    'Y',     20    from dual union all
    select 'TRANSPORT',    'Transport allowance',      'EARNING',     'FIXED',      'Y',    'N',    'N',    'Y',     30    from dual union all
    select 'FOOD',         'Food allowance',           'EARNING',     'FIXED',      'Y',    'N',    'N',    'Y',     40    from dual union all
    select 'MOBILE',       'Mobile allowance',         'EARNING',     'FIXED',      'Y',    'N',    'N',    'Y',     50    from dual union all
    select 'OTHER_ALW',    'Other allowance',          'EARNING',     'FIXED',      'Y',    'N',    'N',    'Y',     60    from dual union all
    select 'FIXED_INCENTIVE','Fixed monthly incentive','EARNING',     'VARIABLE',   'N',    'N',    'N',    'Y',     90    from dual union all
    select 'OVERTIME',     'Overtime',                 'EARNING',     'VARIABLE',   'N',    'N',    'Y',    'N',     100   from dual union all
    select 'INCENTIVE',    'Delivery incentive',       'EARNING',     'VARIABLE',   'N',    'N',    'Y',    'N',     110   from dual union all
    select 'BONUS',        'Bonus',                    'EARNING',     'VARIABLE',   'N',    'N',    'Y',    'N',     120   from dual union all
    select 'ARREARS',      'Arrears / back pay',       'EARNING',     'VARIABLE',   'N',    'N',    'Y',    'N',     130   from dual union all
    select 'ACCOM_DED',    'Accommodation deduction',  'DEDUCTION',   null,         'N',    'N',    'N',    'Y',     200   from dual union all
    select 'FINE',         'Fine / penalty',           'DEDUCTION',   null,         'N',    'N',    'Y',    'N',     210   from dual union all
    select 'OTHER_DED',    'Other deduction',          'DEDUCTION',   null,         'N',    'N',    'Y',    'N',     220   from dual union all
    select 'CHARGE',       'Charges (bike, fines, damages)', 'DEDUCTION', null,     'N',    'Y',    'N',    'N',     300   from dual union all
    select 'LOAN_EMI',     'Loan / advance EMI',       'DEDUCTION',   null,         'N',    'Y',    'N',    'N',     310   from dual
) s
on (t.component_code = s.c)
when matched then update set
    t.component_name = s.n, t.component_type = s.t, t.wps_income_type = s.w,
    t.prorate_yn = s.p, t.is_system_yn = s.s, t.allow_manual_yn = s.m,
    t.in_salary_structure_yn = s.st, t.seq_no = s.q, t.updated_by = user, t.updated_dt = systimestamp
when not matched then insert
    (component_code, component_name, component_type, wps_income_type, prorate_yn,
     is_system_yn, allow_manual_yn, in_salary_structure_yn, seq_no, created_by)
    values (s.c, s.n, s.t, s.w, s.p, s.s, s.m, s.st, s.q, user);

-- Permissions used by hrms_api_pkg (grant them to roles in the APEX
-- Roles & Permissions page, or with SEC_ROLE_PERMS inserts).
merge into sec_modules t
using (select 'PAYROLL' c, 'Payroll' n from dual) s
on (t.module_code = s.c)
when not matched then insert (module_code, module_name, icon_css, display_order, created_by)
    values (s.c, s.n, 'fa-money', 60, user);

merge into sec_perms t
using (
    select 'PAYROLL_VIEW'        c, 'View payroll runs and payslips'              n from dual union all
    select 'PAYROLL_PROCESS',       'Create / calculate payroll, edit payslips'      from dual union all
    select 'PAYROLL_APPROVE',       'Approve and post payroll, download WPS file'    from dual union all
    select 'PAYROLL_SALARY_EDIT',   'Change employee salary structure'               from dual
) s
on (t.perm_code = s.c)
when not matched then insert (perm_code, perm_name, module_id, is_active)
    values (s.c, s.n, (select module_id from sec_modules where module_code = 'PAYROLL'), 'Y');

-- WPS routing codes (agent IDs). BANK_CODE = the 3 digits after "AE" + check
-- digits in the IBAN (positions 5-7). These are EXAMPLES - replace the
-- ROUTING_CODE values with the 9-digit agent IDs from your bank / exchange
-- house before generating a real SIF file.
merge into hr_wps_routing_codes t
using (
    select 'BANK' m, '033' b, 'Emirates NBD (example - verify)'  a, '000000000' r from dual union all
    select 'BANK',   '035',   'First Abu Dhabi Bank (example - verify)', '000000000' from dual union all
    select 'C3',     null,    'C3 Pay card (example - verify)',          '000000000' from dual
) s
on (t.pay_mode_code = s.m and nvl(t.bank_code, '-') = nvl(s.b, '-'))
when not matched then insert (pay_mode_code, bank_code, agent_name, routing_code, is_active, created_by)
    values (s.m, s.b, s.a, s.r, 'N', user);   -- inactive until you put the real code in

commit;
