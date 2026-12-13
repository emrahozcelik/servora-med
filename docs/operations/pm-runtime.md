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

## Operator screen contract

Reuse /operator/modules in registry order. Keep the module status, description
and P-01 action, then the existing P-02 ConfirmationAction with disabled and
preserved effects, cancel and confirm. Retain focus return and error recovery.
No new routes, customer controls, layout or permission.
