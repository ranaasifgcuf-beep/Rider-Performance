-- ============================================================
-- ORDS REST module for the HRMS web front-end (web/).
--
--   Base URL:  https://<host>/ords/<schema-alias>/hrms/v1/
--
-- Every handler is a one-line call into HRMS_API_PKG, which does the
-- bearer-token check, permission check and JSON output itself.
--
-- Before running: the schema must be REST-enabled once, e.g.
--   begin ords.enable_schema(p_enabled => true,
--                            p_url_mapping_type => 'BASE_PATH',
--                            p_url_mapping_pattern => 'hrms'); end;
--
-- Set web_origin to where the web app is hosted (comma-separate several),
-- so the browser is allowed to call the API (CORS).
-- ============================================================
define web_origin = 'https://hrms.example.com'

begin
    ords.delete_module(p_module_name => 'hrms.v1');  -- safe re-run
exception when others then null;
end;
/

declare
    c_mod constant varchar2(30) := 'hrms.v1';

    procedure tpl(p_pattern in varchar2) is
    begin
        ords.define_template(p_module_name => c_mod, p_pattern => p_pattern);
    end;

    procedure h(p_pattern in varchar2, p_method in varchar2, p_call in varchar2,
                p_auth in boolean default true) is
    begin
        ords.define_handler(
            p_module_name    => c_mod,
            p_pattern        => p_pattern,
            p_method         => p_method,
            p_source_type    => ords.source_type_plsql,
            p_items_per_page => 0,
            p_source         => 'begin hrms_api_pkg.' || p_call || '; end;');
        if p_auth then
            ords.define_parameter(
                p_module_name        => c_mod,
                p_pattern            => p_pattern,
                p_method             => p_method,
                p_name               => 'Authorization',
                p_bind_variable_name => 'auth',
                p_source_type        => 'HEADER',
                p_param_type         => 'STRING',
                p_access_method      => 'IN');
        end if;
    end;
begin
    ords.define_module(
        p_module_name     => c_mod,
        p_base_path       => '/hrms/v1/',
        p_items_per_page  => 0,
        p_status          => 'PUBLISHED',
        p_origins_allowed => '&web_origin',
        p_comments        => 'HRMS web front-end API (see db/packages/hrms_api_pkg.pks)');

    tpl('auth/login');
    h('auth/login', 'POST', 'login(:body_text, owa_util.get_cgi_env(''HTTP_USER_AGENT''))', p_auth => false);
    tpl('auth/logout');
    h('auth/logout', 'POST', 'logout(:auth)');
    tpl('me');
    h('me', 'GET', 'me(:auth)');

    tpl('dashboard');
    h('dashboard', 'GET', 'dashboard(:auth)');
    tpl('orgs');
    h('orgs', 'GET', 'orgs(:auth)');
    tpl('pay-components');
    h('pay-components', 'GET', 'components(:auth)');

    tpl('employees');
    h('employees', 'GET', 'employees(:auth, :q, :status, :offset, :limit)');
    tpl('employees/:id');
    h('employees/:id', 'GET', 'employee(:auth, :id)');
    tpl('employees/:id/salary');
    h('employees/:id/salary', 'PUT', 'put_salary(:auth, :id, :body_text)');

    tpl('payroll/runs');
    h('payroll/runs', 'GET',  'runs(:auth)');
    h('payroll/runs', 'POST', 'create_run(:auth, :body_text)');
    tpl('payroll/runs/:id');
    h('payroll/runs/:id', 'GET', 'run(:auth, :id)');
    tpl('payroll/runs/:id/lines');
    h('payroll/runs/:id/lines', 'GET', 'run_lines(:auth, :id, :q, :filter)');
    tpl('payroll/runs/:id/actions');
    h('payroll/runs/:id/actions', 'POST', 'run_action(:auth, :id, :body_text)');
    tpl('payroll/runs/:id/sif');
    h('payroll/runs/:id/sif', 'GET', 'run_sif(:auth, :id)');

    tpl('payroll/lines/:id');
    h('payroll/lines/:id', 'GET', 'line(:auth, :id)');
    h('payroll/lines/:id', 'PUT', 'update_line(:auth, :id, :body_text)');
    tpl('payroll/lines/:id/items');
    h('payroll/lines/:id/items', 'POST', 'add_item(:auth, :id, :body_text)');
    tpl('payroll/items/:id');
    h('payroll/items/:id', 'DELETE', 'delete_item(:auth, :id)');

    commit;
end;
/
