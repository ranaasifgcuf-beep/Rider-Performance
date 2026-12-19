import datetime as dt, sys
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter as L
F="Arial"
def f(**k): return Font(name=F,**k)
HDR=PatternFill("solid",fgColor="FF5A00"); TOT=PatternFill("solid",fgColor="FCE4D6")
thin=Side(style="thin",color="BFBFBF"); BOX=Border(left=thin,right=thin,top=thin,bottom=thin)
NUM="#,##0;(#,##0);-"
M=[dt.date(2027,m,1) for m in range(1,13)]
plan=[("Dubai",115,[1,0,1,0,1,0,0,1,1,1,1,1]),
      ("Sharjah",101,[4,4,4,4,4,4,4,5,7,7,6,6]),
      ("Abu Dhabi",125,[3,3,4,4,4,4,4,4,5,7,6,4]),
      ("Al Ain",16,[0,1,0,1,0,0,0,0,1,1,1,1]),
      ("Ras Al Khaimah (RAK)",0,[0,0,0,0,0,0,0,2,4,4,4,4])]
wb=Workbook(); S=wb.active; S.title="Net Growth Plan 2027"
S["A1"]="Talabat Rider Net Growth Plan 2027"; S["A1"].font=f(bold=True,size=14,color="FF5A00")
S["A2"]="Prepared by Al Najah Alsareea Delivery Services | Active riders on the Talabat platform, net of leavers"; S["A2"].font=f(italic=True,color="595959")
hd=["City","Current (Dec-26)"]+M+["Total 2027","Dec-27 riders"]
for i,v in enumerate(hd):
    c=S.cell(4,1+i,v); c.font=f(bold=True,color="FFFFFF"); c.fill=HDR; c.border=BOX
    c.alignment=Alignment(horizontal="center",vertical="center",wrap_text=True)
    if isinstance(v,dt.date): c.number_format="mmm-yy"
for i,(city,cur,adds) in enumerate(plan):
    r=5+i; S.cell(r,1,city); S.cell(r,2,cur).font=f(color="0000FF")
    for j,a in enumerate(adds): S.cell(r,3+j,a).font=f(color="0000FF")
    S.cell(r,15,f"=SUM(C{r}:N{r})"); S.cell(r,16,f"=B{r}+O{r}")
S["A10"]="Total net growth"
for c in range(2,17): S.cell(10,c,f"=SUM({L(c)}5:{L(c)}9)")
S["A11"]="Total riders at month-end"; S["B11"]="=B10"
for j in range(12): S.cell(11,3+j,f"={L(2+j)}11+{L(3+j)}10")
for r in range(5,12):
    for c in range(1,17):
        x=S.cell(r,c); x.border=BOX
        if c>1: x.number_format=NUM; x.alignment=Alignment(horizontal="center")
        if r>=10: x.font=f(bold=True,color=x.font.color); x.fill=TOT if r==10 else PatternFill()
        elif x.font.name!=F: x.font=f(color=x.font.color)
S["A12"]="Stretch (not committed): up to ~515 riders by Dec-27 if Talabat demand and slot allocation support it."
S["A12"].font=f(italic=True,color="595959",size=9)

S["A14"]="Quarterly checkpoints (riders at quarter-end)"; S["A14"].font=f(bold=True)
q=[("Q1 (Mar-27)","E"),("Q2 (Jun-27)","H"),("Q3 (Sep-27)","K"),("Q4 (Dec-27)","N")]
for i,(lab,col) in enumerate(q):
    a=S.cell(15,1+i*0+0,None)
for i,(lab,col) in enumerate(q):
    h=S.cell(15,2+i,lab); h.font=f(bold=True,color="FFFFFF"); h.fill=HDR; h.border=BOX; h.alignment=Alignment(horizontal="center",wrap_text=True)
    v=S.cell(16,2+i,f"={col}11"); v.number_format=NUM; v.border=BOX; v.alignment=Alignment(horizontal="center"); v.font=f(bold=True)
S["A15"]="Quarter"; S["A16"]="Active riders"
for r in (15,16): S.cell(r,1).border=BOX; S.cell(r,1).font=f(bold=(r==15))

S["A18"]="Planning basis"; S["A18"].font=f(bold=True)
basis=["1. Starting point: 357 active Talabat riders (Dec-26); target 500 active riders by Dec-27 (+143 net).",
 "2. Phasing: steady onboarding Jan-Aug (8-9 net riders/month), peak Sep-Dec (16-20/month) ahead of the winter high season.",
 "3. Focus cities: Sharjah and Abu Dhabi deliver ~78% of the growth, in line with our 2026 trend and drop volumes.",
 "4. Dubai held stable with modest additions; Al Ain grows gradually in line with demand.",
 "5. RAK launch Aug-27: pilot of 2 riders, then 4 riders/month (max 5) with a dedicated supervisor, bikes and SIMs in place.",
 "6. Figures are active riders net of leavers; leavers are replaced continuously and recruitment starts ~45 days ahead (visa, medical, EID, training)."]
for i,t in enumerate(basis): S.cell(19+i,1,t).font=f()
S["A26"]="Dependencies"; S["A26"].font=f(bold=True)
dep=["- Talabat slot / zone allocation in each city matching the planned headcount.",
 "- RAK zones opened to Al Najah riders by Aug-27.",
 "- Timely visa and labour approvals. Plan to be reviewed with Talabat at each quarterly checkpoint and adjusted by mutual agreement."]
for i,t in enumerate(dep): S.cell(27+i,1,t).font=f()

S.column_dimensions["A"].width=26; S.column_dimensions["B"].width=11
for c in range(3,15): S.column_dimensions[L(c)].width=8
S.column_dimensions["O"].width=10; S.column_dimensions["P"].width=11
S.row_dimensions[4].height=32; S.sheet_view.showGridLines=False
S.page_setup.orientation="landscape"; S.page_setup.fitToWidth=1; S.sheet_properties.pageSetUpPr.fitToPage=True
for row in S.iter_rows():
    for c in row:
        if c.font.name!=F: c.font=Font(name=F,bold=c.font.bold,italic=c.font.italic,color=c.font.color,size=c.font.size)
wb.save(sys.argv[1])
