create or replace package body hr_payroll_pkg as

    g_actor varchar2(100);

    c_err constant pls_integer := -20500;

    -- =====================================================================
    -- helpers
    -- =====================================================================
    procedure raise_err(p_msg in varchar2) is
    begin
        raise_application_error(c_err, p_msg);
    end raise_err;

    procedure set_actor(p_username in varchar2) is
    begin
        g_actor := upper(substr(p_username, 1, 100));
    end set_actor;

    function actor return varchar2 is
    begin
        return coalesce(g_actor, sys_context('APEX$SESSION','APP_USER'), user);
    end actor;

    function now_dxb return timestamp is
    begin
        return cast(systimestamp at time zone 'Asia/Dubai' as timestamp);
    end now_dxb;

    procedure audit(p_action in varchar2, p_key in varchar2, p_details in varchar2) is
    begin
        -- Written directly (not via sec_pkg.audit) so the REST API actor is
        -- recorded instead of the ORDS database user. Same transaction as the
        -- change itself, so the log only ever shows changes that committed.
        insert into sec_audit_log (module, action, record_key, details, changed_by)
        values ('PAYROLL', p_action, p_key, substr(p_details, 1, 4000), actor);
    end audit;

    procedure add_warning(p_list in out nocopy varchar2, p_msg in varchar2) is
    begin
        if p_list is null then
            p_list := p_msg;
        elsif length(p_list) + length(p_msg) + 2 <= 2000 then
            p_list := p_list || '; ' || p_msg;
        end if;
    end add_warning;

    function fmt_amt(p_amount in number) return varchar2 is
    begin
        return to_char(nvl(p_amount, 0), 'FM9999999990.00');
    end fmt_amt;

    function lock_run(p_run_id in number) return hr_payroll_runs%rowtype is
        l_run hr_payroll_runs%rowtype;
    begin
        select * into l_run
          from hr_payroll_runs
         where run_id = p_run_id
           for update;
        return l_run;
    exception
        when no_data_found then
            raise_err('Payroll run ' || p_run_id || ' was not found.');
    end lock_run;

    procedure require_status(p_run in hr_payroll_runs%rowtype, p_allowed in varchar2, p_action in varchar2) is
    begin
        if instr(',' || p_allowed || ',', ',' || p_run.status || ',') = 0 then
            raise_err('Cannot ' || p_action || ' run ' || p_run.run_no
                      || ' while it is ' || p_run.status || '.');
        end if;
    end require_status;

    function lock_run_for_line(p_line_id in number) return hr_payroll_runs%rowtype is
        l_run_id number;
    begin
        select run_id into l_run_id from hr_payroll_lines where line_id = p_line_id;
        return lock_run(l_run_id);
    exception
        when no_data_found then
            raise_err('Payroll line ' || p_line_id || ' was not found.');
    end lock_run_for_line;

    -- =====================================================================
    -- salary structure
    -- =====================================================================
    procedure set_salary_component (
        p_emp_id         in number,
        p_component_code in varchar2,
        p_amount         in number,
        p_effective_from in date default trunc(sysdate,'MM'),
        p_remarks        in varchar2 default null
    ) is
        l_cnt  number;
        l_from date := trunc(nvl(p_effective_from, sysdate));
        l_code hr_pay_components.component_code%type := upper(trim(p_component_code));
    begin
        if p_amount is null or p_amount < 0 then
            raise_err('Amount must be zero or more.');
        end if;

        select count(*) into l_cnt
          from hr_pay_components
         where component_code = l_code
           and is_active = 'Y'
           and in_salary_structure_yn = 'Y';
        if l_cnt = 0 then
            raise_err('"' || l_code || '" is not a salary component you can set up.');
        end if;

        select count(*) into l_cnt from hr_employees where emp_id = p_emp_id;
        if l_cnt = 0 then
            raise_err('Employee ' || p_emp_id || ' was not found.');
        end if;

        -- Future-dated rows from this date on are superseded by the new value.
        delete from hr_emp_salary_lines
         where emp_id = p_emp_id
           and component_code = l_code
           and effective_from >= l_from;

        update hr_emp_salary_lines
           set effective_to = l_from - 1,
               updated_by   = actor,
               updated_dt   = now_dxb
         where emp_id = p_emp_id
           and component_code = l_code
           and effective_from < l_from
           and (effective_to is null or effective_to >= l_from);

        if p_amount > 0 then
            insert into hr_emp_salary_lines (emp_id, component_code, amount, effective_from, remarks, created_by, created_dt)
            values (p_emp_id, l_code, round(p_amount, 2), l_from, p_remarks, actor, now_dxb);
        end if;

        audit('SALARY_SET', 'EMP:' || p_emp_id,
              l_code || '=' || fmt_amt(p_amount) || ' from ' || to_char(l_from, 'YYYY-MM-DD'));
    end set_salary_component;

    -- =====================================================================
    -- totals
    -- =====================================================================
    procedure refresh_run_totals(p_run_id in number) is
    begin
        update hr_payroll_runs r
           set (emp_count, hold_count, warning_count, total_gross, total_deductions, total_net) = (
                   select count(*),
                          count(case when l.hold_yn = 'Y' then 1 end),
                          count(case when l.warnings is not null then 1 end),
                          nvl(sum(l.gross_earnings), 0),
                          nvl(sum(l.total_deductions), 0),
                          nvl(sum(case when l.hold_yn = 'N' then l.net_pay end), 0)
                     from hr_payroll_lines l
                    where l.run_id = r.run_id),
               updated_by = actor,
               updated_dt = now_dxb
         where r.run_id = p_run_id;
    end refresh_run_totals;

    -- =====================================================================
    -- line calculation
    -- =====================================================================
    procedure insert_item (
        p_line_id      in number,
        p_code         in varchar2,
        p_type         in varchar2,
        p_wps_type     in varchar2,
        p_desc         in varchar2,
        p_base         in number,
        p_amount       in number,
        p_deferred     in number default 0,
        p_source_table in varchar2 default null,
        p_source_id    in number default null
    ) is
    begin
        insert into hr_payroll_line_items (
            line_id, component_code, item_type, wps_income_type, description,
            base_amount, amount, deferred_amount, source_table_name, source_row_id,
            manual_yn, created_by, created_dt)
        values (
            p_line_id, p_code, p_type, p_wps_type, substr(p_desc, 1, 500),
            p_base, round(p_amount, 2), round(nvl(p_deferred, 0), 2), p_source_table, p_source_id,
            'N', actor, now_dxb);
    end insert_item;

    -- True when the source row is already claimed by another live, not yet
    -- posted run (so an unposted October run and a November run never both
    -- deduct the same installment).
    function claimed_elsewhere(p_run_id in number, p_table in varchar2, p_row_id in number) return boolean is
        l_cnt number;
    begin
        select count(*) into l_cnt
          from hr_payroll_line_items i
          join hr_payroll_lines l on l.line_id = i.line_id
          join hr_payroll_runs  r on r.run_id  = l.run_id
         where i.source_table_name = p_table
           and i.source_row_id     = p_row_id
           and i.amount > 0
           and r.run_id <> p_run_id
           and r.status in ('DRAFT','CALCULATED','APPROVED');
        return l_cnt > 0;
    end claimed_elsewhere;

    procedure recalc_line(p_line_id in number) is
        l_line      hr_payroll_lines%rowtype;
        l_run       hr_payroll_runs%rowtype;
        l_warn      varchar2(2000);
        l_has_struct boolean := false;
        l_amt       number;
        l_gross     number;
        l_fixed     number;
        l_var       number;
        l_ded       number;
        l_available number;
        l_take      number;
        l_deferred  number := 0;
        l_pending_other number;

        l_pay_mode  hr_emp_pay_modes.pay_mode_code%type;
        l_bank      hr_emp_pay_modes.bank_name%type;
        l_iban      hr_emp_pay_modes.iban_no%type;
        l_c3        hr_emp_pay_modes.c3_card_no%type;
        l_routing   hr_wps_routing_codes.routing_code%type;
        l_wps_id    hr_emp_identifiers.id_no%type;

        l_wps_req   hr_emp_legal_profile.wps_required_yn%type;
        l_wps_stat  hr_emp_legal_profile.wps_status%type;
        l_wps_mode  hr_emp_legal_profile.default_wps_clearing_mode%type;
        l_contract  hr_emp_legal_profile.wps_contract_salary%type;
        l_in_sif    varchar2(1) := 'N';
    begin
        select * into l_line from hr_payroll_lines where line_id = p_line_id;
        select * into l_run  from hr_payroll_runs  where run_id  = l_line.run_id;

        delete from hr_payroll_line_items where line_id = p_line_id and manual_yn = 'N';

        if l_line.unpaid_days > l_line.eligible_days then
            l_line.unpaid_days := l_line.eligible_days;
        end if;
        l_line.paid_days := greatest(l_line.eligible_days - l_line.unpaid_days, 0);

        if l_line.eligible_days = 0 then
            add_warning(l_warn, 'Not active this month (kept only because of manual items)');
        end if;

        -- ---- legal / WPS profile ----------------------------------------
        begin
            select wps_required_yn, wps_status, default_wps_clearing_mode, wps_contract_salary
              into l_wps_req, l_wps_stat, l_wps_mode, l_contract
              from hr_emp_legal_profile
             where emp_id = l_line.emp_id;
        exception
            when no_data_found then null;
        end;

        -- ---- payment method ---------------------------------------------
        begin
            select pay_mode_code, bank_name, iban_no, c3_card_no
              into l_pay_mode, l_bank, l_iban, l_c3
              from (select pm.*
                      from hr_emp_pay_modes pm
                     where pm.emp_id = l_line.emp_id
                       and pm.is_active = 'Y'
                       and pm.effective_from <= l_run.period_end
                       and (pm.effective_to is null or pm.effective_to >= l_run.period_start)
                     order by case pm.is_primary when 'Y' then 0 else 1 end, pm.effective_from desc)
             where rownum = 1;
        exception
            when no_data_found then null;
        end;

        l_iban := upper(replace(l_iban, ' '));

        if l_pay_mode = 'BANK' then
            begin
                select routing_code into l_routing
                  from (select routing_code from hr_wps_routing_codes
                         where pay_mode_code = 'BANK' and is_active = 'Y'
                           and bank_code = substr(l_iban, 5, 3)
                         order by routing_id)
                 where rownum = 1;
            exception
                when no_data_found then null;
            end;
        elsif l_pay_mode = 'C3' then
            begin
                select routing_code into l_routing
                  from (select routing_code from hr_wps_routing_codes
                         where pay_mode_code = 'C3' and is_active = 'Y'
                         order by routing_id)
                 where rownum = 1;
            exception
                when no_data_found then null;
            end;
        end if;

        -- ---- MOL personal number ----------------------------------------
        begin
            select id_no into l_wps_id
              from (select i.id_no
                      from hr_emp_identifiers i
                     where i.emp_id = l_line.emp_id
                       and i.status = 'ACTIVE'
                       and instr(',' || c_sif_id_types || ',', ',' || i.id_type || ',') > 0
                     order by instr(',' || c_sif_id_types || ',', ',' || i.id_type || ','),
                              case i.is_primary when 'Y' then 0 else 1 end)
             where rownum = 1;
        exception
            when no_data_found then null;
        end;

        -- ---- earnings / fixed deductions from the salary structure ---------
        for c in (
            select s.component_code, s.amount, pc.component_name, pc.component_type,
                   pc.wps_income_type, pc.prorate_yn
              from (select s.*,
                           row_number() over (partition by s.component_code
                                              order by s.effective_from desc) rn
                      from hr_emp_salary_lines s
                     where s.emp_id = l_line.emp_id
                       and s.effective_from <= l_run.period_end
                       and (s.effective_to is null or s.effective_to >= l_run.period_start)) s
              join hr_pay_components pc on pc.component_code = s.component_code
             where s.rn = 1
               and pc.is_active = 'Y'
             order by pc.seq_no
        ) loop
            l_has_struct := true;
            if l_line.paid_days = 0 then
                l_amt := 0;
            elsif c.prorate_yn = 'Y' and l_line.paid_days < l_line.days_in_period then
                l_amt := round(c.amount * l_line.paid_days / l_line.days_in_period, 2);
            else
                l_amt := c.amount;
            end if;

            insert_item(p_line_id, c.component_code, c.component_type, c.wps_income_type,
                        c.component_name
                        || case when l_amt <> c.amount
                                then ' (' || l_line.paid_days || ' of ' || l_line.days_in_period || ' days)' end,
                        c.amount, l_amt);
        end loop;

        if not l_has_struct then
            if nvl(l_contract, 0) > 0 then
                l_amt := case when l_line.paid_days >= l_line.days_in_period then l_contract
                              else round(l_contract * l_line.paid_days / l_line.days_in_period, 2) end;
                insert_item(p_line_id, 'BASIC', 'EARNING', 'FIXED',
                            'Basic salary (from WPS contract salary)', l_contract, l_amt);
                add_warning(l_warn, 'No salary structure yet - using WPS contract salary as basic');
            else
                add_warning(l_warn, 'No salary set up');
            end if;
        end if;

        -- ---- how much room is left for system deductions ------------------
        select nvl(sum(case when item_type = 'EARNING'   then amount end), 0),
               nvl(sum(case when item_type = 'DEDUCTION' then amount end), 0)
          into l_gross, l_ded
          from hr_payroll_line_items
         where line_id = p_line_id;

        l_available := greatest(least(round(l_gross * c_max_deduction_pct, 2), l_gross - l_ded), 0);

        -- ---- charge installments due (oldest first, all-or-nothing) --------
        for i in (
            select ci.installment_id, ci.amount, ci.due_dt, ci.installment_no, c.charge_type
              from hr_emp_charge_installments ci
              join hr_emp_charges c on c.emp_charge_id = ci.emp_charge_id
             where c.emp_id = l_line.emp_id
               and ci.status_code = 'PENDING'
               and ci.due_dt <= l_run.period_end
               and c.approval_status = 'APPROVED'
               and c.charge_to_employee_yn = 'Y'
               and c.excluded_from_charge_yn = 'N'
             order by ci.due_dt, ci.installment_id
        ) loop
            if not claimed_elsewhere(l_run.run_id, 'HR_EMP_CHARGE_INSTALLMENTS', i.installment_id) then
                l_take := case when i.amount <= l_available then i.amount else 0 end;
                l_available := l_available - l_take;
                l_deferred  := l_deferred + (i.amount - l_take);
                insert_item(p_line_id, 'CHARGE', 'DEDUCTION', null,
                            initcap(replace(i.charge_type, '_', ' ')) || ' - installment ' || i.installment_no
                            || ' (due ' || to_char(i.due_dt, 'DD-Mon-YYYY') || ')'
                            || case when l_take = 0 then ' - deferred' end,
                            i.amount, l_take, i.amount - l_take,
                            'HR_EMP_CHARGE_INSTALLMENTS', i.installment_id);
            end if;
        end loop;

        -- ---- one-time charges without an installment plan ------------------
        for c in (
            select c.emp_charge_id, c.amount, c.charge_type, c.charge_ts
              from hr_emp_charges c
             where c.emp_id = l_line.emp_id
               and c.approval_status = 'APPROVED'
               and c.charge_to_employee_yn = 'Y'
               and c.excluded_from_charge_yn = 'N'
               and c.payroll_processed_yn = 'N'
               and c.charge_ts <= l_run.period_end
               and not exists (select 1 from hr_emp_charge_installments ci
                                where ci.emp_charge_id = c.emp_charge_id)
             order by c.charge_ts, c.emp_charge_id
        ) loop
            if not claimed_elsewhere(l_run.run_id, 'HR_EMP_CHARGES', c.emp_charge_id) then
                l_take := case when c.amount <= l_available then c.amount else 0 end;
                l_available := l_available - l_take;
                l_deferred  := l_deferred + (c.amount - l_take);
                insert_item(p_line_id, 'CHARGE', 'DEDUCTION', null,
                            initcap(replace(c.charge_type, '_', ' '))
                            || ' (' || to_char(c.charge_ts, 'DD-Mon-YYYY') || ')'
                            || case when l_take = 0 then ' - deferred' end,
                            c.amount, l_take, c.amount - l_take,
                            'HR_EMP_CHARGES', c.emp_charge_id);
            end if;
        end loop;

        -- ---- loan EMIs (may be partially deducted) -------------------------
        for ln in (
            select v.loan_id, v.loan_no, v.loan_type, v.emi_amount, v.balance_amount
              from hr_emp_loan_v v
             where v.emp_id = l_line.emp_id
               and v.status = 'ACTIVE'
               and v.approval_status = 'APPROVED'
               and nvl(v.start_month, v.issue_dt) <= l_run.period_end
               and v.balance_amount > 0
               and not exists (select 1 from hr_emp_loan_txns t
                                where t.loan_id = v.loan_id
                                  and t.txn_type = 'PAYROLL_DEDUCTION'
                                  and t.payroll_month = l_run.period_month
                                  and t.approval_status not in ('REJECTED','CANCELLED'))
             order by v.issue_dt, v.loan_id
        ) loop
            -- EMIs already sitting in other unposted runs reduce the balance.
            select nvl(sum(i.amount), 0) into l_pending_other
              from hr_payroll_line_items i
              join hr_payroll_lines l on l.line_id = i.line_id
              join hr_payroll_runs  r on r.run_id  = l.run_id
             where i.source_table_name = 'HR_EMP_LOANS'
               and i.source_row_id = ln.loan_id
               and r.run_id <> l_run.run_id
               and r.status in ('DRAFT','CALCULATED','APPROVED');

            l_amt := least(nvl(ln.emi_amount, ln.balance_amount), ln.balance_amount - l_pending_other);
            if l_amt > 0 then
                l_take := least(l_amt, l_available);
                l_available := l_available - l_take;
                l_deferred  := l_deferred + (l_amt - l_take);
                insert_item(p_line_id, 'LOAN_EMI', 'DEDUCTION', null,
                            initcap(replace(ln.loan_type, '_', ' ')) || ' loan ' || ln.loan_no
                            || ' - EMI (balance ' || fmt_amt(ln.balance_amount) || ')'
                            || case when l_take < l_amt then ' - partly deferred' end,
                            l_amt, l_take, l_amt - l_take,
                            'HR_EMP_LOANS', ln.loan_id);
            end if;
        end loop;

        if l_deferred > 0 then
            add_warning(l_warn, 'AED ' || fmt_amt(l_deferred)
                        || ' of deductions moved to next month (50% salary cap)');
        end if;

        -- ---- totals -----------------------------------------------------
        select nvl(sum(case when item_type = 'EARNING' and wps_income_type = 'FIXED'    then amount end), 0),
               nvl(sum(case when item_type = 'EARNING' and nvl(wps_income_type, 'VARIABLE') = 'VARIABLE' then amount end), 0),
               nvl(sum(case when item_type = 'DEDUCTION' then amount end), 0)
          into l_fixed, l_var, l_ded
          from hr_payroll_line_items
         where line_id = p_line_id;

        l_gross := l_fixed + l_var;
        if l_ded > l_gross then
            add_warning(l_warn, 'Deductions are more than earnings - remove an adjustment');
        end if;

        -- ---- WPS / payment readiness --------------------------------------
        if l_pay_mode is null then
            add_warning(l_warn, 'No payment method on file');
        elsif l_pay_mode = 'BANK' and l_iban is null then
            add_warning(l_warn, 'Bank IBAN missing');
        elsif l_pay_mode = 'C3' and l_c3 is null then
            add_warning(l_warn, 'C3 card number missing');
        end if;

        if nvl(l_wps_req, 'Y') = 'Y' and nvl(l_wps_mode, 'INTERNAL_WPS') = 'INTERNAL_WPS' then
            if nvl(l_wps_stat, 'SETUP_PENDING') <> 'ACTIVE' then
                add_warning(l_warn, 'WPS status is ' || replace(nvl(l_wps_stat, 'SETUP_PENDING'), '_', ' ')
                            || ' - not included in the WPS file');
            elsif l_pay_mode in ('BANK','C3') then
                -- Incomplete WPS details leave this person out of the SIF
                -- (pay them another way or fix and recalculate) instead of
                -- blocking the file for everyone else.
                if l_routing is null then
                    add_warning(l_warn, 'WPS routing code not found for this bank / card - not included in the WPS file');
                end if;
                if l_wps_id is null then
                    add_warning(l_warn, 'MOL personal number missing - not included in the WPS file');
                end if;
                if l_routing is not null and l_wps_id is not null
                   and coalesce(case when l_pay_mode = 'C3' then l_c3 end, l_iban) is not null then
                    l_in_sif := 'Y';
                end if;
            end if;
        end if;

        if l_line.hold_yn = 'Y' then
            add_warning(l_warn, 'Salary on hold: ' || l_line.hold_reason);
        end if;

        update hr_payroll_lines
           set unpaid_days       = l_line.unpaid_days,
               paid_days         = l_line.paid_days,
               fixed_earnings    = l_fixed,
               variable_earnings = l_var,
               gross_earnings    = l_gross,
               total_deductions  = l_ded,
               net_pay           = greatest(l_gross - l_ded, 0),
               pay_mode_code     = l_pay_mode,
               bank_name         = l_bank,
               iban_no           = l_iban,
               c3_card_no        = l_c3,
               routing_code      = l_routing,
               wps_employee_id   = l_wps_id,
               wps_mode          = l_wps_mode,
               include_in_sif_yn = l_in_sif,
               warnings          = l_warn,
               updated_by        = actor,
               updated_dt        = now_dxb
         where line_id = p_line_id;
    end recalc_line;

    -- =====================================================================
    -- run lifecycle
    -- =====================================================================
    function create_run (
        p_org_id                in number,
        p_period_month          in date,
        p_employer_routing_code in varchar2 default null,
        p_remarks               in varchar2 default null
    ) return number is
        l_month    date := trunc(p_period_month, 'MM');
        l_org_code hr_orgs.org_code%type;
        l_cnt      number;
        l_routing  hr_payroll_runs.employer_routing_code%type := trim(p_employer_routing_code);
        l_run_no   hr_payroll_runs.run_no%type;
        l_run_id   number;
    begin
        if p_period_month is null then
            raise_err('Pick the payroll month.');
        end if;

        begin
            select org_code into l_org_code from hr_orgs where org_id = p_org_id and is_active = 'Y';
        exception
            when no_data_found then raise_err('Pick an active company.');
        end;

        select count(*) into l_cnt
          from hr_payroll_runs
         where org_id = p_org_id and period_month = l_month and status <> 'CANCELLED';
        if l_cnt > 0 then
            raise_err('A payroll for ' || l_org_code || ' ' || to_char(l_month, 'Mon YYYY')
                      || ' already exists. Open it instead of creating a new one.');
        end if;

        if l_routing is null then
            begin
                select employer_routing_code into l_routing
                  from (select employer_routing_code from hr_payroll_runs
                         where org_id = p_org_id and employer_routing_code is not null
                         order by period_month desc, run_id desc)
                 where rownum = 1;
            exception
                when no_data_found then null;
            end;
        end if;

        select count(*) into l_cnt
          from hr_payroll_runs where org_id = p_org_id and period_month = l_month;

        l_run_no := 'PR-' || l_org_code || '-' || to_char(l_month, 'YYYYMM')
                    || case when l_cnt > 0 then '-' || (l_cnt + 1) end;

        insert into hr_payroll_runs (
            run_no, org_id, period_month, period_start, period_end, status,
            employer_routing_code, remarks, created_by, created_dt)
        values (
            l_run_no, p_org_id, l_month, l_month, last_day(l_month), 'DRAFT',
            l_routing, p_remarks, actor, now_dxb)
        returning run_id into l_run_id;

        audit('RUN_CREATE', l_run_no, 'org_id=' || p_org_id);
        return l_run_id;
    end create_run;

    procedure calculate_run (p_run_id in number) is
        l_run  hr_payroll_runs%rowtype;
        l_days pls_integer;
    begin
        l_run := lock_run(p_run_id);
        require_status(l_run, 'DRAFT,CALCULATED', 'recalculate');

        l_days := l_run.period_end - l_run.period_start + 1;

        -- Mark everyone as "not seen"; the loop below re-marks the eligible.
        update hr_payroll_lines set eligible_days = 0 where run_id = p_run_id;

        for e in (
            with days as (
                select l_run.period_start + level - 1 as d
                  from dual
               connect by level <= l_days
            ),
            act as (
                select h.emp_id, count(distinct d.d) as eligible_days
                  from hr_emp_status_hist h
                  join days d
                    on d.d >= h.effective_from
                   and d.d <= nvl(h.effective_to, d.d)
                 where h.status_code = 'ACTIVE'
                 group by h.emp_id
            )
            select e.emp_id, a.eligible_days
              from hr_employees e
              join hr_emp_legal_profile lp on lp.emp_id = e.emp_id
              join act a on a.emp_id = e.emp_id
             where lp.legal_org_id = l_run.org_id
               and e.worker_type = 'DIRECT'
               and not exists (
                     select 1
                       from hr_payroll_lines l2
                       join hr_payroll_runs r2 on r2.run_id = l2.run_id
                      where l2.emp_id = e.emp_id
                        and r2.period_month = l_run.period_month
                        and r2.run_id <> l_run.run_id
                        and r2.status <> 'CANCELLED')
        ) loop
            merge into hr_payroll_lines t
            using (select p_run_id run_id, e.emp_id emp_id from dual) s
               on (t.run_id = s.run_id and t.emp_id = s.emp_id)
             when matched then update
                  set t.eligible_days  = e.eligible_days,
                      t.days_in_period = l_days
             when not matched then insert (run_id, emp_id, days_in_period, eligible_days, created_by, created_dt)
                  values (p_run_id, e.emp_id, l_days, e.eligible_days, actor, now_dxb);
        end loop;

        -- People who dropped out: remove, unless the user added manual items.
        delete from hr_payroll_lines l
         where l.run_id = p_run_id
           and l.eligible_days = 0
           and not exists (select 1 from hr_payroll_line_items i
                            where i.line_id = l.line_id and i.manual_yn = 'Y');

        for l in (select line_id from hr_payroll_lines where run_id = p_run_id) loop
            recalc_line(l.line_id);
        end loop;

        refresh_run_totals(p_run_id);

        update hr_payroll_runs
           set status        = 'CALCULATED',
               calculated_by = actor,
               calculated_dt = now_dxb
         where run_id = p_run_id;

        audit('RUN_CALCULATE', l_run.run_no, null);
    end calculate_run;

    procedure approve_run (p_run_id in number) is
        l_run hr_payroll_runs%rowtype;
        l_cnt number;
    begin
        l_run := lock_run(p_run_id);
        require_status(l_run, 'CALCULATED', 'approve');

        select count(*) into l_cnt from hr_payroll_lines where run_id = p_run_id;
        if l_cnt = 0 then
            raise_err('This payroll has nobody in it. Check that employees are ACTIVE and linked to this company.');
        end if;

        select count(*) into l_cnt
          from hr_payroll_lines
         where run_id = p_run_id
           and total_deductions > gross_earnings;
        if l_cnt > 0 then
            raise_err(l_cnt || ' employee(s) have more deductions than earnings. Fix them before approving.');
        end if;

        update hr_payroll_runs
           set status      = 'APPROVED',
               approved_by = actor,
               approved_dt = now_dxb
         where run_id = p_run_id;

        audit('RUN_APPROVE', l_run.run_no, 'net=' || fmt_amt(l_run.total_net));
    end approve_run;

    procedure reopen_run (p_run_id in number) is
        l_run hr_payroll_runs%rowtype;
    begin
        l_run := lock_run(p_run_id);
        require_status(l_run, 'APPROVED', 'reopen');

        update hr_payroll_runs
           set status = 'CALCULATED', approved_by = null, approved_dt = null,
               sif_file_name = null, sif_generated_dt = null
         where run_id = p_run_id;

        audit('RUN_REOPEN', l_run.run_no, null);
    end reopen_run;

    procedure post_run (p_run_id in number) is
        l_run     hr_payroll_runs%rowtype;
        l_status  hr_emp_charge_installments.status_code%type;
        l_balance number;
    begin
        l_run := lock_run(p_run_id);
        require_status(l_run, 'APPROVED', 'post');

        for i in (
            select i.item_id, i.source_table_name, i.source_row_id, i.amount,
                   l.emp_id, l.line_id
              from hr_payroll_line_items i
              join hr_payroll_lines l on l.line_id = i.line_id
             where l.run_id = p_run_id
               and l.hold_yn = 'N'
               and i.manual_yn = 'N'
               and i.amount > 0
               and i.source_table_name is not null
             order by i.item_id
        ) loop
            if i.source_table_name = 'HR_EMP_CHARGE_INSTALLMENTS' then
                select status_code into l_status
                  from hr_emp_charge_installments
                 where installment_id = i.source_row_id
                   for update;
                if l_status <> 'PENDING' then
                    raise_err('Installment ' || i.source_row_id || ' changed to ' || l_status
                              || ' after approval. Reopen and recalculate the payroll.');
                end if;
                hr_charges_pkg.mark_installment_processed(
                    p_installment_id  => i.source_row_id,
                    p_payroll_run_ref => l_run.run_no,
                    p_remarks         => 'Deducted in payroll ' || l_run.run_no);

            elsif i.source_table_name = 'HR_EMP_CHARGES' then
                update hr_emp_charges
                   set payroll_processed_yn = 'Y',
                       updated_by = actor,
                       updated_dt = cast(now_dxb as date)
                 where emp_charge_id = i.source_row_id
                   and payroll_processed_yn = 'N';
                if sql%rowcount = 0 then
                    raise_err('Charge ' || i.source_row_id
                              || ' was already processed. Reopen and recalculate the payroll.');
                end if;

            elsif i.source_table_name = 'HR_EMP_LOANS' then
                select balance_amount into l_balance
                  from hr_emp_loan_v where loan_id = i.source_row_id;
                if i.amount > l_balance then
                    raise_err('Loan ' || i.source_row_id
                              || ' balance changed after approval. Reopen and recalculate the payroll.');
                end if;

                insert into hr_emp_loan_txns (
                    loan_id, emp_id, txn_date, payroll_month, txn_type, amount,
                    reference_no, source_type, source_id, remarks,
                    approval_status, approved_by, approved_dt)
                values (
                    i.source_row_id, i.emp_id, trunc(cast(now_dxb as date)), l_run.period_month,
                    'PAYROLL_DEDUCTION', i.amount,
                    l_run.run_no, 'PAYROLL_LINE', i.line_id, 'Deducted in payroll ' || l_run.run_no,
                    'APPROVED', actor, now_dxb);

                if l_balance - i.amount <= 0 then
                    update hr_emp_loans set status = 'COMPLETED' where loan_id = i.source_row_id;
                end if;
            end if;
        end loop;

        update hr_payroll_runs
           set status    = 'POSTED',
               posted_by = actor,
               posted_dt = now_dxb
         where run_id = p_run_id;

        audit('RUN_POST', l_run.run_no, 'net=' || fmt_amt(l_run.total_net));
    end post_run;

    procedure cancel_run (p_run_id in number, p_reason in varchar2) is
        l_run hr_payroll_runs%rowtype;
    begin
        if trim(p_reason) is null then
            raise_err('Please give a reason for cancelling.');
        end if;
        l_run := lock_run(p_run_id);
        require_status(l_run, 'DRAFT,CALCULATED,APPROVED', 'cancel');

        update hr_payroll_runs
           set status        = 'CANCELLED',
               cancelled_by  = actor,
               cancelled_dt  = now_dxb,
               cancel_reason = substr(p_reason, 1, 1000)
         where run_id = p_run_id;

        audit('RUN_CANCEL', l_run.run_no, p_reason);
    end cancel_run;

    -- =====================================================================
    -- line edits
    -- =====================================================================
    procedure assert_line_ok(p_line_id in number) is
        l_gross number;
        l_ded   number;
    begin
        select gross_earnings, total_deductions into l_gross, l_ded
          from hr_payroll_lines where line_id = p_line_id;
        if l_ded > l_gross then
            raise_err('That would make deductions (' || fmt_amt(l_ded)
                      || ') more than earnings (' || fmt_amt(l_gross) || ').');
        end if;
    end assert_line_ok;

    procedure set_unpaid_days (p_line_id in number, p_unpaid_days in number) is
        l_run      hr_payroll_runs%rowtype;
        l_eligible number;
    begin
        l_run := lock_run_for_line(p_line_id);
        require_status(l_run, 'DRAFT,CALCULATED', 'edit');

        select eligible_days into l_eligible from hr_payroll_lines where line_id = p_line_id;
        if p_unpaid_days is null or p_unpaid_days < 0 or p_unpaid_days > l_eligible then
            raise_err('Unpaid days must be between 0 and ' || l_eligible || '.');
        end if;

        update hr_payroll_lines set unpaid_days = p_unpaid_days where line_id = p_line_id;
        recalc_line(p_line_id);
        assert_line_ok(p_line_id);
        refresh_run_totals(l_run.run_id);
        audit('LINE_UNPAID_DAYS', l_run.run_no || ':' || p_line_id, to_char(p_unpaid_days));
    end set_unpaid_days;

    procedure set_hold (p_line_id in number, p_hold_yn in varchar2, p_reason in varchar2 default null) is
        l_run hr_payroll_runs%rowtype;
        l_yn  varchar2(1) := upper(nvl(p_hold_yn, 'N'));
    begin
        l_run := lock_run_for_line(p_line_id);
        require_status(l_run, 'DRAFT,CALCULATED', 'edit');

        if l_yn not in ('Y','N') then
            raise_err('Hold must be Y or N.');
        end if;
        if l_yn = 'Y' and trim(p_reason) is null then
            raise_err('Please give a reason for holding this salary.');
        end if;

        update hr_payroll_lines
           set hold_yn     = l_yn,
               hold_reason = case when l_yn = 'Y' then substr(p_reason, 1, 500) end
         where line_id = p_line_id;

        recalc_line(p_line_id);
        refresh_run_totals(l_run.run_id);
        audit(case l_yn when 'Y' then 'LINE_HOLD' else 'LINE_RELEASE' end,
              l_run.run_no || ':' || p_line_id, p_reason);
    end set_hold;

    function add_manual_item (
        p_line_id        in number,
        p_component_code in varchar2,
        p_amount         in number,
        p_description    in varchar2 default null
    ) return number is
        l_run  hr_payroll_runs%rowtype;
        l_comp hr_pay_components%rowtype;
        l_id   number;
    begin
        l_run := lock_run_for_line(p_line_id);
        require_status(l_run, 'DRAFT,CALCULATED', 'edit');

        if p_amount is null or p_amount <= 0 then
            raise_err('Amount must be more than zero.');
        end if;

        begin
            select * into l_comp
              from hr_pay_components
             where component_code = upper(trim(p_component_code))
               and is_active = 'Y'
               and allow_manual_yn = 'Y'
               and is_system_yn = 'N';
        exception
            when no_data_found then
                raise_err('"' || p_component_code || '" cannot be added by hand.');
        end;

        insert into hr_payroll_line_items (
            line_id, component_code, item_type, wps_income_type, description,
            base_amount, amount, manual_yn, created_by, created_dt)
        values (
            p_line_id, l_comp.component_code, l_comp.component_type, l_comp.wps_income_type,
            substr(nvl(trim(p_description), l_comp.component_name), 1, 500),
            round(p_amount, 2), round(p_amount, 2), 'Y', actor, now_dxb)
        returning item_id into l_id;

        recalc_line(p_line_id);
        assert_line_ok(p_line_id);
        refresh_run_totals(l_run.run_id);
        audit('LINE_ADD_ITEM', l_run.run_no || ':' || p_line_id,
              l_comp.component_code || '=' || fmt_amt(p_amount) || ' ' || p_description);
        return l_id;
    end add_manual_item;

    procedure delete_manual_item (p_item_id in number) is
        l_line_id number;
        l_run     hr_payroll_runs%rowtype;
        l_desc    varchar2(600);
    begin
        begin
            select line_id, component_code || '=' || fmt_amt(amount)
              into l_line_id, l_desc
              from hr_payroll_line_items
             where item_id = p_item_id and manual_yn = 'Y';
        exception
            when no_data_found then
                raise_err('Only adjustments added by hand can be removed.');
        end;

        l_run := lock_run_for_line(l_line_id);
        require_status(l_run, 'DRAFT,CALCULATED', 'edit');

        delete from hr_payroll_line_items where item_id = p_item_id;
        recalc_line(l_line_id);
        assert_line_ok(l_line_id);
        refresh_run_totals(l_run.run_id);
        audit('LINE_DELETE_ITEM', l_run.run_no || ':' || l_line_id, l_desc);
    end delete_manual_item;

    -- =====================================================================
    -- WPS SIF
    -- =====================================================================
    procedure generate_sif (
        p_run_id    in  number,
        p_file_name out varchar2,
        p_content   out clob
    ) is
        c_crlf   constant varchar2(2) := chr(13) || chr(10);
        l_run    hr_payroll_runs%rowtype;
        l_emp_id hr_orgs.wps_employer_id%type;
        l_now    date := cast(now_dxb as date);
        l_count  pls_integer := 0;
        l_total  number := 0;
        l_fixed  number;
        l_var    number;
        l_bad    varchar2(1000);
        l_bad_n  pls_integer := 0;
        l_line   varchar2(400);
    begin
        l_run := lock_run(p_run_id);
        require_status(l_run, 'APPROVED,POSTED', 'create the WPS file for');

        select regexp_replace(wps_employer_id, '[^0-9]') into l_emp_id
          from hr_orgs where org_id = l_run.org_id;

        if l_emp_id is null then
            raise_err('This company has no WPS Employer ID (MOL establishment number). Add it on the company record.');
        end if;
        if l_run.employer_routing_code is null then
            raise_err('Add the company''s bank routing code to this payroll first.');
        end if;

        for b in (
            select e.emp_code
              from hr_payroll_lines l
              join hr_employees e on e.emp_id = l.emp_id
             where l.run_id = p_run_id
               and l.include_in_sif_yn = 'Y' and l.hold_yn = 'N' and l.net_pay > 0
               and (l.wps_employee_id is null or l.routing_code is null
                    or coalesce(l.iban_no, l.c3_card_no) is null)
             order by e.emp_code
        ) loop
            l_bad_n := l_bad_n + 1;
            if l_bad_n <= 10 then
                l_bad := l_bad || case when l_bad is not null then ', ' end || b.emp_code;
            end if;
        end loop;

        if l_bad_n > 0 then
            raise_err(l_bad_n || ' employee(s) are missing WPS details (MOL number, routing code or account): '
                      || l_bad || case when l_bad_n > 10 then ' ...' end);
        end if;

        dbms_lob.createtemporary(p_content, true);

        for l in (
            select l.*
              from hr_payroll_lines l
              join hr_employees e on e.emp_id = l.emp_id
             where l.run_id = p_run_id
               and l.include_in_sif_yn = 'Y' and l.hold_yn = 'N' and l.net_pay > 0
             order by e.emp_code
        ) loop
            -- SIF fixed + variable must equal the amount actually paid, so
            -- deductions come off fixed income first, then variable.
            l_fixed := greatest(l.fixed_earnings - l.total_deductions, 0);
            l_var   := l.net_pay - l_fixed;

            l_line := 'EDR'
                || ',' || lpad(regexp_replace(l.wps_employee_id, '[^0-9]'), 14, '0')
                || ',' || l.routing_code
                || ',' || coalesce(case when l.pay_mode_code = 'C3' then l.c3_card_no end, l.iban_no, l.c3_card_no)
                || ',' || to_char(l_run.period_start, 'YYYY-MM-DD')
                || ',' || to_char(l_run.period_end, 'YYYY-MM-DD')
                || ',' || round(l.paid_days)
                || ',' || fmt_amt(l_fixed)
                || ',' || fmt_amt(l_var)
                || ',' || round(l.unpaid_days);
            dbms_lob.writeappend(p_content, length(l_line) + 2, l_line || c_crlf);

            l_count := l_count + 1;
            l_total := l_total + l.net_pay;
        end loop;

        if l_count = 0 then
            raise_err('Nobody in this payroll is paid through WPS.');
        end if;

        l_line := 'SCR'
            || ',' || lpad(l_emp_id, 13, '0')
            || ',' || l_run.employer_routing_code
            || ',' || to_char(l_now, 'YYYY-MM-DD')
            || ',' || to_char(l_now, 'HH24MI')
            || ',' || to_char(l_run.period_month, 'MMYYYY')
            || ',' || l_count
            || ',' || fmt_amt(l_total)
            || ',AED'
            || ',' || l_run.run_no;
        dbms_lob.writeappend(p_content, length(l_line) + 2, l_line || c_crlf);

        p_file_name := lpad(l_emp_id, 13, '0') || to_char(l_now, 'YYMMDDHH24MISS') || '.SIF';

        update hr_payroll_runs
           set sif_file_name = p_file_name, sif_generated_dt = now_dxb
         where run_id = p_run_id;

        audit('RUN_SIF', l_run.run_no, p_file_name || ' records=' || l_count || ' total=' || fmt_amt(l_total));
    end generate_sif;

end hr_payroll_pkg;
/
