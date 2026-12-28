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
| 7f | Rollback | PASS (PG17, [#666](https://github.com/emrahozcelik/servora-med/pull/666)) · NOT RUN (tarayıcı/API) | Gerçek Fastify'da transaction ortasında hata enjeksiyonu kancası yok ve eklenmedi. PM'ye özel kanıt `server/tests/pm-record-past-meeting-rollback-postgres.test.ts` (#666). Mevcut 049 sabotaj yardımcısıyla `RECORD_PAST_MEETING` finalize transaction'ının ortasında (activity yazımı) ve son komutunda (receipt tamamlama) hata oluşturuluyor. İki durumda da iş durumu, sürüm, görüşme zamanı, `retrospective_recorded_at`, LATE_START kaydı, activity, receipt ve açık talep değişmiyor. Intent PENDING kalıyor; birebir tekrar 409 `ACTION_IN_PROGRESS` alıyor. ROLLBACK yerine COMMIT yapan yerel mutasyon iki testi de kırdı. `run-b/results.json` S7f satırı koşu anındaki NOT_RUN kaydıdır. |
| 8 | Normal görüşme ve raporlar değişmedi | PASS | Kanıt: run-b `S8`. Normal SALES_MEETING şu akışı izledi: START → sonuç → gönderim → onay. PM düğmesi 0. `/reports`, `/reports/staff` ve `/staff/:id/reports` sayfalarında 0 sayfa hatası ve 0 konsol hatası. `run-b` içindeki `/staff` görüntüsü yükleme durumunda alınmıştı. Ek denetim (`run-b-followup` `S8_STAFF_*`) sayfa tam yüklendikten sonra personel ve yönetici için yeniden aldı: 0 hata. PG kanıtı: `pm-old-web-compat`, `job-card-routes`. |
| 9 | Legacy ve split-role PG17 temiz kurulum, 081→082 upgrade, BR7 exact restore | PASS (otomatik PG) · kurulu release: yedek, 081→082, v5 PASS; BR7 FAIL (önceden var olan `.gitkeep` hatası) | Kanıt: `pm-migration-082-postgres` (081→082, CHECK değişmezleri, guard) ve `platform-suite.log` 19/19 (SCRAM, legacy 078 devri, 081 split-role, gerçek V5/082 BR7 restore seal, 078–081 exact restore). Main CI platform-postgres-acceptance da yeşil. İzole kurulu release provası için yukarıdaki "Yayın öncesi ek kabul" bölümüne bakın. |
| 10 | Tarayıcı ve kayıt tek LATE_START'ta birleşir | PASS (PG) | Bütünleşik ortamda zamanlanmış tarayıcı ile yarış kurulmadı. Kanıt: `pm-record-past-meeting-postgres` tarayıcı/komut yarışı ve `overdue-breach-scanner` paketi. |
| 11 | Gerçekleşme zamanı kuralı tüm yazma ve gönderim yollarında | PASS | Kanıt: run-b `S11`. UI min/max değerleri 1440 ve 390'da doğrulandı. POST ve PATCH, `acceptedAt` öncesi, gelecek ve null için 400 döndü. Kalıcı aralık dışı değer HTTP ile üretilemediği için gönderim-hazırlık reddi PG testinde: `pm-record-past-meeting-postgres` §6 PATCH/submit. |
| 12 | Bekleyen rozeti detay, liste, pano ve takip görünümlerinde | PASS | Kanıt: run-a `S12`. Rozet detay, liste, pano, takip ve FollowUpChildrenPanel'de görünüyor; gönderimden sonra kalkıyor. PG kanıtı: `pm-projection-postgres`. |
| — | Bayrak kapalı/açık (gerçek backend) | PASS | Kanıt: run-a `FLAG`. Kapalıyken DTO false, POST 409 `PAST_MEETING_RECOVERY_DISABLED` ve START görünür. Açık hal geri yüklendi. |
| — | Doğrudan POST reddi ve kanonik erişim kaybı | PASS (sunucu ve UI yolu) · NOT RUN (tarayıcıda doğrudan 403 dalı) | **Sunucu:** `run-b-followup` `ACCESS_403`. Sürümü eşleşen POST hem eski atanandan (STAFF) hem yöneticiden 403 `FORBIDDEN` aldı (PM sözleşmesi kural 3 notu). Kayıt yazılmadı, activity yok, sürüm değişmedi. Org2 POST 404. **UI:** run-b `ACCESS`. Yeniden atama sürümü artırdığı için tarayıcıdaki tıklama 409 `VERSION_CONFLICT` aldı. UI POST'u yeniden göndermedi, kanonik GET yaptı (404) ve terminal "İş yüklenemedi" ekranını gösterdi. Tarayıcıda doğrudan 403/404 alan `JobDetail` dalına gerçek ortamda ulaşılamadı: canlı güncelleme veya eskimiş sürüm önce devreye giriyor. Bu dal yalnız `web/tests/pm-staff-record.test.tsx` 1–6 birim testleriyle kanıtlı. |
| — | SUBMIT konum yeteneği (ayrı profil) | PASS | Kanıt: run-b `LOCATION`. İkinci Fastify (3001, geolocation açık) kayıt ve detayda `submitLocationCaptureEnabled=true` döndürdü. Hiç `job_action_locations` satırı yazılmadı; geçmiş görüşme için konum üretilmedi. 3001 durduruldu. |
| — | P-14 yaşam döngüsü göstergesi ve UI-010 | PASS | Kanıt: run-b `P14_UI010`. Ertelenen canlı güncelleme notu, yazılan saati korudu ve kapanınca yenilendi. P-14 göstergesi personel ve yönetici için 1440 ve 390'da yakalandı. |

## Yayın öncesi ek kabul (11 Aralık 2026, PM erken yayın kararı)

### Tam production bayrak profili (web push dahil)

Production `WEB_PUSH_ENABLED=true` çalışıyor. İlk prodflags ve close-options
koşuları web push kapalıydı. Kabul ortamı bu yüzden web push açık olarak
yeniden başlatıldı:

- VAPID anahtar çifti yalnız bu kabul ortamı için üretildi ve repoya
  girmedi;
- sentetik veride push aboneliği yok.

Aynı iki koşu bu profille tekrarlandı:

- `prodflags-webpush/`: 6/6 PASS;
- `close-options-webpush/`: 9/9 PASS.

Önceki `prodflags/` ve `close-options/` dizinleri web push kapalı koşulardır.
Geçmiş kayıt olarak korunur.

### Yeniden doğrulama (env guard ile)

| Klasör | Sonuç |
| --- | --- |
| `run-b-recheck/` | Env guard ve düzeltilmiş ACCESS beklentisiyle 8 PASS, 1 NOT_RUN (S7f; PG kanıtı #666). |
| `run-b-followup-recheck/` | 3/3 PASS. |
| run-a recheck | **NOT RUN.** Koşu, Job A bitiş beklemesindeyken durduruldu. Yerini production profili koşusu aldı (aşağıda). S5 seçici düzeltmesi bu nedenle tarayıcıda yeniden koşulmadı. |

### Production bayrak profili

Production profili R1 post-deploy kaydından alındı (yalnız ad ve değer).
Kabul ortamının `server.env` dosyası bu profile getirildi.

- **Açık:** `ACTION_SCOPED_GEOLOCATION`, `CALENDAR`, `JOB_ASSIGNMENT_WINDOW`,
  `LATENESS_ALERTS`, `MESSAGING`, `OVERDUE_REMINDER`, `OVERDUE_SCANNER`,
  `OVERVIEW_DASHBOARD`.
- **Kapalı:** `BACKUP`, `BACKUP_WORKER`, `DEMO_DATA_CREATION`.
- `TRUSTED_PROXY=loopback`.
- Geocoder anahtarı kullanılmayan sahte bir değerdir.
- Fark: `NODE_ENV=development` kaldı, çünkü HTTP kabul ortamı. Önceki A/B
  koşuları atama penceresi ve tarayıcı kapalıyken yapılmıştı.

| Klasör | Sonuç |
| --- | --- |
| `prodflags/` | 6/6 PASS. Atama penceresi açıkken bitmiş penceresi olan görüşme oluşturulamaz (409 `ASSIGNMENT_WINDOW_TOO_SHORT`). Production'da PM'e uygun iş, zamanında kabul edilip penceresi geçen iştir; fikstür buna göre kuruldu. Akış: tarayıcı LATE_START açtı → personel kaydı → IN_PROGRESS (START yok) → gönderim → onay COMPLETED, talep SUPERSEDED; LATE_START kapandı. Ayrıca yönetici MEETING_HELD → talep kapandı, iş ACCEPTED kaldı → personel kaydı. |
| `prodflags-attempt1/` | 5/6. MEETING_HELD 400 `VALIDATION_ERROR`: koşucu kabul anından önce bir zaman gönderdi. Ürün kuralı doğru uyguladı (zaman kabul ile şimdi arasında olmalı). Koşucu düzeltildi. |
| `close-options/` | 9/9 PASS. Detay aşağıda. |

### Reddedilen ve süresi dolan işte yönetici kapatma seçenekleri

Gerçek backend'de, production profiliyle iki iş denendi: biri personelin
reddettiği (DECLINED), biri yanıt süresi dolan (EXPIRED, ~10 dk gerçek
bekleme) teklif.

- İkisinde de iş `NEW` durumunda; `allowedCommands` yalnız `CANCEL`.
- Tamamlama yolu yok: APPROVE 409 `INVALID_TRANSITION`, RECORD_PAST_MEETING
  409 `PAST_MEETING_RECORD_NOT_ELIGIBLE`. Sürüm değişmedi; PM ve MEETING_HELD
  sunulmuyor.
- Yönetici iptali gerekçeyle 200 döndü ve iş `CANCELLED` oldu.
- Kontrol işi: ACCEPTED bir işte değişiklik talebi `REJECTED` ile kapatıldı.
  İş ACCEPTED kaldı. Talep kapatma ne iptal ne tamamlama sayılır.
- Bu, Explore incelemesindeki sonuçla uyumludur. UI'da bu durumdaki yeniden
  teklif, devretme ve yeniden planlama seçenekleri ayrı uç noktalardır; bu
  koşuda yalnız kapatma ayrımı doğrulandı.

### İzole kurulu release provası

Klasör: `release-rehearsal/`. Betikler `scripts/` altında; sentetik veri;
production verisi, parolası veya bağlantısı yok.

#### Exact-release kabulü: `cc61f84`, Ubuntu x86_64 — 12/12 PASS

Klasör: `release-rehearsal/x86-exact-cc61f84/`.

- **Paketler:** main CI'ın ürettiği değiştirilmemiş paketler.
  - R1 `a273411` (run 48401842492).
  - Aday `cc61f84` (run 48817497369), SHA-256 `0ff2f7e0…97f6`.
  - Pakette 82 kanonik SQL migration var, `.gitkeep` yok; envanter kaynakla
    eşit.
- **Ortam:** QEMU x86_64 Colima VM'inde Ubuntu 24.04.5 konteyneri, Node
  v22.23.5 (production ile aynı; resmi SHASUMS ile doğrulandı), PostgreSQL
  17.12.
- **Env:** production bayrak profili, web push dahil. VAPID çifti konteynerde
  üretildi ve kaydedilmedi.
- **Çıkış:** 0.

| Kapı | Sonuç |
| --- | --- |
| `PKG_CHECKSUM` | PASS |
| `PG_CLUSTER`, `R1_BASELINE` | PASS |
| `BACKUP_PREDEPLOY` | PASS |
| `MIGRATION_081_082` | PASS |
| `PLATFORM_V5_LEGACY` | PASS |
| `PM_FLAG_OFF`, `PM_FLAG_ON_RECORD` | PASS |
| `BACKUP_POSTDEPLOY` | PASS |
| `BR7_EXACT_082`: aday paketi + 082 yedeği | PASS, `READY_FOR_CUTOVER` |
| `BR7_EXACT_081`: R1'in değiştirilmemiş paketi + 081 yedeği | PASS, `READY_FOR_CUTOVER` |
| `BR7_081_ON_CANDIDATE_REJECTED` | PASS, doğru nedenle reddedildi |

**Neyin kanıtı olduğu.** BR7 aracını kurulu aday (`cc61f84`) çalıştırır.
`BR7_EXACT_081`'de R1 kurulumu değiştirilmemiştir ve `.gitkeep` taşır. Aday
katalog bu dosyayı hash ve manifest bağıyla kabul eder.

R1'in kendi CLI'sı bu düzeltmeyi içermez. Deploy'dan önce production'da BR7 DR
restore kapalı-hata ile durur; deploy bunu onarır.

Legacy ve işaretli platform restore regresyonları `cc61f84` main CI'ının
`platform-postgres-acceptance` işinde (ubuntu x86_64) geçti.

**Harness doğrulaması (kabul değildir).**
`release-rehearsal/x86-harness-777147c/` (yalnız `results.jsonl`) eski
`777147c` paketiyle x86_64'te koşuldu:

- 9/12 PASS;
- 3 BR7 FAIL, `.gitkeep` kusuru nedeniyle;
- çıkış 1.

Bu koşu Node'un x86_64'te çalıştığını ve betiğin kusuru yakaladığını gösterir.

#### Önceki koşular (`777147c`, arm64)

Betik notları:

- `scripts/rehearsal.sh` artık herhangi bir zorunlu kapı FAIL olduğunda,
  temizliği yaptıktan sonra sıfırdan farklı kodla çıkar.
- Tanılama anahtarlarını reddeder (çıkış 2).
- `logs/` bu düzeltmeden önceki revizyonla üretildi.
- `scripts/br7-diag.sh` ve `diagnostic/` yalnız tanılamadır, kabul kanıtı
  değildir.

Önceki koşu bilgileri:

- **Ortam:** Debian bookworm konteyneri, Node 22.24.0, PostgreSQL 17.12,
  linux/arm64.
- **Neden arm64:** amd64 emülasyonunda Node migration sırasında segfault verdi.
  Paketlerde native modül yok (0), production ise x86_64'tür. Mimari farkı
  kanıt sınırıdır.

| Kapı | Sonuç |
| --- | --- |
| CI paketleri | R1 `a273411` ve aday `777147c` sidecar'ları `sha256sum -c` ile doğrulandı: PASS. |
| R1 kurulumu | Production `stage_release` düzeninde (root sahipli işaretler, içerik manifesti) R1 kuruldu. 081 migrate ve schema-check geçti; sentetik veri API ile girildi: PASS. |
| Deploy öncesi yedek | `backup-postgres.sh --trigger=predeploy`, sidecar, `restore-rehearsal.sh` ile tek kullanımlık DB; sayımlar eşit: PASS. |
| 081→082 | Aday release yalnız 082'yi uyguladı; schema-check geçti: PASS. |
| Platform v5 legacy | `platform-access-cli verify-legacy-rollback` → `LEGACY_ROLLBACK_PASS`: PASS. |
| Bayrak kapalı/açık | Kapalıyken DTO false ve 409 `PAST_MEETING_RECOVERY_DISABLED`. Açıkken pencere geçtikten sonra kayıt IN_PROGRESS, START yok, LATE_START kapandı: PASS. |
| Deploy sonrası yedek | 082 yedeği geri yüklendi; sayımlar eşit; schema-check geçti: PASS. |
| BR7 exact restore | **FAIL (önceden var olan hata).** Ayrıntı aşağıda. |

**BR7 bulgusu.** Release paketleri `server/dist/db/migrations/.gitkeep`
dosyasını taşıyor. Bu R1 için de, aday için de geçerli; kaynak
`server/src/db/migrations/.gitkeep`. `loadInstalledRecoveryCatalog` bu dizinde
yalnız `.sql` dosyası kabul ettiği için gerçek kurulu bir release'i
`RECOVERY_CATALOG_BINDING_INVALID` ile reddediyor. CLI bunu genel
`restore operation failed` mesajına çeviriyor.

- Kurulu release kataloğuyla yapılan BR7 DR restore'u bugün production'da da
  kapalı-hata ile durur.
- PM bu hatayı ne getiriyor ne de değiştiriyor.
- Testler `.gitkeep` içermeyen fikstür kullandığı için hata görünmedi.
- Deploy zincirinin yedek ve geri yükleme yolu (`pg_dump` / `pg_restore`)
  etkilenmiyor ve yukarıda geçti.
- Düzeltme #667 ile merge edildi (`cc61f84`); exact kabul yukarıda.
- **Tanılama (exact-paket kabulü değildir):**
  - Kurulumda yalnız `.gitkeep` kaldırıldı ve hata eşleyicisi nedeni yazacak
    şekilde yamalandı. Katalog yalnız migration SQL hash'lerini bağlar.
  - `diagnostic/` koşusunda üç adım geçti:
    - 082 paketi, aday release ile `READY_FOR_CUTOVER`;
    - R1 motorunun 081 paketi, R1 release ile `READY_FOR_CUTOVER`;
    - 081 paketi aday release ile reddedildi ("backup does not match the
      verified recovery release").
  - Aynı anda iki prova koşulduğunda bir tanılama koşusu nedeni
    yakalanmadan genel hata verdi. Seri tekrarlar (`results-diag2.jsonl`, `results-diag3.jsonl`) 12/12 geçti; paralel çalışma kaynaklı olduğu düşünülüyor, kanıtlanmadı.
- Ayrıca kurulu pakette runbook'un gösterdiği `server/bin/servora-backup.js`
  yok. CLI `server/dist/cli/servora-backup.js` olarak var ve prova bu yolu
  kullandı.
- BR7 release'in `server` dizininden çağrılmalıdır: restore çalışma alanı
  geçerli dizinin altında olamaz.

## Ortam güvenliği (fail-closed)

Koşucular yalnız açıkça tanımlanmış kabul ortamına bağlanır. Denetim
`env-guard.mjs` içindedir; negatif testleri `env-guard.test.mjs` dosyasındadır
(`node --test`, 8/8).

- **Kimlik:** kabul evinde `acceptance-identity.json` dosyası bulunur (mod
  0600). İçinde tür, UUID belirteci, API adresi ve portu, DB host/port/ad/rol
  ve sunucu kökü yazar. Aynı belirteç veritabanı yorumunda
  (`servora-pm-acceptance:<token>`) ve `server.env` içinde de bulunur.
- **Hedef denetimi:**
  - API ve DB adresi loopback olmalı; port 5432 olmamalı.
  - DB adı `servora_med_pm_acceptance` önekini taşımalı.
  - `current_database`, `current_user`, `inet_server_port` ve DB yorumu
    kimlikle eşleşmeli.
  - Health `releaseSha` kaynak SHA ile eşleşmeli.
  - Uymazsa koşu bağlanmadan durur.
- **Mutasyondan önce zorunlu:** Hesap ve parola değişimi, Org2'nin doğrudan
  kurulumu, DB doğrulayıcı ve Fastify yeniden başlatma bu denetimi geçmeden
  çalışmaz. `create-second-org.ts` aynı DB kimliğini transaction içinde
  yeniden doğrular.
- **Süreç sahipliği:** PID dosyasına güvenilmez. Durdurulacak süreç dinlenen
  porttan bulunur. Süreç canlı olmalı, komut satırı kabul `server.env`'ini ve
  `dist/index.js`'i taşımalı, çalışma dizini kabul sunucu kökü olmalı.
  Bu koşullar sağlanmazsa öldürülmez. Bayat PID ve yabancı süreç negatif
  testlerle doğrulandı.
- **SHA:** kaynak SHA çözülemezse koşu durur; sabit bir SHA'ya geri düşmez.

## Açık bulgular

- **P1 / P2 ürün bulgusu:** yok.
- **P3 kayıtları:** [PM açık P3 backlog'u](../../backlog/2026-12-11-pm-p3-backlog.md).
  Bu kabulün yeni P3'ü PM-P3-6: çekmece yeniden açılınca tek karelik eski değer.
  Yeni UI düzeltme turu açılmadı.
- **Kanıt düzeltmesi (bağımsız inceleme):** İlk raporda ACCESS'teki 409 yanlışlıkla `PAST_MEETING_RECORD_NOT_ELIGIBLE` olarak açıklanmıştı. Gerçek kod `VERSION_CONFLICT`. Sözleşmeye göre atanmamış personel 403 alır; bu ek denetimle doğrulandı.
  - Güncel kayıtlar düzeltildi: `run-b/results.json` ve `run-b/run-meta.json` içindeki ACCESS satırında `expected` alanı yenilendi. Koşu anındaki metin `expectedAsRun` alanında, açıklama `correction` alanında.
  - Koşucu artık yalnız sözleşmedeki retleri kabul ediyor: `409/VERSION_CONFLICT`, `403/FORBIDDEN`, `404/NOT_FOUND`.
  - Tarihsel denemeler (`run-b-attempt1..3`) koşu anındaki eski metni değiştirilmeden taşır; bu not onların düzeltmesidir.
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
- `run-b-recheck/`, `run-b-followup-recheck/`, `prodflags/`, `prodflags-attempt1/`, `close-options/`: 11 Aralık yayın öncesi ek kabul sonuçları. Ekran görüntüleri kabul makinesinde.
- `release-rehearsal/`: izole kurulu release provası; `results.jsonl`, loglar ve betikler.
- Koşucular: `web/scripts/pm-integrated-acceptance/`.

Yerel mutlak yollar maskelendi: `<repo>`, `<acceptance-home>` ve `<tmp>`.
Kanıtta parola veya bağlantı bilgisi yok. Koşucular, kabul ortamının
`server.env` ve `accounts.env` dosyalarını bekler; bu dosyalar repo dışında
tutulur.
