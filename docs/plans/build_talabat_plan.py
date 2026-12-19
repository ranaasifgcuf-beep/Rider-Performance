import datetime as dt, json, sys
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.chart import BarChart, LineChart, Reference
from openpyxl.chart.series import SeriesLabel
from openpyxl.comments import Comment
from openpyxl.utils import get_column_letter as L

F="Arial"
def f(**k): return Font(name=F,**k)
BLUE=f(color="0000FF"); BOLD=f(bold=True); NORM=f(); GREEN=f(color="008000")
HDR=PatternFill("solid",fgColor="FF5A00"); HF=f(bold=True,color="FFFFFF")
YEL=PatternFill("solid",fgColor="FFFF00"); TOT=PatternFill("solid",fgColor="FCE4D6")
SUB=PatternFill("solid",fgColor="F2F2F2")
thin=Side(style="thin",color="BFBFBF"); BOX=Border(left=thin,right=thin,top=thin,bottom=thin)
NUM="#,##0;(#,##0);-"
CITIES=["Dubai","Sharjah","Abu Dhabi","Al Ain","Ras Al Khaimah (RAK)"]
CUR=[114,99,114,20,0]   # Oct-26 active Talabat riders from payroll (=347)
MONTHS=[dt.date(2027,m,1) for m in range(1,13)]

TREND=json.load(open(sys.argv[1]))  # list of dicts: m, Dubai, Sharjah, AbuDhabi, AlAin, rostered, drops, new, left

PLANS=[
 dict(sheet="Plan A - Base", name="Plan A - Base (steady)",
      desc="Steady build: average onboarding Jan-Feb, moderate through summer, peak intake Sep-Nov. 500 reached Dec-27.",
      tgt=[120,165,170,25,20], ph=[.05,.10,.17,.24,.31,.37,.43,.50,.63,.77,.90,1.0], rak=4),
 dict(sheet="Plan B - Conservative", name="Plan B - Conservative (back-loaded)",
      desc="Light growth Jan-Aug (close to the 2026 trend), most growth delivered in the Sep-Dec peak. 500 reached only in Dec-27.",
      tgt=[120,165,170,25,20], ph=[.04,.08,.12,.16,.20,.24,.28,.33,.48,.65,.83,1.0], rak=4),
 dict(sheet="Plan C - Accelerated", name="Plan C - Accelerated (500 by Oct)",
      desc="Faster ramp from March; existing cities complete growth by Oct-27 so the fleet hits 500 in Oct, then 510 by Dec as RAK keeps adding 5/month. Highest hiring load.",
      tgt=[120,170,170,25,25], ph=[.07,.14,.24,.34,.44,.53,.62,.71,.86,1.0,1.0,1.0], rak=5),
 dict(sheet="Plan D - Retention+RAK", name="Plan D - Retention + RAK max",
      desc="Base phasing, RAK at the maximum 5 riders/month, and attrition cut to 6%/month through retention (incentives, bike/visa support, supervisor follow-up). Same 500, far fewer hires.",
      tgt=[120,160,170,25,25], ph=[.05,.10,.17,.24,.31,.37,.43,.50,.63,.77,.90,1.0], rak=5, attr=0.06),
]

wb=Workbook()
def hdr(ws,row,vals,col=1):
    for i,v in enumerate(vals):
        c=ws.cell(row,col+i,v); c.font=HF; c.fill=HDR; c.border=BOX
        c.alignment=Alignment(horizontal="center",vertical="center",wrap_text=True)
        if isinstance(v,dt.date): c.number_format="mmm-yy"
def title(ws,t,sub=None):
    ws["A1"]=t; ws["A1"].font=f(bold=True,size=14,color="FF5A00")
    if sub: ws["A2"]=sub; ws["A2"].font=f(italic=True,color="595959")
def boxrow(ws,r,c1,c2,fmt=None,font=None,fill=None):
    for c in range(c1,c2+1):
        x=ws.cell(r,c); x.border=BOX
        if fmt and c>c1: x.number_format=fmt
        if font: x.font=font
        if fill: x.fill=fill
