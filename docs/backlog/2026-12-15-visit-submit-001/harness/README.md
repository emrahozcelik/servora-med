# VISIT-SUBMIT-001 isolated harness

Disposable acceptance harness used for the §7 and §8 evidence. It is not part of
the build or CI. It runs only against a throw-away local PostgreSQL 17 cluster
with synthetic data, and blocks every non-loopback request from the API process.

Requirements: PostgreSQL 17 binaries (`initdb`, `pg_ctl`) on `PATH`, built
`server/dist` and `web/dist`, and Playwright browsers installed for `web/`.

```bash
mkdir -p web/.visit-submit-001 && cp docs/backlog/2026-12-15-visit-submit-001/harness/*.mjs web/.visit-submit-001/
cd server && npm run build && cd ../web && npm run build
export VS_EVIDENCE="$(mktemp -d)"
# terminal 1 (add VS_FLAGS_ON=1 for PAST_MEETING_RECOVERY + JOB_OUTCOME_REVIEW)
LC_ALL=C LANG=C node .visit-submit-001/env.mjs
# terminal 2, after "[env] READY"
node .visit-submit-001/api-cases.mjs
VS_ONLY=V04 node .visit-submit-001/browser-cases.mjs   # V04 V05 V06 V07 V09 V11 V12
VS_ONLY=G-V01 node .visit-submit-001/browser-green.mjs # G-V01 G-V10 G-EXISTING G-DIALOG G-DOUBLE G-RECONNECT
node .visit-submit-001/flags-paths.mjs                  # needs VS_FLAGS_ON=1 env
node .visit-submit-001/c-unload.mjs                     # C: beforeunload on an unsaved draft
touch "$VS_EVIDENCE/STOP"                               # stops and removes the cluster
```

`$VS_EVIDENCE/env.json` holds the generated synthetic passwords; never commit it.
`web/.visit-submit-001/` is a local copy only; do not commit it.
