import json, os, sys
E = sys.argv[1]
def load(side):
    m = json.load(open(f'{E}/{side}/manifest.json'))
    out = {}
    for c in m['cases']:
        p = [f['path'] for f in c['files'] if f['path'].endswith('.json')][0]
        out[c['caseId']] = json.load(open(f'{E}/{side}/{p}'))
    return m, out
mb, b = load('before'); ma, a = load('after')
rows = []; problems = []
for cid in b:
    x, y = b[cid], a[cid]
    fx, fy = x.get('footer') or {}, y.get('footer') or {}
    def g(d, k): return (d.get('visualOrder') or {}).get(k)
    row = {
        'caseId': cid,
        'domLabels': g(fy, 'domLabels'),
        'visualBefore': g(fx, 'visualLabels'), 'visualAfter': g(fy, 'visualLabels'),
        'matchBefore': fx.get('visualMatchesDom'), 'matchAfter': fy.get('visualMatchesDom'),
        'heightsAfter': [btn['height'] for btn in fy.get('buttons', [])],
        'min44After': all(btn['minTarget44Pass'] for btn in fy.get('buttons', []) if not btn['disabled']),
        'tabAfter': [(y.get('keyboard') or {}).get('forwardFollowsDom'), (y.get('keyboard') or {}).get('reverseFollowsDom')],
        'focusVisibleAfter': all(s.get('focusVisible') for s in (y.get('keyboard') or {}).get('forward', []) + (y.get('keyboard') or {}).get('reverse', [])),
        'hitAfter': all(h.get('allPointsHit') for h in (y.get('hitTest') or []) if not h.get('disabled')),
        'overflowAfter': [(y.get('overflow') or {}).get('document', {}).get('overflow'), ((y.get('overflow') or {}).get('form') or {}).get('overflow')],
        'stateBefore': x.get('stateEvidence'), 'stateAfter': y.get('stateEvidence'),
        'unexpected': [x.get('unexpectedRequests'), y.get('unexpectedRequests')],
    }
    # behaviour must be unchanged apart from order
    sb = json.dumps(x.get('stateEvidence'), sort_keys=True); sa = json.dumps(y.get('stateEvidence'), sort_keys=True)
    if sb != sa: problems.append(f'{cid}: stateEvidence differs')
    if sorted(g(fx,'domLabels') or []) != sorted(g(fy,'domLabels') or []) or g(fx,'domLabels') != g(fy,'domLabels'): problems.append(f'{cid}: DOM labels differ')
    if fy and fy.get('buttons') and not fy.get('visualMatchesDom'): problems.append(f'{cid}: after visual != DOM')
    if fy.get('buttons') and not row['min44After']: problems.append(f'{cid}: target < 44')
    if fy.get('buttons') and not row['hitAfter']: problems.append(f'{cid}: hit-test fail')
    if row['tabAfter'] != [True, True] and fy.get('buttons'): problems.append(f'{cid}: tab order')
    if any(v not in (0, None) for v in row['overflowAfter']): problems.append(f'{cid}: overflow')
    if any(row['unexpected']): problems.append(f'{cid}: unexpected requests')
    rows.append(row)
res = {'before': {'gitHead': mb['run']['gitHead'], 'gitDirty': mb['run']['gitDirty'], 'summary': mb['summary']},
       'after': {'gitHead': ma['run']['gitHead'], 'gitDirty': ma['run']['gitDirty'], 'summary': ma['summary']},
       'problems': problems, 'cases': rows}
json.dump(res, open(f'{E}/measurements.json', 'w'), indent=2, ensure_ascii=False)
print(json.dumps({k: res[k] for k in ('before', 'after', 'problems')}, indent=1))
for r in rows:
    if r['domLabels']: print(r['caseId'].ljust(28), ' > '.join(r['visualBefore']), '  =>  ', ' > '.join(r['visualAfter']), r['heightsAfter'])
