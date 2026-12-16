# ENG-3 — V5b aktivasyon profili başlangıç planı

**16 Aralık 2026 · Docs-only · Karar önerisi.** Bu belge ENG-3'ün kapsamını, mevcut V10 durumunu ve kodlamadan önce kesinleşmesi gereken K-ENG3 kararlarını toplar. Kodlama, host kurulumu, production aktivasyonu ve writer açılışı bu belgeyle onaylanmış sayılmaz. Bağlayıcı tasarım [fiziksel model §7.3](ENG-A2.1-fiziksel-sema-ve-restore.md#73-v5a-şema-kimliği-ve-v5b-aktivasyon-profili-k2) ve [yol haritası §6/§8](ENG-yol-haritasi-ve-karar-kaydi.md#6-mod-005011-r4-br5)'dir; bu belge onları çoğaltmaz, uygulama sınırını ve açık konunun çözüm önerisini yazar.

## 1. Taban

| Konu | Durum |
| --- | --- |
| Main | `4740d4a` (#728). ENG-2 #723 `fde99b8` ve #724 `c7aaad6` ile merge edildi; ikisini de içeren `97d288e` main CI 12/12 (release-package dahil). |
| Şema | 087 ↔ `servora-platform-db-access-v10`. ENG-3 yeni migration veya marker eklemez; V5b bir marker değildir (§7.3 K2). |
| Production | Legacy / unmarked release ve legacy DB login. Split-role hiç etkinleştirilmedi, 087 uygulanmadı, writer yok. |
| Deploy | OPS-DEPLOY-002 tek eylemli deploy; root sahipli kurulu `deploy-production-host` helper'ı ve MOD-008 host readiness. Marked release production'da desteklenmez. |

## 2. V10'un bugün sağladığı ve sağlamadığı

| Nesne | V10 (split-role hazırlık) | V5b aktif sütunu (§7.3/3) | ENG-3 farkı |
| --- | --- | --- | --- |
| Rol sözleşmesi | Üç rol: NOLOGIN şema sahibi, migrator (sahibe tek SET kenarı), runtime. `verifyRoleAttributes` tam üç satır ister. | Dört rol; guard `NOLOGIN NOINHERIT`, özel öznitelik ve üyelik kenarı yok, `NOT pg_has_role(runtime, guard, 'USAGE'/'SET')`. | Guard rolü ve dört rollü doğrulama. |
| ENG tarihçe tabloları | Runtime'da yalnız SELECT/INSERT (K-ENG1-1). | Aynı. | Yok; yalnız `FOR UPDATE` reddi PG14b ile kanıtlanır. |
| `job_card_meeting_details` | Runtime'da tablo düzeyi S/I/U/D; iki slot sütunu doğrudan yazılabilir. Runbook bunu "kapalı slot sınırı değil" olarak işaretler. | Tablo düzeyi INSERT/UPDATE yok; iki slot sütunu hariç sütun ACL'si. | Sütun ACL allowlist'i. |
| ENG definer rutinleri (`eng_history_write`, `eng_history_commit`) | Sahibi şema sahibi; PUBLIC EXECUTE yok. | Sahibi guard rolü; EXECUTE yalnız sahip. | SUPERUSER yöneticiyle sahiplik devri (`configure` ve BR7 seal). |
| V3 rutinleri (`outcome_write_guard`, `outcome_commit_guard`) | `SECURITY INVOKER`, sahibi şema sahibi. | §7.3 bunlar yokken yazıldı. | K-ENG3-1 ile kapsam dışı. |
| Activity kanıt sütunları, terminal intent ve makbuz | 087 write guard trigger'ları korur. | Mekanizma exact yazılır. | K-ENG3-2 ile mevcut write guard. |
| Profil tanımı, host kaydı, mod seçimi | Yok. Tek ayrım `assertPreparationRelease` (marker'lı release'te hazırlık giriş noktaları durur). | §7.3/4 tanım + `pending|active` kayıt + mod seçim tablosu. | Yeni. |
| BR7 marked seal | `REASSIGN OWNED`, PUBLIC REVOKE, ENG guard/envanter/slot ve ENG-2b anlam denetimi. | Ek olarak guard sahipliği ve hedef için yeni `pending` kayıt. | Yeni. |

## 3. K-ENG3 karar önerileri

### K-ENG3-1 · Guard rolünün kapsamı

- Guard rolü yalnız iki ENG `SECURITY DEFINER` rutininin sahibi olur. Ad ortama özeldir, `DB_GUARD_ROLE` ile verilir (önerilen `servora_history_guard`); diğer üç rolden farklı olmalıdır. Rol, diğer platform rolleri gibi ayrı yetkili DB yönetim kanalıyla oluşturulur; migrator rol oluşturmaz. `PLATFORM_APPROVED_ROLE_SCOPE` `database:owner:migrator:runtime:guard` olur.
- V3 rutinleri `SECURITY INVOKER`'dır ve tablo yazmaz; şema sahibinde kalır. Guard rolü onlara dokunmaz. Gerekçe: definer olmayan rutinin sahipliği çağıranın yetkisini değiştirmez; devir yalnız yeni bir kenar ve test yükü getirir.
- Guard rolünün yetkileri: `public` şemasında USAGE; rutin gövdelerinin okuduğu tablolarda SELECT; `job_card_meeting_details` üzerinde yalnız `open_submission_id` ve `current_proposal_activity_id` sütunlarında UPDATE. Bugünkü gövdeler `job_card_meeting_details`, `job_card_meeting_submissions`, `job_card_meeting_submission_resolutions` ve `job_card_activity_logs` tablolarına başvurur. Kesin liste uygulamada gövdelerden ölçülür ve sabit allowlist'e yazılır. Liste dışı bir ihtiyaç çıkarsa STOP ve yeniden inceleme; otomatik grant eklenmez.

### K-ENG3-2 · Runtime ACL ayrıntısı

- `job_card_meeting_details`: tablo düzeyi SELECT ve mevcut DELETE korunur. INSERT ve UPDATE yalnız sütun ACL'siyle, iki slot sütunu hariç bütün sütunlarda verilir. Slot satırı FK'lerle korunduğu için DELETE açık bir çevrimi silemez; bu PG11a'da ayrıca kanıtlanır. Uygulama başlamadan bütün detay yazıcıları (PATCH, PM, V3, offboarding) taranır; slot dışında yazılan sütun listede yoksa STOP.
- Activity kanıt sütunları, terminal intent ve makbuz için mekanizma mevcut 087 write guard trigger'larıdır. Bu tablolarda sütun ACL'si eklenmez, çünkü runtime aynı tabloların başka sütunlarını meşru olarak günceller. V5b doğrulayıcısı bu tablolarda sütun düzeyi grant olmadığını ve trigger'ların etkin olduğunu exact denetler.
- Diğer tablolar V10'daki runtime listesini korur. V5b, V4'ün "sütun ACL'si yok" denetimini yalnız detay tablosu için allowlist'e çevirir; başka tabloda sütun grant'i yine reddedilir.

### K-ENG3-3 · Profil tanımı ve host kaydı

- Release, marker'ın yanında değişmez bir profil tanımı taşır: profil adı ve sürümü (öneri `servora-eng-guard-profile` / `1`) ve reviewed beklenen etkin ACL özeti.
- Host kaydı API denetimi dışında, root sahipli tek bir JSON dosyasıdır. Alanlar §7.3/4'tekilerdir: profil adı/sürümü, release git SHA, artefakt SHA-256, fiziksel DB kimliği `system_identifier:db_oid`, sıralı ledger özeti ve head, korumalı host profil özeti, etkin ACL özeti, durum `pending|active`, invocation kimliği ve zamanlar. Yazım geçici dosya + `fsync` + `rename` ile atomiktir; önceki kayıt kanıt dizinine arşivlenir.
- Etkin ACL özeti kod tarafında tek fonksiyondur: veritabanı, şemalar, ilişkiler, sütunlar, fonksiyonlar ve default ACL için `aclexplode(coalesce(acl, acldefault(...)))` satırları, OID yerine nesne kimliği ve rol adıyla sıralanır. Migrate edilmiş ve restore edilmiş katalogda aynı özeti verdiği iki biçimle test edilir.
- Mod seçim tablosu §7.3/4'teki gibidir. Profil hiçbir zaman flag'den, tablo listesinden veya katalogdan türetilmez. Okunamayan, bozuk, bilinmeyen sürümlü veya çelişkili kayıt fail-closed olur.

### K-ENG3-4 · Yeniden bağlama yöntemi (açık konunun uzlaştırması)

Sorun: §7.3/10 her release ve ledger değişiminde kaydın `pending` → doğrulama → `active` olarak yeniden bağlanmasını ister. Kayıt root sahiplidir. OPS-DEPLOY-002 ve MOD-007 ise her normal release için elle root onayı veya yeni bir R4 zinciri istemez.

Öneri: yeniden bağlama, kurulu root host helper'ının normal deploy sırasına eklenen **otomatik bir adımıdır**; insan onayı yalnız mevcut production environment onayıdır.

1. Sıra mevcut deploy sırasına oturur: yedek → servis durdurma → `pending` yaz → migration → schema-check ve V5b doğrulaması → `active` yaz → servis başlatma.
2. Helper, `pg_stat_activity` ile runtime/worker oturumu kalmadığını doğrulamadan `pending` yazmaz.
3. Herhangi bir adımda hata kaydı `pending`'de bırakır. Servis başlamaz; deploy başarısız raporlanır. Çıkış yalnız aynı invocation kimliğiyle **resume** (helper'ın mevcut idempotent yeniden çalıştırma yolu) veya mevcut rollback / R4 ileri kurtarma kurallarıdır. Eski `active` kayda sessizce dönülmez.
4. Ürün durumu helper girdisi olmaz; helper yalnız release, ledger, DB ve ACL kimliğini ölçer (MOD-008 ilkesi).

