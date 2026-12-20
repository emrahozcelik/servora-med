# PM Geçmiş Görüşme Kaydı — Entegre Kabul (Koşu B)

- **SHA:** `2589403b4247380b20ae67544896c34bea9ad461`
- **Ortam:** `http://127.0.0.1:4173` (Vite preview + Fastify + PostgreSQL 17) ve kontrollü konum profili `http://127.0.0.1:3001`
- **Kabul dakikası hizalama beklemesi:** 24 sn (24482 ms)

| Senaryo | Durum | Özet |
| --- | --- | --- |
| S2 | PASS | Recorded visit (09d34a66-426e-4884-bb53-4ff78d2e5489), created & saved draft on sale (2a4eb83c-696a-4183-a664-b480259ff81a), pair-submitted both to WAITING_APPROVAL with started_at=NULL. |
| S4 | FAIL | locator.fill: Error: strict mode violation: locator('[role="dialog"]').locator('textarea') resolved to 2 elements:
    1) <textarea rows="3" id="_r_g_-note" maxlength="4000"></textarea> aka getByRole('textbox', { name: 'Teslim notu (isteğe bağlı)' })
    2) <textarea rows="4" id="_r_d_" aria-describedby=""></textarea> aka getByRole('textbox', { name: 'Onay notu' })

Call log:
  - waiting for locator('[role="dialog"]').locator('textarea')

    at approveJobInUi (<repo>/web/scripts/pm-integrated-acceptance/run-b.mjs:196:36)
    at async file://<repo>/web/scripts/pm-integrated-acceptance/run-b.mjs:443:9 |
| S7 | PASS | All S7(a)-(e) checks passed: revision & withdraw preserved invariants; races (START, MEETING_HELD, reschedule) stayed consistent; stale=409/VERSION_CONFLICT; replay=200 (1 activity) and mismatch=409. |
| S7f | NOT_RUN | NOT_RUN in browser/API runner: real Fastify exposes no fault-injection hook to abort mid-transaction after partial writes. Transactional atomicity and rollback invariants are covered by server/tests/pm-record-past-meeting-postgres.test.ts and server/tests/pm-sale-pair-postgres.test.ts. |
| S8 | FAIL | locator.waitFor: Timeout 15000ms exceeded.
Call log:
  - waiting for locator('.report-shell').first() to be visible

    at Object.goto (<repo>/web/scripts/pm-integrated-acceptance/run-b.mjs:135:51)
    at async file://<repo>/web/scripts/pm-integrated-acceptance/run-b.mjs:874:9 |
| S11 | PASS | UI min=2026-12-11T14:29, max=now verified on 1440 & 390; POST/PATCH rejected < acceptedAt (400), > now (400), null (400). Note: out-of-range persisted meeting_at cannot be injected via HTTP API because POST & PATCH block it; submit-readiness rejection for out-of-bounds persisted meeting_at is verified in server/tests/pm-record-past-meeting-postgres.test.ts (§6). |
| ACCESS | FAIL | AssertionError [ERR_ASSERTION]: Expected refused POST 403/404, got 409
    at file://<repo>/web/scripts/pm-integrated-acceptance/run-b.mjs:1163:7 |
| LOCATION | FAIL | AssertionError [ERR_ASSERTION]: Expected submitLocationCaptureEnabled=true in record receipt
+ actual - expected

+ undefined
- true

    at file://<repo>/web/scripts/pm-integrated-acceptance/run-b.mjs:1231:14
    at process.processTicksAndRejections (node:internal/process/task_queues:104:5) |
| P14_UI010 | FAIL | locator.waitFor: Timeout 15000ms exceeded.
Call log:
  - waiting for locator('.past-meeting-record-drawer .form-drawer[role="dialog"]') to be hidden
    35 × locator resolved to visible <div role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="_r_7_" class="form-drawer surface-raised">…</div>

    at recordPastMeetingInUi (<repo>/web/scripts/pm-integrated-acceptance/run-b.mjs:154:16)
    at async file://<repo>/web/scripts/pm-integrated-acceptance/run-b.mjs:1318:9 |

## Fixture Kimlikleri

- Org 1: `dc87e1a4-3d95-4f5f-93c2-48d52f31a282`
- jobS2: `09d34a66-426e-4884-bb53-4ff78d2e5489`
- jobS4b: `fd8e0840-2778-4f29-9b34-70485ffa9be4`
- jobS7a: `6b1b44c2-72d4-4b22-a7b2-09771ad7ec05`
- jobS7b: `77a9734e-3e93-46b9-8d9f-cdb22790b0b0`
- jobS7c1: `01c1b3a5-d048-465c-b0f4-01cb0ecf194e`
- jobS7c2: `22030b9f-085f-4c1b-bb55-a7c34d118007`
- jobS7c3: `ead0b140-518e-47a0-b048-766caf077747`
- jobS7d: `fec08bcc-4e21-4d18-8252-8aa71532ec56`
- jobS8: `d339d64f-4f45-4a24-b678-da4ecdab9288`
- jobS11: `38593794-48ff-45cf-a7d2-7c78ce1d204f`
- jobAccess: `999ebeff-cba3-412c-b506-41f9fc93c60b`
- jobLocation: `b6ea5bf1-5086-493c-8f4e-3516a1bd62d8`
- jobP14: `22f82605-3c46-4fa9-8391-9171e6a0654d`
- s2LinkedSaleId: `2a4eb83c-696a-4183-a664-b480259ff81a`
- Org 2: `d0bec185-e372-4617-82ec-3b0c2bb88302`
