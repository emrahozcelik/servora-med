# MOD-006 · Geçmiş görüşme kaydı

## Ürün kararı ve çalışan kontrol

[MOD-007](../../DECISIONS.md#mod-007--jobcard-ownership-and-r4-boundaries)
kapsamında PM, gerçekleşen görüşmeyi kaydeden çekirdek JobCard işlevidir.
[V3](../backlog/2026-12-12-outcome-review-v3/runtime.md) istisnaları
inceleyerek işi aynı sonuç ve onay sürecine bağlar. İkisi de Core kapsamındadır.

[MOD-011 uyumluluk sürümünde](mod-011-core-admission.md#bridge-scope)
PM ve V3 panelden değiştirilemez. İki karar da açık ve denetim geçmişi
doğrulanmış olmalıdır. Kapalı kurulumları yetkili karar olmadan taşımayın.

[Core sürümü](mod-011-core-admission.md#core-runtime) başlangıçta aynı
geçiş kontrollerini yapar. Görüşme kaydında ve yönetici kararında doğrudan
iş kartı uygunluğunu, yetkiyi ve gerçekleşme kanıtını değerlendirir.
14 Aralık 2026 tarihinde [Core production geçişi tamamlandı](mod-011-core-admission.md#production-closeout--2026-12-14).
Operatör panelinden veya API üzerinden PM/V3 açma-kapatma işlemi yapılmaz.
Bu geçişin geri dönüş hedefi, #689 köprüsünü içeren kabul edilmiş
`4d93c075` yayınıdır; sonraki yayınlar için uyumlu hedefi ayrıca doğrulayın.

## MOD-011 öncesi işlemler

Geçiş öncesinde iki teknik kontrol de yürürlükte. İlk devralmadan sonra
`PAST_MEETING_RECOVERY` için PostgreSQL kaydı esas alınır. Yetkili operatör
`/operator/modules` üzerinden sürüm kontrolüyle karar verir. Uygulama,
modül durumunu ve denetim kaydını aynı işlemde yazar. Rutin değişiklikte
ortam dosyasını, servisi ve R4 profilini olduğu gibi bırakın.

V3 açıkken PM kapatılamaz (`PM_REQUIRED`). Süresi dolmamış bir geçmiş
görüşme rezervasyonu varsa `PM_BUSY` sonucu alınır. İşlemin tamamlanmasını
veya süresinin dolmasını bekleyin. Kapatma yeni `RECORD_PAST_MEETING` ve
`MEETING_HELD` girişlerini durdurur. Mevcut kayıtların sonuç ve onay akışı,
başarılı isteklerin tekrarı ve geçmiş korunur. [MOD-009](mod-009-core-admission.md)
bu geçici kontrollerin kaldırılma ve geri dönüş koşullarını tanımlar.

## İlk geçiş sırası (yalnız devralma öncesi)

1. Önce uyumluluk sürümünü dağıtın. PM satırı oluşturmaz ve mevcut V3 ayarını
   korur. Bu sürüm ilk devralma sonrasında yalnızca aynı başlangıç değerindeki
   sürüm 1 PM satırını kabul eder. Operatör değişikliği, eksik denetim kaydı
   veya değer uyuşmazlığı durumunda başlatmayı reddeder.
2. Sonra uygulama sürümünü tek yazıcı ile dağıtın. Şema 083 değişmez.
   PM başlangıç değeri mevcut PAST_MEETING_RECOVERY_ENABLED ayarından bir kez
   alınır. Kurulum ortamını, R4 kayıtlarını ve mevcut V3 kararını koruyun.
   Sağlık, yedek, modül durumu ve denetim kaydını doğrulayın.
3. İlk geçişten sonra kartı yenileyip yetkili kişinin işlem seçeneklerini
   doğrulayın. PM ve V3 için bağımsız operatör kararları gerekir. Birini
   açmak veya kapatmak diğerini kendiliğinden değiştirmez.

## Sürüm ve veri güvenliği

Core kurulumlarında [MOD-011 sözleşmesini](mod-011-core-admission.md)
uygulayın. Aşağıdaki devralma ve operatör uzlaştırma talimatları yalnızca
geçiş öncesi desteklenen sürümlere aittir; emekli anahtarı değiştirmek için
eski yazıcıya dönmeyin.

- İlk PM devralmasında önceki sürüm PM uyumluluk sürümü olmalıdır.
  İlk PM operatör değişikliğinden sonra yalnızca iki kaydı ve denetim geçmişini
  destekleyen bir sürüme dönün. [Yayın rehberindeki geri dönüş kontrolünü](production-deployment.md#migration-rollback-and-backup-policy)
  uygulayın. İlk devralmadan sonra eski PM veya V3 etkinleştirme araçlarını kullanmayın.
  Yarım kalmış bir altyapı işlemini önce kendi sürümünün kurtarma
  prosedürüyle sonuçlandırın.
- Geçmiş görüşme kaydı kapalıyken açık bir öneri diğer kararlarla çözülebilir.
  Önceki kararı, geçmiş görüşmeyi ve onay geçmişini koruyun. Başarılı bir
  isteğin tekrarı ikinci bir kayıt veya bildirim üretmez.
- İlk devralmanın hemen ardından PAST_MEETING_RECOVERY satırında başlangıç için
  ENV_TAKEOVER ve sürüm 1 beklenir. Sonraki operatör kararlarında sürüm artar,
  kaynak OPERATOR olur. Aynı değişiklik için tek MODULE_STATE_CHANGED
  kaydı bulunmalıdır. Yalnızca operatör değişiklik kaydı kalsa bile
  eksik satırı ortam ayarından yeniden üretmeyin.
- Geri yüklemede PM kapalıyken V3 açık görünüyorsa yeni sonuç işlemleri
  engellenir. Ayarları denetim geçmişiyle karşılaştırıp operatör panelinde
  uzlaştırın. Geçmiş kayıtları silmeyin.

## Pre-bridge operator screen contract

Reuse /operator/modules in registry order. Keep the module status, description
and P-01 action, then the existing P-02 ConfirmationAction with disabled and
preserved effects, cancel and confirm. Retain focus return and error recovery.
No new routes, customer controls, layout or permission.

### Local verification · 2026-12-13

Before the bridge, both PM confirmations passed keyboard and layout
checks. The bridge capture now serves a synthetic four-key response
to the real UI and checks that only Overview and Messaging are actionable.
Chrome passed at 320×720, 390×844 and 1440×900. WebKit and screen readers
were not tested in this pass.

Run these checks against an isolated PostgreSQL 17 test database. Run the
browser script after the server build. The optional old-client test requires
the pinned Git object from the MOD-005 runbook.

```sh
(cd server && npm run build && npm test -- --run tests/pm- tests/outcome-review-postgres.test.ts)
(cd web && OUTCOME_OPERATOR_CAPTURE=1 node scripts/operator-modules-capture.mjs)
node --test ops/tests/product-switch-boundary.test.mjs
```