def note(ws,ref,t): ws[ref]=t; ws[ref].font=f(italic=True,color="595959",size=9)

C=wb.active; C.title="Comparison"
T=wb.create_sheet("Trend 2026")
A=wb.create_sheet("Assumptions")

# ---------------- Assumptions ----------------
title(A,"Shared Assumptions","Yellow cells = inputs. Used by all four plans.")
hdr(A,3,["City","Current active riders","Source"])
for i,c in enumerate(CITIES):
    r=4+i; A.cell(r,1,c); x=A.cell(r,2,CUR[i]); x.font=BLUE; x.fill=YEL
    A.cell(r,3,"Payroll PL-10/2026, Talabat riders with pickups/drops > 0" if i<4 else "Not yet launched").font=f(size=9,color="595959")
    boxrow(A,r,1,3,"#,##0")
A["A9"]="Total"; A["B9"]="=SUM(B4:B8)"; boxrow(A,9,1,3,"#,##0",BOLD,TOT)
A["B4"].comment=Comment("Oct-26 active Talabat riders by city from payroll file PL- 10/2026 (Combined Salary_Details). Total 347 matches the current figure. Nov-26 payroll shows 362 active.","Plan")
A["A11"]="Planning parameters"; A["A11"].font=BOLD
params=[("RAK launch month",dt.date(2027,8,1),"mmm-yy","No RAK riders in any 2026 payroll, so RAK launch is taken as Aug-2027."),
        ("Monthly rider attrition","=ROUND('Trend 2026'!K{avg},3)","0.0%","Actual average Jun-Nov 2026 from payroll (riders active last month but not this month). Overwrite to model a retention target."),
        ("Spare bike buffer",0.05,"0.0%","Assumption: 5% spare bikes for service / accident downtime."),
        ("Riders per supervisor",40,"0","Assumption: 1 supervisor / team leader per 40 riders."),
        ("RAK max riders added per month",5,"0","From the user: RAK can absorb at most 4-5 new riders per month."),
        ("Onboarding lead time (days)",45,"0","Assumption: visa, medical, EID, licence, Talabat training. Start recruiting ~1.5 months before the hire month.")]
PARAMS=params
for i,(k,v,fmt,n) in enumerate(params):
    r=12+i; A.cell(r,1,k); x=A.cell(r,2,v); x.number_format=fmt; x.border=BOX; x.fill=YEL
    x.font=GREEN if str(v).startswith("=") else BLUE
    A.cell(r,3,n).font=f(italic=True,color="595959",size=9)
A.column_dimensions["A"].width=30; A.column_dimensions["B"].width=20; A.column_dimensions["C"].width=60

# ---------------- Trend ----------------
title(T,"Talabat Rider Trend - actuals from monthly payroll","Source: Al Najah payroll files 'PL- MM/YYYY', tab Combined Salary_Details. Active = Talabat rider with pickups or drops > 0 in the month. Joined/left and drops available from May-26 only.")
hdr(T,4,["Month","Dubai","Sharjah","Abu Dhabi","Al Ain","Total active","Rostered (on payroll)","Total drops","Riders joined","Riders left","Attrition % (left / prior active)","Drops per active rider","Net change"])
r0=5
for i,d in enumerate(TREND):
    r=r0+i
    T.cell(r,1,dt.date(int(d["m"][:4]),int(d["m"][5:7]),1)).number_format="mmm-yy"
    for j,k in enumerate(["Dubai","Sharjah","AbuDhabi","AlAin"]): T.cell(r,2+j,d[k]).font=BLUE
    T.cell(r,6,f"=SUM(B{r}:E{r})")
    for j,k in ((7,"rostered"),(8,"drops"),(9,"new"),(10,"left")):
        v=d.get(k); 
        if v is not None: T.cell(r,j,v).font=BLUE
    T.cell(r,11,f'=IF(OR(J{r}="",{"TRUE" if i==0 else f"F{r-1}=0"}),"",J{r}/F{r-1})')
    T.cell(r,12,f'=IF(OR(H{r}="",F{r}=0),"",H{r}/F{r})')
    T.cell(r,13,"" if i==0 else f"=F{r}-F{r-1}")
    boxrow(T,r,1,13,NUM)
    T.cell(r,1).number_format="mmm-yy"; T.cell(r,11).number_format="0.0%"; T.cell(r,12).number_format="#,##0"
