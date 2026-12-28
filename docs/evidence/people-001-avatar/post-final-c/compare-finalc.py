import json,os,sys
root,refpath=sys.argv[1],sys.argv[2]
cases=json.load(open(f'{root}/manifest.json'))['cases']
from collections import Counter
print('cases',len(cases),dict(Counter(c['status'] for c in cases)))
ref={c['caseId']:c for c in json.load(open(refpath))['cases']}
keys=['actionMeasurementStatus','computedFlexDirection','visualMatchesDom','allTargets44Pass','allHitTestsPass','tabMatchesDom','docOverflow','surfaceOverflow','anyNavOverlap','anyTopBarOverlap']
diff=0;n=0;missing=[]
for c in cases:
    p=[f['path'] for f in c['files'] if f['path'].endswith('-finalc.json')]
    if not p: continue
    cur=json.load(open(os.path.join(root,p[0]))); r=ref.get(c['caseId'])
    if not r: missing.append(c['caseId']); continue
    n+=1
    d={k:(r.get(k),cur.get(k)) for k in keys if r.get(k)!=cur.get(k)}
    if r.get('afterDomOrder')!=cur.get('domOrder'): d['domOrder']=(r.get('afterDomOrder'),cur.get('domOrder'))
    if r.get('afterVisualOrder')!=cur.get('visualOrder'): d['visualOrder']=(r.get('afterVisualOrder'),cur.get('visualOrder'))
    if d: diff+=1; print('DIFF',c['caseId'],d)
print('compared',n,'cases with differences',diff,'not in Final C reference',len(missing),missing[:5])
