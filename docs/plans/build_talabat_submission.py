import datetime as dt, sys
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter as L
F="Arial"
def f(**k): return Font(name=F,**k)
HDR=PatternFill("solid",fgColor="FF5A00"); TOT=PatternFill("solid",fgColor="FCE4D6")
thin=Side(style="thin",color="BFBFBF"); BOX=Border(left=thin,right=thin,top=thin,bottom=thin)
NUM="#,##0;(#,##0);-"
BASE=sum(p[1] for p in [("",115),("",101),("",125),("",16),("",0)])
M=[dt.date(2027,m,1) for m in range(1,13)]
plan=[("Dubai",115,[1,0,1,0,1,0,0,1,1,1,1,1]),
      ("Sharjah",101,[4,4,4,4,4,4,4,5,7,7,6,6]),
      ("Abu Dhabi",125,[3,3,4,4,4,4,4,4,5,7,6,4]),
      ("Al Ain",16,[0,1,0,1,0,0,0,0,1,1,1,1]),
      ("Ras Al Khaimah (RAK)",0,[0,0,0,0,0,0,0,2,4,4,4,4])]
wb=Workbook(); S=wb.active; S.title="Net Growth Plan 2027"
S["A1"]="Talabat Rider Net Growth Plan 2027"; S["A1"].font=f(bold=True,size=14,color="FF5A00")
S["A2"]="Prepared by Al Najah Alsareea Delivery Services | Net additional active riders per month"; S["A2"].font=f(italic=True,color="595959")
hd=["City"]+M+["Total 2027"]
for i,v in enumerate(hd):
    c=S.cell(4,1+i,v); c.font=f(bold=True,color="FFFFFF"); c.fill=HDR; c.border=BOX
    c.alignment=Alignment(horizontal="center",vertical="center",wrap_text=True)
    if isinstance(v,dt.date): c.number_format="mmm-yy"
for i,(city,cur,adds) in enumerate(plan):
    r=5+i; S.cell(r,1,city)
    for j,a in enumerate(adds): S.cell(r,2+j,a)
    S.cell(r,14,f"=SUM(B{r}:M{r})")
S["A10"]="Total net growth"
for c in range(2,15): S.cell(10,c,f"=SUM({L(c)}5:{L(c)}9)")
S["A11"]="Total riders at month-end"
for j in range(12): S.cell(11,2+j,(f"={BASE}+B10" if j==0 else f"={L(1+j)}11+{L(2+j)}10"))
for r in range(5,12):
    for c in range(1,15):
        x=S.cell(r,c); x.border=BOX; x.font=f(bold=(r>=10))
        if c>1: x.number_format=NUM; x.alignment=Alignment(horizontal="center")
        if r==10: x.fill=TOT
S.column_dimensions["A"].width=26
for c in range(2,14): S.column_dimensions[L(c)].width=8
S.column_dimensions["N"].width=10
S.row_dimensions[4].height=32; S.sheet_view.showGridLines=False
S.page_setup.orientation="landscape"; S.page_setup.fitToWidth=1; S.sheet_properties.pageSetUpPr.fitToPage=True
for row in S.iter_rows():
    for c in row:
        if c.font.name!=F: c.font=Font(name=F,bold=c.font.bold,italic=c.font.italic,color=c.font.color,size=c.font.size)
wb.save(sys.argv[1])