rl=r0+len(TREND)-1
avg=rl+1
T.cell(avg,1,"Average (months with data)")
T.cell(avg,9,f"=AVERAGE(I{r0}:I{rl})"); T.cell(avg,10,f"=AVERAGE(J{r0}:J{rl})")
T.cell(avg,11,f"=AVERAGE(K{r0}:K{rl})"); T.cell(avg,13,f"=AVERAGE(M{r0+1}:M{rl})")
boxrow(T,avg,1,13,"#,##0.0",BOLD,TOT); T.cell(avg,11).number_format="0.0%"
A["B13"]=f"=ROUND('Trend 2026'!K{avg},3)"
k=avg+2
T.cell(k,1,"Key findings").font=BOLD
first,last=TREND[0],TREND[-1]
ft=["- Active Talabat riders roughly doubled in 13 months: 181 (Oct-25) to 362 (Nov-26), about +14 net per month. Plan A needs about +13 per month, so it is in line with the trend.",
    "- Apr-26: many riders were re-tagged from Dubai to Sharjah and Abu Dhabi (city labelling change in payroll), so city-level jumps around Apr-Jun partly reflect re-tagging rather than real moves.",
    "- Since Jun-26 the total has been flat (338-362) while drops kept rising, so the network can absorb more riders.",
"- Abu Dhabi and Sharjah are the growth cities; Dubai has reduced since mid-2026; Al Ain flat at ~15-25.",
        "- Attrition is high (riders leaving every month), so gross hiring must be ~3-4x the net growth. Retention is the biggest lever for reaching 500.",
    "- RAK: no riders yet in any payroll month."]
for i,t in enumerate(ft): T.cell(k+1+i,1,t)
T.column_dimensions["A"].width=14
for c in range(2,14): T.column_dimensions[L(c)].width=12
T.column_dimensions["K"].width=15; T.row_dimensions[4].height=45
ch=LineChart(); ch.title="Active Talabat riders by city (payroll actuals)"; ch.y_axis.title="Riders"
ch.add_data(Reference(T,min_col=2,max_col=6,min_row=4,max_row=rl),titles_from_data=True)
ch.set_categories(Reference(T,min_col=1,min_row=r0,max_row=rl))
ch.roundedCorners=False; ch.legend.position="b"; ch.legend.overlay=False; ch.title.overlay=False
ch.x_axis.delete=False; ch.y_axis.delete=False; ch.x_axis.number_format="mmm-yy"; ch.height=8; ch.width=20
T.add_chart(ch,f"A{k+7}")

