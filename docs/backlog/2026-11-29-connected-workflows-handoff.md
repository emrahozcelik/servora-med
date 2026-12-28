# Bağlantılı İş Akışları (Connected Workflows) — Handoff

**Tarih:** 29 Kasım 2026, Europe/Istanbul
**Source baseline:** `main` @ `a1308df357e56a3395f504917a5c6f4e52fbb2a1` (#548 merge)
**Statü:** HISTORICAL_HANDOFF / NON_AUTHORITATIVE — devir, yönlendirme ve kanıt indeksi; kod, politika, kapsam, merge veya production yetkisi vermez.

## 30 Kasım güncellemesi

Güncel çalışma tabanı, #551’in `0a6b71bbf78a34f11f5fbff811007c2f3448e056` merge commit’idir. Aşağıdaki 29 Kasım tabloları tarihsel kaydı korur. Yeni çalışma için bu güncelleme ve güncel main esas alınır.

| PR | Güncel sonuç |
| --- | --- |
| [#542](https://github.com/emrahozcelik/servora-med/pull/542) | #543 ve sonraki kabul edilmiş dilimler tarafından karşılandı ve kapatıldı. |
| [#549](https://github.com/emrahozcelik/servora-med/pull/549) | D3A main’de. JOB-015 sunucu risk sözleşmesi `ec933e0` üzerinden üretilen main paketinde doğrulandı. |
| [#552](https://github.com/emrahozcelik/servora-med/pull/552) | SALE-002 test tarihi düzeltmesi main’de, `425968a`. [Main CI ve paket](https://github.com/emrahozcelik/servora-med/actions/runs/46387454964) başarılı. |
| [#551](https://github.com/emrahozcelik/servora-med/pull/551) | D3B main’de, `0a6b71b`. `cbf299c` hosted CI ve bağımsız incelemeden geçti. [Görsel kabul](../evidence/rescue-004d3b/README.md), [main CI](https://github.com/emrahozcelik/servora-med/actions/runs/46395457272). |
| [#522](https://github.com/emrahozcelik/servora-med/pull/522) | Tarihsel taslağın kalan kararları güncel sahip sözleşmeleriyle tek tek eşlenir. Paket için toplu merge onayı yoktur. |
| [#553](https://github.com/emrahozcelik/servora-med/pull/553) | RESCUE-005 tasarımına GO. Uygulama ve production HOLD. #550 ve #522 dokümantasyon kapılarından sonra güncel main ile son uyum kontrolü yapılır. |

RESCUE-004’ün kabul edilen kapsamı main’de tamamlandı. RESCUE-005 sıralama ve kuyruk üyeliği için mevcut JOB-010, OVR-6 ve JOB-015 sözleşmeleri yürürlükte. #553’teki tasarım önerileri bu sözleşmeleri kendiliğinden değiştirmez.

## 1. Ajanın okuma sırası ve regresyon koruması

1. Güncel main, [AGENTS.md §15](../../AGENTS.md#15-document-authority-and-reading-map), [doküman indeksi](../README.md), [DECISIONS.md](../../DECISIONS.md) ve ilgili kabul edilmiş sahip sözleşmeleri.
2. Her UI/UX işinde [DESIGN.md](../../DESIGN.md), [PRODUCT.md](../../PRODUCT.md), UI-001/003/005, [Connected Workflows UI/UX acceptance gate](../features/connected-workflows-ui-acceptance.md) ve uygulanabilir [MF-01–MF-14](2026-11-28-rescue-003b/09-manager-recovery-form-ui-spec.md#7-acceptance-and-implementation-handoff).
3. Mevcut source, testler ve exact-source evidence; kabul edilmiş davranışı ve görsel kazanımları koru. Bir tarihsel belge, eski mockup, agent brief veya draft PR daha yeni kabul edilmiş bir kararı yürürlükten kaldıramaz. Çelişkiyi raporla, yalnız açıkça onaylanan değişikliği sahip sözleşmesi + testlerle uygula.

**#522 (26 Kasım):** Programın başlangıcıdır; #524 ilk kod/test dilimidir. [PR #522](https://github.com/emrahozcelik/servora-med/pull/522) dokuz taslak dosya, +458 satır, açık draft; [sabit plan kaynak ağacı](https://github.com/emrahozcelik/servora-med/tree/e882e0ba6fca0d3f900fd7ca9707786ddaa89e1a/docs/backlog/2026-11-26-connected-workflows) (head e882e0b). Bu dokuz belge main'de değildir. Yerel pr-522-v2 kolaylık olabilir; kanıt SHA'dır. **Olduğu gibi merge/cherry-pick etme; eski UI, policy ve talimatları geri uygulama.** Açık teklifleri güncel main'e karşı tek tek uzlaştır; tamamlanan UI-FEEDBACK/RESCUE dilimleri yeniden uygulanmaz.

## 2. PR zinciri (29 Kasım snapshot, merge tarihleri TSİ)

| PR | Dilim | Ne yaptı | Durum | Boyut |
| --- | --- | --- | --- | --- |
| [#522](https://github.com/emrahozcelik/servora-med/pull/522) | Plan | 9 taslak: FLOW, ENG, CRM/REPORT, RESCUE, UI-FEEDBACK | OPEN/DRAFT, reconcile | 9f +458 |
| #523 | Messaging MSG-002 (program dışı) | Participant lifecycle | MERGED 11-26 | 19f |
| #524 | FLOW-001/A + RESCUE-001 | F01–F08 / R01–R07 karakterizasyon, audit | MERGED 11-27 | 5f +3418 |
| #525 | UI-FEEDBACK/A | Commit sonrası stale notice, aksiyon kilidi, erişim kaybı | MERGED 11-28 | 9f +2702 |
| #530 | UI-FEEDBACK/B | 4 bileşende 5 karar: AssignmentOffer ×2, ChangeRequests, EarlyStartAuthorization, SaleCorrection; sayfa makbuzu | MERGED 11-28 | 10f +2851 |
| #531 | RESCUE-002 | Tipli personel önerisi (3 neden, 5 çözüm), JOB-013, 076 | MERGED 11-28 | 77f +4046 |
| #541 | RESCUE-003/A | Gruplu yönetici kurtarma, atomik personel + saat PATCH | MERGED 11-28 | 44f +4722 |
| [#542](https://github.com/emrahozcelik/servora-med/pull/542) | 003/B design draft | Üç belge #543 ve sonraki uygulamalarla superseded; merge etme | SUPERSEDED (snapshot: OPEN/DRAFT) | 3f +276 |
| #543 | RESCUE-003/B | Tek yönetici formu, ACKNOWLEDGED_ONLY, atomik kanıtlı CORRECTED, JOB-014, 077 | MERGED 11-28 | 162f +14824 |
| #544 | RESCUE-004/A | DECLINED/RELEASED rezervasyon serbest bırakma, SCH-001 eki | MERGED 11-28 | 51f +7341 |
| #545 | RESCUE-004/B | Aynı randevuda aday listesi, yenileme ve conflict recovery | MERGED 11-29 | 46f +7608 |
| #546 | RESCUE-004/C | En erken uygun saat önerisi karşılaştırması, version guard | MERGED 11-29 | 45f +9712 |
| #547 | RESCUE-004/D1 | Server recoveryTiming ve freshness | MERGED 11-29 | 154f +15309 |
| #548 | RESCUE-004/D2 | Server durations, sınır anı semantiği | MERGED 11-29 | 81f +14117 |
| [#549](https://github.com/emrahozcelik/servora-med/pull/549) | RESCUE-004/D3A | Server risk adayı, JOB-015; UI/queue yok | OPEN/DRAFT, head a32e8f86; inceleme bekliyor | 10f |

Program dışı #523 hariç baseline'da 11 merge, iki tarihsel docs draft (#522/#542), bir implementation draft (#549). Büyük dosya/satır sayıları önemli ölçüde görsel kanıt paketlerinden gelir. Sonraki PR durumlarını canlı GitHub'dan yeniden doğrula.

## 3. Dilim matrisi (main source durumunu production ile karıştırma)

| Dilim | Durum | Kanıt / sınır |
| --- | --- | --- |
| FLOW-001/A | CHARACTERIZED | #524; davranış düzeltmesi değil |
| UI-FEEDBACK/A, B | IMPLEMENTED | #525, #530 |
| RESCUE-001 | CHARACTERIZED | #524, [baseline audit](2026-11-26-flow-001a-rescue-001-audit.md) |
| RESCUE-002 | IMPLEMENTED | JOB-013, #531 |
| RESCUE-003/A, B | IMPLEMENTED | #541, #543, JOB-014 |
| RESCUE-004/A, B, C, D1, D2 | IMPLEMENTED | #544–#548 |
| RESCUE-004/D3A | IN_REVIEW | #549 draft; exact-head CI ve bağımsız review gerekli; merge/onay iddiası yok |
| RESCUE-004/D3B | NOT_STARTED | Risk UI/refresh ayrı dilim; D3A bağımlılığı |
| RESCUE-005 | NOT_STARTED | Core Intervention Center, #522 §06/6 taslak |
| RESCUE-006 | NOT_STARTED | Operational report, #522 §06/7 taslak |
| ENG-001 / FLOW-002 / SALE-003 / CRM-FLOW / REPORT-FLOW | PROPOSED / NOT_STARTED in this program | #522 §02–04; ayrı kabul, mevcut diğer uygulamalar hakkında iddia değil |

## 4. Karar ve sahip dokümanları

| Karar | Kayıt |
| --- | --- |
| JOB-013 | DECISIONS.md; [assignment time proposal](../features/assignment-time-proposal.md); migration 076. Tipli öneri, önerilen zaman yalnız RESCHEDULE_SELF. |
| JOB-014 | DECISIONS.md; [003/B spec](2026-11-28-rescue-003b/09-manager-recovery-form-ui-spec.md), özellikle §8; migration 077. Neutral acknowledgement, atomik kanıtlı correction, unified form. #543 merge edilmiş; eski “unmerged” statüsü uzlaştırıldı. |
| JOB-010 addendum | DECISIONS.md JOB-010 §5; RESCUE-004/A. |
| SCH-001 Addendum (RESCUE-004/A) | DECISIONS.md baseline :3971; yalnız kabul edilen koşullarda newest DECLINED/RELEASED personel rezervasyonunu serbest bırakır, müşteri randevusu korunur. |
| OPS-DEPLOY-002 Addendum (SCH-001 §7) | DECISIONS.md baseline :2930–2985; pre-dispatch write fence/R4/HOLD ve rollback; [runbook](../operations/rescue-004a-rollback-reconciliation.md). |
| 004/B ve C | [assignment SLA](../features/assignment-acceptance-sla.md), 004/B ve “Available-slot version precondition” (baseline :1070–1083); [API draft](../../SERVORA_MED_API_DRAFT.md) :1082. |
| 004/D1 ve D2 | [time proposal](../features/assignment-time-proposal.md) Reads; [API draft](../../SERVORA_MED_API_DRAFT.md) :1713–1736, top-level recoveryTiming/durations. |
| 004/D3A | #549 adayı; JOB-015 henüz main'de değil, kabul/merge iddiası yok. |

004/B–D2 dört uygulama dilimi sahip sözleşmelerinde kayıtlıdır. Ayrı DECISIONS kaydı gerekip gerekmediği gerçek policy amendment olup olmadığına göre değerlendirilir; bu devir belgesi yeni politika yaratmaz.

## 5. UI/UX — son kabul edilen kazanımlar korunmalı

[Zorunlu UI kapısı](../features/connected-workflows-ui-acceptance.md), [DESIGN.md](../../DESIGN.md), [UI-003 evidence workflow](../ui/visual-review-workflow.md), [MF-01–MF-14](2026-11-28-rescue-003b/09-manager-recovery-form-ui-spec.md#7-acceptance-and-implementation-handoff) birlikte okunur.

- Tek anlamlı yönetici karar yüzeyi, birincil aksiyon, ayrı offer/request facts, karar seçimine bağlı alanlar ve doğru işlem sonucu önizlemesi; basit doğrudan aksiyonları gereksiz forma çevirme. ResponsiveFormDrawer, ReasonDialog, WheelDateTimeField, ortak slot/shortcut, status/feedback ve tasarım token'ları korunur.
- Server authority, version/permission/atomic write, OVR-7 ve SCH-001 değişmez. Aday/slot önizlemesi advisory; timing/duration server'dan, unknown unknown. Realtime yenileme açık formu kapatmaz, taslak korunur, geçersiz karar otomatik değiştirilmez. Conflict'te yeniden inceleme; otomatik write retry/retarget yok.
- Confirmed commit sayfa makbuzu; stale read, access loss, unknown write ve definitive error ayrımı. Neutral/rejected non-green informational; gerçek başarı semantic green + icon + text. No false receipt.
- Real AppShell + production CSS: 320×800, 390×844, 768×1024, 1440×900, 200% text, 400% reflow equivalent, reduced motion. 44×44 CSS px interaction targets, ölçülen overflow (MF-12: document/form overflow yok; intentional chip strips allowed), section spacing, visible focus, keyboard/touch, lifecycle order, footer/safe area, long/unknown/error/pending/settled states.
- Exact-source screenshots/measurements, aynı viewport baseline karşılaştırması, erişilebilir kaynak SHA/runner, per MF PASS/FAIL/DEFERRED, applicable R-A/UI-F, bağımsız visual/reviewer bulguları. CI yeşil tek başına UI kabulü değildir. Eski SHA'daki screenshot yeni SHA için ancak ilgili source diff doğrulanırsa kanıt olabilir.

## 6. Kod ve kanıt haritası

Backend (server/src/modules/job-cards): assignment-offer-policy.ts, types.ts (JobRecoveryTiming), service.ts (atomic transfer/correction/neutral), repository.ts (queues/candidates/timing), occupancy.ts (SCH-001 predicate), handlers.ts, routes.ts. GET recovery-staff-candidates; POST available-slots (existing, optional expectedJobVersion); GET assignment-offers/needs-action, change-requests/open; PATCH :id + changeRequestResolution. Migration 076_assignment_offer_suggested_solution.sql (RESCUE-002), 077_change_request_acknowledged_only.sql (003/B), additive.

Frontend (web/src/jobs): ManagerRecoverySection.tsx, ManagerRecoveryDrawer.tsx, manager-recovery-policy.ts, StaffSlotComparison.tsx, useAvailableSlotSearch.ts, assignment-transfer-helpers.ts, AssignmentOffer.tsx, AvailableSlotsNotice.tsx. Sayfa sahibi **web/src/JobDetail.tsx**, jobs/ altında değil. Satır sayıları geçici olduğundan map'e kopyalanmadı.

Evidence (docs/evidence): [003/A](../evidence/rescue-003-connected-workflows/README.md), [003/B](../evidence/rescue-003b-manager-recovery-form/README.md), [003/B fixes](../evidence/rescue-003b-review-fixes/README.md), [004/A](../evidence/rescue-004a/README.md), [004/B](../evidence/rescue-004b/README.md), [004/C](../evidence/rescue-004c/README.md), [004/D1](../evidence/rescue-004d/README.md), [D1 review](../evidence/rescue-004d-review/README.md), [D2](../evidence/rescue-004d2/README.md), [D2 P3](../evidence/rescue-004d2-p3/README.md). Her paketin kendi README, measurements ve varsa comparison/hash/screenshot kayıtlarını oku. 003/A ve 004/A'da comparison-vs-a.json yoktur; her paketin aynı yapıda olduğunu varsayma.

### Seçilmiş odak testleri (baseline, tam suite değil)

Server tests:
- flow-001a-baseline-findings-postgres.test.ts
- rescue-001-assignment-recovery-postgres.test.ts
- rescue-001-ovr7-record-only-closure-postgres.test.ts
- rescue-002-assignment-suggestion-postgres.test.ts
- rescue-003b-neutral-acknowledgement-postgres.test.ts
- rescue-004a-released-occupancy-postgres.test.ts
- rescue-004b-recovery-staff-candidates-postgres.test.ts
- available-slots-comparison-postgres.test.ts
- job-card-recovery-timing.test.ts
- assignment-time-proposal.test.ts, job-card-assignment-offer-postgres.test.ts, job-card-assignment-offer-view.test.ts
- available-slots-input.test.ts, available-slots-service.test.ts

Web tests:
- rescue-001-assignment-recovery.test.tsx
- rescue-002-assignment-suggestion.test.tsx
- rescue-003b-manager-recovery-form.test.tsx
- rescue-004b-recovery-candidates.test.tsx
- rescue-004c-slot-comparison.test.tsx
- rescue-004d-recovery-timing.test.tsx
- rescue-004d1-recovery-freshness.test.tsx
- rescue-004d2-recovery-durations.test.tsx
- assignment-transfer-reschedule.test.tsx (#541)
- job-detail-committed-refresh.test.tsx (#525)
- job-detail-child-receipts.test.tsx (#530)
- assignment-offer-api.test.ts, assignment-offer-detail.test.tsx
- available-slots-hook.test.tsx

PR file list: gh pr view --json files #543 ve #547 için yalnız 100 döndürür (gerçek 162/154); tam liste için `gh api --paginate 'repos/emrahozcelik/servora-med/pulls/<PR>/files?per_page=100' --jq '.[].filename'`. Bu 28 odak testi tam suite veya tüm değişiklik envanteri değildir; bağımlı OVR/REPORT/SCH/JOB ve güncel full regression kapsamını ayrıca belirle.

Rendered acceptance: `web/scripts/connected-workflows-recovery-acceptance.mjs`; FLEET_EVIDENCE_DIR, CONNECTED_VISUAL_SOURCE, karşılaştırma için ayrı baseline checkout + CONNECTED_VISUAL_BASELINE=1. Runner ve komut için güncel gate/evidence okuyun; geçmiş test sonucu yalnız kendi SHA'sına aittir.

## 7. Tarihsel açık işler (29 Kasım snapshot)

1. #542'yi merge etmeden kapat; üç dosya güncel main'de superseded. #543 ve sonraki kabul edilmiş içerikleri koru.
2. #549 D3A review + exact-head hosted CI; bu handoff bir merge onayı değil. D3A server-only, risk persistence/worker/UI/queue yok.
3. D3B: server risk'i mevcut formda sun; UI regression gate, timing/freshness, no fabricated risk.
4. #522 taslak uzlaştırması: üç açık ikinci-tur bulgusu (proposedFollowUpAt / mevcut follow_up_proposed_at; ENG-B REQUEST_END ve NOT_HELD+OTHER; SALE/POST_SALE_VISIT yanlış constraint/ownership) ve sonradan kabul edilen değişiklikleri güncel main'e karşı yeniden değerlendir. Bunların artık hata olduğunu varsayma. Açık scope için explicit owner acceptance; dokuz eski dosyayı topluca merge etme.
5. RESCUE-005, ardından 006; kapsamın sahip sözleşmeleriyle açıkça kabul edilmesi gerekir.
6. ENG-001/FLOW-002/CRM-REPORT kalan önerileri, ayrı ürün kararları. 004/B–D2 için ayrı DECISIONS amendment yalnız gerçek policy değişikliği varsa.

### 7.1 RESCUE-005 (taslak #522 06 §6; mevcut politika değil)

Core Jobs manager route, Overview/Calendar/Messaging kapalıyken ulaşılabilir. #524 R05: Overview kapalıyken >3 panel item'a erişilemiyor. Full paginated queues, distinct case/job count, source offer/request identity, separate decision vs follow-up acceptance, no silent dismissal/cancel. Planned appointment and proposal times, stale banner/retry; form realtime refresh'te kapanmaz. Deterministic server ordering; D3A aday risk policy queue'yu değiştirmez.

Mevcut sözleşme: SLA :1115 oldest acceptance deadline first ve :1122–1145 3 rows + Overview link; change-request open SLA :570 “Oldest first”. Baseline repository.ts :7411 latest.acceptance_due_at ASC, j.id ASC; :7305 cr.requested_at ASC, cr.id ASC. :7351 listDueAssignmentOfferCandidates **worker scan**, yönetici kuyruğu değil. #522 06 §6 ilk iki kuralı explicit supersede etmeyi önerir; change-request sırası da ayrı ele alınmalı. Bu kurallar, RESCUE-005'in explicit DECISIONS/SLA amendment ve testleri kabul edilene kadar yürürlükte; worker taramasını değiştirme.

### 7.2 RESCUE-006 (taslak #522 06 §7)

Offer episode keyed by offer ID, closed_at/closedAt, acceptance_due_at (expiry-effective time); change-request episode keyed by request ID, requested_at, committed resolution time. Örnek offer states: DECLINED, RELEASED, EXPIRED, WITHDRAWN; change-request resolution: ACKNOWLEDGED_ONLY, REJECTED. Ayrı vocabularies, tam enum listesi değil. Expiry/no response explicit ret değildir. Current snapshot ve historical cohorts, distinct episode/job, decision duration vs subsequent acceptance; org timezone, authorization, audit privacy, OVR-7/REPORT-002 korunur. No punitive staff score, private reason text yerine reason code aggregate. Tanımlar ayrı scope review'da kabul edilir.

## 8. Drift ve production riskleri

| ID | Bulgu / kaynak |
| --- | --- |
| HD-01 | JOB-014 eski “unmerged” statüsü #543 ile uzlaştırıldı; policy aynı. |
| HD-02 | #522 unresolved draft, pinned source §1. |
| HD-03 | #542 superseded by #543, eski planı merge etme. |
| HD-04 | 004/B–D2 sahip feature/API dokümanlarına işlendi; ayrı karar gerekliliği incelenecek. |
| HD-05 | [Baseline docs index :22](https://github.com/emrahozcelik/servora-med/blob/a1308df357e56a3395f504917a5c6f4e52fbb2a1/docs/README.md#L22) CRM PR3 register ifadesi, ayrı CRM drift; yerel 29 Kasım CRM inventory §3. D-01…D-04 başka bulgulardır. CRM dosyaları bu PR kapsamında değil. |
| HD-06 | SCH-001 §7 rollback + OPS-DEPLOY-002 pre-dispatch gate. A içeren adayda independently verified write fence (ingress + drained in-flight writes/workers; candidate ingress/smoke/old restart boyunca) veya ayrı yetkili attempt-bound R4. İkisi yoksa production HOLD. Rollback öncesi fenced read-only overlap inventory, yetkili explicit reconciliation, zero overlaps, fence korunması; otomatik veri düzenleme yok. [Runbook](../operations/rescue-004a-rollback-reconciliation.md), [inventory SQL](../operations/sql/rescue-004a-rollback-inventory.sql), DECISIONS.md :2930–2985. |
| HD-07 | #549 draft, CI/review/merge ayrıca doğrulanmalı. |

**Production: UNKNOWN.** 25 Kasım tarihli tarihsel read-only kontrolün yerel Claude session ID'si c1e577f6-c17d-4ce7-936d-75ece07b2a5b (18:42/18:45 UTC tool-result kayıtları c3b3330 SHA içerir). Ham transcript Git dışıdır, bu güncel host doğrulaması değildir. `git rev-list --count c3b3330..a1308df` = 217 (merge dahil), `--no-merges` = 167; bunlar deploy sayısı değildir. Güncel production bu çalışma sırasında kontrol edilmedi ve hiçbir dispatch/rollback yetkisi yok.

## 9. Karar bekleyenler

H-01: #522'de yalnız outstanding scope uzlaştırılıp ayrı kabul edilecek; wholesale merge yok. H-02: 005 queue policy/eşik/ordering, 006 rapor sözleşmesi. H-03: 004/B–D2 ayrı decision ihtiyacı. H-04: ENG/FLOW sırası. H-05: ayrı production onayı ve HD-06 gate, exact release. #549 review ve D3B acceptance da ayrı kapılar.

## 10. Kaynak provenansı ve sınırlar

[Claude Desktop tarihsel oturum özeti](2026-11-29-connected-workflows-claude-sessions.md); #522 pinned tree; #524 audit; #543/544–548 PR, source ve evidence; güncel AGENTS/DECISIONS/feature/API/DESIGN. 29 Kasım doğrulaması: gh pr view #522, #523, #524, #525, #530, #531, #541–#549, paginated files ve baseline Git tree. Yerel ham session transcript'leri, kişisel makine yolları ve geçici worktree'ler repository artifact değildir.

Bu belge statik reconciliation'dır; runtime, PG, browser ve production testi çalıştırılmadı. Historical evidence exact source'a aittir. #549'ın CI/merge readiness'i doğrulanmadı; #522 ve diğer taslaklar implementation onayı değildir. Yeni işler güncel main'deki sahibi ve kabul kapılarını okur; eski devir belgesi hiçbir güncel UI/UX kazanımını veya accepted behavior'ı geri almaz.
