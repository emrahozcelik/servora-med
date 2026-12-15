# UI-GUARD-001 real-build check

`guard-g1.mjs` runs on top of the VISIT-SUBMIT-001 isolated harness
(`docs/backlog/2026-12-15-visit-submit-001/harness/`). Copy both into
`web/.visit-submit-001/`, build `server/` and `web/`, start `env.mjs`, then run
`node .visit-submit-001/guard-g1.mjs` with the same `VS_EVIDENCE`. Use
`VS_ONLY=G1-STAFF,G1-MODES,...` to run single cases. Never commit
`$VS_EVIDENCE/env.json` or the local `web/.visit-submit-001/` copy.

`G1-OPERATOR-AUTH` needs a synthetic operator in the isolated database:
pipe a generated password into
`DATABASE_URL=<isolated url> node server/dist/db/operator-cli-main.js grant --email <synthetic> --name <name> --password-stdin`
and pass `VS_OPERATOR='{"email":"…","password":"…"}'` from a file outside the
checkout. Without it the case is recorded as NOT RUN. Never commit the
password or point `DATABASE_URL` at a shared or production database.
