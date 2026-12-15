# UI-GUARD-001 real-build check

`guard-g1.mjs` runs on top of the VISIT-SUBMIT-001 isolated harness
(`docs/backlog/2026-12-15-visit-submit-001/harness/`). Copy both into
`web/.visit-submit-001/`, build `server/` and `web/`, start `env.mjs`, then run
`node .visit-submit-001/guard-g1.mjs` with the same `VS_EVIDENCE`. Use
`VS_ONLY=G1-STAFF,G1-MODES,...` to run single cases. Never commit
`$VS_EVIDENCE/env.json` or the local `web/.visit-submit-001/` copy.
