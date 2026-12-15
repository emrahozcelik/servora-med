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
