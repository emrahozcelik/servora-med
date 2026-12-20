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
for cid in sorted(set(a) - set(b)):
    problems.append(f'{cid}: after case without a before case')
for cid in b:
    if cid not in a:
        problems.append(f'{cid}: before case without an after case')
        continue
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
        # No enabled footer button (pending): there is no Tab step, so record null, not a vacuous pass.
        'tabAfter': ([(y.get('keyboard') or {}).get('forwardFollowsDom'), (y.get('keyboard') or {}).get('reverseFollowsDom')]
                     if (y.get('keyboard') or {}).get('enabledCount') else None),
        'focusVisibleAfter': (all(s.get('focusVisible') for s in (y.get('keyboard') or {}).get('forward', []) + (y.get('keyboard') or {}).get('reverse', []))
                              if (y.get('keyboard') or {}).get('enabledCount') else None),
        'hitAfter': all(h.get('allPointsHit') for h in (y.get('hitTest') or []) if not h.get('disabled')),
        'overflowAfter': [(y.get('overflow') or {}).get('document', {}).get('overflow'), ((y.get('overflow') or {}).get('form') or {}).get('overflow')],
        'stateBefore': x.get('stateEvidence'), 'stateAfter': y.get('stateEvidence'),
        'unexpected': [x.get('unexpectedRequests'), y.get('unexpectedRequests')],
        'pageErrors': [x.get('pageErrors'), y.get('pageErrors')],
        'footerPresentAfter': fy.get('footerPresent'),
    }
    is_cancel = cid.split('-')[1] == 'cancel'
    for side, d in (('before', fx), ('after', fy)):
        if not is_cancel and (not d.get('footerPresent') or len(d.get('buttons') or []) != 2):
            problems.append(f'{cid}: {side} footer missing or not 2 buttons')
    # behaviour must be unchanged apart from order
    sb = json.dumps(x.get('stateEvidence'), sort_keys=True); sa = json.dumps(y.get('stateEvidence'), sort_keys=True)
    if sb != sa: problems.append(f'{cid}: stateEvidence differs')
    if sorted(g(fx,'domLabels') or []) != sorted(g(fy,'domLabels') or []) or g(fx,'domLabels') != g(fy,'domLabels'): problems.append(f'{cid}: DOM labels differ')
    if fy and fy.get('buttons') and not fy.get('visualMatchesDom'): problems.append(f'{cid}: after visual != DOM')
    if fy.get('buttons') and not row['min44After']: problems.append(f'{cid}: target < 44')
    if fy.get('buttons') and not row['hitAfter']: problems.append(f'{cid}: hit-test fail')
    if row['tabAfter'] not in (None, [True, True]): problems.append(f'{cid}: tab order')
    if row['focusVisibleAfter'] is False: problems.append(f'{cid}: focus not visible')
    if any(v not in (0, None) for v in row['overflowAfter']): problems.append(f'{cid}: overflow')
    if any(row['unexpected']): problems.append(f'{cid}: unexpected requests')
    if any(row['pageErrors']): problems.append(f'{cid}: page errors')
    rows.append(row)
res = {'before': {'gitHead': mb['run']['gitHead'], 'gitDirty': mb['run']['gitDirty'], 'summary': mb['summary']},
       'after': {'gitHead': ma['run']['gitHead'], 'gitDirty': ma['run']['gitDirty'], 'summary': ma['summary']},
       'problems': problems, 'cases': rows}
json.dump(res, open(f'{E}/measurements.json', 'w'), indent=2, ensure_ascii=False)
print(json.dumps({k: res[k] for k in ('before', 'after', 'problems')}, indent=1))
for r in rows:
    if r['domLabels']: print(r['caseId'].ljust(28), ' > '.join(r['visualBefore']), '  =>  ', ' > '.join(r['visualAfter']), r['heightsAfter'])
# Gate: any problem fails the run (non-zero exit), so a caller cannot read a failed comparison as passed.
if problems:
    print(f'FAIL: {len(problems)} problem(s)', file=sys.stderr)
    for p in problems:
        print(f'  {p}', file=sys.stderr)
    sys.exit(1)
print('PASS: problems: []')
