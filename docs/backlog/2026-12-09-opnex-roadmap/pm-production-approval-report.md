# PM production yayını — son onay raporu

**Tarih:** 11 Aralık 2026 · **Durum:** onay bekliyor; production HOLD.

Bu rapor `cc61f84` adayı için yeniden üretildi. `777147c` artık aday değildir:
o paket BR7 exact restore'u bozan `.gitkeep` kusurunu taşıyordu. Bu belge
production işlemi yetkilendirmez. Deploy ve bayrak aktivasyonu ürün sahibinin
iki ayrı onayını ister.

**Karar bağlamı.** Ürün sahibi PM'in ENG-A2.1 kodlamasından önce yayınlanmasına
karar verdi (11 Aralık 2026; [ENG-A2.1 rev.4.6 §1.2](../2026-12-01-flow-001a-eng-a/ENG-A2.1-fiziksel-sema-ve-restore.md#12-rev46--pm-sonrası-numara-sözleşme-ve-yayın-sırası-11-aralık-2026)).
PM kapsamı genişletilmedi.

## 1. Aday release

| Alan | Değer |
| --- | --- |
| Aday SHA (main) | `cc61f84b7af9950e34e4ce2e5af135055d64164d` (#667 merge) |
| Exact-main CI | push run 48817497369: success. Tüm işler başarılı: server, 4 server-shard, server-checks, web, platform-postgres-acceptance, Auth KDF smoke, release-package. |
| Release paketi | `servora-med-cc61f84….tar.gz`, SHA-256 `0ff2f7e0a95ec0d8114b1ace0d4326355f17b77e9a213ce5d5fd4e4f86b797f6`. Sidecar `shasum -a 256 -c` ile doğrulandı; indirilen paketle bayt bayt aynı. Native modül 0. |
| Paket migration envanteri | `server/dist/db/migrations/` içinde 82 kanonik SQL; `.gitkeep` yok; `cc61f84` kaynak ağacıyla ad ad eşit. |
| Production'daki release | R1 `a273411`, head 081. R1 paketi SHA-256 `9bc24ce9…2a83` indirilen paketten yeniden doğrulandı. |
| Bekleyen migration | Yalnız `082_past_meeting_recovery` (081 → 082). Deploy'da `allow_migrations` işaretlenmelidir. |
| Platform sözleşmesi | `servora-platform-db-access-v5` ↔ 082. CI paketi işaretsizdir; production legacy tek rol yolunu kullanır. |

Ara merge `494fa3d` (#666) için main CI'ın `release-package` işi
`REMOTE_MAIN_MISMATCH` ile durdu: paketleme başladığında main zaten
`cc61f84`'e geçmişti. Bu, exact-main kapısının beklenen davranışıdır; diğer
işler başarılıdır.

## 2. Paketteki main değişiklikleri (R1 → aday)

| PR | Alan | Yayına uygunluk |
| --- | --- | --- |
| #655, #658, #659, #650, #652 | Yalnız docs | Davranış etkisi yok. |
| #657 | Faz 1.4 salt okunur baseline SQL (docs/operations) ve PG17 testi | Uygulama kodu değişmedi. SQL'i production'da çalıştırmak ayrı onaydır. |
| #660 | UI-010 F40: temiz iş detayının otomatik yenilenmesi, taslağın korunması (web) | Merge CI'ı başarılı. Server değişikliği yok. |
| #661 | PM server, migration 082, platform v5, `PAST_MEETING_RECOVERY_ENABLED` | Bu raporun konusu. Bayrak varsayılanı kapalı. |
| #653, #663, #664 | UI-009 mobil kabuk, kompakt düğme, haftalık editör sabit başlığı (web/CSS) | Merge CI'ları başarılı. Görsel ve odak davranışı. |
| #662 | PM web | Bayrak kapalıyken PM yüzeyleri görünmez. |
| #666 | PM kayıt rollback PG17 testi | Yalnız test. |
| #667 | BR7 paket düzeltmesi: yalnız kanonik SQL migration paketlenir; katalog eski paketlerin `.gitkeep`'ini dar ve hash bağlı kabul eder; runbook CLI yolu | Kurtarma yolunu düzeltir. Migration 082 ve platform v5 değişmedi. |

PM kabul ortamı `2589403` kaynağından çalışır. `2589403` ile aday arasındaki
tek `server/src` farkı #667'nin katalog düzeltmesi ve `.gitkeep` silmesidir;
PM davranışı değişmedi.

## 3. Kabul kanıtı

Ayrıntı: [PM kabul kanıtı](../../evidence/pm-integrated-acceptance/README.md),
"Yayın öncesi ek kabul" bölümü.

**Exact-release kabulü (değiştirilmemiş paketler, izole Ubuntu 24.04.5
x86_64, Node v22.23.5, PostgreSQL 17.12): 12/12 PASS, exit 0.**
Kanıt: `release-rehearsal/x86-exact-cc61f84/`.

| Kapı | Sonuç |
| --- | --- |
| Paket checksum ve kaynak SHA (`PKG_CHECKSUM`) | PASS. İki paket sidecar ile doğrulandı; paket adları ve kurulu `web/dist` tam kaynak SHA'sını taşıyor. |
| R1 kurulum ve 081 tabanı (`R1_BASELINE`) | PASS |
| Deploy öncesi yedek ve geri yükleme (`BACKUP_PREDEPLOY`) | PASS, sayılar eşit |
| 081→082 upgrade (`MIGRATION_081_082`) | PASS; yalnız 082 uygulandı, schema-check OK |
| Platform v5 legacy geri dönüş (`PLATFORM_V5_LEGACY`) | PASS (`LEGACY_ROLLBACK_PASS`) |
| PM bayrak kapalı / açık (`PM_FLAG_OFF`, `PM_FLAG_ON_RECORD`) | PASS. Env, production bayrak profiliyle yazıldı (web push dahil). |
| Deploy sonrası yedek ve geri yükleme (`BACKUP_POSTDEPLOY`) | PASS, sayılar eşit, restore edilen DB'de schema-check OK |
| R1 exact paketi + 081 yedeği → R1 exact restore (`BR7_EXACT_081`) | PASS, `READY_FOR_CUTOVER` |
| Aday paketi + 082 yedeği → aday exact restore (`BR7_EXACT_082`) | PASS, `READY_FOR_CUTOVER` |
| 081 yedeği → 082 exact restore reddi (`BR7_081_ON_CANDIDATE_REJECTED`) | PASS; doğru nedenle: "backup does not match the verified recovery release" |
| Legacy ve işaretli platform restore regresyonları | PASS: `cc61f84` main CI `platform-postgres-acceptance` (ubuntu x86_64). Provada ayrıca legacy v5 geri dönüşü. |

**Diğer kabul kanıtı**

| Kapı | Sonuç |
| --- | --- |
| PM bütünleşik kabul (A/B, `2589403`) | PASS; S7f tarayıcıda NOT RUN, PG'de PASS. |
| Rollback kanıtı | #666 merge edildi; PG17 ara ve son adım arızasında atomik geri alma. |
| Env guard ve negatif testler | 8/8. Run B yeniden doğrulaması PASS (S7f NOT RUN). Ek denetim 3/3. |
| Production bayrak profili (web push dahil) | 6/6 PASS (`prodflags-webpush/`). |
| Reddedilen/süresi dolan işte yönetici kapatma (web push dahil) | 9/9 PASS (`close-options-webpush/`). |

**Tanılama koşuları kabul sayılmaz.** `777147c` ile arm64 tanılama koşuları
(`.gitkeep` çıkarılmış kurulum) ve x86_64 harness doğrulaması
(`777147c`, 9/12, BR7 kusuru) yalnız teşhis ve araç doğrulaması içindir.

**BR7 yolunun bugünkü durumu.**

- R1'in kendi CLI'sı kendi kurulu kataloğunu `.gitkeep` yüzünden reddeder;
  production'da BR7 DR restore bugün kapalı-hata ile durur. Bu, PM'den önce de
  vardı.
- Aday deploy edildiğinde kurulu araç `cc61f84` olur. Bu araç hem yeni paketi
  hem R1'in değiştirilmemiş paketini doğru doğrular (yukarıdaki iki
  `READY_FOR_CUTOVER`). Yani deploy BR7 yolunu onarır.
- Eski paketlere ve kurulu manifestlere dokunulmadı.

**Kanıt sınırları.**

- Prova QEMU x86_64 VM'deki Ubuntu konteynerinde koşuldu; production host'u,
  systemd, deploy controller ve gerçek R2 kullanılmadı.
- PM bütünleşik kabul ortamı `NODE_ENV=development` ile HTTP üzerinde çalışır;
  prova `NODE_ENV=production` kullanır.
- Prova kurulu release düzenini ve ops betiklerini (yedek, restore-rehearsal,
  platform CLI, BR7 CLI) gerçek paketten çalıştırır; deploy controller'ın
  tamamını çalıştırmaz.

## 4. Production deploy planı (onay 1)

1. **Deploy edilecek SHA.** Workflow `main` head'ini paketler. Kabul edilen
   paket `cc61f84`'tür. Main sonradan yalnız docs içeren `[skip ci]`
   merge'lerle ilerledi (#637 `df9d07d`; #665'in merge'ü de ilerletecek).
   Bu SHA'lar için CI ve paket yoktur.
   - Deploy'dan önce son main head'inde `CI` workflow'u elle (`workflow_dispatch`)
     çalıştırılır ve tüm işler (release-package dahil) başarılı olmalıdır.
   - `cc61f84` ile o head arasında `server/`, `web/`, `ops/` ve migration farkı
     olmadığı doğrulanır.
   - Yeni paket değiştirilmeden aynı x86_64 exact-release provasından
     (12/12) yeniden geçirilir. Paket baytları SHA'ya bağlı olduğu için
     `cc61f84` kanıtı yeni pakete devredilmez.
   - Yalnız bunlar PASS ise deploy onayı istenir.
   Ürün sahibinin deploy onayı ayrıdır.
2. Actions → Production Deploy → `main` üzerinde çalıştır. `allow_migrations`
   işaretli olmalıdır; bekleyen tek migration 082'dir. Environment onayı ürün
   sahibindedir.
3. Mevcut OPS-DEPLOY-002 zinciri değişmeden uygulanır: exact-release CI,
   paket checksum'ı, deploy öncesi yedek, katalog önek karşılaştırması
   (`PREFIX_WITH_PENDING` → yalnız 082), migration, health, browser smoke,
   deploy sonrası yedek.
4. Deploy sonrası `PAST_MEETING_RECOVERY_ENABLED` **kapalı** kalır.
   Kullanıcıya görünen PM yüzeyi yoktur. UI-010/UI-009 değişiklikleri devreye
   girer.
5. **BR7 hazırlığı:** deploy sonrası kurulu araç `cc61f84` olur ve BR7 exact
   restore kataloğu yeniden çalışır hale gelir (§3). İsteğe bağlı salt okunur
   kontrol ayrı onaydır.
6. **Geri dönüş:** migration uygulandıktan sonra otomatik uygulama veya veritabanı
   geri dönüşü yoktur (production-deployment §Migration, rollback, and backup).
   082 eklemeli bir migration'dır: iki nullable sütun ekler ve CHECK
   genişletmeleri yapar. Uygulama sorunu çıkarsa birinci adım bayrağı kapalı
   tutmaktır. Daha ileri geri dönüş ayrı bir olay kararıdır.

## 5. PM bayrak aktivasyonu (onay 2) — tek kontrollü bakım planı

**Durum: aktivasyon için gereken mühürleme aracı yok; plan bu araca bağlı.**

Bayrak satırı env dosyasını değiştirir. Bu, deneme bağlı R4 kurtarma ve
forward-host yollarının doğruladığı taban hash'ini (`envBaselineSha256`)
değiştirir:

- denetleyen kod: `deployment-controller.mjs` `alignAttemptEnvironment` /
  `verifyHostProfile` ve `forward-host.mjs`;
- hash yalnız `HEALTH_SCHEMA_VERSION` ve `SERVORA_RELEASE_SHA` satırlarını
  dışarıda bırakır;
- bayrak eklenince bu yollar `RECOVERY_ENV_BASELINE_MISMATCH` /
  `FORWARD_HOST_ENV_DRIFT` ile durur;
- normal OPS-DEPLOY-002 deploy yolu bu kontrolü yapmaz.

Mevcut `ops/recovery-tools/profile-reseal` bunu çözemez:

- env tabanının eski profille **aynı** olmasını şart koşar
  (`PROFILE_RESEAL_ENV_MISMATCH`);
- tek seferlik bir geçmiş kayda (6ce4cff0) bağlıdır.

Repoda `envBaselineSha256` değerini değiştiren başka bir yazıcı yok. R4'ü
çalışamaz bırakmadan aktivasyon için önce dar bir araç gerekir.

**Önerilen araç** (ayrı ops PR, normal CI; root kurulumu ayrı onay):

- Yalnız `envBaselineSha256` alanını değiştirir.
- Eski profil SHA-256'sını ve aday SHA-256'sını tam değer olarak karşılaştırır
  (compare-and-swap).
- Env farkının yalnız onaylı tek anahtar satırı
  (`PAST_MEETING_RECOVERY_ENABLED=true`) olduğunu doğrular.
- host.lock ve bekleyen-deneme kapılarını korur.
- `--dry-run` ve `--apply` ayrı onaylıdır.
- Geri alma yönünü de destekler: satır kalkınca eski tabana döner.

**Bakım planı** (araç kabul edildikten sonra; her adım tek pencerede):

1. Ön koşullar:
   - deploy ve deploy sonrası yedek PASS;
   - host.lock serbest, bekleyen R4 denemesi yok;
   - mevcut profil hash'i ve env taban hash'i kaydedilir.
2. Env dosyasının bayt bayt yedeği ve profilin yedeği alınır.
3. Tek satır `PAST_MEETING_RECOVERY_ENABLED=true` eklenir ve tam bir kez
   geçtiği doğrulanır; sahiplik ve mod korunur, dosya atomik taşınır.
   Yedekle diff alınır.
4. Mühürleme aracı `--dry-run` çalışır. Aday profil hash'i ve yalnız
   `envBaselineSha256` değişikliği gözden geçirilir.
5. Ayrı onayla `--apply` çalışır. Ardından şunlar doğrulanır:
   - yeni profil hash'i;
   - 9 sözleşme değeri değişmemiş;
   - env, makine ve DB kimliği.
6. Servis bir kez yeniden başlatılır. Süreç ortamında anahtar ve public
   health 200 doğrulanır.
7. R4 hazırlık kontrolü (salt okunur): profil ve env tabanı eşleşir.
8. Aktivasyon anı B1 kaydına ayrı satır olarak yazılır.

**Geri alma** (aynı pencerede tanımlı):

- satır kaldırılır ve env yedekle bayt bayt karşılaştırılır;
- araç ters yönde `--dry-run` ve ayrı onaylı `--apply` ile çalışır (ya da
  saklanan profil yedeğine CAS ile dönülür);
- servis bir kez yeniden başlatılır;
- profil ve env tabanının eşleştiği yeniden doğrulanır;
- kaydedilmiş PM verisi kalır; bayrak kapalıyken PM eylemleri görünmez.

## 6. B1 kaydı

- B1 penceresi (11–24 Aralık) yayını bloklamaz (yol haritası README, B1 2026-12-10 revizyonu).
- Deploy anı ve PM aktivasyon anı özel B1 kaydına **iki ayrı satır** olarak
  yazılır. Her satırda UTC zamanı, kaynak SHA, tam bayrak seti ve beklenen
  etki bulunur.
- PM, ölçülen bir davranışı doğrudan değiştirir. Geçmiş görüşme kaydı, kabul
  edilmiş ama başlatılmamış işleri START olmadan IN_PROGRESS'e taşır ve
  LATE_START olayını kapatır. Bu yüzden ölçümler aktivasyon anından önce ve
  sonra ayrı kohortlarda hesaplanır; karıştırılmaz.
- Ayrı ürün sahibi değerlendirmesi gerekir (B1 kuralı).
- Production ölçüm sorgusu ayrı onaydır; bu rapor onu istemez.

## 7. HOLD

PM dışındaki production aktivasyonları, ENG-A2.1 kodlaması, V5b aktivasyonu,
production ölçüm sorguları ve kabul kaynaklarının silinmesi ayrı onaya kadar
HOLD'dadır.