Reddedilen seçenekler:

- **Kaydı veritabanında tutmak.** Şema sahibi ve migrator yazabilir; §7.3/4'ün "API denetimi dışında, root sahipli" şartını karşılamaz.
- **Her release için elle root onayı veya yeni R4 attempt.** OPS-DEPLOY-002 ve MOD-007 ile çelişir.
- **Kimlik bağını gevşetmek** (örneğin yalnız ledger değişince yeniden bağlamak). Eski binary'nin yeni DB'ye bağlanmasını engelleyen fail-closed korumayı zayıflatır.

Helper'ın değişmesi MOD-007'deki "installed helper" değişikliğidir. Production'da ancak ayrı incelenen tek seferlik host geçişiyle kurulur (OPS-DEPLOY-002 geçişinin emsali). ENG-3 bu adımı kodlar ve izole ortamda sınar; kurulumu yapmaz.

### K-ENG3-5 · Dilimleme

ENG-3 tek GO ile başlar ve üç ayrı PR olarak teslim edilir. Her PR'ın exact-head CI'ı ve bağımsız incelemesi ayrıdır.

| Dilim | Kapsam | Ana kabul |
| --- | --- | --- |
| ENG-3a · DB profili | Guard rolü ve dört rollü doğrulayıcı; aktif sütunun katalog beklentisi (sahiplik, EXECUTE, guard grant'leri, detay sütun ACL'si); SUPERUSER yöneticiyle aynı transaction'da `configure` devri; §7.3/7 sonraki migration için sahiplik geri al/ver prosedürü ve aracı. | PG11a; PG14b'nin profil dışı kısmı: guard sahipliği, USAGE olmadan trigger ateşleme, doğrudan çağırma reddi, slot/tarihçe UPDATE-DELETE-TRUNCATE retleri, tarihçede `FOR UPDATE` reddi, SET ROLE ve sütun bypass, deny-by-default regresyonu. |
| ENG-3b · Profil kaydı ve başlangıç kapısı | Release profil tanımı, host kaydı biçimi ve atomik yazıcı, etkin ACL özeti, mod seçim tablosu; API, worker ve schema-check başlangıcında fail-closed denetim. Writer olmadığı için writer kapısı yalnız "kapalı" yolu döndürür. | PG14b profil negatifleri: `pending` ile başlamama, eşleşmeyen `active` reddi, unmarked release'in V5b DB'ye bağlanamaması, bozuk ve bilinmeyen sürüm kaydı. |
| ENG-3c · Yeniden bağlama ve BR7 | K-ENG3-4 yeniden bağlama aracı ve helper adımı (izole); V5b kaynaklı BR7 seal'de guard sahipliği ve hedef için yeni `pending` kayıt; kanıt alanları. | PG14b kesinti ve resume vakaları, durdurulmamış eski süreçte STOP, guard'a dokunmayan migration ve migration'sız release sonrası yeniden bağlama; PG12a'nın V5b kaynak sütunu. |

