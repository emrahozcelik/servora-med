# PEOPLE-002 · PL-D6 saklama süreleri karar taslağı

18 Aralık 2026 · **Yetkilendirme modelini ürün sahibi onayladı. S1–S7 süreleri için kurum onayı ve hukuki değerlendirme bekleniyor.**

Bu taslak [PL-D5 envanterindeki](2026-12-16-pl-d5-data-inventory.md) açık süreleri önerir. [PL-D5 kararları](../../DECISIONS.md) geçerliliğini korur. Taslak, üretimde sorgu, silme, dağıtım veya gerçek ad arşivine erişim yetkisi vermez.

## Süreler ve sürenin sonunda yapılacak işlem

| Grup | Başlangıç | Önerilen süre | Süre sonunda |
| --- | --- | --- | --- |
| S1 · Olağan iş mesajları | Gönderim | 2 yıl | Ticari yazışma ve geçerli istisna kontrolünden sonra mesajı ve kapsamdaki kopyalarını sil. |
| S2 · Gizli yönetici notları | Notun oluşturulması | 1 yıl | Erişimi kapat ve notu sil. Düzenleme süreyi yenilemez. |
| S3 · Denetim ve etkinlik kayıtlarındaki kişisel alanlar | Olay | 1 yıl | Gereksiz kişisel alanları ayıkla. Yetkili denetim için gerekli kod, işlem türü, tarih, kayıt kimliği ve sonucu koru. Adres rezervasyonu, geri yükleme ve imha kanıtı için aşağıdaki özel kuralları uygula. |
| S4 · Tekrar deneme yanıtları ve işlem istekleri | İlk istek | 24 saat | Kişisel içerikleri temizle. Tekrarı önleyen asgari işlem anahtarını ve gerekli sonucu mevcut işlem sözleşmesi boyunca koru. |
| S4 · Gerçek zamanlı olaylar | Olay | 7 gün | Geçici olay kopyalarını kaldır. |
| S4 · Uygulama hata günlükleri | Kayıt zamanı | 30 gün | Süresi dolan kayıtları sil. |
| S4 · Güvenlik ve saldırı inceleme günlükleri | Kayıt zamanı | 90 gün | Açık inceleme için belgelenmiş istisnaları ayır, kalan kayıtları sil. |
| S5 · İndirilen rapor kopyaları | İndirme | 30 gün | Yetkili alıcıdan silme veya yenileme teyidi al. İndirilen dosyanın uzaktan silinmesi garanti edilemez. |
| S6 · Yedekler | Yedek oluşturma | Son 7 günlük, 4 haftalık ve 6 aylık geri yükleme noktası. Elle alınan ve geri yükleme öncesi yedekler 30 gün. | [Mevcut yedekleme sözleşmesini](../operations/backup-recovery/archive-and-storage-contract.md) uygula. Fiziksel kopyaların ve kilitlerin durumunu ayrıca doğrula. |
| S7 · Bağımsız temizlik ve adres tahsisi kayıtları | Değişikliğin kesinleşmesi | En az 3 yıl ve ilişkili son geri yüklenebilir kopya sona erene kadar, hangisi daha geçse | Operatör tüm bağımlı kopyaların sona erdiğini doğrulamadan kayıtları ve doğrulama için gerekli anahtarları kaldırma. |

Süreler ayrılış tarihinde yeniden başlamaz. Ayrılış anında profil temizliği, erişim iptali ve ayrılış işleminin kapsadığı uygulama kopyalarının temizlenmesi bu süreleri beklemez. Serbest metin ve iş kanıtları ayrı değerlendirilir. Kilitli yedekler S6 ve S7 kapsamında ele alınır. Geçmiş iş bağlantıları ve rapor toplamları korunur. Sabit kodla ilişkilendirilebilen kayıtlar kişisel veri içerebilir.

## Özel yükümlülükler ve istisnalar