# ---------------- Plan sheets ----------------
COLS=[L(3+j) for j in range(12)]
def plan_sheet(p):
    S=wb.create_sheet(p["sheet"])
    title(S,p["name"],p["desc"])
    S["A4"]="Inputs for this plan (yellow)"; S["A4"].font=BOLD
    hdr(S,5,["City","Current","Dec-27 target","Growth"])
    for i in range(5):
        r=6+i
        S.cell(r,1,f"=Assumptions!A{4+i}").font=GREEN
        S.cell(r,2,f"=Assumptions!B{4+i}").font=GREEN
        x=S.cell(r,3,p["tgt"][i]); x.font=BLUE; x.fill=YEL
        S.cell(r,4,f"=C{r}-B{r}"); boxrow(S,r,1,4,NUM)
        S.cell(r,1).font=GREEN; S.cell(r,2).font=GREEN; S.cell(r,3).font=BLUE
    S["A11"]="Total"; S["B11"]="=SUM(B6:B10)"; S["C11"]="=SUM(C6:C10)"; S["D11"]="=SUM(D6:D10)"
    boxrow(S,11,1,4,NUM,BOLD,TOT)
    S["E11"]='=IF(C11>=500,"OK - at least 500","Check: targets below 500")'; S["E11"].font=f(italic=True)
    S["F5"]="Plan levers"; S["F5"].font=HF; S["F5"].fill=HDR; S["G5"].fill=HDR
    S["F6"]="RAK riders added / month"; x=S["G6"]; x.value=p["rak"]; x.font=BLUE; x.fill=YEL
    S["F7"]="Monthly attrition"; x=S["G7"]; x.value=p.get("attr","=Assumptions!B13"); x.number_format="0.0%"; x.fill=YEL
    x.font=BLUE if "attr" in p else GREEN
    S["H6"]='=IF(G6>Assumptions!B16,"Above RAK max ("&Assumptions!B16&"/month)","OK (max "&Assumptions!B16&"/month)")'
    S["H7"]="2026 actual: " ; S["I7"]="=Assumptions!B13"; S["I7"].number_format="0.0%"
    for rr in (6,7):
        for cc in (6,7): S.cell(rr,cc).border=BOX
    S["A13"]="Phasing - cumulative % of growth delivered by month-end (Dubai, Sharjah, Abu Dhabi, Al Ain)"; S["A13"].font=BOLD
    hdr(S,14,["",""]+MONTHS)
    S["A15"]="Cumulative %"
    for j,v in enumerate(p["ph"]):
        x=S.cell(15,3+j,v); x.font=BLUE; x.fill=YEL; x.number_format="0%"; x.border=BOX
    S["A16"]="Share of growth in month"
    for j in range(12):
        S.cell(16,3+j,f"={COLS[j]}15" if j==0 else f"={COLS[j]}15-{COLS[j-1]}15").number_format="0%"
        S.cell(16,3+j).border=BOX
    rak_note="RAK starts in the launch month (Assumptions) and adds the 'RAK riders added / month' lever each month until it reaches its target."
    note(S,"A17",rak_note)

    S["A19"]="Month-end active riders"; S["A19"].font=BOLD
    hdr(S,20,["City","Current"]+MONTHS+["Net growth"])
    for i in range(5):
        r=21+i; tr=6+i
        S.cell(r,1,f"=A{tr}").font=GREEN; S.cell(r,2,f"=B{tr}")
        for j,cl in enumerate(COLS):
            if i<4:
                fm=f"=ROUND($B{r}+($C${tr}-$B{r})*{cl}$15,0)"
            else:
                Lc="Assumptions!$B$12"
                k_=f"((YEAR({cl}$20)-YEAR({Lc}))*12+MONTH({cl}$20)-MONTH({Lc})+1)"
                fm=f"=IF({cl}$20<{Lc},$B{r},MIN($C${tr},$B{r}+{k_}*$G$6))"
            S.cell(r,3+j,fm)
        S.cell(r,15,f"=N{r}-B{r}")
        boxrow(S,r,1,15,NUM); S.cell(r,1).font=GREEN
    S["A26"]="Total active riders"
    for c in range(2,16): S.cell(26,c,f"=SUM({L(c)}21:{L(c)}25)")
    boxrow(S,26,1,15,NUM,BOLD,TOT)
    S["A27"]="Net change vs prior month"
    for c in range(3,15): S.cell(27,c,f"={L(c)}26-{L(c-1)}26")
    boxrow(S,27,1,15,NUM)

    S["A29"]="Hiring plan - gross hires per month (growth + replacing attrition)"; S["A29"].font=BOLD
    hdr(S,30,["City",""]+MONTHS+["Total 2027"])
    for i in range(5):
        r=31+i; hr=21+i
        S.cell(r,1,f"=A{6+i}").font=GREEN
        for j,cl in enumerate(COLS):
            pl=L(2+j)
            S.cell(r,3+j,f"=MAX(0,{cl}{hr}-{pl}{hr})+ROUND({pl}{hr}*$G$7,0)")
        S.cell(r,15,f"=SUM(C{r}:N{r})"); boxrow(S,r,1,15,NUM); S.cell(r,1).font=GREEN
    S["A36"]="Total gross hires"
    for c in range(3,16): S.cell(36,c,f"=SUM({L(c)}31:{L(c)}35)")
    boxrow(S,36,1,15,NUM,BOLD,TOT)
    S["A37"]="  of which growth (new positions)"
    for j,cl in enumerate(COLS):
        pl=L(2+j); S.cell(37,3+j,"="+"+".join(f"MAX(0,{cl}{21+i}-{pl}{21+i})" for i in range(5)))
    S["O37"]="=SUM(C37:N37)"; boxrow(S,37,1,15,NUM)
    S["A38"]="  of which attrition replacement"
    for c in range(3,16): S.cell(38,c,f"={L(c)}36-{L(c)}37")
    boxrow(S,38,1,15,NUM)
    S["A39"]="Recruitment pipeline to start (lead time)"
    for j in range(12):
        S.cell(39,3+j, f"=IF({j+2}<=11,{COLS[min(j+2,11)]}36,\"\")" if j+2<=11 else "")
    boxrow(S,39,1,15,NUM)
    note(S,"A40","Row 39: candidates that must enter visa/onboarding in each month to be riding ~2 months later (≈45-day lead time).")

    S["A42"]="Resources at quarter-end"; S["A42"].font=BOLD
    q={"Current":"B","Mar-27":"E","Jun-27":"H","Sep-27":"K","Dec-27":"N"}
    hdr(S,43,["Item"]+list(q))
    items=[("Active riders",lambda c:f"={c}26"),
           ("Bikes (incl. spare)",lambda c:f"=ROUNDUP({c}26*(1+Assumptions!$B$14),0)"),
           ("SIM cards",lambda c:f"={c}26"),
           ("Supervisors / team leaders",lambda c:f"=SUMPRODUCT(ROUNDUP({c}21:{c}25/Assumptions!$B$15,0))")]
    for i,(k,fn) in enumerate(items):
        r=44+i; S.cell(r,1,k)
        for j,c in enumerate(q.values()): S.cell(r,2+j,fn(c))
        boxrow(S,r,1,6,NUM)
    S.column_dimensions["A"].width=34; S.column_dimensions["B"].width=10
    for c in range(3,16): S.column_dimensions[L(c)].width=9
    S.column_dimensions["O"].width=11
    bc=BarChart(); bc.type="col"; bc.grouping="stacked"; bc.overlap=100
    bc.title="Active riders by city"; bc.y_axis.title="Riders"
    bc.add_data(Reference(S,min_col=2,max_col=14,min_row=21,max_row=25),from_rows=True,titles_from_data=False)
    bc.set_categories(Reference(S,min_col=2,max_col=14,min_row=20))
    for s,nm,col in zip(bc.series,CITIES,["FF5A00","411517","F2A541","7A9E7E","3C6E9F"]):
        s.tx=SeriesLabel(v=nm); s.graphicalProperties.solidFill=col; s.graphicalProperties.line.solidFill=col
    bc.roundedCorners=False; bc.legend.position="b"; bc.legend.overlay=False; bc.title.overlay=False
    bc.x_axis.delete=False; bc.y_axis.delete=False; bc.x_axis.number_format="mmm-yy"; bc.height=8; bc.width=22
    S.add_chart(bc,"H42")
    S.freeze_panes="C21" if False else None
    return S
