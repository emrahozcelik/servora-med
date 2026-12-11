# PM geçmiş görüşme kaydı — bütünleşik kabul (PM-ACCEPT)

**Kaynak SHA:** `2589403b4247380b20ae67544896c34bea9ad461` (main, #662 merge)
**Tarih:** 11 Aralık 2026
**Ortam:** izole yerel PostgreSQL 17 + gerçek Fastify (`dist/index.js`) + gerçek
web (`vite preview`, `/api` proxy). Yalnız sentetik veri kullanıldı. Ana akışlarda
API mock yok. Production verisi, parolası veya bağlantısı kullanılmadı.
`PAST_MEETING_RECOVERY_ENABLED=true` yalnız bu ortamda açıldı.

**Ortam tanımı**

- Şema head 082, `schema-check` COMPATIBLE 82/82, health `releaseSha=2589403`.
- Org1'de admin, manager, staff ve staff2 hesapları var; Org2'de doğrudan
  INSERT ile kurulan bir manager ve bir staff var.
- Kabul ortamına özel ayar: `LOGIN_RATE_LIMIT_MAX=200`. Ürün varsayılanı
  değişmedi.

**Senaryo kaynağı:** [ENG-A2.1 §10](../../backlog/2026-12-01-flow-001a-eng-a/ENG-A2.1-fiziksel-sema-ve-restore.md)
1–12 ve PM kabul talimatındaki ek denetimler.

## Yöntem

| Kaynak | Ne | Sonuç |
| --- | --- | --- |
| Koşu A | Playwright + API + DB doğrulayıcı. Akış: Job A planlanan bitişi gerçek zamanda geçti (yaklaşık 76 dk). | 6/6 PASS. S5 ve S6 onay düğmesi etiketi düzeltildikten sonra aynı Job A üzerinde yeniden koşuldu (`rerun`). |
| Koşu B | Playwright + API + DB doğrulayıcı; taze fikstürler. | 8 PASS, 1 NOT_RUN (S7f). |
| Koşu B ek denetimi | `run-b-followup.mjs`, bağımsız incelemeden sonra; sonuçlar `run-b-followup/`. | 3/3 PASS: sürümü eşleşen 403 ve iki `/staff` görüntüsü. |
| `pm-pg-suite.log` | PostgreSQL 17 üzerinde 12 dosyalık PM ve ilgili test paketi. | 215/215 geçti, 0 atlandı. |
| `platform-suite.log` | `platform-db-access-postgres`, iki loopback PG17 kümesi. | 19/19 geçti. |

Önceki başarısız B denemeleri saydamlık için korundu:

| Klasör | Başarısızlık | Nedeni |
| --- | --- | --- |
| `run-b-attempt1` | ACCESS | Beklenti 403/404 idi. Sözleşme kuralı 3'e göre doğru yanıt 409; düzeltilen koşucu oldu. |
| `run-b-attempt1` | S4, S8, LOCATION | Koşucu seçicisi ve alan yolu hataları. |
| `run-b-attempt2` | S8 | Rapor ekranı için yanlış seçici. |
| `run-b-attempt2` | P14 | Çekmece yeniden açılırken test yarışı; P3 gözlemi aşağıda. |
| `run-b-attempt3` | S4 | Önerilen teslim saatinde önceki koşuların işi duruyordu. Sunucu doğru biçimde `CALENDAR_CONFLICT` verdi. |

Fikstür saat araması geçmişe doğru genişletildi. S8'in canlı görüşmesi staff2'ye
verildi; böylece önceki koşuların canlı penceresi staff1'i bloklamıyor.

## Senaryo sonuçları

Satırlardaki sonuçlar `run-a/results.json` ve `run-b/results.json` dosyalarındaki
id'lere ve PG test adlarına karşılık gelir.

| # | Senaryo | Durum | Yöntem ve kanıt |
| --- | --- | --- | --- |
| 1 | Gecikmiş açık talep varken personelin geçmiş görüşmeyi kaydetmesi | PASS | Kanıt: run-a `S1`. Planlanan bitişten önce 409 `PAST_MEETING_RECORD_NOT_ELIGIBLE` döndü ve düğme yoktu. Talep yokken 409 döndü. Uygun durumda UI kaydı yapıldı. DB'de `retrospective_recorded_at` dolu, `started_at` NULL. PG kanıtı: `pm-record-past-meeting-postgres` uygunluk kuralları 1–5. |
| 2 | Bağlı satış, taslak ve çift gönderim | PASS | Kanıt: run-b `S2`. Satış oluşturuldu ve taslak kaydedildi. Çift gönderimle iki iş de WAITING_APPROVAL'a geçti; `started_at` NULL. PG kanıtı: `pm-sale-pair-postgres`. |
| 3 | Önce yönetici MEETING_HELD, sonra personel devam | PASS | Kanıt: run-a `S3`. İki ayrı zaman saklandı ve yan yana gösterildi. PG kanıtı: `pm-meeting-held-postgres`, yönetici önce sonra personel testi. |
| 4 | Satışlı ve satışsız onaylar | PASS | Kanıt: run-b `S4`. Çift ve satışsız iş UI üzerinden onaylandı (1440 ve 390). Hepsi COMPLETED oldu, CR'ler SUPERSEDED. |
| 5 | Talep ve LATE_START kapanışı | PASS | Kanıt: run-a `S5` (rerun). Onaydan önce CR OPEN, onayda SUPERSEDED oldu. LATE_START kayıt anında personel tarafından recovered. Müdahale kaydı yok. |
| 6 | Sahte START, konum veya kopya yok | PASS | Kanıt: run-a `S6` (rerun). 0 `JOB_STARTED`, 1 `JOB_PAST_MEETING_RECORDED`, 0 `job_action_locations`. Kopya satış, iş veya activity yok. |
| 7 | Revizyon, geri çekme, eşzamanlı komut, eskimiş sürüm, replay | PASS | Kanıt: run-b `S7` a–e. RECORD ile START yarışında tek kazanan var. MEETING_HELD sonucu tutarlı. Erteleme yarışında tek kazanan var. Eskimiş sürüm 409 `VERSION_CONFLICT` döndü. Replay 200 ve tek activity verdi; uyuşmazlık 409 döndü. |
| 7f | Rollback | NOT RUN (tarayıcı/API) | Gerçek Fastify'da transaction ortasında hata enjeksiyonu kancası yok. Atomiklik yalnız PG paketleriyle kanıtlı: 049 `runLifecycle` commit/rollback hata enjeksiyonu `job-card-lifecycle-intent-proofs-postgres`, `pm-migration-082` prior-definition guard rollback, `overdue-incidents` D2-2. `run-b/results.json` S7f satırındaki PM dosya atfı eksik; doğru kanıt bu listedir. Bütünleşik ortamda koşulmadı. |
| 8 | Normal görüşme ve raporlar değişmedi | PASS | Kanıt: run-b `S8`. Normal SALES_MEETING şu akışı izledi: START → sonuç → gönderim → onay. PM düğmesi 0. `/reports`, `/reports/staff` ve `/staff/:id/reports` sayfalarında 0 sayfa hatası ve 0 konsol hatası. `run-b` içindeki `/staff` görüntüsü yükleme durumunda alınmıştı. Ek denetim (`run-b-followup` `S8_STAFF_*`) sayfa tam yüklendikten sonra personel ve yönetici için yeniden aldı: 0 hata. PG kanıtı: `pm-old-web-compat`, `job-card-routes`. |
| 9 | Legacy ve split-role PG17 temiz kurulum, 081→082 upgrade, BR7 exact restore | PASS (otomatik PG) · NOT RUN (kurulu release) | Kanıt: `pm-migration-082-postgres` (081→082, CHECK değişmezleri, guard) ve `platform-suite.log` 19/19 (SCRAM, legacy 078 devri, 081 split-role, gerçek V5/082 BR7 restore seal, 078–081 exact restore). Main CI platform-postgres-acceptance da yeşil. Kurulu release artefaktıyla gerçek host BR7 provası koşulmadı; production HOLD'a bağlı ayrı kapıdır. |
| 10 | Tarayıcı ve kayıt tek LATE_START'ta birleşir | PASS (PG) | Bütünleşik ortamda zamanlanmış tarayıcı ile yarış kurulmadı. Kanıt: `pm-record-past-meeting-postgres` tarayıcı/komut yarışı ve `overdue-breach-scanner` paketi. |
| 11 | Gerçekleşme zamanı kuralı tüm yazma ve gönderim yollarında | PASS | Kanıt: run-b `S11`. UI min/max değerleri 1440 ve 390'da doğrulandı. POST ve PATCH, `acceptedAt` öncesi, gelecek ve null için 400 döndü. Kalıcı aralık dışı değer HTTP ile üretilemediği için gönderim-hazırlık reddi PG testinde: `pm-record-past-meeting-postgres` §6 PATCH/submit. |
| 12 | Bekleyen rozeti detay, liste, pano ve takip görünümlerinde | PASS | Kanıt: run-a `S12`. Rozet detay, liste, pano, takip ve FollowUpChildrenPanel'de görünüyor; gönderimden sonra kalkıyor. PG kanıtı: `pm-projection-postgres`. |
| — | Bayrak kapalı/açık (gerçek backend) | PASS | Kanıt: run-a `FLAG`. Kapalıyken DTO false, POST 409 `PAST_MEETING_RECOVERY_DISABLED` ve START görünür. Açık hal geri yüklendi. |
| — | Doğrudan POST reddi ve kanonik erişim kaybı | PASS (sunucu ve UI yolu) · NOT RUN (tarayıcıda doğrudan 403 dalı) | **Sunucu:** `run-b-followup` `ACCESS_403`. Sürümü eşleşen POST hem eski atanandan (STAFF) hem yöneticiden 403 `FORBIDDEN` aldı (PM sözleşmesi kural 3 notu). Kayıt yazılmadı, activity yok, sürüm değişmedi. Org2 POST 404. **UI:** run-b `ACCESS`. Yeniden atama sürümü artırdığı için tarayıcıdaki tıklama 409 `VERSION_CONFLICT` aldı. UI POST'u yeniden göndermedi, kanonik GET yaptı (404) ve terminal "İş yüklenemedi" ekranını gösterdi. Tarayıcıda doğrudan 403/404 alan `JobDetail` dalına gerçek ortamda ulaşılamadı: canlı güncelleme veya eskimiş sürüm önce devreye giriyor. Bu dal yalnız `web/tests/pm-staff-record.test.tsx` 1–6 birim testleriyle kanıtlı. |
| — | SUBMIT konum yeteneği (ayrı profil) | PASS | Kanıt: run-b `LOCATION`. İkinci Fastify (3001, geolocation açık) kayıt ve detayda `submitLocationCaptureEnabled=true` döndürdü. Hiç `job_action_locations` satırı yazılmadı; geçmiş görüşme için konum üretilmedi. 3001 durduruldu. |
| — | P-14 yaşam döngüsü göstergesi ve UI-010 | PASS | Kanıt: run-b `P14_UI010`. Ertelenen canlı güncelleme notu, yazılan saati korudu ve kapanınca yenilendi. P-14 göstergesi personel ve yönetici için 1440 ve 390'da yakalandı. |

## Açık bulgular

- **P1 / P2 ürün bulgusu:** yok.
- **P3 — yeniden açılışta tek karelik eski değer.**
  - `PastMeetingRecordDrawer` yeniden açıldığında yerel tarih alanı ilk boyamada
    önceki taslağı yaklaşık 50 ms gösteriyor, sonra açılış etkisi alanı temizliyor.
  - İnsan bunu fark etmez. Form durumu tutarlı: boş gönderim "zorunludur" uyarısı veriyor.
  - Olası düzeltme: sıfırlamayı kapanışta veya layout etkisinde yapmak. Ayrı onaya bağlı.
- **Kanıt düzeltmesi (bağımsız inceleme):** İlk raporda ACCESS'teki 409 yanlışlıkla `PAST_MEETING_RECORD_NOT_ELIGIBLE` olarak açıklanmıştı. Gerçek kod `VERSION_CONFLICT`. Sözleşmeye göre atanmamış personel 403 alır. Bu, ek denetimle doğrulandı ve koşucu açıklaması düzeltildi.
- **Kapsam dışı / NOT RUN:**
  - Haftalık raporun tarayıcıda değişmezliği (PG `pm-old-web-compat` kapsamında).
  - `PATCH /api/job-cards/:id` ile `meetingAt` gönderimi: alan `PATCH_FIELDS` içinde yok; kodla doğrulandı.
  - PR-2'nin 7 modlu UI-003 matrisi (320 px, %200 metin, %400 yeniden akış, azaltılmış hareket). Bu matris #662 kanıtında koşuldu; bu kabulde tekrar edilmedi.
- **Geliştirme notu:** `server/scripts/test-db.ts provision` runner URL'sini
  sabit 5432 portuyla kuruyor ve yönetici URL'sinin portunu yok sayıyor.
  Kabul test DB'si 55452'de elle oluşturulup migrate edildi.

## Dosyalar

- `run-a/`, `run-b/`: `results.json` (beklenen, gerçekleşen, DB denetimleri),
  `fixtures.json` ve PNG ekran görüntüleri.
- `run-b-attempt1..3/`: başarısız denemelerin `results.json`, `run-meta.json` ve README'leri. Ekran görüntüleri repoya alınmadı; kabul makinesinde tutuluyor.
- `run-b-followup/`: bağımsız incelemeden sonraki ek denetimin sonuçları ve `/staff` görüntüleri.
- `pm-pg-suite.log`, `platform-suite.log`: otomatik PostgreSQL paketleri.
- Koşucular: `web/scripts/pm-integrated-acceptance/`.

Yerel mutlak yollar maskelendi: `<repo>`, `<acceptance-home>` ve `<tmp>`.
Kanıtta parola veya bağlantı bilgisi yok. Koşucular, kabul ortamının
`server.env` ve `accounts.env` dosyalarını bekler; bu dosyalar repo dışında
tutulur.
