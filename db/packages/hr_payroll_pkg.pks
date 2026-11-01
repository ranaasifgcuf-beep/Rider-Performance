create or replace package hr_payroll_pkg as
/*
  Monthly payroll engine + UAE WPS SIF generation.

  Lifecycle of a run (one per company / legal org per month):

      DRAFT --calculate--> CALCULATED --approve--> APPROVED --post--> POSTED
        ^                     |  ^                    |
        |                     |  +------reopen--------+
        +------ cancel (any status except POSTED) ----+

  calculate  : (re)builds one line per eligible employee. Safe to run
               many times. Manual adjustments, unpaid days and holds the
               user entered are kept; system items are rebuilt.
  approve    : freezes the numbers. SIF can be downloaded from here on.
  post       : consumes the deductions for real -- charge installments are
               marked PROCESSED, loan EMIs become PAYROLL_DEDUCTION
               transactions. Lines on hold consume nothing.

  Who is in a run?
      HR_EMP_LEGAL_PROFILE.LEGAL_ORG_ID = run org,
      HR_EMPLOYEES.WORKER_TYPE = 'DIRECT' (subcontract riders are paid by
      their supplier), and at least one day with status ACTIVE in
      HR_EMP_STATUS_HIST during the month. Eligible days = the days that
      status was ACTIVE, so mid-month joiners / leavers prorate themselves.

  Where does salary come from?
      HR_EMP_SALARY_LINES (effective-dated structure). If an employee has
      no structure, HR_EMP_LEGAL_PROFILE.WPS_CONTRACT_SALARY is used as
      BASIC so existing data keeps working on day one.
*/

    -- Statutory guard: system deductions (charges + loan EMIs) are capped at
    -- this share of gross pay. Anything above is deferred to next month, not
    -- lost (the installment / EMI simply stays open).
    c_max_deduction_pct constant number := 0.50;

    -- HR_EMP_IDENTIFIERS.ID_TYPE values tried, in order, for the 14-digit
    -- MOL personal number written on each EDR record of the SIF file.
    c_sif_id_types constant varchar2(200) := 'MOL_PERSON_CODE,LABOUR_CARD,WORK_PERMIT';

    -- Who is acting. APEX sets APP_USER itself; the REST API calls this
    -- after validating the bearer token.
    procedure set_actor(p_username in varchar2);
    function  actor return varchar2;

    -- ---- salary structure -------------------------------------------------
    -- Sets a component's monthly amount from p_effective_from onwards.
    -- The currently open line (if any) is end-dated the day before.
    -- p_amount = 0 ends the component.
    procedure set_salary_component (
        p_emp_id         in number,
        p_component_code in varchar2,
        p_amount         in number,
        p_effective_from in date default trunc(sysdate,'MM'),
        p_remarks        in varchar2 default null
    );

    -- ---- run lifecycle ----------------------------------------------------
    function create_run (
        p_org_id                in number,
        p_period_month          in date,
        p_employer_routing_code in varchar2 default null,
        p_remarks               in varchar2 default null
    ) return number;

    procedure calculate_run (p_run_id in number);
    procedure approve_run   (p_run_id in number);
    procedure reopen_run    (p_run_id in number);
    procedure post_run      (p_run_id in number);
    procedure cancel_run    (p_run_id in number, p_reason in varchar2);

    -- ---- line edits (DRAFT / CALCULATED only; each recalculates the line) --
    procedure set_unpaid_days (p_line_id in number, p_unpaid_days in number);
    procedure set_hold        (p_line_id in number, p_hold_yn in varchar2, p_reason in varchar2 default null);

    function add_manual_item (
        p_line_id        in number,
        p_component_code in varchar2,
        p_amount         in number,
        p_description    in varchar2 default null
    ) return number;

    procedure delete_manual_item (p_item_id in number);

    -- ---- WPS ----------------------------------------------------------------
    -- Returns the SIF file contents (EDR lines + SCR trailer) and its
    -- standard file name. Allowed once the run is APPROVED or POSTED.
    procedure generate_sif (
        p_run_id    in  number,
        p_file_name out varchar2,
        p_content   out clob
    );

end hr_payroll_pkg;
/
