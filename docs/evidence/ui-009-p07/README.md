# UI-009 P-07 · Ekran durumları

14 Aralık 2026 · Yerel uygulama kabulü · [Ölçümler](results.json) · [SHA-256](SHA256SUMS) · [Tarayıcı koşucusu](../../../web/scripts/ui-009-p07-acceptance.mjs)

Kaynak `45f77c0f9868a7f2dda372b3ad499e6f01ccdc81`, main tabanı `6e15c434c56b6454d431cb8b819506c308215e55`. [#698](https://github.com/emrahozcelik/servora-med/pull/698) ayrı dokümantasyon çalışmasıdır. Bu dosya yerel ölçümleri kaydeder. Uygulama için hosted CI, merge ve production kabulü bekliyor.

## Ekranlar

| Dilim | Kaynak ve davranış | Örnek |
| --- | --- | --- |
| P-07.1 | Müşteriler ve Personel mevcut LoadingSkeleton ile yüklenir. Başarılı boş yanıt varsayılan durumun veya açık seçimin kapsamıyla sınırlıdır. | [Yükleme](chromium-phone-390-customers-loading.png) · [Tümü](webkit-phone-390-staff-all.png) · [Müşteri kapsamı](chromium-desktop-1440-customers-scope.png) |
| P-07.2 | P-05 görünümü, P-06 son uygulanmış sorgusu ve taslak ayrılır. EmptyState uygun eylemi, ResultState erişim veya tekrar durumunu sunar. | [Taslak](chromium-phone-390-jobs-edit.png) · [Geciken](chromium-desktop-1440-jobs-overdue.png) · [403](chromium-phone-390-customers-denied.png) |
| P-07.3 | Müdahale Operasyon Analizi sunucu saatini korur. Eski veri uyarısı yeni doğrulama beklenirken de sürer. Yetki kaybı eski rapor ve ayrıntıları kaldırır. | [Yenileme hatası](chromium-desktop-1440-interventions-stale.png) · [Tekrar](webkit-phone-390-interventions-retry.png) |
| P-07.4 | Müşteri ve sorumlu seçenekleri ayrı okunur. Seçili filtre korunur. Yenile yalnız personel listesini ister. | [Telefon](chromium-phone-390-customers-partial.png) · [Masaüstü](chromium-desktop-1440-customers-partial.png) |

P-03 başlığı, P-05 görünümü, P-06 filtreleri, uyarı veya sonuç, P-04 kayıtlar ve sayfalama sırasını koruyun. P-01 eylem önceliği, P-02 odak ve P-14 yaşam döngüsü geçerlidir. Mevcut rapor sunumu ve bileşenler kullanıldı. Yeni durum yönetimi veya API eklenmedi.

## Doğrulama

- Web build, bundle bütçesi ve responsive smoke geçti. 314 dosyada 4.312 test geçti. Bunlara çağrı sayıları, yeni kullanıcı ve kurum, rol ve yetki, geç yanıt, 403, taslak, filtre, sayfa ve ölçülemeyen oran ile sıfırın ayrımı dahil.
- Sentetik API ile 44/44 tarayıcı akışı geçti. Chromium yedi görünüm, Playwright WebKit dört görünüm. 55 gerçek hedef örneğinde 44 veya büyütülmüş yazıda 88 CSS px ve dokuz isabet noktası doğrulandı. 22 uzun sorguda 160 kesintisiz karakter denendi. 96 ekran görüntüsü üretildi. Tüm denetimler için eksiksiz hedef taraması yapılmadı.
- P-04 regresyonları 28/28 geçti. Müşteri sayfalama kontrolünde 36 görüntü üretildi. P-06 regresyonları 22/22 ile ilk dört dilim üzerinde geçti. Son ek değişiklikler profil hedefinin ayrılması, uyarı boşluğu ve testlerdir.
- Yeniden çalıştırmak için web dizininde Node 22 ve kurulu Playwright tarayıcılarıyla önce `npm run build`, ardından `P07_OUT=/tmp/p07-review node scripts/ui-009-p07-acceptance.mjs` çalıştırın. Mevcut kanıtların üzerine yazmayın.

## Bağımsız inceleme ve sınırlar

Hydrogen High salt okunur kaynak incelemesi `20261214-132829-hydrogen-3d14` iki olası P2 bildirdi. Personel hedefi değişirken önceki 403 durumunun taşınması düzeltildi. Dizin filtresi ve ikinci sayfa aynı kullanıcı için korunuyor. Uzun sorgularda başlık seçicisinin eşleştiği kaynak ve tarayıcı ölçümleriyle doğrulandı. İkinci inceleme `20261214-133924-hydrogen-c0ab` son commit üzerinde iki bulguyu kapattı. Açık P1/P2 yok.

P3 takip notları aşağıdadır.

- Müşterilerde metin ve filtre birlikteyse sonuç alanında yalnız aramayı temizleme bulunur. Filtreler üstteki mevcut denetimlerden düzenlenir.
- Oturum kaybında korunan veriler kaldırılır. Bazı yerel 401 mesajları 403 ile aynı görünebilir. 403 sonrasında yeniden yetkili müşteri kapsamına geçilirse personel seçenekleri de yeniden doğrulanır.
- Diğer raporlar ve kullanıcı detayları kapsam dışında. Personel ekranındaki toplu sorgu sonraki tüketici adayı olarak kaldı. Tüm rotalarda canlı oturum değişimi, pano hata varyantları ve bağımsız tekrarlar tarayıcı matrisinde tek tek denenmedi.

Gerçek cihaz, kurulu Safari, fiziksel yakınlaştırma, sanal klavye, ekran okuyucu, gerçek sunucu erişim politikaları ve production ölçülmedi. Mevcut P-12 istisnaları ve NAV-200 korunur.
