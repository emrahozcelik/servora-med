# PM Geçmiş Görüşme Kaydı — Entegre Kabul (Koşu B)

- **SHA:** `2589403b4247380b20ae67544896c34bea9ad461`
- **Ortam:** `http://127.0.0.1:4173` (Vite preview + Fastify + PostgreSQL 17) ve kontrollü konum profili `http://127.0.0.1:3001`
- **Kabul dakikası hizalama beklemesi:** 9 sn (9294 ms)

| Senaryo | Durum | Özet |
| --- | --- | --- |
| S2 | PASS | Recorded visit (2e12cdd6-8533-4d64-9d38-1892faa196c3), created & saved draft on sale (a16c096d-1994-4f22-8278-2eda73bbda78), pair-submitted both to WAITING_APPROVAL with started_at=NULL. |
| S4 | PASS | Approved S2 pair (2e12cdd6-8533-4d64-9d38-1892faa196c3 + a16c096d-1994-4f22-8278-2eda73bbda78) and S4b (283e0388-36c8-43bd-adb0-f925b395b3e7); all COMPLETED, CRs SUPERSEDED, LATE_START recovered. |
| S7 | PASS | All S7(a)-(e) checks passed: revision & withdraw preserved invariants; races (START, MEETING_HELD, reschedule) stayed consistent; stale=409/VERSION_CONFLICT; replay=200 (1 activity) and mismatch=409. |
| S7f | NOT_RUN | NOT_RUN in browser/API runner: real Fastify exposes no fault-injection hook to abort mid-transaction after partial writes. Transactional atomicity and rollback invariants are covered by server/tests/pm-record-past-meeting-postgres.test.ts and server/tests/pm-sale-pair-postgres.test.ts. |
| S8 | PASS | Normal meeting (d6d521b5-e557-4cba-9266-eb93a0155398) completed via START; PM button count=0; reports overview and staff report pages loaded with zero page/console errors. |
| S11 | PASS | UI min=2026-12-11T14:41, max=now verified on 1440 & 390; POST/PATCH rejected < acceptedAt (400), > now (400), null (400). Note: out-of-range persisted meeting_at cannot be injected via HTTP API because POST & PATCH block it; submit-readiness rejection for out-of-bounds persisted meeting_at is verified in server/tests/pm-record-past-meeting-postgres.test.ts (§6). |
| ACCESS | PASS | POST=409 (count=1), canonical GET=404 (count=1), Terminal access-lost UI "İş yüklenemedi" shown (canonical GET=404); Org2 POST=404. |
| LOCATION | PASS | Secondary Fastify (pid=75361) on http://127.0.0.1:3001 returned submitLocationCaptureEnabled=true on record & detail; 0 job_action_locations rows written; 3001 stopped. |
| P14_UI010 | PASS | UI-010 deferred notice preserved typed time (2026-12-11T14:41) and refreshed on close with "UI-010 yönetici canlı güncelleme notu (Run B)"; captured P-14 lifecycle indicator for staff and manager at 1440 & 390. |

## Fixture Kimlikleri

- Org 1: `dc87e1a4-3d95-4f5f-93c2-48d52f31a282`
- jobS2: `2e12cdd6-8533-4d64-9d38-1892faa196c3`
- jobS4b: `283e0388-36c8-43bd-adb0-f925b395b3e7`
- jobS7a: `1016045f-053c-46e6-a255-741327e8a7c2`
- jobS7b: `0ab82b70-ba4b-4efc-88d9-971684647cf7`
- jobS7c1: `e56361e1-1f51-489b-872d-ca4608bc02dd`
- jobS7c2: `e4db3cdc-08d4-4511-bf99-5837aa119411`
- jobS7c3: `95c533a6-8188-4cbe-8913-d065eb13dd72`
- jobS7d: `4af71aa0-29e3-4532-8b01-8a24e6572159`
- jobS8: `d6d521b5-e557-4cba-9266-eb93a0155398`
- jobS11: `92c74642-7888-43a1-9776-a99d5eba60f5`
- jobAccess: `216703ed-f23c-4e09-95df-6beee36a9f7b`
- jobLocation: `b01685c6-d324-4ef5-929c-089068e0709a`
- jobP14: `8e048ee8-83bb-4a1b-862a-14243eaa85d2`
- s2LinkedSaleId: `a16c096d-1994-4f22-8278-2eda73bbda78`
- Org 2: `d0bec185-e372-4617-82ec-3b0c2bb88302`
