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

Phase 4:
- `guard-g4.mjs` (weekly report draft and contact edit) runs like
  `guard-g1.mjs`: copy it into `web/.visit-submit-001/` and run it with the
  same `VS_EVIDENCE`.
- `guard-g4-delivery.mjs` (delivery attempt drawer) needs no database. From
  `web/`, run `sh ../docs/features/ui-guard-001/harness/build-g4-delivery.sh`
  and then `GUARD_EVIDENCE=<dir> node .ui-guard-g4/guard-g4-delivery.mjs`.
  The build script assembles the runnable copy from the SALE-003.1C capture
  script, whose mocked API boundary it reuses. Do not commit
  `web/.ui-guard-g4/`.

Phase 5:
- `guard-g5.mjs` (create screens, the query-keyed weekly report request,
  customer edit, job note and the keystroke check) runs like `guard-g1.mjs`:
  copy it into `web/.visit-submit-001/` and run it with the same `VS_EVIDENCE`.
- On macOS, start `env.mjs` with a valid `LC_ALL` (for example
  `LC_ALL=en_US.UTF-8`). Without it, PostgreSQL 17 stops at startup with
  "postmaster became multithreaded during startup".
- The calendar and backup cases (`G5-CALENDAR*`, `G5-BACKUP`) need `env.mjs`
  started with `VS_MODULES_ON=1`. That turns `CALENDAR_ENABLED` and
  `BACKUP_ENABLED` on in the isolated environment only.
