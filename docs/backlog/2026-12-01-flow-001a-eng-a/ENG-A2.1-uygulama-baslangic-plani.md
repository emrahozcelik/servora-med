# ENG-A2.1 uygulama başlangıç planı (taslak)

> **12 Aralık 2026 · Koşullu sıra önerisi, yalnız tasarım.** [Sonuçlandırma İncelemesi v3](../2026-12-12-outcome-review-v3/rollout.md) önce uygulanırsa 082/v5 tabanından sonra inceleme için **083/v6**, ENG-A2.1 için **084/v7** adaydır. Aşağıdaki önceki yayın durumu ve 083/v6 ENG eşlemesi tarihsel tasarım tabanını gösterir. Sayılar ayrılmadı. Kod öncesi güncel main, şema, marker, birleşik guard envanteri ve PG01–PG14 restore koşulları birlikte doğrulanır. V5a/V5b ayrımı, ENG-A2.2 ve ENG-B.1 bağımlılıkları korunur. Main dondurması, uygulama ve production HOLD sürer.

**11 Aralık 2026 · docs-only taslak · kodlama başlangıcı ayrı onaya bağlı.**
Bu belge kod, migration, aktivasyon veya production yetkisi değildir. Bağlayıcı
fiziksel tasarım [ENG-A2.1 fiziksel şema ve restore](ENG-A2.1-fiziksel-sema-ve-restore.md)
rev.4.6'dır: rev.4.5 tasarımı ve §1.2 PM sonrası eşlemesi. Bu plan yalnız PM diliminin yayınlanmasıyla kayan numarayı,
platform sözleşmesini ve dilim sırasını sabitler.

## 1. Güncel taban

