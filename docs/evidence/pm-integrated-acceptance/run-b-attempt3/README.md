# PM Geçmiş Görüşme Kaydı — Entegre Kabul (Koşu B)

- **SHA:** `2589403b4247380b20ae67544896c34bea9ad461`
- **Ortam:** `http://127.0.0.1:4173` (Vite preview + Fastify + PostgreSQL 17) ve kontrollü konum profili `http://127.0.0.1:3001`
- **Kabul dakikası hizalama beklemesi:** 59 sn (58810 ms)

| Senaryo | Durum | Özet |
| --- | --- | --- |
| S2 | PASS | Recorded visit (7e8ccd21-dbc9-4dcb-854f-30a6d1af9331), created & saved draft on sale (841655fb-b52f-4b25-b8d3-7e99e79a7877), pair-submitted both to WAITING_APPROVAL with started_at=NULL. |
| S4 | FAIL | locator.waitFor: Timeout 15000ms exceeded.
Call log:
  - waiting for locator('[role="dialog"]') to be hidden
    35 × locator resolved to visible <div role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="_r_7_" aria-describedby="_r_8_ _r_9_" class="workflow-dialog reason-dialog product-dialog">…</div>

    at approveJobInUi (<repo>/web/scripts/pm-integrated-acceptance/run-b.mjs:208:16)
    at async file://<repo>/web/scripts/pm-integrated-acceptance/run-b.mjs:447:9 |
| S7 | PASS | All S7(a)-(e) checks passed: revision & withdraw preserved invariants; races (START, MEETING_HELD, reschedule) stayed consistent; stale=409/VERSION_CONFLICT; replay=200 (1 activity) and mismatch=409. |
| S7f | NOT_RUN | NOT_RUN in browser/API runner: real Fastify exposes no fault-injection hook to abort mid-transaction after partial writes. Transactional atomicity and rollback invariants are covered by server/tests/pm-record-past-meeting-postgres.test.ts and server/tests/pm-sale-pair-postgres.test.ts. |
| S8 | PASS | Normal meeting (733023d8-e057-458e-9978-4ebecbc92394) completed via START; PM button count=0; reports overview and staff report pages loaded with zero page/console errors. |
| S11 | PASS | UI min=2026-12-11T14:39, max=now verified on 1440 & 390; POST/PATCH rejected < acceptedAt (400), > now (400), null (400). Note: out-of-range persisted meeting_at cannot be injected via HTTP API because POST & PATCH block it; submit-readiness rejection for out-of-bounds persisted meeting_at is verified in server/tests/pm-record-past-meeting-postgres.test.ts (§6). |
| ACCESS | PASS | POST=409 (count=1), canonical GET=404 (count=1), Terminal access-lost UI "İş yüklenemedi" shown (canonical GET=404); Org2 POST=404. |
| LOCATION | PASS | Secondary Fastify (pid=74552) on http://127.0.0.1:3001 returned submitLocationCaptureEnabled=true on record & detail; 0 job_action_locations rows written; 3001 stopped. |
| P14_UI010 | PASS | UI-010 deferred notice preserved typed time (2026-12-11T14:39) and refreshed on close with "UI-010 yönetici canlı güncelleme notu (Run B)"; captured P-14 lifecycle indicator for staff and manager at 1440 & 390. |

## Fixture Kimlikleri

- Org 1: `dc87e1a4-3d95-4f5f-93c2-48d52f31a282`
- jobS2: `7e8ccd21-dbc9-4dcb-854f-30a6d1af9331`
- jobS4b: `387efbde-f100-4d5f-b7aa-b45df216e3d2`
- jobS7a: `c8d14bc4-2aa4-4842-9063-3be0f0a6a77f`
- jobS7b: `db3dcdec-e78c-4e24-9dcf-aa38d5006c92`
- jobS7c1: `f795fcb4-97ed-41e7-9f26-3ae3d551ea23`
- jobS7c2: `e51be232-edd2-4099-a6a3-34776cc2d7d3`
- jobS7c3: `6c517359-438b-4702-b1c8-fe9a1bdb6cbf`
- jobS7d: `410548b4-60df-430f-a4ca-31b0ee9cd2de`
- jobS8: `733023d8-e057-458e-9978-4ebecbc92394`
- jobS11: `7e7c8449-c4e3-444c-8dbb-045766be1e8b`
- jobAccess: `ac146042-fa18-44d8-bacd-89377c47af36`
- jobLocation: `0d92b2d9-ad4c-4be9-a48e-f58dfabf98fb`
- jobP14: `4e1dd6e7-d9be-4c76-bb7c-3d22c2093eea`
- s2LinkedSaleId: `841655fb-b52f-4b25-b8d3-7e99e79a7877`
- Org 2: `d0bec185-e372-4617-82ec-3b0c2bb88302`
