# PM production yayını — son onay raporu

**Tarih:** 11 Aralık 2026 · **Durum:** yenileniyor; production HOLD.

> **Güncelleme (11 Aralık, BR7 düzeltmesi):** `777147c` artık aday değildir.
> Aday, [#667](https://github.com/emrahozcelik/servora-med/pull/667) (BR7
> paket düzeltmesi) merge edildikten sonra main CI'ın ürettiği değiştirilmemiş
> paket olacak. Bu rapor o paketle izole Ubuntu x86_64 exact-release kabulü
> tamamlanınca yeniden oluşturulur. Aşağıdaki §1–§3 `777147c` dönemine
> aittir; §5 güncel planı içerir. Bu belge production
işlemi yetkilendirmez; deploy ve bayrak aktivasyonu ürün sahibinin iki ayrı
onayını ister.

**Karar bağlamı.** Ürün sahibi PM'in ENG-A2.1 kodlamasından önce yayınlanmasına
karar verdi (11 Aralık 2026; [ENG-A2.1 rev.4.6 §1.2](../2026-12-01-flow-001a-eng-a/ENG-A2.1-fiziksel-sema-ve-restore.md#12-rev46--pm-sonrası-numara-sözleşme-ve-yayın-sırası-11-aralık-2026)).
PM kapsamı genişletilmedi.

## 1. Aday release

| Alan | Değer |
| --- | --- |
| Aday SHA (main) | `777147cd14e2176a6c6cda589d448e37825f53b3` (#663 merge) |
| Exact-main CI | push run 48772918888: success. Tüm işler başarılı: server, 4 server-shard, server-checks, web, platform-postgres-acceptance, Auth KDF smoke, release-package. |
| Release paketi | `servora-med-777147c….tar.gz`, SHA-256 `62ae3e2d6938bbd664750bb42721fcd41f9fb5a3a2fa672eb58bc223bd5836fc`. Sidecar `sha256sum -c` ile doğrulandı. Native modül sayısı 0. |
| Production'daki release | R1 `a273411`, head 081. R1 paketinin SHA-256 değeri `9bc24ce9…2a83` olarak indirilen paketten yeniden doğrulandı. |
| Bekleyen migration | Yalnız `082_past_meeting_recovery` (R1 head 081 → 082). Deploy'da `allow_migrations` işaretlenmelidir. |
| Platform sözleşmesi | `servora-platform-db-access-v5` ↔ 082. CI paketi işaretsizdir; production legacy tek rol yolunu kullanır. |

## 2. Paketteki diğer main değişiklikleri (R1 → aday)

| PR | Alan | Yayına uygunluk |
| --- | --- | --- |
| #655, #658, #659 | Yalnız docs | Davranış etkisi yok. |
| #657 | Faz 1.4 salt okunur baseline SQL (docs/operations) ve PG17 testi | Uygulama kodu değişmedi. SQL'i production'da çalıştırmak ayrı onaydır (B1 ölçümü). |
| #660 | UI-010 F40: temiz iş detayının otomatik yenilenmesi, taslağın korunması (web) | Merge CI'ı başarılı. Server değişikliği yok. Detay ekranı davranışını değiştirir; ölçülen iş akışı sayaçlarına etkisi beklenmez. |
| #661 | PM server, migration 082, platform v5, `PAST_MEETING_RECOVERY_ENABLED` | Bu raporun konusu. Bayrak varsayılanı kapalıdır. |
| #653 | UI-009 P-01 mobil kabuk kaydırma payı (web/CSS) | Merge CI'ı başarılı. Yalnız görsel ve klavye odak davranışı. |
| #662 | PM web | Bayrak kapalıyken PM yüzeyleri görünmez (DTO false). |
| #663 | UI-009 D3-G kompakt düğme yüksekliği (web/CSS) | Merge CI'ı başarılı. Yalnız görsel. |

Server tarafında R1'den bu yana değişen dosyalar yalnız #661'e (ve #662'nin iki
küçük server dosyasına) aittir. `2589403` ile `777147c` arasında server, ops
veya migration farkı yoktur.

## 3. Kabul kanıtı

Ayrıntı: [PM kabul kanıtı](../../evidence/pm-integrated-acceptance/README.md),
"Yayın öncesi ek kabul" bölümü.

| Kapı | Sonuç |
| --- | --- |
| PM bütünleşik kabul (A/B, `2589403`) | PASS; S7f tarayıcıda NOT RUN, PG'de PASS. `2589403` ile aday arasında server farkı yoktur. |
| Rollback kanıtı | [#666](https://github.com/emrahozcelik/servora-med/pull/666): PG17 ara ve son adım arızası; atomik geri alma, 049 replay sözleşmesi; normal CI başarılı. |
| Env guard ve negatif testler | 8/8 (`node --test`). Run B yeniden doğrulaması PASS (S7f NOT RUN). Ek denetim 3/3. |
| Production bayrak profili | 6/6 PASS: tarayıcı LATE_START → kayıt → gönderim → onay; MEETING_HELD → kayıt. |
| Reddedilen/süresi dolan işte yönetici kapatma | 9/9 PASS: yalnız CANCEL; tamamlama ve PM yolu yok; talep kapatma iptal veya tamamlama değildir. |
| İzole kurulu release provası (aday paket) | Checksum, R1 kurulumu, deploy öncesi yedek ve geri yükleme, 081→082, schema-check, platform v5 legacy, bayrak kapalı/açık, deploy sonrası yedek ve geri yükleme: **PASS**. |
| BR7 exact restore (kurulu release kataloğu) | **FAIL, önceden var olan hata.** Ayrıntı aşağıda. |

**BR7 bulgusu (PM'den bağımsız, R1'de de var).**

- Paketler `server/dist/db/migrations/.gitkeep` dosyasını taşıyor.
- BR7 katalog doğrulayıcısı bu dizinde yalnız `.sql` kabul ettiği için kurulu
  release'i `RECOVERY_CATALOG_BINDING_INVALID` ile reddediyor.
- Production'daki R1 için de aynısı geçerli: kurulu release kataloğuyla BR7 DR
  restore'u bugün kapalı-hata ile durur.
- `.gitkeep` kaldırılmış tanılama kurulumunda iki seri koşu 12/12 geçti:
  - 082 paketi aday release ile `READY_FOR_CUTOVER`;
  - 081 paketi R1 ile `READY_FOR_CUTOVER`;
  - 081 paketi aday release ile reddedildi.
- Bu tanılama exact-paket kanıtı değildir. Paralel koşulan bir tanılama nedeni
  yakalanmadan düştü.
- Deploy zincirinin `pg_dump` ve `pg_restore` yolu etkilenmiyor ve provada geçti.
- Kurulu pakette runbook'un gösterdiği `server/bin/servora-backup.js` yok;
  CLI `server/dist/cli/servora-backup.js` olarak var. Bu küçük bir belge–paket
  kayması.

**Önerilen düzeltme.** Ayrı bir küçük PR, normal CI ile:

- kaynaktaki `server/src/db/migrations/.gitkeep` kaldırılır;
- yayınlanan migration dizininde yalnız `.sql` bulunduğunu doğrulayan bir
  regresyon testi eklenir;
- runbook'taki CLI yolu düzeltilir.

**Karar ürün sahibinde.**

- PM'i `777147c` ile şimdi yayınlamak: BR7 DR yolu bugünkü gibi kırık kalır,
  düzeltme sonraki release'le gelir.
- Ya da önce düzeltmeyi merge edip PM'i yeni main SHA'sından yayınlamak:
  prova yeni paketle tekrarlanır.

**Kanıt sınırları.**

- Prova linux/arm64 Debian konteynerinde koşuldu; production x86_64. amd64
  emülasyonunda Node çöktü. Paketlerde native modül yok.
- Node 22.24.0 kullanıldı (production kaydı 22.23.5).
- Production host'u, systemd, deploy controller ve gerçek R2 kullanılmadı.
- Kabul ortamı `NODE_ENV=development` ile HTTP üzerinde çalışır.

## 4. Production deploy planı (onay 1)

1. Ürün sahibinin deploy onayı.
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
5. **Geri dönüş:** migration uygulandıktan sonra otomatik uygulama veya veritabanı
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