| Konu | Değer |
| --- | --- |
| main | `cc61f84` (#667). PM kabulünün kaynağı `2589403b4247380b20ae67544896c34bea9ad461` (#662). #663, #664, #666 ve #667 migration veya platform sözleşmesi dosyası değiştirmedi. #667 yalnız paketleme ve BR7 katalog doğrulamasını düzeltti; migration head 082 ve platform v5 aynı. |
| Migration head | `082_past_meeting_recovery` (PM PR-1, #661) |
| Platform sözleşmesi | `servora-platform-db-access-v5` ↔ 082 (`server/src/db/platform-access.ts`) |
| Production | R1, `a273411`, head 081. PM 082 production'da değil (HOLD). |
| PM bütünleşik kabulü | 11 Aralık 2026; [kanıt](../../evidence/pm-integrated-acceptance/README.md) |

## 2. Numara ve sözleşme kayması

ENG-A2.1 rev.4.6 §7.3 ve §8/1 (rev.4.4'ten beri) bu durumu öngörür: PM dilimi önce yayınlandığı
için kendi numarasını (082) ve guard rutini içermeyen kendi platform
sözleşmesini (v5) aldı. ENG şu şekilde kayar:

| Belgedeki ad | Yeni karşılık | Not |
| --- | --- | --- |
| "Aday 082" ENG şema migration'ı | **083** (aday) | Uygulama PR'ında main yeniden okunarak seçilir; rezervasyon yoktur. |
| "V5a" şema kimliği sözleşmesi | **`servora-platform-db-access-v6`** ↔ 083 | `platformContractMarker(head)` ↔ `platformContractHead(marker)` 1:1. İçerik rev.4.6 §7.3/2 ile aynı: iki tarihçe tablosu, detay ve activity sütunları, FK/CHECK/UNIQUE/indeks, `servora_guard` allowlist'i ve exact fonksiyon/trigger kimlikleri. |
| "V5b" aktivasyon profili | Ayrı sürümlü yetki profili (marker değil) | Guard rolü, sütun ACL'si ve writer açılışı. v6'dan bağımsız, ayrı onaylı. |

"V5a/V5b" adları yol haritası etiketleridir; sayısal marker artık v6'dır.
Restore, seal, ön koşul ve yayın kapıları numaraya değil sözleşmeye bağlıdır.
Bu nedenle rev.4.6 §2–§11'de "082" geçen her ENG kapısı "v6 taşıyan release" olarak
okunur. Bu eşleme [ENG-A2.1 rev.4.6 §1.2](ENG-A2.1-fiziksel-sema-ve-restore.md#12-rev46--pm-sonrası-numara-sözleşme-ve-yayın-sırası-11-aralık-2026)
belgesine yazıldı.

## 3. Önerilen dilim sırası

Her dilim ayrı PR, exact-SHA CI ve bağımsız inceleme alır. Yazar (writer)
yalnız 4. dilimde ve V5b aktivasyon kapısı arkasında açılır.

1. **ENG-1 · Şema ve v6 sözleşmesi** (rev.4.6 §8/1–2)
   - `083_…sql`: nullable detay sütunları, iki boş tarihçe tablosu, ardından
     FK, CHECK, indeks ve v6'nın tanıdığı fonksiyon/trigger'lar. Rol adına
     bağlı ACL yoktur; rol adından bağımsız `REVOKE … FROM PUBLIC` vardır.
     Bayt olarak legacy ve split-role ortamlarda aynıdır.
   - `platform-access.ts`: v6 kataloğu, katalog testi ve platform aracı
     genişletmesi (§7.3/2):
     - `servora_guard` sahiplik kapsamı;
     - `REASSIGN OWNED` sonrası REVOKE;
     - `public` dışı fonksiyon sahip/ACL denetimi;
     - etkin ACL karşılaştırması.
   - BR7 legacy guard seal adımı (§7.3/5).
   - Kabul (§11): PG01 temiz kurulum ve **082→083 upgrade**, PG02 CHECK/NULL,
     PG03 FK. `platform-db-access-postgres` için V6/083 marked BR7 restore ve
     v6 legacy guard seal negatifleri. PM 082 davranışı ve V1–V5 restore
     fixture'ları değişmeden geçer.
   - Writer kapalı; okuma davranışı değişmez.
2. **ENG-2 · Uyumlu okur ve runtime/restore kapıları** (§8/3): tipli okur,
   kaynak yazma koruması, offboarding kilit sırası, işaretli legacy ile birlikte
   sınama.
3. **ENG-3 · V5b aktivasyon profili** (§7.3/3–4):
   - Profil kimliği: ad, sürüm, release SHA, artefakt SHA-256, küme kimliği ve
     DB OID.
   - Guard sahipliği SUPERUSER platform yöneticisiyle aynı configure/seal
     transaction'ında verilir.
   - Ayrı operasyon runbook'u.
   - Production aktivasyonu ayrı onaydır.
4. **ENG-A2.2 · Tarihçe yazarı** (ENG-A2.2 sözleşmesi; PG04–PG07): V5b aktif ve
   writer açılış kapısı sağlanmadan açılmaz. PM'nin `retrospective_recorded_at`
   gerçeği tarihçede ayrı gerçek olarak korunur (§10 yayın sınırı).

## 4. PM ile sınır

- 082 CHECK'leri, `RECORD_PAST_MEETING` 049 niyeti, `MEETING_HELD` ve
  `JOB_PAST_MEETING_RECORDED` sözlükleri değiştirilmez. ENG migration'ı 082
  kısıtlarını yeniden tanımlamaz.
- PG01 upgrade provası sentetik iki yoldan yapılır:
  - 081 → 082 → 083 (R1 tabanından);
  - 082 → 083 (PM sonrası production tabanı).
- **Yayın sırası (ürün sahibi kararı, 11 Aralık 2026):** PM, mevcut production
  operasyon sorunları nedeniyle ENG-A2.1 kodlamasından önce yayınlanır. Bu
  nedenle BR7 "eski yedek" kapısı ENG için hem 081 hem 082 tabanını esas alır
  (rev.4.6 §1.2).

## 5. Kodlama başlangıcı için gereken onaylar

1. Bu numara ve sözleşme eşlemesinin (083, v6, V5b ayrı) kabulü. Eşleme
   rev.4.6 belgesinde ürün sahibinin önerdiği başlangıç kararlarıyla kayıtlı.
2. ENG-1 diliminin kapsamı ve kabul listesi (PG01–PG03, PG14a, V6/083 BR7,
   legacy seal).
3. Yayın sırası kararlaştırıldı: PM önce yayınlanır.

ENG-A2.1 kodlaması, V5b aktivasyonu ve PM dışındaki production aktivasyonları
ayrı onaya kadar HOLD. Migration 083 ve platform v6 hazırlığı devam edebilir.
