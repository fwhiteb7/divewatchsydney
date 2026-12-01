#!/usr/bin/env python3
"""Physical sanity checks on the embedded BoM tide tables (no network needed).

These confirm the data behaves like real tides. NOTE the known blind spot:
the spring/neap signal has a period of ~14.77 days, so it CANNOT detect a
date shift of about half a lunar month. Only comparison against the official
BoM booklet can catch that class of error.
"""
import json,re,math,datetime,statistics,sys

bom=json.loads(re.search(r'const BOM_TIDES = (\{.*?\});',open('index.html').read(),re.S).group(1))
fd=bom['fort-denison']; mins=lambda e:int(e[1:3])*60+int(e[3:5])
SYN=29.530588853; NEW=datetime.datetime(2000,1,6,18,14)
syz=lambda d: abs(math.cos(2*math.pi*(((datetime.datetime.fromisoformat(d)-NEW).total_seconds()/86400.0)%SYN)/SYN))
def corr(xs,ys):
    mx,my=sum(xs)/len(xs),sum(ys)/len(ys)
    den=math.sqrt(sum((a-mx)**2 for a in xs)*sum((b-my)**2 for b in ys))
    return sum((a-mx)*(b-my) for a,b in zip(xs,ys))/den if den else 0

fails=[]
days=sorted(d for d in fd if 3<=len(fd[d])<=4)
r=corr([syz(d) for d in days],[(max(int(e[5:]) for e in fd[d])-min(int(e[5:]) for e in fd[d]))/100 for d in days])
print(f"spring/neap correlation      r={r:+.3f}   (expect > +0.5)")
if r<0.5: fails.append("spring/neap correlation too weak")

highs=sorted(datetime.datetime.fromisoformat(d)+datetime.timedelta(minutes=mins(e))
             for d in days for e in fd[d] if e[0]=='H')
gaps=[(b-a).total_seconds()/3600 for a,b in zip(highs,highs[1:]) if 6<(b-a).total_seconds()/3600<20]
m=statistics.mean(gaps)
print(f"mean high-water interval     {m:.3f} h  (M2 = 12.421 h)")
if abs(m-12.4206)>0.05: fails.append(f"M2 interval off: {m:.3f}h")

adv=[]
for a,b in zip(days,days[1:]):
    if (datetime.date.fromisoformat(b)-datetime.date.fromisoformat(a)).days==1:
        d=mins(fd[b][0])-mins(fd[a][0])
        if -200<d<200: adv.append(d)
md=statistics.median(adv)
print(f"median daily advance         {md:+.0f} min (expect +45..+55)")
if not 45<=md<=55: fails.append(f"daily advance off: {md}")

viol=[(st,d) for st,days_ in bom.items() for d,v in days_.items()
      if not(2<=len(v)<=4) or [e[1:5] for e in v]!=sorted(e[1:5] for e in v)
      or any(v[i][0]==v[i-1][0] for i in range(1,len(v)))
      or any(not 0<int(e[5:])<270 for e in v)]
print(f"structural violations        {len(viol)}")
if viol: fails.append(f"{len(viol)} structural violations")

print("\nFAIL: "+"; ".join(fails) if fails else "\nAll physical checks passed.")
sys.exit(1 if fails else 0)