for p in PLANS: plan_sheet(p)


# ---------------- Net Additions ----------------
N=wb.create_sheet("Net Additions",1)
title(N,"Net Addition Plan 2027 - net new active riders per month","Net addition = month-end active riders minus prior month-end (after replacing leavers). Positive = fleet growth. Linked to each plan tab.")
row=4
for p in PLANS:
    s=f"'{p['sheet']}'"
    N.cell(row,1,p["name"]).font=f(bold=True,size=12,color="FF5A00"); row+=1
    hdr(N,row,["City"]+MONTHS+["Total net add 2027","Dec-27 riders"]); hr=row; row+=1
    first=row
    for i in range(5):
        N.cell(row,1,f"=Assumptions!A{4+i}").font=GREEN
        for j in range(12):
            cl=L(3+j); pl=L(2+j)
            N.cell(row,2+j,f"={s}!{cl}{21+i}-{s}!{pl}{21+i}")
        N.cell(row,14,f"=SUM(B{row}:M{row})"); N.cell(row,15,f"={s}!N{21+i}")
        boxrow(N,row,1,15,NUM); N.cell(row,1).font=GREEN; row+=1
    N.cell(row,1,"Total net additions")
    for c in range(2,16): N.cell(row,c,f"=SUM({L(c)}{first}:{L(c)}{row-1})")
    boxrow(N,row,1,15,NUM,BOLD,TOT); tot=row; row+=1
    N.cell(row,1,"Cumulative net additions")
    for j in range(12):
        N.cell(row,2+j,f"=B{tot}" if j==0 else f"={L(1+j)}{row}+{L(2+j)}{tot}")
    boxrow(N,row,1,15,NUM); row+=1
    N.cell(row,1,"Month-end active riders")
    for j in range(12): N.cell(row,2+j,f"={s}!{L(3+j)}26")
    boxrow(N,row,1,15,NUM,BOLD); row+=1
    N.cell(row,1,"Gross hires needed (incl. replacing leavers)")
    for j in range(12): N.cell(row,2+j,f"={s}!{L(3+j)}36")
    N.cell(row,14,f"=SUM(B{row}:M{row})")
    boxrow(N,row,1,15,NUM); N.cell(row,1).font=f(italic=True)
    for c in range(1,16): N.cell(row,c).font=f(italic=True,color="595959")
    row+=3
