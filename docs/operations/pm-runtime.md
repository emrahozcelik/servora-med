# MOD-006 · Geçmiş görüşme kaydı

## Sürüm sırası

1. Önce uyumluluk sürümünü dağıtın. PM satırı oluşturmaz ve mevcut V3 ayarını
   korur. Bu sürüm ilk devralma sonrasında yalnızca aynı başlangıç değerindeki
   sürüm 1 PM satırını kabul eder. Operatör değişikliği, eksik denetim kaydı
   veya değer uyuşmazlığı durumunda başlatmayı reddeder.
2. Sonra uygulama sürümünü tek yazıcı ile dağıtın. Şema 083 değişmez.
   PM başlangıç değeri mevcut PAST_MEETING_RECOVERY_ENABLED ayarından bir kez
   alınır. Kurulum ortamını, R4 kayıtlarını ve mevcut V3 kararını koruyun.
   Sağlık, yedek, modül durumu ve denetim kaydını doğrulayın.
3. Operatör panelinde Modüller bölümünden Geçmiş görüşme kaydı ayarını yönetin.
   V3 açıksa önce V3 için ayrı bir kapatma kararı gerekir. Bekleyen kayıt
   varsa tamamlanmasını veya süresinin dolmasını bekleyin. Yeniden açarken
   önce PM, ardından gerekiyorsa V3 açılır. Kartı yenileyerek yetkili kişinin
   işlem seçeneklerini kontrol edin.
4. İlk PM değişikliğinden sonra yalnızca PM durumunu veritabanından okuyan
   sürüme dönün. Geri yüklemede trafiği açmadan önce modül ve denetim
   kayıtlarını, bağımlılıkları ve bekleyen işlemleri birlikte doğrulayın.
   Eski betiği çalıştırmayın, satır silmeyin ve ortamı yeniden mühürlemeyin.

## Sürüm ve veri güvenliği

- Uygulama sürümünden önceki son sürüm uyumluluk sürümü olmalıdır. İlk
  devralmadan sonra eski PM veya V3 etkinleştirme araçlarını kullanmayın.
  Yarım kalmış bir altyapı işlemini önce kendi sürümünün kurtarma
  prosedürüyle sonuçlandırın.
- Geçmiş görüşme kaydı kapalıyken açık bir öneri diğer kararlarla çözülebilir.
  Önceki kararı, geçmiş görüşmeyi ve onay geçmişini koruyun. Başarılı bir
  isteğin tekrarı ikinci bir kayıt veya bildirim üretmez.
- Şema kontrolünden sonra PAST_MEETING_RECOVERY satırında başlangıç için
  ENV_TAKEOVER ve sürüm 1 beklenir. Sonraki operatör kararlarında sürüm artar,
  kaynak OPERATOR olur. Aynı değişiklik için tek MODULE_STATE_CHANGED
  kaydı bulunmalıdır. Eksik satırı ortam ayarından yeniden üretmeyin.
- Geri yüklemede PM kapalıyken V3 açık görünüyorsa yeni sonuç işlemleri
  engellenir. Ayarları denetim geçmişiyle karşılaştırıp operatör panelinde
  uzlaştırın. Geçmiş kayıtları silmeyin.

## Operator screen contract

Reuse /operator/modules in registry order. Keep the module status, description
and P-01 action, then the existing P-02 ConfirmationAction with disabled and
preserved effects, cancel and confirm. Retain focus return and error recovery.
No new routes, customer controls, layout or permission.

### Local verification · 2026-12-13

The Chromium capture uses the real registry and UI with synthetic operator
responses. At 320×720, 390×844 and 1440×900 both PM confirmations fit without
scrolling. Space opened each dialog, Escape closed it and focus returned to
the switch. The script checks the action bounds as well as horizontal overflow.
WebKit and screen readers were not tested in this pass.

Run these checks against an isolated PostgreSQL 17 test database. Run the
browser script after the server build. The optional old-client test requires
the pinned Git object from the MOD-005 runbook.

```sh
(cd server && npm run build && npm test -- --run tests/pm- tests/outcome-review-postgres.test.ts)
(cd web && OUTCOME_OPERATOR_CAPTURE=1 node scripts/operator-modules-capture.mjs)
node --test ops/tests/product-switch-boundary.test.mjs
```
