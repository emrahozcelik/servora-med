# VISIT-SUBMIT-001 — Ziyaret Sonuçlandırma ve Kontrole Gönderme İncelemesi

Kaynak: [OPNEX Development Center — VISIT-SUBMIT-001](https://chatgpt.com/space/page_105517f729388191bd651dac638a5080).

**15 Aralık 2026 · Kullanıcı kararı: Görüşme sonucu hazır değilse Kontrole gönder aktif olmamalı. Yerel izolasyon ve davranış incelemesi GO; docs-only taslak PR GO; kalıcı uygulama değişikliği, merge/deploy HOLD.** Bu çalışma normal müşteri ziyareti vakasının kök nedenini ve mevcut arayüz davranışlarını kanıtlamak içindir; diğer ENG/PM/V3/UI-009 görevlerine müdahale etmez.

## 1. Doğrulanmış production vakası

Production sürümü: [fa96fed346730c41ac6939112733b8d502a67c26](https://github.com/emrahozcelik/servora-med/commit/fa96fed346730c41ac6939112733b8d502a67c26). İş türü SALES_MEETING, engagementKind CUSTOMER_VISIT. Saatler TSİ. Gerçek müşteri ve personel verisini test ortamına kopyalama.

| Saat | İstek/olay | Sonuç |
|---|---|---|
| 13:56:52 | JOB_CREATED | ACCEPTED, v1 |
| 13:56:56 | START | 200, 326 ms, IN_PROGRESS v2 |
| 13:57:40 | SUBMIT_FOR_APPROVAL | 400 MEETING_NOT_READY, 35 ms, expectedVersion 2 |
| 14:01:25 | SUBMIT_FOR_APPROVAL | 400 MEETING_NOT_READY, 251 ms, expectedVersion 2 |
| 14:01:59 | PATCH meeting-details / MEETING_DETAILS_UPDATED | 200, 30 ms, v3 |
| 14:02:06 | SUBMIT_FOR_APPROVAL | 200, 390 ms, WAITING_APPROVAL v4 |

Kaynak: 15 Aralık salt-okunur production journal, job_card_lifecycle_intents ve job_card_activity_logs incelemesi. İlk iki hata sunucuya ulaşmıştır; önceki başarılı veya başarısız PATCH isteği journal'da görülmedi. FieldErrors içeriği saklanmadığı için hangi alanın eksik olduğu ve personelin istemcide hangi adımları uyguladığı bilinmiyor. Beş dakikalık zorunlu minimum görüşme süresi ilgili kodda bulunmadı; internet kesintisi kanıtlanmadı veya kesin dışlanmadı. İkinci denemeden sonra kaydetme başarılı, 7 saniye sonra submit başarılı. Ekranda sonuç hazır değilken gönderim eylemi mevcut; aktif telefon görüşmesi görünmekte, bu tek başına sebep kanıtı değildir.

## 2. Ajana talimat — izole geçici ortam

Repo: emrahozcelik/servora-med. Önce AGENTS.md, DESIGN.md, DECISIONS.md ve ilgili güncel ENG/UI-009/PM-V3 kurallarını oku. Production baseline exact SHA üzerinde ayrı, temiz geçici worktree kullan; ayrıca git fetch sonrası güncel origin/main SHA'sında aynı testleri tekrarla (son yerel remote ref c2ab2bbd64c2818e6457dfa0a473ebfd55bfd9d4, yeniden doğrula). Mevcut diğer ajanların worktree/dal/stash dosyalarına dokunma. Repo'nun var olan yerel harness ve fixture yöntemlerini tercih et.

PostgreSQL 17 ile yalnız localhost/izole container üzerinde özel test DB, sentetik kurum, personel, yönetici ve müşteri oluştur. Migration'ları baseline ile uyumlu çalıştır. Production/staging verisi, yedeği, bağlantı bilgisi, gerçek konum veya harici entegrasyon kullanma. DEMO-RETIRE kararını ihlal etme; sentetik test fixture yalnız izole testte kullanılabilir. Ayrı port, ayrı env, benzersiz kaynak adları ve güvenli teardown. Gerçek uygulamanın server+web build'ini çalıştır; yalnız mock testle yetinme. Geçici tanılama kodu gerekiyorsa worktree içinde tut; ana kaynak koduna/diğer dallara aktarılmasın.

## 3. Kaynak kodu ve hata sözleşmesi

- [submission-policy.ts](https://github.com/emrahozcelik/servora-med/blob/fa96fed346730c41ac6939112733b8d502a67c26/server/src/modules/job-cards/submission-policy.ts): evaluateSubmission/validateSubmission, MEETING_NOT_READY ve fieldErrors. Tarih, outcome, özet, gerekli başarısızlık nedeni ve takip tarihi koşullarını kontrol et; normal ziyaret ile retrospective istisnalarını karıştırma.

- [service.ts](https://github.com/emrahozcelik/servora-med/blob/fa96fed346730c41ac6939112733b8d502a67c26/server/src/modules/job-cards/service.ts): runLifecycle, intent rezervasyonu/finalization, workflowContext.submissionReadiness, allowedCommands ve PATCH sonrası canonical version.

- [JobDetail.tsx](https://github.com/emrahozcelik/servora-med/blob/fa96fed346730c41ac6939112733b8d502a67c26/web/src/JobDetail.tsx): meetingDraftDirty, saveMeeting, meetingWriteUncertain, lifecycleAttempt, setMeetingSubmissionError, submitDraftWarning (kaydedilmemiş taslak uyarısı, tek başına blok değil) ve 400 sonrası yönlendirme.

- [JobDecisionPanel.tsx](https://github.com/emrahozcelik/servora-med/blob/fa96fed346730c41ac6939112733b8d502a67c26/web/src/jobs/JobDecisionPanel.tsx) ve [job-workflow-presentation.ts](https://github.com/emrahozcelik/servora-med/blob/fa96fed346730c41ac6939112733b8d502a67c26/web/src/jobs/job-workflow-presentation.ts): disabledCommands, primaryTransition, recordEditAction, readiness items. Mevcut gate'in gerçek davranışını kanıtla; yorumlardan işlev var diye varsayma.

## 4. Zorunlu davranış matrisi

| ID | Senaryo | Beklenen ürün davranışı |
|---|---|---|
| V01 | Normal ziyaret başlat, hiç sonuç girme, gönderim ekranını aç | Aktif submit yok; sonuç girme ana eylemi, eksik alanlar anlaşılır. Mevcut RED davranışı kaydet. |
| V02 | Sonuç alanları boş/eksik/geçersiz, doğrudan API submit | 400 MEETING_NOT_READY + gerçek fieldErrors; status/version değişmez; ilgili intent failure kaydı. |
| V03 | Tüm alanları doldur fakat kaydetme | Submit yapılamaz; taslağı kaydetmeye yönlendirir, veri korunur. |
| V04 | Kaydetme 0.5–5 sn gecikir, çift dokunma veya submit yarışır | PATCH kesinleşmeden submit yok; çift işlem/yanlış version yok. |
| V05 | PATCH isteği offline/abort/timeout; sunucuya hiç ulaşmaz | Taslak korunur, kaydedilmediği açıkça belirtilir; submit engelli, güvenli tekrar kaydetme. |
| V06 | PATCH commit olur fakat yanıt kaybolur; offline→online | Canonical GET ile uzlaştır; özgün işlem kimliğini/replay'i koru, sahte başarı veya veri kaybı yok. |
| V07 | Bağlantı düşük hız/yüksek gecikme; yenileme, ekran değişimi, SSE reconnect | Eski readiness/version ile yanlış aktif CTA veya submit oluşmaz; kayıtlı ve yerel veri ayrımı korunur. |
| V08 | Normal sonuç, başlangıçtan 30 sn/1 dk/4:59/5:01 sonra ayrı fixture'larda kaydet ve submit | Geçerli sonuçlarla her süre başarılı; minimum 5 dk varsayımı yok. Saat gerçek/simüle yaklaşımını raporla. |
| V09 | Konum izni reddi, zaman aşımı ve konum alınamaması | Gönderim konum nedeniyle engellenmez; eksik görüşme bilgisiyle karıştırılmaz. |
| V10 | Mobil 390x844 WebKit + desktop Chromium; iOS arka plan/ön plan benzeri lifecycle | Kaydedilmemiş form ve odak doğru korunur; cihazda telefon araması testi yapılmadıysa NOT RUN olarak belirt. |
| V11 | Başka sekme/aktör kayıt sürümünü değiştirir, 409 veya stale readiness | Mevcut canonical refresh/çatışma yönetimi korunur; stale CTA ve kopya gönderim yok. |
| V12 | Geçerli normal ziyaret, satış görüşmesi, takip görüşmesi, gerçekleşmeyen ziyaret istisnası ve gerekiyorsa bağlı satış/PM yolu | Mevcut ürün sözleşmeleri bozulmaz; geçerli kayıt sonrası submit, WAITING_APPROVAL ve doğru yönetici görünümü. |

V01–V12 testlerinde çalışan mevcut kodun davranışını önce gözlemle. Beklenen davranış ile mevcut davranışı ayrı sütunlarda raporla; mevcut kodda RED ise test sonucunu PASS diye sunma. Production dizisine benzer V01/V02 → tekrar submit → PATCH → başarılı submit akışını aynı sentetik işte gerçek HTTP ile yeniden üret. Her denemede POST/PATCH/GET istek sırası, status/error.code/fieldErrors, API readiness, job version, lifecycle intent, activity ve UI DOM state eşleştir. Tüm eksik alan kombinasyonlarını ayrı fixture ile izole et. Zayıf internet için Playwright ağ kesintisi/interception kullan; gerçek telefon/iOS cihazı yoksa otomatik WebKit sonucunu gerçek cihaz kabulü sayma.

## 5. Kullanıcı kararı ve olası düzeltme sınırı

Kullanıcı onaylı davranış: görüşme sonucu hazır değilse Kontrole gönder aktif olmayacak. Önerilen CTA: eksik sonuç → Görüşme sonucunu gir; dirty taslak → Değişiklikleri kaydet; save pending/uncertain → gönderim kapalı ve açıklama/uzlaştırma; canonical readiness met ve güncel versiyon → Kontrole gönder. Sunucu tek doğrulama otoritesi, istemci koşulları UX koruması; eksik veya belirsiz readiness için fail-safe. Önce mevcut readiness sözleşmesini kullanma imkanını araştır; yeni feature flag, R4 anahtarı, migration veya paralel state machine önerme. UI-009 birincil/ikincil eylem, hata odağı ve mobil standartları koru. PM geçmiş görüşme, ENG takip planı, linked-sale/pair, geolocation advisory ve idempotency/replay sözleşmesini değiştirme. 400 backend guard asla kaldırılmasın.

## 6. Teslimat ve kabul

Space'e sonuç raporu yaz: baseline/main SHA, gerçek komutlar ve ortam izolasyonu kanıtı, V01–V12 PASS/FAIL/NOT RUN, her hatanın gerçek fieldErrors, ağ waterfall/HTTP süreleri, maskelenmiş journal ve DB intent/activity kanıtı, ekran görüntüleri (önce/sonra davranış; hassas veri yok), kök neden ve alternatif hipotezlerin kanıt durumu. Production'daki kesin eksik alan veya personelin eylemi bilinmiyorsa bunu açık tut; yerel benzer hata yeniden üretimi tek başına özgün vakayı kesin ispatlamaz. Dar kapsamlı düzeltme önerisi, etkilenen dosyalar ve kalıcı regresyon testleri listesi sun. Yerel geçici servisleri durdur, yalnız kendi sentetik kaynaklarını temizle, kanıtı koru.

**İnceleme/test GO. Bu docs-only taslak PR'da araştırma ve test kanıtını kaydet. Ayrı düzeltme yetkisi olmadan kalıcı runtime/test kodu değişikliği yapma; merge/deploy etme, production'a bağlanma veya ayar değiştirme; bulguları Space'e getir ve bağımsız değerlendirme bekle.**

---

## 7. Sonuç raporu — 15 Aralık 2026 yerel izole çalıştırma

Durum: **İnceleme tamamlandı. Kalıcı runtime/test kodu değişikliği yok; merge/deploy HOLD.** Bu bölüm yalnız yerel, izole ve sentetik veriyle toplanan kanıtı kaydeder. Production'a bağlanılmadı.

### 7.1 Ortam ve SHA kanıtı

| Öğe | Değer |
|---|---|
| Production baseline | `fa96fed346730c41ac6939112733b8d502a67c26` |
| Güncel `origin/main` (fetch sonrası yeniden doğrulandı) | `c2ab2bbd64c2818e6457dfa0a473ebfd55bfd9d4` |
| Baseline ↔ main farkı | Yalnız CI/ops dosyaları (`.github/workflows/ci.yml`, `ops/ci/*`, `ops/tests/*`, `docs/operations/production-deployment.md`) |
| `server/` git tree (iki SHA'da aynı) | `057028357fbaf45c2b1f8bfd1fe308148304bc2c` |
| `web/` git tree (iki SHA'da aynı) | `54bb2c1b2074df822b298b105ba132141561ee43` |

Runtime kaynak ağaçları bayt-bayt aynı olduğu için testler bir kez `c2ab2bb` üzerinde çalıştırıldı; sonuçlar baseline için de geçerlidir (ayrı baseline worktree'si açılmadı).

İzolasyon:

- PostgreSQL 17.11, `initdb` ile `mkdtemp` altında geçici küme, rastgele loopback port, `trust` yalnız bu küme için; DB `servora_vs001_<rastgele>`. Kurulum `migrate.js --fresh-install`.
- Gerçek build: `server` `npm ci && npm run build` → `node dist/index.js`; `web` `npm ci && npm run build` → `vite preview` (build edilmiş `web/dist`) + `/api` proxy.
- Bayraklar: `ACTION_SCOPED_GEOLOCATION_ENABLED=true` (production benzeri submit konum yolu), `JOB_ASSIGNMENT_WINDOW_ENABLED=true`, `LATENESS_ALERTS_ENABLED=true` (V3 başlangıç ön koşulu). `PAST_MEETING_RECOVERY_ENABLED` ve `JOB_OUTCOME_REVIEW_ENABLED` kapalı. Production bayrak değerleri bu çalışmada okunmadı.
- Harici çağrı yok: geocoder sahte anahtarla yapılandırıldı ve bir Node preload'u loopback dışı her `fetch`'i reddetti; bloklanan istek sayısı **0**.
- Sentetik veri: bootstrap admin + MANAGER + senaryo başına ayrı STAFF ve ayrı aktif müşteri (takvim/mükerrer ziyaret ve aktif yuva etkileşimini önlemek için). Gerçek müşteri/personel/konum verisi yok.
- Teardown: `pg_ctl stop` + küme dizini silindi; API/web/PG portlarında dinleyen süreç kalmadı (doğrulandı). Geçici tanılama betikleri worktree içinde izlenmeyen `web/.visit-submit-001/` altında; commit edilmedi.
- Tarayıcılar: Playwright 1.55.1, headless Chromium 1440×1000 ve WebKit 390×844 (`tr-TR`, `Europe/Istanbul`).

### 7.2 Production dizisinin yeniden üretimi

Aynı sentetik işte, gerçek HTTP ile (API) ve gerçek UI ile (Chromium) iki kez:

| Adım | Production (15 Ara) | Yerel API | Yerel UI |
|---|---|---|---|
| Oluştur | JOB_CREATED, ACCEPTED v1 | ACCEPTED v1 (personel kendine oluşturdu) | aynı |
| START | 200, IN_PROGRESS v2 | 200, v2 | aynı (API ile) |
| SUBMIT #1 | 400 MEETING_NOT_READY, ev 2 | 400 MEETING_NOT_READY, ev 2 | 400 MEETING_NOT_READY, 18 ms |
| SUBMIT #2 | 400 MEETING_NOT_READY, ev 2 | 400 MEETING_NOT_READY, ev 2 | 400 MEETING_NOT_READY, 14 ms |
| PATCH meeting-details | 200, v3 | 200, v3 | 200, v3, 18 ms |
| SUBMIT #3 | 200, WAITING_APPROVAL v4 | 200, v4 | 200, v4, 52 ms |

DB kanıtı (yerel API dizisi): `job_card_lifecycle_intents` = `START:COMPLETED:ev1`, `SUBMIT_FOR_APPROVAL:FAILED:MEETING_NOT_READY:ev2` ×2, `SUBMIT_FOR_APPROVAL:COMPLETED:ev3`; activity = `JOB_CREATED > JOB_STARTED > MEETING_DETAILS_UPDATED > JOB_SUBMITTED_FOR_APPROVAL`. Başarısız submit'ler activity yazmaz, status/version değişmez. Bu, production journal'daki örüntüyle aynıdır.

UI dizisinde 1. submit için hiçbir sonuç girilmedi; 400 sonrası sonuç çekmecesi otomatik açıldı ve üç alan hatası gösterildi (zaman/sonuç/özet). Sonuç ve özet dolduruldu, çekmece **kaydetmeden** kapatıldı ("Kaydedilmemiş değişiklikler var."), 2. submit diyaloğu yalnız uyarı gösterdi ve onay açıktı → sunucu 400. Taslak korundu; kaydet → 7 sn içinde submit başarılı.

**Not:** Yerel yeniden üretim, production'daki personelin tam adımlarını ve eksik alanı kanıtlamaz (fieldErrors production'da saklanmıyor). Yalnız kod yolunun bu diziyi ürettiğini gösterir.

### 7.3 V01–V12 sonuçları

Durumlar: PASS = beklenen ürün davranışı mevcut; RED = mevcut kod beklenen davranışı karşılamıyor; OBSERVED = sözleşme gözlemi, karar gerektirmez; NOT RUN = çalıştırılmadı.

| ID | Mevcut davranış (gözlenen) | Durum |
|---|---|---|
| V01 | 3/6 hazırken (zaman, sonuç, özet "Eksik") **birincil CTA "Kontrole gönder" aktif**; "Görüşmeyi kaydet" ikincil. Masaüstü ve mobilde aynı. | **RED** |
| V02 | Boş sonuçla API submit: 400 `MEETING_NOT_READY`, fieldErrors `meetingAt, outcome, meetingSummary`; status/version değişmedi; intent `FAILED/MEETING_NOT_READY`. Her eksik alan ayrı fixture ile tek fieldError döndü (sonuç, özet, zaman, boşluklu özet, +16 dk gelecek zaman). +14 dk tolerans içinde başarılı. `FOLLOW_UP_REQUIRED` gerekçesiz ve takip<görüşme kombinasyonları PATCH'te 400 `VALIDATION_ERROR` ile reddedildi. | PASS |
| V02 gözlem | Hazır değilken detail: `submissionReadiness.ready=false`, `allowedCommands=[SUBMIT_FOR_APPROVAL]`. Not yoksa önce 400 `SUBMISSION_NOTE_REQUIRED` döner; yani production'daki iki 400 için diyalogdaki "Tamamlanma sonucu" metni doldurulmuştur. | OBSERVED |
| V03 | Alanlar dolu, kaydedilmemiş: submit aktif; diyalog "Kaydedilmemiş görüşme değişiklikleri var…" uyarısı gösterir ama onay açık; sunucu 400; taslak korunur. | **RED** |
| V04 | PATCH 3 sn gecikmeli: kayıt sürerken birincil düğme "İşleniyor…" ve kilitli, zorla tıklama başarısız, diyalog açılmadı, submit isteği 0; çift dokunuş tek PATCH. API yarışı (PATCH ‖ submit ev2): submit 409 `VERSION_CONFLICT`. Aynı `clientActionId` ile eşzamanlı 2 submit: 200 + 409 `ACTION_IN_PROGRESS`, replay 200 v4, tek geçiş. | PASS |
| V05 | PATCH sunucuya ulaşmadı (`ERR_INTERNET_DISCONNECTED`): "Kaydın tamamlanıp tamamlanmadığı doğrulanamadı…", submit **kilitli**, DB v2; "Özgün isteği tekrar dene" → 200 v3, sonra submit açıldı. | PASS |
| V06 | PATCH commit oldu, yanıt kayboldu; offline→online: submit kilitli kaldı; özgün istek **aynı gövde** ile replay → aynı v3; `MEETING_DETAILS_UPDATED` ×1. API'de aynı anahtar + farklı gövde 409 `CLIENT_ACTION_REUSED`. | PASS |
| V07 | Her API çağrısı 1.5 sn gecikmeli: kayıt sürerken CTA kilitli; kayıt sonrası 6/6. **Ek bulgu:** kaydedilmemiş yerel taslak sayfa yenilenince kayboluyor (uyarı yok; oturum içinde korunuyor). SSE yeniden bağlanma ayrıca zorlanmadı. | OBSERVED |
| V08 | Gerçek duvar saati, ayrı fixture'lar: START'tan 30.0 / 60.0 / 299.0 / 301.0 sn sonra kaydet + submit → hepsi 200 WAITING_APPROVAL. Kodda minimum görüşme süresi yok (yalnız +15 dk gelecek toleransı). | PASS |
| V09 | Konum reddi, zaman aşımı (code 3), alınamama (code 2): UI submit 200; API'de üç `unavailable` nedeni 200. Konum uyarısı eksik görüşme hatasıyla karışmıyor. | PASS |
| V10 | WebKit 390×844: "Kontrole gönder" ilk ekranda en belirgin eylem, hazırlık listesi ve "Görüşme sonucu" çok aşağıda. Sentetik `visibilitychange/pagehide/pageshow` sonrası taslak ve odak (`#meeting-summary`) korundu. Taslakla submit → 400. Gerçek iOS cihazı ve telefon araması: **NOT RUN**. | **RED** |
| V11 | Yönetici başka oturumdan sonucu kaydetti: personel sayfası 3 sn içinde 6/6'ya yenilendi; submit 200 v4 (kopya yok). API'de eski version ile submit 409 `VERSION_CONFLICT`, status değişmedi. | PASS |
| V12 | Müşteri ziyareti, satış görüşmesi, `FOLLOW_UP` türü, takip gerektiren sonuç ve gerçekleşmeyen ziyaret istisnası (`meetingAt` boş + gerekçe; readiness met) → 200 WAITING_APPROVAL. Yönetici görünümü: onay, düzeltmeye gönder, iptal, kontrolden çıkar. Bağlı satış/PM yolu: **NOT RUN** (PM bayrağı kapalı; satış eşleşmesi denenmedi). | PASS |

Ham sonuçlar ve istek izleri: [`evidence/results.json`](evidence/results.json) (41 kayıt; şifre/çerez yok). Ekran görüntüleri (sentetik veri):

- [V01 masaüstü, hazır değilken aktif submit](evidence/V01-before-desktop.png)
- [Kaydedilmemiş taslak durumu](evidence/PRODSEQ-UI-2-dirty-draft.png) ve [2. 400 sonrası](evidence/PRODSEQ-UI-3-after-second-400.png)
- [V05 belirsiz kayıt, submit kilitli](evidence/V05-patch-not-reached.png)
- [V10 mobil WebKit ilk ekran](evidence/V10-mobile-webkit-before.png)

### 7.4 Kök neden ve hipotezler

**Doğrulanan kök neden (kod + yerel kanıt):** Ziyaret detayında gönderim düğmesi sunucunun *izin* listesinden türetiliyor, *hazırlık* durumundan değil.

- `server/src/modules/job-cards/policy.ts` `getAllowedLifecycleCommands`: IN_PROGRESS için her zaman `['SUBMIT_FOR_APPROVAL', 'CANCEL']` (izin, readiness değil).
- `web/src/jobs/job-workflow-presentation.ts` `deriveTransitions`: IN_PROGRESS'te tercih edilen birincil komut `SUBMIT_FOR_APPROVAL`; `submissionReadiness` yalnız kontrol listesini besliyor.
- `web/src/JobDetail.tsx` `JobDecisionPanel` çağrısı (`disabledCommands` geçilmiyor): `JobDecisionPanel` bu prop'u zaten destekliyor ve `WeeklyReportDetail.tsx` kullanıyor; ziyaret kartı kullanmıyor.
- `web/src/JobDetail.tsx` `submitDraftWarning`: kaydedilmemiş taslak yalnız uyarı, blok değil.

Sunucu guard'ı doğru çalışıyor (400 + gerçek fieldErrors, status/version korunuyor, intent FAILED). Hata sunucuda değil, istemcinin hazır olmayan kaydı göndermeye davet etmesinde.

| Hipotez | Kanıt durumu |
|---|---|
| H1 — Sonuç kaydedilmeden "Kontrole gönder" kullanıldı (1. denemede hiç girilmemiş, 2. denemede girilmiş fakat kaydedilmemiş olabilir) | **Güçlü, kesin değil.** Kod yolu production dizisini birebir üretiyor. Production'da 1. ve 2. deneme arası ~4 dk (çekmecede doldurma ile tutarlı), 2. 400'den 34 sn sonra PATCH, 7 sn sonra başarılı submit. Hangi alanın eksik olduğu bilinmiyor. |
| H2 — Diyalogdaki zorunlu "Tamamlanma sonucu" metni "Görüşme sonucu" ile karıştırıldı | Makul, kanıtlanmadı. 400'ler `SUBMISSION_NOTE_REQUIRED` olmadığı için not alanı doldurulmuş; personelin bunu sonuç sanıp sanmadığı bilinmiyor. |
| H3 — Zayıf internet / kaybolan PATCH | Zayıf. Journal'da önceki PATCH yok; ayrıca V05/V06'da ulaşmayan veya yanıtı kaybolan PATCH submit'i **kilitliyor**, dolayısıyla bu yol 400 üretmez. Kesin dışlanmadı. |
| H4 — 5 dk minimum görüşme süresi | **Dışlandı.** Kodda yok; V08 gerçek saatle 30 sn–5:01 başarılı. |
| H5 — Konum izni/zaman aşımı | **Dışlandı.** Konum gönderimi engellemiyor (V09); hata kodu farklı olurdu. |
| H6 — Sunucu readiness hatası | **Dışlandı.** Tüm kombinasyonlar doğru fieldError ile reddedildi, geçerli kayıt kabul edildi. |
| H7 — Aktif telefon görüşmesi | Değerlendirilemedi (gerçek cihaz NOT RUN). Tek başına neden kanıtı değil. |

### 7.5 Dar kapsamlı düzeltme önerisi (uygulanmadı, yetki bekliyor)

Mevcut readiness sözleşmesi yeterli; yeni feature flag, R4 anahtarı, migration, API alanı veya paralel durum makinesi gerekmiyor. 400 backend guard'ı aynen kalır.

**Adım A — gönderimi kilitle (minimum, sunum katmanı):** `SALES_MEETING` ve `IN_PROGRESS`/`REVISION_REQUESTED` için `JobDecisionPanel`'e mevcut `disabledCommands` prop'u ile `SUBMIT_FOR_APPROVAL` geçilir, koşul (fail-safe):

- `workflowContext.submissionReadiness?.ready !== true` (eksik veya `null` readiness = kapalı), **veya**
- `meetingDraftDirty` (kaydedilmemiş taslak), **veya**
- `meetingWriteUncertain` (belirsiz kayıt; bugün de `blocked` ile kapalı).

Kilit nedeni, START için kullanılan SCHED-3 desenindeki gibi `aria-describedby` ile görünür bir durum metniyle açıklanır (ör. "Görüşme sonucunu kaydettiğinizde kontrole gönderebilirsiniz." / "Kaydedilmemiş değişiklikleri önce kaydedin."). `submitDraftWarning` metni kilit nedeniyle uyumlu hale getirilir. Etkilenen dosyalar: `web/src/JobDetail.tsx` (koşul ve prop), gerekirse `web/src/jobs/JobDecisionPanel.tsx` (genel bir `disabledReason` desteği yoksa).

**Adım B — birincil CTA'yı değiştir (UI-009 onayı gerekir):** hazır değilken birincil eylem "Görüşme sonucunu gir", taslak kirliyken "Değişiklikleri kaydet", kayıt sürerken/belirsizken kapalı + açıklama, hazırken "Kontrole gönder". Bu yeni bir birincil/ikincil eylem varyasyonu olduğu için AGENTS.md §15 UI-009 ön kontrolü (pattern ID, sahip bileşen, gerekirse kart önerisi) ve UI-001/UI-007 erişilebilirlik kanıtı gerekir. Adım A tek başına kullanıcı kararını karşılar.

Bilinen kenar durumları: readiness GET anında değerlendirilir; +15 dk tolerans gibi zamana bağlı maddeler sayfa açıkken değişebilir. Fail-safe tasarımda bu yalnız gereksiz bir "kapalı" durum üretir ve sonraki kanonik yenilemede düzelir; yanlış "açık" üretmez.

Kapsam dışı ayrı gözlem (öneri yok, karar gerekir): V07'de kaydedilmemiş taslağın sayfa yenilemesinde kaybolması.

### 7.6 Önerilen kalıcı regresyon testleri

- `web/tests`: ziyaret kartı sunum/bileşen testi — readiness `ready:false` → submit kapalı + neden metni; `null` readiness → kapalı; taslak kirli → kapalı; belirsiz kayıt → kapalı; `ready:true` ve temiz → açık. `GENERAL_TASK`, `PRODUCT_DELIVERY`, `SALE` ve `WEEKLY_REPORT` davranışı değişmez.
- `web/tests`: `JobWorkflowDialog` — kilitli komut diyalog açtırmaz.
- Sunucu: mevcut `MEETING_NOT_READY` guard testleri korunur; `allowedCommands` sözleşmesi değişmez (izin ≠ hazırlık).
- Playwright kabul (UI-003): V01/V03/V05/V10 akışları — masaüstü Chromium + 390×844 WebKit; ağ kesintisi ve yanıt kaybı için route interception.

### 7.7 Kalan açık noktalar

- Production'daki kesin eksik alan ve personelin gerçek adımları bilinmiyor (fieldErrors saklanmıyor). İstenirse ayrı bir karar ile 400 fieldErrors'ın intent kaydına yazılması değerlendirilebilir.
- Gerçek iOS cihazı, telefon görüşmesi sırasında arka plan ve gerçek SSE yeniden bağlanma: NOT RUN.
- Bağlı satış (SALE-002 pair) ve PM geçmiş görüşme yolu: NOT RUN.
- ChatGPT Space sayfasına bu ajan erişemiyor; rapor bu dokümanda tutuldu.

**İnceleme/test tamamlandı. Düzeltme için ayrı yetki gerekir; merge/deploy HOLD.**
