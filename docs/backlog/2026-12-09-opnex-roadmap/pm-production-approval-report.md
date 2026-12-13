# PM production yayını — son onay raporu

> Tarihsel kayıt. MOD-006 ile PM yönetimi [operatör paneline](../../operations/pm-runtime.md) taşındı. Aşağıdaki root prosedürünü yeni kurulumlarda veya rutin değişikliklerde kullanmayın.

**Tarih:** 11 Aralık 2026 · **Durum:** onay bekliyor; production HOLD.

> **Son aday (11 Aralık):** son aday, R4 PM aktivasyon aracı PR'ının main'e
> normal merge'üdür. Bu dosya o merge'ün içindedir ve SHA'yı önceden bilemez.
> Son aday için exact-main CI, paket checksum'ı, 12/12 exact-release ve R4
> aktivasyon/geri alma kabulü o PR'a yorum ve kalıcı kanıt olarak kaydedilir.
> Rapor main'i yeniden ilerletmemek için repoya yazılmaz. Aşağıdaki §1–§3
> `cc61f84` kanıtıdır; §4–§5 son planı içerir.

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

1. **Deploy edilecek SHA.** Production Deploy ve `release-package`, yalnız
   `main` üzerinde exact SHA için **push** olayıyla tamamlanmış başarılı CI
   kabul eder (`ops/deploy-production.sh`: `event == "push"`). Bu güvenlik
   sözleşmesi değişmez; elle `workflow_dispatch` ile üretilen bir CI deploy
   için geçerli değildir.
   - Main `cc61f84`'ten sonra yalnız docs içeren `[skip ci]` merge'lerle
     ilerledi (#637, #665). Bu SHA'ların push CI'ı ve paketi yoktur.
   - Son aday, R4 aktivasyon aracı PR'ının **normal merge'üdür**. Bu merge
     push CI'ını ve release paketini üretir.
   - O SHA'dan yayın tamamlanana kadar main'e başka merge yapılmaz; docs-only
     merge'ler dahil.
   - `cc61f84` ile son aday arasındaki fark sınıflandırılır. Beklenen farklar:
     #665 kabul koşucuları ve belgeleri, R4 ops aracı. Ürün davranışı ve
     migration 082 değişmemelidir.
   - Son aday paketi değiştirilmeden aynı x86_64 exact-release provasından
     (12/12) ve R4 aktivasyon/geri alma kabulünden geçer. Paket baytları SHA'ya
     bağlı olduğu için `cc61f84` kanıtı yeni pakete devredilmez.
   - Yalnız bunlar PASS ise deploy onayı istenir. Ürün sahibinin deploy onayı
     ayrıdır.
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

**Neden araç gerekiyor.** Bayrak satırı env dosyasını değiştirir. Bunun iki
sonucu var:

- Deneme bağlı R4 yolları `environmentBaseline(env)` değerini profilin
  `envBaselineSha256` alanıyla karşılaştırır (`deployment-controller.mjs`,
  `forward-host.mjs`).
- Normal deploy B1-01 fence'i çalıştırır. Fence canlı profil hash'ini
  `release-authorization.profileSha256` ile karşılaştırır.

Yalnız env değişirse R4 yolu durur. Yalnız profil yeniden mühürlenirse normal
deploy `PROFILE_DRIFT` ile durur. Mevcut `profile-reseal` env tabanının
değişmemesini şart koşar ve 6ce4cff0 geçmişine bağlıdır; bu iş için
kullanılamaz.

**Araç: `ops/recovery-tools/pm-recovery-activation`.** Root-only ve
hash-pinned; release artefaktında yoktur ve deploy sudoers'a eklenmez.
Sözleşmesi [recovery-tools README](../../../ops/recovery-tools/README.md#product-module-changes)
belgesindedir.

- **Ne değiştirir:**
  - env'de tek satır `PAST_MEETING_RECOVERY_ENABLED=true` (sahip, grup ve
    `0640` korunur);
  - profilde yalnız `envBaselineSha256`;
  - fence'in üç sürüm kaydında `profileSha256` ve bağlı hash'ler.
- **Ne değiştirmez:** `manifest.json`, `closed.json`, diğer env satırları,
  servis, veritabanı, release ve araçlar.
- **Yazmadan önce:** host lock ve bekleyen deneme kapısı; env tabanı = profil;
  dokuz sözleşme canlı ölçümle = profil; makine kimliği; fence şu an deploy'a
  izin veriyor. Eski ve sonraki profil hash'leri tam değerle CAS edilir.
- **Yarıda kalırsa:** plan ve eski/yeni baytlar yazmadan önce arşivlenir.
  Aynı komut yeniden çalıştırılır; araç yalnız aynı planı tamamlar.
- **Geri alma:** `disable` yönü. Profil ve fence baytlarını aktivasyon
  öncesine birebir döndürür.

**Bakım planı** (tek pencere; her adım ayrı onay):

1. Ön koşullar:
   - deploy ve deploy sonrası yedek PASS;
   - host lock serbest, bekleyen R4 denemesi yok.
2. **Root araç kurulumu (onay A):** merge edilmiş main'deki iki dosya
   `/usr/local/libexec/servora-med-pm-activation/` altına kurulur (`root:root`,
   wrapper `0750`, modül `0644`). `sha256sum` main baytlarıyla karşılaştırılır.
3. `--status`: bayrak `ABSENT`, taban eşleşiyor, fence deploy'a izin veriyor.
4. `--check enable`: yazma yok. Eski ve sonraki profil hash'leri ile env hash'i
   kaydedilir.
5. **PM aktivasyonu (onay B):**
   - `--apply enable --expected-profile <tam> --expected-next-profile <tam>`
     çalıştırılır.
   - Servis bir kez yeniden başlatılır.
   - Süreç ortamında `PAST_MEETING_RECOVERY_ENABLED=true` ve public health 200
     doğrulanır.
   - `--status` çalıştırılır: `ENABLED`, taban eşleşiyor, fence deploy'a izin
     veriyor.
6. Aktivasyon anı B1 kaydına ayrı satır olarak yazılır.

**Geri alma** (aynı pencerede tanımlı, ayrı onay):

- `--check disable`, ardından `--apply disable` iki hash'le çalıştırılır.
- Servis bir kez yeniden başlatılır.
- `--status` çalıştırılır: `ABSENT`, taban eşleşiyor, fence deploy'a izin
  veriyor.
- Kaydedilmiş PM verisi kalır; bayrak kapalıyken PM eylemleri görünmez.

**Kabul kanıtı:** §3'e bakın (sentetik birim testleri ve izole Linux root
kabulü).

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
