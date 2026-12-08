"""Compare S3-B probe output for R27/F34 before (98e8a49) and after (77a730b).

Run from the directory holding the local before/ and after/ capture outputs:
  python3 compare-probes.py
Reports per case: sub-44px button targets, Tab-sequence changes, document
overflow and focusable-button height changes. Never judges PASS/FAIL."""
import json,sys,os
b=json.load(open('before/manifest.json'))['cases'];a=json.load(open('after/manifest.json'))['cases']
bi={c['caseId']:c for c in b}; ai={c['caseId']:c for c in a}
print('cases', len(bi), len(ai), 'same ids', set(bi)==set(ai))
print('status after', {s:sum(1 for c in a if c['status']==s) for s in set(c['status'] for c in a)})
def probe(root,c):
    p=[f['path'] for f in c['files'] if f['path'].endswith('probe.json')]
    return json.load(open(os.path.join(root,p[0]))) if p else None
diffs=0; btn_b=[];btn_a=[]
for cid in sorted(ai):
    pb,pa=probe('before',bi[cid]),probe('after',ai[cid])
    if not pb or not pa: continue
    tb=[(t['name'],t['tag'],t['height']) for t in pb['targets']]; ta=[(t['name'],t['tag'],t['height']) for t in pa['targets']]
    kb=[(k['accessibleName'],k['tag']) for k in (pb['keyboard'] or [])]; ka=[(k['accessibleName'],k['tag']) for k in (pa['keyboard'] or [])]
    ob,oa=pb['overflow']['hasDocumentOverflow'],pa['overflow']['hasDocumentOverflow']
    btnb={k['accessibleName']:k['rect']['height'] for k in (pb['keyboard'] or []) if k['tag']=='button'}
    btna={k['accessibleName']:k['rect']['height'] for k in (pa['keyboard'] or []) if k['tag']=='button'}
    hd={n:(btnb.get(n),btna[n]) for n in btna if btnb.get(n)!=btna[n]}
    out=[]
    if tb!=ta: out.append(f'targets<44 before={[t for t in tb if t[1]=="button"]} after={[t for t in ta if t[1]=="button"]}')
    if kb!=ka: out.append('tab sequence changed')
    if ob!=oa or oa: out.append(f'overflow {ob}->{oa}')
    if hd: out.append(f'button heights {hd}')
    inview=[k['accessibleName'] for k in (pa['keyboard'] or []) if not k['inViewport']]
    if out: diffs+=1; print(cid, '|', '; '.join(out))
print('cases with differences:', diffs)