N.column_dimensions["A"].width=40
for c in range(2,14): N.column_dimensions[L(c)].width=9
N.column_dimensions["N"].width=12; N.column_dimensions["O"].width=11
N.freeze_panes="B4"

# ---------------- Simple Net Growth Plan ----------------
from openpyxl.worksheet.datavalidation import DataValidation
G=wb.create_sheet("Net Growth Plan",0)
G["A1"]="Talabat Net Growth Plan 2027"; G["A1"].font=f(bold=True,size=14,color="FF5A00")
G["A2"]="Net new active riders per city per month"; G["A2"].font=f(italic=True,color="595959")
G["A3"]="Plan shown (choose A / B / C / D):"; G["A3"].font=BOLD
G["C3"]="A"; G["C3"].font=f(bold=True,color="0000FF"); G["C3"].fill=YEL; G["C3"].alignment=Alignment(horizontal="center"); G["C3"].border=BOX
dv=DataValidation(type="list",formula1='"A,B,C,D"',allow_blank=False); G.add_data_validation(dv); dv.add("C3")
G["D3"]='=CHOOSE(MATCH(C3,{"A","B","C","D"},0),"'+'","'.join(p["name"] for p in PLANS)+'")'; G["D3"].font=f(italic=True)
shs=[f"'{p['sheet']}'" for p in PLANS]
hdr(G,5,["City","Current"]+MONTHS+["Total 2027","Dec-27 riders"])
for i in range(5):
    r=6+i; pr=21+i
    G.cell(r,1,f"=Assumptions!A{4+i}")
    G.cell(r,2,f"=Assumptions!B{4+i}")
    for j in range(12):
        cl=L(3+j); pl=L(2+j)
        G.cell(r,3+j,"=CHOOSE(MATCH($C$3,{\"A\",\"B\",\"C\",\"D\"},0),"+",".join(f"{s}!{cl}{pr}-{s}!{pl}{pr}" for s in shs)+")")
    G.cell(r,15,f"=SUM(C{r}:N{r})"); G.cell(r,16,f"=B{r}+O{r}")
    boxrow(G,r,1,16,NUM)