### K-ENG3-6 · Sınırlar

- Yeni migration, marker, UI ve writer yoktur. Varsayılan release unmarked kalır.
- Production'da split-role, V5b, helper kurulumu, cutover ve 087 uygulaması yapılmaz; her biri ayrı onaydır.
- Testler iki izole PG17 kümesinde ve sentetik verilerle koşar. V5b olmadan sınanamayan vakalar hiçbir dilimde PASS sayılmaz (§7.3/6).
- ENG-A2.2 writer kapısı bu planla açılmaz. §7.3 writer açılış kapısının dört şartı değişmez.

## 4. Kabul ve NOT RUN

| Kanıt | Dilim | Not |
| --- | --- | --- |
| PG11a | 3a | Yalnız V5b aktif profilde PASS sayılır. |
| PG14b (profil dışı) | 3a | §7.3/8 satır kilidi dahil. |
| PG14b (profil negatifleri) | 3b, 3c | §7.3/4 ve §7.3/10. |
| PG12a V5b kaynak sütunu | 3c | Hedef kaydı `pending` olsa da beklenen yetki kümesi aktif sütundur. |
| Gerçek host helper kurulumu ve production kimlik ölçümü | — | NOT RUN; ayrı host geçişi. |
| BR5 resmî paketle izole prova | — | ENG-ACCEPT sonrası (yol haritası §8 satır 8). |
| PG11b, writer tarafı PG05–08/PG10 | — | ENG-A2.2 ve sonrası. |

## 5. Onay istenen kararlar

1. K-ENG3-1: guard rolü yalnız iki ENG definer rutinine sahip olsun; V3 invoker rutinleri şema sahibinde kalsın.
2. K-ENG3-2: detay tablosunda iki slot sütunu hariç sütun ACL'si; activity, intent ve makbuz için mevcut write guard.
3. K-ENG3-3: root sahipli tek JSON host kaydı ve koddaki etkin ACL özeti.
4. K-ENG3-4: yeniden bağlama, kurulu helper'ın normal deploy içindeki otomatik adımı; production kurulumu ayrı host geçişi.
5. K-ENG3-5: 3a → 3b → 3c üç PR, tek ENG-3 GO.
6. K-ENG3-6: migration, marker, UI, writer ve production aktivasyonu yok.
