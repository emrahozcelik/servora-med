# PM Geçmiş Görüşme Kaydı — Entegre Kabul (Koşu B)

- **SHA:** `2589403b4247380b20ae67544896c34bea9ad461`
- **Ortam:** `http://127.0.0.1:4173` (Vite preview + Fastify + PostgreSQL 17) ve kontrollü konum profili `http://127.0.0.1:3001`
- **Kabul dakikası hizalama beklemesi:** 17 sn (16948 ms)

| Senaryo | Durum | Özet |
| --- | --- | --- |
| S2 | PASS | Recorded visit (27d58489-a1a0-4119-8981-2cdb6c15206a), created & saved draft on sale (e7322d5f-ef89-47d5-b306-322caee60547), pair-submitted both to WAITING_APPROVAL with started_at=NULL. |
| S4 | PASS | Approved S2 pair (27d58489-a1a0-4119-8981-2cdb6c15206a + e7322d5f-ef89-47d5-b306-322caee60547) and S4b (77c4cc1e-ecd7-4f6b-bd4a-e397b74a6301); all COMPLETED, CRs SUPERSEDED, LATE_START recovered. |
| S7 | PASS | All S7(a)-(e) checks passed: revision & withdraw preserved invariants; races (START, MEETING_HELD, reschedule) stayed consistent; stale=409/VERSION_CONFLICT; replay=200 (1 activity) and mismatch=409. |
| S7f | NOT_RUN | NOT_RUN in browser/API runner: real Fastify exposes no fault-injection hook to abort mid-transaction after partial writes. Transactional atomicity and rollback invariants are covered by server/tests/pm-record-past-meeting-postgres.test.ts and server/tests/pm-sale-pair-postgres.test.ts. |
| S8 | FAIL | locator.waitFor: Timeout 15000ms exceeded.
Call log:
  - waiting for getByText('Aktif İşler', { exact: true }) to be visible

    at <repo>/web/scripts/pm-integrated-acceptance/run-b.mjs:876:69 |
| S11 | PASS | UI min=2026-12-11T14:33, max=now verified on 1440 & 390; POST/PATCH rejected < acceptedAt (400), > now (400), null (400). Note: out-of-range persisted meeting_at cannot be injected via HTTP API because POST & PATCH block it; submit-readiness rejection for out-of-bounds persisted meeting_at is verified in server/tests/pm-record-past-meeting-postgres.test.ts (§6). |
| ACCESS | PASS | POST=409 (count=1), canonical GET=404 (count=1), Terminal access-lost UI "İş yüklenemedi" shown (canonical GET=404); Org2 POST=404. |
| LOCATION | PASS | Secondary Fastify (pid=72698) on http://127.0.0.1:3001 returned submitLocationCaptureEnabled=true on record & detail; 0 job_action_locations rows written; 3001 stopped. |
| P14_UI010 | FAIL | locator.waitFor: Timeout 15000ms exceeded.
Call log:
  - waiting for locator('.past-meeting-record-drawer .form-drawer[role="dialog"]') to be hidden
    35 × locator resolved to visible <div role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="_r_7_" class="form-drawer surface-raised">…</div>

    at recordPastMeetingInUi (<repo>/web/scripts/pm-integrated-acceptance/run-b.mjs:154:16)
    at async file://<repo>/web/scripts/pm-integrated-acceptance/run-b.mjs:1321:9 |

## Fixture Kimlikleri

- Org 1: `dc87e1a4-3d95-4f5f-93c2-48d52f31a282`
- jobS2: `27d58489-a1a0-4119-8981-2cdb6c15206a`
- jobS4b: `77c4cc1e-ecd7-4f6b-bd4a-e397b74a6301`
- jobS7a: `18bff29c-89da-465f-94ad-944d7ef7c7f8`
- jobS7b: `5ed9b8ab-1d64-4f86-a803-66159988f408`
- jobS7c1: `8d0b0dec-a9fb-45f8-87b5-c1e2c16ebac9`
- jobS7c2: `5959520d-c619-4c6c-ad12-f8201c50063b`
- jobS7c3: `1c8ed63e-78c1-4835-b059-b6c6ede39f79`
- jobS7d: `9f21ae67-5535-4368-b5f2-98fdabd60505`
- jobS8: `40fec8b5-9851-4600-ac31-839d442433b0`
- jobS11: `52769efd-0c42-4161-af12-889d1fb77f54`
- jobAccess: `b51b125a-df7d-4a81-900e-13297a45cae4`
- jobLocation: `72aa52e2-0094-4033-8706-12ac83394fda`
- jobP14: `44e29398-215a-4d47-806d-aaba9b5aa184`
- s2LinkedSaleId: `e7322d5f-ef89-47d5-b306-322caee60547`
- Org 2: `d0bec185-e372-4617-82ec-3b0c2bb88302`
