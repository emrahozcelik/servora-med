import json,os,sys
root=sys.argv[1]; refpath=sys.argv[2]
m=json.load(open(f'{root}/manifest.json')); cases=m['cases']
from collections import Counter
print('cases',len(cases),dict(Counter(c['status'] for c in cases)))
ref={c['caseId']:c for c in json.load(open(refpath))['cases']}
keys=['computedFlexDirection','domOrder','visualOrder','visualMatchesDom','allTargets44Pass','allHitTestsPass','tabMatchesDom','forwardTabCount','reverseTabCount','docOverflow','surfaceOverflow','anyNavOverlap','anyTopBarOverlap']
diff=0;compared=0;missing=[]
for c in cases:
    p=[f['path'] for f in c['files'] if f['path'].endswith('-finalb.json')]
    if not p: continue
    cur=json.load(open(os.path.join(root,p[0])))
    cur['forwardTabCount']=len(cur.get('forwardTab') or []); cur['reverseTabCount']=len(cur.get('reverseTab') or [])
    r=ref.get(c['caseId'])
    if not r: missing.append(c['caseId']); continue
    compared+=1
    a=r['after']; d={k:(a.get(k),cur.get(k)) for k in keys if a.get(k)!=cur.get(k)}
    bh={b['label']:b['height'] for b in a.get('buttons',[])}; ch={b['label']:b['height'] for b in cur.get('buttons',[])}
    if bh!=ch: d['buttonHeights']=(bh,ch)
    if d: diff+=1; print('DIFF',c['caseId'], d)
print('compared',compared,'cases with differences',diff,'not in Final B reference',len(missing), missing[:8])
