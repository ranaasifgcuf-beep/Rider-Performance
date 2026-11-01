create or replace package hrms_api_pkg as
/*
  JSON REST API behind the "HRMS Web" front-end (web/), published through
  ORDS by db/ords/hrms_api_ords.sql. Every handler is a one-line call
  into this package, so all logic, validation and permission checks live
  here and can be unit-tested from SQL Developer.

  Authentication: POST auth/login with the same username / password as the
  APEX app (sec_auth_pkg). It returns a random bearer token; only its
  SHA-256 hash is stored (HR_API_SESSIONS). Send it back on every call as
      Authorization: Bearer <token>

  Authorization: permission codes from SEC_PERMS via the user's roles, and
  company scoping via SEC_USER_ORGS -- checked inside every procedure,
  not only in the UI (closes gap #4 of docs/gap-analysis.md for this API).

  Errors come back as {"error": "<message a person can read>"} with
  400 / 401 / 403 / 404 / 409 / 429 / 500.
*/

    c_session_hours constant number := 12;

    procedure login   (p_body in clob, p_client_info in varchar2 default null);
    procedure logout  (p_auth in varchar2);
    procedure me      (p_auth in varchar2);

    procedure dashboard  (p_auth in varchar2);
    procedure orgs       (p_auth in varchar2);
    procedure components (p_auth in varchar2);

    procedure employees  (p_auth in varchar2, p_q in varchar2, p_status in varchar2,
                          p_offset in number, p_limit in number);
    procedure employee   (p_auth in varchar2, p_emp_id in number);
    procedure put_salary (p_auth in varchar2, p_emp_id in number, p_body in clob);

    procedure runs       (p_auth in varchar2);
    procedure create_run (p_auth in varchar2, p_body in clob);
    procedure run        (p_auth in varchar2, p_run_id in number);
    procedure run_lines  (p_auth in varchar2, p_run_id in number, p_q in varchar2, p_filter in varchar2);
    procedure run_action (p_auth in varchar2, p_run_id in number, p_body in clob);
    procedure run_sif    (p_auth in varchar2, p_run_id in number);

    procedure line        (p_auth in varchar2, p_line_id in number);
    procedure update_line (p_auth in varchar2, p_line_id in number, p_body in clob);
    procedure add_item    (p_auth in varchar2, p_line_id in number, p_body in clob);
    procedure delete_item (p_auth in varchar2, p_item_id in number);

end hrms_api_pkg;
/
