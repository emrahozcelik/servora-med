# PM Geçmiş Görüşme Kaydı — Entegre Kabul (Koşu A)

> **Not (11 Aralık 2026):** Aşağıdaki tablo ilk koşunun çıktısıdır. S5 ve S6 ilk koşuda koşucu hatasıyla (onay düğmesi etiketi) FAIL oldu; aynı Job A üzerinde `run-a-s5s6.mjs` ile yeniden koşuldu ve PASS oldu. Güncel sonuç `results.json`'dadır (`rerun` notu). `run-meta.json` ilk koşunun kaydıdır.

- **SHA:** `2589403b4247380b20ae67544896c34bea9ad461`
- **Ortam:** `http://127.0.0.1:4173` (gerçek Vite preview + Fastify + PostgreSQL 17)
- **Planlanan bitiş bekleme süresi:** 4560 sn (4559514 ms)

| Senaryo | Durum | Özet |
| --- | --- | --- |
| S1 | PASS | Recorded Job A (40bb2388-e086-4a71-bbbc-8243da41e585) -> IN_PROGRESS, badge visible; pre-end GET available=false, POST=409/PAST_MEETING_RECORD_NOT_ELIGIBLE, UI button count=0 at 1440 & 390; no-request=409/PAST_MEETING_RECORD_NOT_ELIGIBLE; STAFF2=404/403; ORG2_MGR=404/404; ORG2_STF=404/404. |
| S12 | PASS | Verified badge text "Geçmiş görüşme · Sonuç kaydı bekleniyor" across detail, list, board, /jobs?followUp=only (staff & manager) and FollowUpChildrenPanel (manager); verified badge disappeared on all views after submit. |
| S5 | FAIL | locator.click: Timeout 30000ms exceeded.
Call log:
  - waiting for locator('[role="dialog"]').getByRole('button', { name: 'İşi tamamla', exact: true })

    at <repo>/web/scripts/pm-integrated-acceptance/run-a.mjs:561:80 |
| S6 | FAIL | locator.click: Timeout 30000ms exceeded.
Call log:
  - waiting for locator('[role="dialog"]').getByRole('button', { name: 'İşi tamamla', exact: true })

    at <repo>/web/scripts/pm-integrated-acceptance/run-a.mjs:561:80 |
| S3 | PASS | Manager declared (2026-12-11T13:11), Staff recorded (2026-12-11T14:27), both distinct times persisted in DB and displayed side by side on JobApprovalReviewPanel. |
| FLAG | PASS | Restarted Fastify (off pid=70984 -> on pid=71005): flag=false returned DTO facts false/null, START in allowedCommands, POST=409/PAST_MEETING_RECOVERY_DISABLED, UI START visible & PM button absent; flag=true restored PM button and pastMeetingRecordAvailable=true. |

## Fixture Kimlikleri

- Org 1: `dc87e1a4-3d95-4f5f-93c2-48d52f31a282`
- Kaynak Tamamlanan Görev: `a5743800-f73c-46fd-a57e-6d365f1b1d4d`
- Job A (S1/S5/S6/S12): `40bb2388-e086-4a71-bbbc-8243da41e585`
- Job B (S3): `2e09de94-37fb-49ad-80e0-399bda4e29d2`
- Job C (S1 talepsiz negatif): `7d82454b-4319-46e6-8a6a-87c23902a04b`
- Job D (FLAG toggle): `4710cde9-094b-4513-8878-91a6817fcccb`
- Org 2: `d0bec185-e372-4617-82ec-3b0c2bb88302`, Job E: `e80e0512-a853-4267-80f6-08b0f56ca570`
