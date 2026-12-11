# PM Geçmiş Görüşme Kaydı — Entegre Kabul (Koşu B)

- **SHA:** `2589403b4247380b20ae67544896c34bea9ad461`
- **Ortam:** `http://127.0.0.1:4173` (Vite preview + Fastify + PostgreSQL 17) ve kontrollü konum profili `http://127.0.0.1:3001`
- **Kabul dakikası hizalama beklemesi:** 53 sn (53284 ms)

| Senaryo | Durum | Özet |
| --- | --- | --- |
| S2 | PASS | Recorded visit (7541bb55-a6c9-48fd-84dd-39f3c9848d95), created & saved draft on sale (d69444ee-c5d1-42e7-84fe-f1ad1ce04925), pair-submitted both to WAITING_APPROVAL with started_at=NULL. |
| S4 | PASS | Approved S2 pair (7541bb55-a6c9-48fd-84dd-39f3c9848d95 + d69444ee-c5d1-42e7-84fe-f1ad1ce04925) and S4b (ac41df33-ece4-4897-ad9b-7e891cf85c3f); all COMPLETED, CRs SUPERSEDED, LATE_START recovered. |
| S7 | PASS | All S7(a)-(e) checks passed: revision & withdraw preserved invariants; races (START, MEETING_HELD, reschedule) stayed consistent; stale=409/VERSION_CONFLICT; replay=200 (1 activity) and mismatch=409. |
| S7f | NOT_RUN | NOT_RUN in browser/API runner: real Fastify exposes no fault-injection hook to abort mid-transaction after partial writes. Transactional atomicity and rollback invariants are covered by server/tests/pm-record-past-meeting-postgres.test.ts and server/tests/pm-sale-pair-postgres.test.ts. |
| S8 | PASS | Normal meeting (ac8bb0df-35cc-4c60-b7ea-edfd57155762) completed via START; PM button count=0; reports overview and staff report pages loaded with zero page/console errors. |
| S11 | PASS | UI min=2026-12-11T15:35, max=now verified on 1440 & 390; POST/PATCH rejected < acceptedAt (400), > now (400), null (400). Note: out-of-range persisted meeting_at cannot be injected via HTTP API because POST & PATCH block it; submit-readiness rejection for out-of-bounds persisted meeting_at is verified in server/tests/pm-record-past-meeting-postgres.test.ts (§6). |
| ACCESS | PASS | POST=409/VERSION_CONFLICT (count=1), canonical GET=404 (count=1), Terminal access-lost UI "İş yüklenemedi" shown (canonical GET=404); Org2 POST=404. |
| LOCATION | PASS | Secondary Fastify (pid=85804) on http://127.0.0.1:3001 returned submitLocationCaptureEnabled=true on record & detail; 0 job_action_locations rows written; 3001 stopped. |
| P14_UI010 | PASS | UI-010 deferred notice preserved typed time (2026-12-11T15:35) and refreshed on close with "UI-010 yönetici canlı güncelleme notu (Run B)"; captured P-14 lifecycle indicator for staff and manager at 1440 & 390. |

## Fixture Kimlikleri

- Org 1: `dc87e1a4-3d95-4f5f-93c2-48d52f31a282`
- jobS2: `7541bb55-a6c9-48fd-84dd-39f3c9848d95`
- jobS4b: `ac41df33-ece4-4897-ad9b-7e891cf85c3f`
- jobS7a: `d0d9e84d-81c2-4d53-8993-65ac4de593a6`
- jobS7b: `a897b844-88b8-4207-94d7-d64eb8f567a8`
- jobS7c1: `e53f8e27-45c8-40d2-9ad0-3e77474e0824`
- jobS7c2: `218043b5-de2c-4a0d-a2eb-2e2c1ed94f34`
- jobS7c3: `824f9a43-d7fe-4d86-801e-4b82f3e6ad95`
- jobS7d: `9c9088a1-dba7-4b7c-b50d-db1a06929903`
- jobS8: `ac8bb0df-35cc-4c60-b7ea-edfd57155762`
- jobS11: `19872bb0-ecef-43a9-8c19-0fe2e27e7ff3`
- jobAccess: `ceca3ca4-aca1-42b4-811c-2ec986e037f1`
- jobLocation: `b9e0f2f6-202b-4b5f-8e15-54f33aaa4c40`
- jobP14: `4cfdbc8b-8a2b-484c-8610-846a36656379`
- s2LinkedSaleId: `d69444ee-c5d1-42e7-84fe-f1ad1ce04925`
- Org 2: `d0bec185-e372-4617-82ec-3b0c2bb88302`
