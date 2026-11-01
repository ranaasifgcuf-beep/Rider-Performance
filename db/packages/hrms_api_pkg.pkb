create or replace package body hrms_api_pkg as

    e_unauth    exception; pragma exception_init(e_unauth,    -20401);
    e_forbidden exception; pragma exception_init(e_forbidden, -20403);
    e_not_found exception; pragma exception_init(e_not_found, -20404);
    e_too_many  exception; pragma exception_init(e_too_many,  -20429);

    g_user_id  number;
    g_username sec_users.username%type;

    -- =====================================================================
    -- output
    -- =====================================================================
    procedure print_clob(p_clob in clob) is
        l_len    pls_integer := nvl(dbms_lob.getlength(p_clob), 0);
        l_pos    pls_integer := 1;
        c_chunk  constant pls_integer := 8000;
    begin
        while l_pos <= l_len loop
            htp.prn(dbms_lob.substr(p_clob, c_chunk, l_pos));
            l_pos := l_pos + c_chunk;
        end loop;
    end print_clob;

    procedure emit(p_json in clob, p_status in pls_integer default 200) is
    begin
        owa_util.status_line(p_status, null, false);
        owa_util.mime_header('application/json', false, 'UTF-8');
        htp.p('Cache-Control: no-store');
        owa_util.http_header_close;
        print_clob(nvl(p_json, to_clob('{}')));
    end emit;

    procedure emit_error(p_status in pls_integer, p_message in varchar2) is
        l_json varchar2(4000);
    begin
        select json_object('error' value substr(p_message, 1, 3000)) into l_json from dual;
        emit(l_json, p_status);
    end emit_error;

    function clean_msg(p_sqlerrm in varchar2) return varchar2 is
    begin
        -- "ORA-20500: Something friendly\nORA-06512: at ..." -> "Something friendly"
        return regexp_substr(regexp_replace(p_sqlerrm, '^ORA-\d{5}: ', ''), '^[^' || chr(10) || ']*');
    end clean_msg;

    -- Every public procedure ends with: exception when others then fail;
    procedure fail is
        l_code number := sqlcode;
        l_msg  varchar2(4000) := sqlerrm;
    begin
        rollback;
        if l_code = -20401 then
            emit_error(401, 'Please sign in again.');
        elsif l_code = -20403 then
            emit_error(403, nvl(clean_msg(l_msg), 'You do not have access to this.'));
        elsif l_code = -20404 then
            emit_error(404, clean_msg(l_msg));
        elsif l_code = -20429 then
            emit_error(429, clean_msg(l_msg));
        elsif l_code = -1 then
            emit_error(409, 'This record already exists.');
        elsif l_code between -20999 and -20000 then
            -- business-rule errors raised by our packages and triggers
            emit_error(400, clean_msg(l_msg));
        else
            begin
                insert into sec_audit_log (module, action, record_key, details, changed_by)
                values ('API', 'ERROR', owa_util.get_cgi_env('PATH_INFO'),
                        substr(l_msg || chr(10) || dbms_utility.format_error_backtrace, 1, 4000),
                        nvl(g_username, user));
                commit;
            exception when others then null;
            end;
            emit_error(500, 'Something went wrong on the server. The error has been logged.');
        end if;
    end fail;

    -- =====================================================================
    -- auth
    -- =====================================================================
    function sha256(p_text in varchar2) return varchar2 is
    begin
        return lower(rawtohex(dbms_crypto.hash(utl_raw.cast_to_raw(p_text), dbms_crypto.hash_sh256)));
    end sha256;

    function has_perm(p_perm in varchar2) return boolean is
        l_cnt number;
    begin
        select count(*) into l_cnt
          from sec_user_roles ur
          join sec_roles r       on r.role_id = ur.role_id and r.is_active = 'Y'
          join sec_role_perms rp on rp.role_id = ur.role_id
          join sec_perms p       on p.perm_id = rp.perm_id and p.is_active = 'Y'
         where ur.user_id = g_user_id
           and p.perm_code = upper(p_perm);
        return l_cnt > 0;
    end has_perm;

    procedure require_perm(p_perm in varchar2) is
    begin
        if not has_perm(p_perm) then
            raise_application_error(-20403, 'You need the ' || p_perm || ' permission for this.');
        end if;
    end require_perm;

    procedure require_org(p_org_id in number) is
        l_cnt number;
    begin
        select count(*) into l_cnt
          from sec_user_orgs where user_id = g_user_id and org_id = p_org_id;
        if l_cnt = 0 then
            raise_application_error(-20403, 'You do not have access to this company.');
        end if;
    end require_org;

    procedure authenticate(p_auth in varchar2, p_perm in varchar2 default null) is
        l_token varchar2(200);
        l_sid   number;
        l_seen  timestamp;
    begin
        l_token := regexp_substr(p_auth, '^\s*Bearer\s+([0-9A-Fa-f]{64})\s*$', 1, 1, 'i', 1);
        if l_token is null then
            raise e_unauth;
        end if;

        begin
            select s.session_id, s.user_id, u.username, s.last_seen_dt
              into l_sid, g_user_id, g_username, l_seen
              from hr_api_sessions s
              join sec_users u on u.user_id = s.user_id
             where s.token_hash = sha256(upper(l_token))
               and s.revoked_yn = 'N'
               and s.expires_dt > systimestamp
               and u.is_active = 'Y';
        exception
            when no_data_found then raise e_unauth;
        end;

        if l_seen is null or l_seen < systimestamp - interval '5' minute then
            update hr_api_sessions set last_seen_dt = systimestamp where session_id = l_sid;
        end if;

        hr_payroll_pkg.set_actor(g_username);

        if p_perm is not null then
            require_perm(p_perm);
        end if;
    end authenticate;

    function perms_json return clob is
        l_json clob;
    begin
        select json_arrayagg(perm_code order by perm_code returning clob)
          into l_json
          from (select distinct p.perm_code
                  from sec_user_roles ur
                  join sec_roles r       on r.role_id = ur.role_id and r.is_active = 'Y'
                  join sec_role_perms rp on rp.role_id = ur.role_id
                  join sec_perms p       on p.perm_id = rp.perm_id and p.is_active = 'Y'
                 where ur.user_id = g_user_id);
        return nvl(l_json, to_clob('[]'));
    end perms_json;

    function user_json return clob is
        l_json clob;
    begin
        select json_object(
                   'userId'   value u.user_id,
                   'username' value u.username,
                   'fullName' value nvl(u.full_name, initcap(u.username)),
                   'email'    value u.email,
                   'perms'    value perms_json format json
                   returning clob)
          into l_json
          from sec_users u
         where u.user_id = g_user_id;
        return l_json;
    end user_json;

    procedure login(p_body in clob, p_client_info in varchar2 default null) is
        l_obj      json_object_t;
        l_username varchar2(128);
        l_password varchar2(400);
        l_fails    number;
        l_token    varchar2(64);
    begin
        l_obj      := json_object_t.parse(nvl(p_body, to_clob('{}')));
        l_username := upper(trim(l_obj.get_string('username')));
        l_password := l_obj.get_string('password');

        if l_username is null or l_password is null then
            raise_application_error(-20500, 'Enter your username and password.');
        end if;

        select count(*) into l_fails
          from sec_audit_log
         where module = 'API_AUTH' and action = 'LOGIN_FAIL'
           and record_key = l_username
           and changed_on > systimestamp - interval '15' minute;
        if l_fails >= 5 then
            raise e_too_many;
        end if;

        if not sec_auth_pkg.authenticate(l_username, l_password) then
            insert into sec_audit_log (module, action, record_key, details, changed_by)
            values ('API_AUTH', 'LOGIN_FAIL', l_username, substr(p_client_info, 1, 400), l_username);
            commit;
            emit_error(401, 'Username or password is not correct.');
            return;
        end if;

        select user_id, username into g_user_id, g_username
          from sec_users where upper(username) = l_username and is_active = 'Y';

        l_token := rawtohex(dbms_crypto.randombytes(32));

        insert into hr_api_sessions (token_hash, user_id, username, expires_dt, client_info)
        values (sha256(l_token), g_user_id, g_username,
                systimestamp + numtodsinterval(c_session_hours, 'HOUR'),
                substr(p_client_info, 1, 400));

        update sec_users set last_login_on = sysdate where user_id = g_user_id;

        insert into sec_audit_log (module, action, record_key, details, changed_by)
        values ('API_AUTH', 'LOGIN', g_username, substr(p_client_info, 1, 400), g_username);

        emit('{"token":"' || l_token || '","expiresInHours":' || c_session_hours
             || ',"user":' || user_json || '}');
    exception
        when e_too_many then
            rollback;
            emit_error(429, 'Too many failed attempts. Wait 15 minutes and try again.');
        when others then fail;
    end login;

    procedure logout(p_auth in varchar2) is
        l_token varchar2(200);
    begin
        l_token := regexp_substr(p_auth, '^\s*Bearer\s+([0-9A-Fa-f]{64})\s*$', 1, 1, 'i', 1);
        if l_token is not null then
            update hr_api_sessions set revoked_yn = 'Y' where token_hash = sha256(upper(l_token));
        end if;
        emit('{"ok":true}');
    exception
        when others then fail;
    end logout;

    procedure me(p_auth in varchar2) is
    begin
        authenticate(p_auth);
        emit(user_json);
    exception
        when others then fail;
    end me;

    -- =====================================================================
    -- reference data
    -- =====================================================================
    procedure orgs(p_auth in varchar2) is
        l_json clob;
    begin
        authenticate(p_auth);
        select json_arrayagg(json_object(
                   'orgId'          value o.org_id,
                   'orgCode'        value o.org_code,
                   'orgName'        value o.org_name,
                   'wpsEmployerId'  value o.wps_employer_id
                   returning clob) order by o.org_name returning clob)
          into l_json
          from hr_orgs o
          join sec_user_orgs uo on uo.org_id = o.org_id and uo.user_id = g_user_id
         where o.is_active = 'Y';
        emit(nvl(l_json, to_clob('[]')));
    exception
        when others then fail;
    end orgs;

    procedure components(p_auth in varchar2) is
        l_json clob;
    begin
        authenticate(p_auth);
        select json_arrayagg(json_object(
                   'code'          value c.component_code,
                   'name'          value c.component_name,
                   'type'          value c.component_type,
                   'wpsIncomeType' value c.wps_income_type,
                   'prorate'       value case c.prorate_yn when 'Y' then 'true' else 'false' end format json,
                   'manual'        value case when c.allow_manual_yn = 'Y' and c.is_system_yn = 'N' then 'true' else 'false' end format json,
                   'inStructure'   value case c.in_salary_structure_yn when 'Y' then 'true' else 'false' end format json,
                   'description'   value c.description
                   returning clob) order by c.seq_no returning clob)
          into l_json
          from hr_pay_components c
         where c.is_active = 'Y';
        emit(nvl(l_json, to_clob('[]')));
    exception
        when others then fail;
    end components;

    -- =====================================================================
    -- dashboard
    -- =====================================================================
    procedure dashboard(p_auth in varchar2) is
        l_counts  clob;
        l_runs    clob;
        l_alerts  clob;
        l_month   date := trunc(cast(systimestamp at time zone 'Asia/Dubai' as date), 'MM');
    begin
        authenticate(p_auth, 'HR_UI_VIEW');

        with cur as (
            select h.emp_id, h.status_code,
                   row_number() over (partition by h.emp_id order by h.effective_from desc, h.status_id desc) rn
              from hr_emp_status_hist h
             where h.effective_to is null
        ), base as (
            select c.emp_id, c.status_code
              from cur c
              join hr_employees e on e.emp_id = c.emp_id
             where c.rn = 1
               and (exists (select 1 from sec_user_projects up
                             where up.user_id = g_user_id and up.project_id = e.agreed_project_id)
                    or exists (select 1 from hr_assignments a
                                 join sec_user_projects up on up.project_id = a.project_id and up.user_id = g_user_id
                                where a.emp_id = e.emp_id and a.status = 'ACTIVE'))
        ), flags as (
            select b.emp_id, b.status_code,
                   case when exists (select 1 from hr_emp_pay_modes pm
                                      where pm.emp_id = b.emp_id and pm.is_active = 'Y'
                                        and (pm.effective_to is null or pm.effective_to >= trunc(sysdate)))
                        then 1 else 0 end has_pay_method,
                   case when exists (select 1 from hr_emp_legal_profile lp
                                      where lp.emp_id = b.emp_id and lp.wps_required_yn = 'Y'
                                        and lp.wps_status <> 'ACTIVE')
                        then 1 else 0 end wps_not_ready,
                   case when exists (select 1 from hr_emp_salary_lines s
                                      where s.emp_id = b.emp_id
                                        and (s.effective_to is null or s.effective_to >= trunc(sysdate)))
                          or exists (select 1 from hr_emp_legal_profile lp
                                      where lp.emp_id = b.emp_id and lp.wps_contract_salary > 0)
                        then 1 else 0 end has_salary,
                   case when exists (select 1 from hr_emp_identifiers i
                                      where i.emp_id = b.emp_id and i.status = 'ACTIVE'
                                        and i.expiry_dt between trunc(sysdate) and trunc(sysdate) + 30)
                        then 1 else 0 end id_expiring,
                   nvl((select sum(v.balance_amount) from hr_emp_loan_v v
                         where v.emp_id = b.emp_id and v.status = 'ACTIVE'
                           and v.approval_status = 'APPROVED'), 0) loan_balance
              from base b
        )
        select json_object(
                   'active'      value count(case when status_code = 'ACTIVE' then 1 end),
                   'onboarding'  value count(case when status_code in ('PIPELINE','IN_PROCESS','READY_TO_ONBOARD','ONBOARDING') then 1 end),
                   'onHold'      value count(case when status_code = 'ON_HOLD' then 1 end),
                   'offboarding' value count(case when status_code in ('OFFBOARD_QUEUE','OFFBOARD') then 1 end),
                   'total'       value count(*),
                   'noPayMethod' value count(case when status_code = 'ACTIVE' and has_pay_method = 0 then 1 end),
                   'wpsNotReady' value count(case when status_code = 'ACTIVE' and wps_not_ready = 1 then 1 end),
                   'noSalary'    value count(case when status_code = 'ACTIVE' and has_salary = 0 then 1 end),
                   'idsExpiring30d' value count(case when status_code = 'ACTIVE' and id_expiring = 1 then 1 end),
                   'openLoanBalance' value nvl(sum(loan_balance), 0)
                   returning clob)
          into l_counts
          from flags;

        if has_perm('PAYROLL_VIEW') then
            select json_arrayagg(json_object(
                       'runId'        value r.run_id,
                       'runNo'        value r.run_no,
                       'orgName'      value o.org_name,
                       'month'        value to_char(r.period_month, 'YYYY-MM'),
                       'status'       value r.status,
                       'empCount'     value r.emp_count,
                       'warningCount' value r.warning_count,
                       'totalNet'     value r.total_net
                       returning clob) order by r.period_month desc, o.org_name returning clob)
              into l_runs
              from hr_payroll_runs r
              join hr_orgs o on o.org_id = r.org_id
              join sec_user_orgs uo on uo.org_id = r.org_id and uo.user_id = g_user_id
             where r.status <> 'CANCELLED'
               and r.period_month >= add_months(l_month, -2);

            -- companies the user can see with no payroll started this month
            select json_arrayagg(json_object(
                       'kind'    value 'PAYROLL_NOT_STARTED',
                       'orgId'   value o.org_id,
                       'message' value o.org_name || ' - ' || to_char(l_month, 'FMMonth YYYY') || ' payroll not started'
                       returning clob) returning clob)
              into l_alerts
              from hr_orgs o
              join sec_user_orgs uo on uo.org_id = o.org_id and uo.user_id = g_user_id
             where o.is_active = 'Y'
               and exists (select 1 from hr_emp_legal_profile lp where lp.legal_org_id = o.org_id)
               and not exists (select 1 from hr_payroll_runs r
                                where r.org_id = o.org_id and r.period_month = l_month
                                  and r.status <> 'CANCELLED');
        end if;

        emit('{"month":"' || to_char(l_month, 'YYYY-MM') || '"'
             || ',"people":' || l_counts
             || ',"payrolls":' || nvl(l_runs, to_clob('[]'))
             || ',"alerts":' || nvl(l_alerts, to_clob('[]'))
             || ',"user":' || user_json || '}');
    exception
        when others then fail;
    end dashboard;

    -- =====================================================================
    -- employees
    -- =====================================================================
    function emp_visible(p_emp_id in number) return boolean is
        l_cnt number;
    begin
        select count(*) into l_cnt
          from hr_employees e
         where e.emp_id = p_emp_id
           and (exists (select 1 from sec_user_projects up
                         where up.user_id = g_user_id and up.project_id = e.agreed_project_id)
                or exists (select 1 from hr_assignments a
                             join sec_user_projects up on up.project_id = a.project_id and up.user_id = g_user_id
                            where a.emp_id = e.emp_id and a.status = 'ACTIVE'));
        return l_cnt > 0;
    end emp_visible;

    procedure employees(p_auth in varchar2, p_q in varchar2, p_status in varchar2,
                        p_offset in number, p_limit in number) is
        l_q      varchar2(200) := '%' || upper(trim(p_q)) || '%';
        l_status varchar2(30)  := upper(trim(p_status));
        l_offset number := greatest(nvl(p_offset, 0), 0);
        l_limit  number := least(greatest(nvl(p_limit, 50), 1), 200);
        l_items  clob;
        l_total  number;
    begin
        authenticate(p_auth, 'HR_UI_VIEW');

        with v as (
            select e.*
              from vw_hr_employee_list e
             where (exists (select 1 from sec_user_projects up
                             where up.user_id = g_user_id and up.project_id = e.agreed_project_id)
                    or exists (select 1 from sec_user_projects up
                                where up.user_id = g_user_id and up.project_id = e.current_project_id))
               and (trim(p_q) is null
                    or upper(e.full_employee_name) like l_q
                    or upper(e.emp_code) like l_q
                    or replace(e.mobile, ' ') like replace(l_q, ' '))
               and (l_status is null or upper(e.current_status_code) = l_status)
        ), paged as (
            select v.*, count(*) over () total_rows
              from v
             order by v.full_employee_name, v.emp_id
            offset l_offset rows fetch next l_limit rows only
        )
        select max(total_rows),
               json_arrayagg(json_object(
                   'empId'       value emp_id,
                   'empCode'     value emp_code,
                   'name'        value full_employee_name,
                   'initials'    value emp_initials,
                   'mobile'      value mobile,
                   'job'         value job_name,
                   'project'     value display_current_project,
                   'city'        value display_current_city,
                   'statusCode'  value current_status_code,
                   'statusName'  value current_status_name,
                   'payMode'     value pay_mode_name,
                   'workerType'  value worker_type,
                   'joinDate'    value to_char(join_date, 'YYYY-MM-DD')
                   returning clob) order by full_employee_name, emp_id returning clob)
          into l_total, l_items
          from paged;

        if l_total is null then
            -- page past the end: still report the real total
            select count(*) into l_total
              from vw_hr_employee_list e
             where (exists (select 1 from sec_user_projects up
                             where up.user_id = g_user_id and up.project_id = e.agreed_project_id)
                    or exists (select 1 from sec_user_projects up
                                where up.user_id = g_user_id and up.project_id = e.current_project_id))
               and (trim(p_q) is null
                    or upper(e.full_employee_name) like l_q
                    or upper(e.emp_code) like l_q
                    or replace(e.mobile, ' ') like replace(l_q, ' '))
               and (l_status is null or upper(e.current_status_code) = l_status);
        end if;

        emit('{"items":' || nvl(l_items, to_clob('[]'))
             || ',"total":' || nvl(l_total, 0)
             || ',"offset":' || l_offset || ',"limit":' || l_limit || '}');
    exception
        when others then fail;
    end employees;

    procedure employee(p_auth in varchar2, p_emp_id in number) is
        l_emp     clob;
        l_salary  clob;
        l_slips   clob;
        l_loans   clob;
        l_charges number;
        l_pay     varchar2(1000);
    begin
        authenticate(p_auth, 'HR_UI_VIEW');
        if not emp_visible(p_emp_id) then
            raise_application_error(-20404, 'Employee not found.');
        end if;

        begin
            select json_object(
                       'mode'   value pm.pay_mode_code,
                       'bank'   value pm.bank_name,
                       'iban'   value case when pm.iban_no is not null
                                           then substr(pm.iban_no, 1, 4) || ' **** ' || substr(pm.iban_no, -4) end,
                       'c3Card' value case when pm.c3_card_no is not null
                                           then '**** ' || substr(pm.c3_card_no, -4) end)
              into l_pay
              from hr_emp_pay_modes pm
             where pm.emp_id = p_emp_id and pm.is_active = 'Y'
             order by case pm.is_primary when 'Y' then 0 else 1 end, pm.effective_from desc
             fetch first 1 row only;
        exception
            when no_data_found then l_pay := 'null';
        end;

        select json_object(
                   'empId'        value e.emp_id,
                   'empCode'      value e.emp_code,
                   'name'         value e.full_employee_name,
                   'initials'     value e.emp_initials,
                   'mobile'       value e.mobile,
                   'email'        value e.email,
                   'nationality'  value e.nationality,
                   'job'          value e.job_name,
                   'project'      value e.display_current_project,
                   'city'         value e.display_current_city,
                   'statusCode'   value e.current_status_code,
                   'statusName'   value e.current_status_name,
                   'workerType'   value e.worker_type,
                   'supplier'     value e.supplier_name,
                   'joinDate'     value to_char(e.join_date, 'YYYY-MM-DD'),
                   'legalStatus'  value e.current_legal_name,
                   'wps' value json_object(
                        'required'      value lp.wps_required_yn,
                        'status'        value lp.wps_status,
                        'mode'          value lp.default_wps_clearing_mode,
                        'contractSalary' value lp.wps_contract_salary,
                        'company'       value o.org_name),
                   'payMethod' value l_pay format json
                   returning clob)
          into l_emp
          from vw_hr_employee_list e
          left join hr_emp_legal_profile lp on lp.emp_id = e.emp_id
          left join hr_orgs o on o.org_id = lp.legal_org_id
         where e.emp_id = p_emp_id;

        select json_arrayagg(json_object(
                   'code'          value s.component_code,
                   'name'          value c.component_name,
                   'type'          value c.component_type,
                   'amount'        value s.amount,
                   'effectiveFrom' value to_char(s.effective_from, 'YYYY-MM-DD')
                   returning clob) order by c.seq_no returning clob)
          into l_salary
          from hr_emp_salary_lines s
          join hr_pay_components c on c.component_code = s.component_code
         where s.emp_id = p_emp_id
           and s.effective_from <= trunc(sysdate, 'MM') + 31
           and (s.effective_to is null or s.effective_to >= trunc(sysdate));

        if has_perm('PAYROLL_VIEW') then
            select json_arrayagg(json_object(
                       'lineId' value l.line_id,
                       'runNo'  value r.run_no,
                       'month'  value to_char(r.period_month, 'YYYY-MM'),
                       'status' value r.status,
                       'gross'  value l.gross_earnings,
                       'deductions' value l.total_deductions,
                       'net'    value l.net_pay,
                       'hold'   value case l.hold_yn when 'Y' then 'true' else 'false' end format json
                       returning clob) order by r.period_month desc returning clob)
              into l_slips
              from (select l.*, row_number() over (order by r.period_month desc) rn
                      from hr_payroll_lines l
                      join hr_payroll_runs r on r.run_id = l.run_id
                     where l.emp_id = p_emp_id and r.status <> 'CANCELLED') l
              join hr_payroll_runs r on r.run_id = l.run_id
             where l.rn <= 12;
        end if;

        select json_arrayagg(json_object(
                   'loanNo'  value v.loan_no,
                   'type'    value v.loan_type,
                   'amount'  value v.loan_amount,
                   'emi'     value v.emi_amount,
                   'balance' value v.balance_amount
                   returning clob) order by v.issue_dt returning clob)
          into l_loans
          from hr_emp_loan_v v
         where v.emp_id = p_emp_id and v.status = 'ACTIVE' and v.balance_amount > 0;

        select nvl(sum(ci.amount), 0) into l_charges
          from hr_emp_charge_installments ci
          join hr_emp_charges c on c.emp_charge_id = ci.emp_charge_id
         where c.emp_id = p_emp_id and ci.status_code in ('PENDING','ON_HOLD')
           and c.charge_to_employee_yn = 'Y';

        emit('{"employee":' || l_emp
             || ',"salary":'   || nvl(l_salary, to_clob('[]'))
             || ',"payslips":' || nvl(l_slips, to_clob('[]'))
             || ',"loans":'    || nvl(l_loans, to_clob('[]'))
             || ',"pendingCharges":' || to_char(l_charges, 'FM9999999990.00', 'NLS_NUMERIC_CHARACTERS=''.,''')
             || '}');
    exception
        when others then fail;
    end employee;

    procedure put_salary(p_auth in varchar2, p_emp_id in number, p_body in clob) is
        l_obj   json_object_t;
        l_arr   json_array_t;
        l_item  json_object_t;
        l_from  date;
    begin
        authenticate(p_auth, 'PAYROLL_SALARY_EDIT');
        if not emp_visible(p_emp_id) then
            raise_application_error(-20404, 'Employee not found.');
        end if;

        l_obj  := json_object_t.parse(p_body);
        l_from := to_date(nvl(l_obj.get_string('effectiveFrom'), to_char(trunc(sysdate, 'MM'), 'YYYY-MM-DD')), 'YYYY-MM-DD');
        l_arr  := l_obj.get_array('components');
        if l_arr is null or l_arr.get_size = 0 then
            raise_application_error(-20500, 'Nothing to save.');
        end if;

        for i in 0 .. l_arr.get_size - 1 loop
            l_item := treat(l_arr.get(i) as json_object_t);
            hr_payroll_pkg.set_salary_component(
                p_emp_id         => p_emp_id,
                p_component_code => l_item.get_string('code'),
                p_amount         => l_item.get_number('amount'),
                p_effective_from => l_from,
                p_remarks        => l_obj.get_string('remarks'));
        end loop;

        employee(p_auth, p_emp_id);
    exception
        when others then fail;
    end put_salary;

    -- =====================================================================
    -- payroll runs
    -- =====================================================================
    function run_org(p_run_id in number) return number is
        l_org number;
    begin
        select org_id into l_org from hr_payroll_runs where run_id = p_run_id;
        return l_org;
    exception
        when no_data_found then
            raise_application_error(-20404, 'Payroll not found.');
    end run_org;

    function line_run(p_line_id in number) return number is
        l_run number;
    begin
        select run_id into l_run from hr_payroll_lines where line_id = p_line_id;
        return l_run;
    exception
        when no_data_found then
            raise_application_error(-20404, 'Payslip not found.');
    end line_run;

    function run_json(p_run_id in number) return clob is
        l_json clob;
    begin
        select json_object(
                   'runId'        value r.run_id,
                   'runNo'        value r.run_no,
                   'orgId'        value r.org_id,
                   'orgName'      value o.org_name,
                   'wpsEmployerId' value o.wps_employer_id,
                   'month'        value to_char(r.period_month, 'YYYY-MM'),
                   'periodStart'  value to_char(r.period_start, 'YYYY-MM-DD'),
                   'periodEnd'    value to_char(r.period_end, 'YYYY-MM-DD'),
                   'status'       value r.status,
                   'employerRoutingCode' value r.employer_routing_code,
                   'empCount'     value r.emp_count,
                   'holdCount'    value r.hold_count,
                   'warningCount' value r.warning_count,
                   'sifCount'     value (select count(*) from hr_payroll_lines l
                                          where l.run_id = r.run_id and l.include_in_sif_yn = 'Y'
                                            and l.hold_yn = 'N' and l.net_pay > 0),
                   'cashCount'    value (select count(*) from hr_payroll_lines l
                                          where l.run_id = r.run_id and l.pay_mode_code = 'CSH'
                                            and l.hold_yn = 'N'),
                   'totalGross'   value r.total_gross,
                   'totalDeductions' value r.total_deductions,
                   'totalNet'     value r.total_net,
                   'calculatedBy' value r.calculated_by,
                   'calculatedAt' value to_char(r.calculated_dt, 'YYYY-MM-DD"T"HH24:MI:SS'),
                   'approvedBy'   value r.approved_by,
                   'approvedAt'   value to_char(r.approved_dt, 'YYYY-MM-DD"T"HH24:MI:SS'),
                   'postedBy'     value r.posted_by,
                   'postedAt'     value to_char(r.posted_dt, 'YYYY-MM-DD"T"HH24:MI:SS'),
                   'cancelReason' value r.cancel_reason,
                   'sifFileName'  value r.sif_file_name,
                   'createdBy'    value r.created_by,
                   'remarks'      value r.remarks
                   returning clob)
          into l_json
          from hr_payroll_runs r
          join hr_orgs o on o.org_id = r.org_id
         where r.run_id = p_run_id;
        return l_json;
    end run_json;

    procedure runs(p_auth in varchar2) is
        l_json clob;
    begin
        authenticate(p_auth, 'PAYROLL_VIEW');
        select json_arrayagg(json_object(
                   'runId'        value r.run_id,
                   'runNo'        value r.run_no,
                   'orgId'        value r.org_id,
                   'orgName'      value o.org_name,
                   'month'        value to_char(r.period_month, 'YYYY-MM'),
                   'status'       value r.status,
                   'empCount'     value r.emp_count,
                   'warningCount' value r.warning_count,
                   'holdCount'    value r.hold_count,
                   'totalNet'     value r.total_net
                   returning clob) order by r.period_month desc, o.org_name, r.run_id desc returning clob)
          into l_json
          from hr_payroll_runs r
          join hr_orgs o on o.org_id = r.org_id
          join sec_user_orgs uo on uo.org_id = r.org_id and uo.user_id = g_user_id
         where r.period_month >= add_months(trunc(sysdate, 'MM'), -24);
        emit(nvl(l_json, to_clob('[]')));
    exception
        when others then fail;
    end runs;

    procedure run(p_auth in varchar2, p_run_id in number) is
    begin
        authenticate(p_auth, 'PAYROLL_VIEW');
        require_org(run_org(p_run_id));
        emit(run_json(p_run_id));
    exception
        when others then fail;
    end run;

    procedure create_run(p_auth in varchar2, p_body in clob) is
        l_obj    json_object_t;
        l_org    number;
        l_month  date;
        l_run_id number;
    begin
        authenticate(p_auth, 'PAYROLL_PROCESS');
        l_obj := json_object_t.parse(p_body);
        l_org := l_obj.get_number('orgId');
        if l_org is null then
            raise_application_error(-20500, 'Pick a company.');
        end if;
        require_org(l_org);

        begin
            l_month := to_date(l_obj.get_string('month') || '-01', 'YYYY-MM-DD');
        exception
            when others then raise_application_error(-20500, 'Pick the payroll month.');
        end;

        l_run_id := hr_payroll_pkg.create_run(
                        p_org_id                => l_org,
                        p_period_month          => l_month,
                        p_employer_routing_code => l_obj.get_string('employerRoutingCode'),
                        p_remarks               => l_obj.get_string('remarks'));

        -- One click for the user: create + first calculation together.
        hr_payroll_pkg.calculate_run(l_run_id);

        emit(run_json(l_run_id), 201);
    exception
        when others then fail;
    end create_run;

    procedure run_lines(p_auth in varchar2, p_run_id in number, p_q in varchar2, p_filter in varchar2) is
        l_json clob;
        l_q    varchar2(200) := '%' || upper(trim(p_q)) || '%';
        l_f    varchar2(30)  := upper(trim(p_filter));
    begin
        authenticate(p_auth, 'PAYROLL_VIEW');
        require_org(run_org(p_run_id));

        select json_arrayagg(json_object(
                   'lineId'      value l.line_id,
                   'empId'       value l.emp_id,
                   'empCode'     value e.emp_code,
                   'name'        value trim(e.first_name || ' ' || e.last_name),
                   'eligibleDays' value l.eligible_days,
                   'daysInPeriod' value l.days_in_period,
                   'unpaidDays'  value l.unpaid_days,
                   'paidDays'    value l.paid_days,
                   'gross'       value l.gross_earnings,
                   'deductions'  value l.total_deductions,
                   'net'         value l.net_pay,
                   'payMode'     value l.pay_mode_code,
                   'inSif'       value case l.include_in_sif_yn when 'Y' then 'true' else 'false' end format json,
                   'hold'        value case l.hold_yn when 'Y' then 'true' else 'false' end format json,
                   'holdReason'  value l.hold_reason,
                   'warnings'    value l.warnings
                   returning clob) order by e.first_name, e.last_name, l.line_id returning clob)
          into l_json
          from hr_payroll_lines l
          join hr_employees e on e.emp_id = l.emp_id
         where l.run_id = p_run_id
           and (trim(p_q) is null
                or upper(e.first_name || ' ' || e.last_name) like l_q
                or upper(e.emp_code) like l_q)
           and (l_f is null or l_f = 'ALL'
                or (l_f = 'WARNINGS' and l.warnings is not null)
                or (l_f = 'HOLD' and l.hold_yn = 'Y')
                or (l_f = 'CASH' and l.pay_mode_code = 'CSH'));

        emit(nvl(l_json, to_clob('[]')));
    exception
        when others then fail;
    end run_lines;

    procedure run_action(p_auth in varchar2, p_run_id in number, p_body in clob) is
        l_obj    json_object_t;
        l_action varchar2(30);
    begin
        authenticate(p_auth);
        require_org(run_org(p_run_id));

        l_obj    := json_object_t.parse(p_body);
        l_action := upper(l_obj.get_string('action'));

        case l_action
            when 'CALCULATE' then
                require_perm('PAYROLL_PROCESS');
                hr_payroll_pkg.calculate_run(p_run_id);
            when 'APPROVE' then
                require_perm('PAYROLL_APPROVE');
                hr_payroll_pkg.approve_run(p_run_id);
            when 'REOPEN' then
                require_perm('PAYROLL_APPROVE');
                hr_payroll_pkg.reopen_run(p_run_id);
            when 'POST' then
                require_perm('PAYROLL_APPROVE');
                hr_payroll_pkg.post_run(p_run_id);
            when 'CANCEL' then
                require_perm('PAYROLL_PROCESS');
                hr_payroll_pkg.cancel_run(p_run_id, l_obj.get_string('reason'));
            when 'SET_ROUTING' then
                require_perm('PAYROLL_PROCESS');
                update hr_payroll_runs
                   set employer_routing_code = substr(regexp_replace(l_obj.get_string('employerRoutingCode'), '[^0-9A-Za-z]'), 1, 20),
                       updated_by = g_username, updated_dt = systimestamp
                 where run_id = p_run_id and status in ('DRAFT','CALCULATED','APPROVED');
                if sql%rowcount = 0 then
                    raise_application_error(-20500, 'The routing code can no longer be changed on this payroll.');
                end if;
            else
                raise_application_error(-20500, 'Unknown action "' || l_action || '".');
        end case;

        emit(run_json(p_run_id));
    exception
        when others then fail;
    end run_action;

    procedure run_sif(p_auth in varchar2, p_run_id in number) is
        l_name    varchar2(100);
        l_content clob;
    begin
        authenticate(p_auth, 'PAYROLL_APPROVE');
        require_org(run_org(p_run_id));

        hr_payroll_pkg.generate_sif(p_run_id, l_name, l_content);

        owa_util.status_line(200, null, false);
        owa_util.mime_header('text/plain', false, 'UTF-8');
        htp.p('Content-Disposition: attachment; filename="' || l_name || '"');
        htp.p('X-File-Name: ' || l_name);
        htp.p('Access-Control-Expose-Headers: X-File-Name, Content-Disposition');
        htp.p('Cache-Control: no-store');
        owa_util.http_header_close;
        print_clob(l_content);
    exception
        when others then fail;
    end run_sif;

    -- =====================================================================
    -- payslip lines
    -- =====================================================================
    procedure line(p_auth in varchar2, p_line_id in number) is
        l_run_id number;
        l_line   clob;
        l_items  clob;
    begin
        authenticate(p_auth, 'PAYROLL_VIEW');
        l_run_id := line_run(p_line_id);
        require_org(run_org(l_run_id));

        select json_object(
                   'lineId'       value l.line_id,
                   'runId'        value l.run_id,
                   'runNo'        value r.run_no,
                   'runStatus'    value r.status,
                   'month'        value to_char(r.period_month, 'YYYY-MM'),
                   'periodStart'  value to_char(r.period_start, 'YYYY-MM-DD'),
                   'periodEnd'    value to_char(r.period_end, 'YYYY-MM-DD'),
                   'orgName'      value o.org_name,
                   'empId'        value e.emp_id,
                   'empCode'      value e.emp_code,
                   'name'         value trim(e.first_name || ' ' || e.last_name),
                   'job'          value j.job_name,
                   'daysInPeriod' value l.days_in_period,
                   'eligibleDays' value l.eligible_days,
                   'unpaidDays'   value l.unpaid_days,
                   'paidDays'     value l.paid_days,
                   'fixed'        value l.fixed_earnings,
                   'variable'     value l.variable_earnings,
                   'gross'        value l.gross_earnings,
                   'deductions'   value l.total_deductions,
                   'net'          value l.net_pay,
                   'payMode'      value l.pay_mode_code,
                   'bank'         value l.bank_name,
                   'account'      value case
                                          when l.iban_no is not null then substr(l.iban_no, 1, 4) || ' **** ' || substr(l.iban_no, -4)
                                          when l.c3_card_no is not null then '**** ' || substr(l.c3_card_no, -4) end,
                   'inSif'        value case l.include_in_sif_yn when 'Y' then 'true' else 'false' end format json,
                   'hold'         value case l.hold_yn when 'Y' then 'true' else 'false' end format json,
                   'holdReason'   value l.hold_reason,
                   'warnings'     value l.warnings
                   returning clob)
          into l_line
          from hr_payroll_lines l
          join hr_payroll_runs r on r.run_id = l.run_id
          join hr_orgs o on o.org_id = r.org_id
          join hr_employees e on e.emp_id = l.emp_id
          left join ref_jobs j on j.job_id = e.job_id
         where l.line_id = p_line_id;

        select json_arrayagg(json_object(
                   'itemId'      value i.item_id,
                   'code'        value i.component_code,
                   'type'        value i.item_type,
                   'description' value i.description,
                   'baseAmount'  value i.base_amount,
                   'amount'      value i.amount,
                   'deferred'    value i.deferred_amount,
                   'manual'      value case i.manual_yn when 'Y' then 'true' else 'false' end format json
                   returning clob)
                 order by case i.item_type when 'EARNING' then 0 else 1 end, c.seq_no, i.item_id
                 returning clob)
          into l_items
          from hr_payroll_line_items i
          join hr_pay_components c on c.component_code = i.component_code
         where i.line_id = p_line_id;

        emit('{"line":' || l_line || ',"items":' || nvl(l_items, to_clob('[]')) || '}');
    exception
        when others then fail;
    end line;

    procedure update_line(p_auth in varchar2, p_line_id in number, p_body in clob) is
        l_obj json_object_t;
    begin
        authenticate(p_auth, 'PAYROLL_PROCESS');
        require_org(run_org(line_run(p_line_id)));

        l_obj := json_object_t.parse(p_body);
        if l_obj.has('unpaidDays') then
            hr_payroll_pkg.set_unpaid_days(p_line_id, l_obj.get_number('unpaidDays'));
        end if;
        if l_obj.has('hold') then
            hr_payroll_pkg.set_hold(p_line_id,
                                    case when l_obj.get_boolean('hold') then 'Y' else 'N' end,
                                    l_obj.get_string('holdReason'));
        end if;

        line(p_auth, p_line_id);
    exception
        when others then fail;
    end update_line;

    procedure add_item(p_auth in varchar2, p_line_id in number, p_body in clob) is
        l_obj json_object_t;
        l_id  number;
    begin
        authenticate(p_auth, 'PAYROLL_PROCESS');
        require_org(run_org(line_run(p_line_id)));

        l_obj := json_object_t.parse(p_body);
        l_id := hr_payroll_pkg.add_manual_item(
                    p_line_id        => p_line_id,
                    p_component_code => l_obj.get_string('code'),
                    p_amount         => l_obj.get_number('amount'),
                    p_description    => l_obj.get_string('description'));

        line(p_auth, p_line_id);
    exception
        when others then fail;
    end add_item;

    procedure delete_item(p_auth in varchar2, p_item_id in number) is
        l_line_id number;
    begin
        authenticate(p_auth, 'PAYROLL_PROCESS');
        begin
            select line_id into l_line_id from hr_payroll_line_items where item_id = p_item_id;
        exception
            when no_data_found then raise_application_error(-20404, 'Item not found.');
        end;
        require_org(run_org(line_run(l_line_id)));

        hr_payroll_pkg.delete_manual_item(p_item_id);
        line(p_auth, l_line_id);
    exception
        when others then fail;
    end delete_item;

end hrms_api_pkg;
/
