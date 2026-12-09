import json,os,sys
broot,aroot=sys.argv[1],sys.argv[2]
b=json.load(open(f'{broot}/manifest.json'))['cases'];a=json.load(open(f'{aroot}/manifest.json'))['cases']
bi={c['caseId']:c for c in b}; ai={c['caseId']:c for c in a}
common=sorted(set(bi)&set(ai))
print('before',len(bi),'after',len(ai),'common',len(common))
def probe(root,c):
    p=[f['path'] for f in c['files'] if f['path'].endswith('probe.json')]
    return json.load(open(os.path.join(root,p[0]))) if p else None
diffs=0
for cid in common:
    pb,pa=probe(broot,bi[cid]),probe(aroot,ai[cid])
    if bi[cid]['status']!=ai[cid]['status']: print(cid,'status',bi[cid]['status'],ai[cid]['status']); diffs+=1; continue
    if not pb or not pa: continue
    tb=[(t['name'],t['tag'],t['height']) for t in pb['targets']]; ta=[(t['name'],t['tag'],t['height']) for t in pa['targets']]
    kb=[(k['accessibleName'],k['tag']) for k in (pb['keyboard'] or [])]; ka=[(k['accessibleName'],k['tag']) for k in (pa['keyboard'] or [])]
    ob,oa=pb['overflow']['hasDocumentOverflow'],pa['overflow']['hasDocumentOverflow']
    out=[]
    if tb!=ta: out.append(f'targets<44 {tb} -> {ta}')
    if kb!=ka:
        added=[k for k in ka if k not in kb]; removed=[k for k in kb if k not in ka]
        out.append(f'tab added={added} removed={removed}')
    if ob!=oa or oa: out.append(f'overflow {ob}->{oa}')
    if out: diffs+=1; print(cid,'|','; '.join(out))
print('cases with differences:',diffs)