G["A11"]="Total net growth"
for c in range(2,17): G.cell(11,c,f"=SUM({L(c)}6:{L(c)}10)")
boxrow(G,11,1,16,NUM,BOLD,TOT)
G["A12"]="Total riders at month-end"
G["B12"]="=B11"
for j in range(12): G.cell(12,3+j,f"={L(2+j)}12+{L(3+j)}11")
boxrow(G,12,1,16,NUM,BOLD)
G["A14"]="Net growth = additional active riders vs previous month (leavers already replaced). Plan details: see the other tabs."
G["A14"].font=f(italic=True,color="595959",size=9)
G.column_dimensions["A"].width=24; G.column_dimensions["B"].width=10
for c in range(3,15): G.column_dimensions[L(c)].width=8
G.column_dimensions["O"].width=11; G.column_dimensions["P"].width=12
G.row_dimensions[5].height=30
# ---------------- Comparison ----------------
title(C,"Talabat Rider Expansion 2027 - Plan Options","From 347 active riders to 500 by 2027 | Dubai, Sharjah, Abu Dhabi, Al Ain + RAK launch | Prepared Dec-2026")
names=[p["name"] for p in PLANS]; sh=[f"'{p['sheet']}'" for p in PLANS]
hdr(C,4,["Metric"]+names)
rows=[("Current active riders",lambda s:f"={s}!B26",NUM),
      ("Active riders Mar-27",lambda s:f"={s}!E26",NUM),
      ("Active riders Jun-27",lambda s:f"={s}!H26",NUM),
      ("Active riders Sep-27",lambda s:f"={s}!K26",NUM),
      ("Active riders Dec-27",lambda s:f"={s}!N26",NUM),
      ("Month 500 is reached",lambda s:f'=IF(COUNTIF({s}!C26:N26,"<500")>=12,"Not reached",INDEX({s}!C20:N20,COUNTIF({s}!C26:N26,"<500")+1))',"mmm-yy"),
      ("Avg net growth / month Jan-Aug",lambda s:f"=AVERAGE({s}!C27:J27)","#,##0.0"),
      ("Avg net growth / month Sep-Dec",lambda s:f"=AVERAGE({s}!K27:N27)","#,##0.0"),
      ("Monthly attrition assumed",lambda s:f"={s}!G7","0.0%"),
      ("RAK riders added / month (from Aug-27)",lambda s:f"={s}!G6",NUM),
      ("Gross hires 2027 (total)",lambda s:f"={s}!O36",NUM),
      ("  of which growth",lambda s:f"={s}!O37",NUM),
      ("  of which attrition replacement",lambda s:f"={s}!O38",NUM),
      ("Avg hires / month Jan-Feb",lambda s:f"=AVERAGE({s}!C36:D36)","#,##0"),
      ("Avg hires / month Sep-Dec (peak)",lambda s:f"=AVERAGE({s}!K36:N36)","#,##0"),
      ("Highest single-month hires",lambda s:f"=MAX({s}!C36:N36)",NUM),
      ("Sharjah + Abu Dhabi share of fleet Dec-27",lambda s:f"=({s}!N22+{s}!N23)/{s}!N26","0.0%"),
      ("RAK riders Dec-27",lambda s:f"={s}!N25",NUM),
      ("Bikes needed Dec-27 (incl. spare)",lambda s:f"={s}!F45",NUM),
      ("Supervisors Dec-27",lambda s:f"={s}!F47",NUM)]
for i,(k,fn,fmt) in enumerate(rows):
    r=5+i; C.cell(r,1,k)
    for j,s in enumerate(sh): C.cell(r,2+j,fn(s)).number_format=fmt
    boxrow(C,r,1,5)
    for j in range(4): C.cell(r,2+j).number_format=fmt; C.cell(r,2+j).alignment=Alignment(horizontal="right")