- **Ticari yazışmalar.** [TTK m. 82](https://www.mevzuat.gov.tr/MevzuatMetin/1.5.6102.htm) kapsamına giren yazışmaları ve ilgili belgeleri S1 ve S5 temizliğinden önce ayır. Ticari yazışmalar için 10 yıl, yazışmanın yapıldığı takvim yılının sonunda başlar. Örneğin 18 Aralık 2026 tarihli bir ticari yazışma 31 Aralık 2036 sonuna kadar korunur. Sınıflandırması belirsiz kayıtları silmeden önce sorumluya ilet.
- **Canlı adres rezervasyonu ve BR7.** S3 kapsamında bir yıl dolduğunda, denetim kayıtlarındaki `addressDigest`, `addressReservationVersion`, `alias` ve `reassignEmailFromUserId` alanlarını otomatik silme. Rezervasyon, tahsis geçmişi veya BR7 geri yükleme doğrulaması bu alanlara bağlı olduğu sürece erişimi kısıtlayarak koru. S7 bağımsız kurtarma kayıtlarını kapsar. S7 süresinin dolması canlı kaydı silme yetkisi vermez.
- **İmha kanıtı.** [İmha Yönetmeliği m. 7/3](https://www.kvkk.gov.tr/Icerik/5441/KISISEL-VERILERIN-SILINMESI-YOK-EDILMESI-VEYA-ANONIM-HALE-GETIRILMESI-HAKKINDA-YONETMELIK) uyarınca silme, yok etme ve anonimleştirme işlemlerinin kaydını işlemden itibaren en az 3 yıl koru. S3 temizliği bu kanıtı bozmamalı. S7 kapsamındaki diğer tahsis kayıtlarına aynı alt sınırı uygulamak kurum önerisidir.
- **Süreli istisna.** Uyuşmazlık veya özel yükümlülük için yalnız ilgili kayıtları ayır. Gerekçe, kapsam, yetkili, bitiş veya gözden geçirme tarihi ve erken sona erme koşulunu kaydet. Gerekçe kalkınca ilk başlangıç tarihine göre tekrar değerlendir. Gerçek ad eşleştirmesi kapalı kalır. Yeni bir karar alınmadan ve PL-D5.1 ile PL-D5.6 koşulları karşılanmadan arşiv erişimi açılamaz.

## Kurumdan beklenen tek karar listesi

1. S1–S7 sürelerini ve başlangıçlarını doğrulayın veya değişecek satırları belirtin. S6 için operatör fiziksel saklama ve kilit sürelerini de doğrulasın.
2. Varsa istisnaların kapsamını, gerekçesini, bitiş tarihini ve erken sona erme koşulunu bildirin. İstisna yoksa bunu belirtin.
3. Kurum adına saklama ve istisna kararlarını verecek ADMIN ile yedekleme ve geri yüklemeyi yürütecek sistem operatörünü belirleyin. [Onaylanan model](../../DECISIONS.md#pl-d6--retention-authority-and-archive-access) kapsamında kimseye gerçek ad arşivi erişimi verilmeyecek.

## Onaydan sonra uygulama sırası

1. İzole ortamda sentetik verilerle salt okunur etki raporu üret. Her grup için süre sınırının hemen öncesini, sınır anını, istisnanın sona ermesini ve ikinci çalıştırmada aynı sonucun alınmasını sına.
2. S3 temizliğinden sonra bir yıldan eski adres rezervasyonunun izinsiz tahsisi engellediğini ve BR7 doğrulamasının çalıştığını sına. S4 için mükerrer işlem ve kayıp yanıt senaryolarını, S6–S7 için üç yılı aşan fiziksel kopyayı ve eksik kurtarma kaydında açılışın engellendiğini doğrula. Geçmiş kimlik bağlantıları ve iş toplamlarında fark sıfır olmalı.
3. Ayrı uygulama onayından sonra günlük süre kontrolünü planla. İmha kanıtında silinen içeriği saklama. Eski pasif hesapların tek seferlik temizliği PL-D5.5 kapsamında ayrı kalır.

## PL-D6 · Kalıcı testler

- [S1–S7 testi](../../server/tests/pl-d6-retention-postgres.test.ts) 84 sentetik örneği iki kez salt okunur işlemlerde sınıflandırır. 62 örnekte uygulama tabloları, dış günlükler, indirilen dosyalar ve bağımsız kayıtlar için kalan 22 örnekte sentetik kaynak kullanılır. Beklenen sonuçlar sorguya verilmez. Süreler yalnızca testlerde modellenir.
- [Ayrılış testi](../../server/tests/staff-offboarding-postgres.test.ts) ilk yanıtı kullanmadan aynı anahtarla yarışan isteğin kilitte beklediğini, 24 saat sonrasında tekrarların aynı sonucu aldığını ve farklı içerikle anahtar kullanımının reddedildiğini denetler.
- Sunucu derlemesinden sonra izole test veritabanıyla `server` dizininde `npm test -- --run pl-d6-retention-postgres staff-offboarding-postgres` çalıştırın. Ayrı [BR7 fiziksel geri yükleme testi](../operations/backup-recovery/br7-restore-cli.md) için depo kökünde `bash ops/tests/people-archive.sh` çalıştırın. Bu testler otomatik imha başlatmaz.