cr=5+len(rows)+1
C.cell(cr,1,"Dec-27 riders by city").font=BOLD
hdr(C,cr+1,["City"]+names)
for i in range(5):
    r=cr+2+i; C.cell(r,1,f"=Assumptions!A{4+i}").font=GREEN
    for j,s in enumerate(sh): C.cell(r,2+j,f"={s}!N{21+i}")
    boxrow(C,r,1,5,NUM); C.cell(r,1).font=GREEN
r=cr+7; C.cell(r,1,"Total")
for j in range(4): C.cell(r,2+j,f"=SUM({L(2+j)}{cr+2}:{L(2+j)}{cr+6})")
boxrow(C,r,1,5,NUM,BOLD,TOT)

dr=r+2
C.cell(dr,1,"How the plans differ").font=BOLD
for i,p in enumerate(PLANS): C.cell(dr+1+i,1,f"{p['name']}: {p['desc']}")
C.cell(dr+6,1,"Common to all plans").font=BOLD
common=["- Starting point: 347 active Talabat riders (Oct-26 payroll). Nov-26 payroll already shows 362.",
        "- Average onboarding in Jan-Feb; peak onboarding from September (winter / Q4 demand).",
        "- Sharjah and Abu Dhabi are the major growth cities, in line with the 2026 trend (see 'Trend 2026').",
        "- RAK launches Aug-27 and adds max 4-5 riders a month (20-25 by Dec-27), with supervisor, bikes and SIMs in place before the first shift.",
        "- Attrition (2026 actual rate; Plan D assumes 6% with retention actions) is replaced every month on top of growth; recruitment starts ~45 days ahead.",
        "- Change any yellow cell (targets, phasing, attrition, RAK launch) and every figure updates."]
for i,t in enumerate(common): C.cell(dr+7+i,1,t)

# line chart data block (hidden-ish, to the right)
C.cell(4,8,"Month").font=BOLD
for j,p in enumerate(PLANS): C.cell(4,9+j,p["sheet"].split(" - ")[0]+" "+p["sheet"].split(" - ")[1]).font=BOLD
C.cell(5,8,dt.date(2026,12,1)).number_format="mmm-yy"
for j,s in enumerate(sh): C.cell(5,9+j,f"={s}!B26")
for m in range(12):
    r=6+m; C.cell(r,8,MONTHS[m]).number_format="mmm-yy"
    for j,s in enumerate(sh): C.cell(r,9+j,f"={s}!{COLS[m]}26")
for r in range(4,18):
    for c in range(8,13): C.cell(r,c).border=BOX
lc=LineChart(); lc.title="Total active riders - plan options"; lc.y_axis.title="Riders"
lc.add_data(Reference(C,min_col=9,max_col=12,min_row=4,max_row=17),titles_from_data=True)
lc.set_categories(Reference(C,min_col=8,min_row=5,max_row=17))
for s,col in zip(lc.series,["FF5A00","7F7F7F","411517","3C6E9F"]): s.graphicalProperties.line.solidFill=col; s.graphicalProperties.line.width=28000; s.smooth=False
lc.roundedCorners=False; lc.legend.position="b"; lc.legend.overlay=False; lc.title.overlay=False
lc.x_axis.delete=False; lc.y_axis.delete=False; lc.x_axis.number_format="mmm-yy"
lc.y_axis.scaling.min=300; lc.height=9; lc.width=20
C.add_chart(lc,"H19")
C.column_dimensions["A"].width=40
for c in "BCDE": C.column_dimensions[c].width=20
C.column_dimensions["G"].width=3; C.column_dimensions["H"].width=10
for c in "IJKL": C.column_dimensions[c].width=17
C.row_dimensions[4].height=32

for ws in wb.worksheets:
    ws.sheet_view.showGridLines=False
    for row in ws.iter_rows():
        for c in row:
            if c.font.name!=F: c.font=Font(name=F,bold=c.font.bold,italic=c.font.italic,color=c.font.color,size=c.font.size)
wb.save(sys.argv[2])
