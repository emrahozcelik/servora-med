# UI-009 P-07 · Ekran durumları

14 Aralık 2026 · Yerel uygulama kabulü · [Ölçümler](results.json) · [SHA-256](SHA256SUMS) · [Tarayıcı koşucusu](../../../web/scripts/ui-009-p07-acceptance.mjs)

İlk kabul kaynağı `45f77c0f9868a7f2dda372b3ad499e6f01ccdc81`, main tabanı `6e15c434c56b6454d431cb8b819506c308215e55`. [#698](https://github.com/emrahozcelik/servora-med/pull/698) ayrı dokümantasyon çalışmasıdır. Bu dosya yerel ölçümleri kaydeder. [Uygulama PR’ı #699](https://github.com/emrahozcelik/servora-med/pull/699) hosted CI sonuçlarını taşır. Merge ve production ayrı karar bekliyor.

## Ekranlar

| Dilim | Kaynak ve davranış | Örnek |
| --- | --- | --- |
| P-07.1 | Müşteriler ve Personel mevcut LoadingSkeleton ile yüklenir. Başarılı boş yanıt varsayılan durumun veya açık seçimin kapsamıyla sınırlıdır. | [Yükleme](chromium-phone-390-customers-loading.png) · [Tümü](webkit-phone-390-staff-all.png) · [Müşteri kapsamı](chromium-desktop-1440-customers-scope.png) |
| P-07.2 | P-05 görünümü, P-06 son uygulanmış sorgusu ve taslak ayrılır. EmptyState uygun eylemi, ResultState erişim veya tekrar durumunu sunar. | [Taslak](chromium-phone-390-jobs-edit.png) · [Geciken](chromium-desktop-1440-jobs-overdue.png) · [403](access/chromium-phone-390-customers-denied.png) |
| P-07.3 | Müdahale Operasyon Analizi sunucu saatini korur. Eski veri uyarısı yeni doğrulama beklenirken de sürer. Yetki kaybı eski rapor ve ayrıntıları kaldırır. | [Yenileme hatası](chromium-desktop-1440-interventions-stale.png) · [Tekrar](webkit-phone-390-interventions-retry.png) |
| P-07.4 | Müşteri ve sorumlu seçenekleri ayrı okunur. Seçili filtre korunur. Yenile yalnız personel listesini ister. | [Telefon](chromium-phone-390-customers-partial.png) · [Masaüstü](chromium-desktop-1440-customers-partial.png) |

P-03 başlığı, P-05 görünümü, P-06 filtreleri, uyarı veya sonuç, P-04 kayıtlar ve sayfalama sırasını koruyun. P-01 eylem önceliği, P-02 odak ve P-14 yaşam döngüsü geçerlidir. Mevcut rapor sunumu ve bileşenler kullanıldı. Yeni durum yönetimi veya API eklenmedi.

## Doğrulama

- Web build, bundle bütçesi ve responsive smoke geçti. 314 dosyada 4.312 test geçti. Bunlara çağrı sayıları, yeni kullanıcı ve kurum, rol ve yetki, geç yanıt, 403, taslak, filtre, sayfa ve ölçülemeyen oran ile sıfırın ayrımı dahil.
- Sentetik API ile 44/44 tarayıcı akışı geçti. Chromium yedi görünüm, Playwright WebKit dört görünüm. 55 gerçek hedef örneğinde 44 veya büyütülmüş yazıda 88 CSS px ve dokuz isabet noktası doğrulandı. 22 uzun sorguda 160 kesintisiz karakter denendi. 96 ekran görüntüsü üretildi. Tüm denetimler için eksiksiz hedef taraması yapılmadı.
- P-04 regresyonları 28/28 geçti. Müşteri sayfalama kontrolünde 36 görüntü üretildi. P-06 regresyonları 22/22 ile ilk dört dilim üzerinde geçti. Son ek değişiklikler profil hedefinin ayrılması, uyarı boşluğu ve testlerdir.
- Yeniden çalıştırmak için web dizininde Node 22 ve kurulu Playwright tarayıcılarıyla önce `npm run build`, ardından `P07_OUT=/tmp/p07-review node scripts/ui-009-p07-acceptance.mjs` çalıştırın. Mevcut kanıtların üzerine yazmayın.

## Bağımsız inceleme ve sınırlar

Hydrogen High salt okunur kaynak incelemesi `20261214-132829-hydrogen-3d14` iki olası P2 bildirdi. Personel hedefi değişirken önceki 403 durumunun taşınması düzeltildi. Dizin filtresi ve ikinci sayfa aynı kullanıcı için korunuyor. Uzun sorgularda başlık seçicisinin eşleştiği kaynak ve tarayıcı ölçümleriyle doğrulandı. İkinci inceleme `20261214-133924-hydrogen-c0ab` `45f77c0` üzerinde iki bulguyu kapattı.

## #699 · Oturum kaybı ve sorgu geçişi

Ürün incelemesi 401 davranışını P2 olarak yeniden sınıflandırdı. Düzeltme kaynağı [8e13210](https://github.com/emrahozcelik/servora-med/commit/8e1321031a947ed08fdc522939b6b2f32900a0ab), main tabanı `8ffca759b24c6ddb089ef9d0efe35bd1c85d1852`.

- Müşteri listesi ve sorumlu seçenekleri, iş listesi ve panosu, personel dizini ve müdahale raporunda geçerli okumanın 401 yanıtı korunan görünümü kaldırır. Mevcut `useIdentityRevalidation` oturumu yeniden kontrol eder. Kimlik uç noktası da 401 döndürürse giriş ekranı açılır. Kimlik doğrulanır veya kontrol geçici olarak başarısız olursa kullanıcı yeniden okumayı seçebilir. Otomatik işlem tekrarı yoktur.
- 403 ilgili kaynakla sınırlıdır. Sorumlu seçeneklerine erişim kaybı, erişime açık müşterileri gizlemez. Rapor yenilemesinde erişim kaybı eski ölçümleri ve değerlendirme zamanını kaldırır.
- React Profiler ile pasif etkilerden önce DOM örneklendi. Müşteride şehir, arama, ikinci sayfa ve işlerde arama, ikinci sayfa, pano araması için `05ae24a` üzerinde 6/6 geçişte ilk örnek önceki sonucu içeriyordu. Sorgu anahtarıyla eşleştirme sonrasında 6/6 geçti. Fiziksel ekranda görünme süresi ölçülmedi.
- Build, bundle bütçesi, 314 dosyada 4.323 test, 44 P-07 akışı ve 14 Chromium oturum senaryosu geçti. [Oturum koşucusu](../../../web/scripts/ui-009-p07-session.mjs) için web dizininde Node 22 ile build sonrasında `node scripts/ui-009-p07-session.mjs` çalıştırılır. API yanıtları sentetiktir.
- İlk kanıtların 97 dosyalık manifesti doğrulandı. Yeni ölçüm JSON’u ve 88/96 görüntü birebir eşleşti. Yedi Chromium görüntüsünde renk kanalı başına en çok bir seviye fark görüldü. Bir WebKit görüntüsünde ilk kayıtta boş görünen sol menü logo alanı doluydu. Sonuç alanı aynı kaldı.
- Hydrogen High bağımsız salt okunur incelemesi `20261214-144610-hydrogen-adee`, `8e13210` kaynak ve test farkında açık P1/P2 bildirmedi. Testler ayrıca yerel olarak çalıştırıldı.

## #699 · Son görsel kontrol

[İlk düzeltmenin CI koşusunda](https://github.com/emrahozcelik/servora-med/actions/runs/49279213239) C2 müşteri hatası kontrolü iki genişlikte başarısız oldu. Personel seçeneklerinin uyarı stili yanlışlıkla tüm ResultState içeriklerine uygulanıyordu. [2d3f071](https://github.com/emrahozcelik/servora-med/commit/2d3f0717b3b045a40561c1cc570db82e457d3628) ile ortak kural main’deki haline döndü. Mevcut C2 kontrolleri değişmedi. İlk arşiv korundu. Güncel erişim görüntüleri [ayrı manifestte](access/SHA256SUMS).

| Chromium · yönetici | 390 × 844 | 1440 × 900 |
| --- | --- | --- |
| Oturumu yeniden kontrol etme | [401](access/customers-401-390.png) | [401](access/customers-401-1440.png) |
| Kaynağa erişim engeli | [403](access/chromium-phone-390-customers-denied.png) | [403](access/chromium-desktop-1440-customers-denied.png) |
| C2 müşteri okuma hatası | [Sol kenar 16 px](access/customers-error-manager-390x844-viewport.png) | [Sol kenar 312 px](access/customers-error-manager-1440x900-viewport.png) |

- Seçici düzeltmesinden sonra yerel `C2_CAPTURE_DIR=/tmp/p07-c2 npm run smoke:c2` ile 116/116 geçti. Yukarıdaki C2 görüntüleri bu koşudandır. Sonraki renk değişikliği yalnız 401 ve müşteri 403 açıklamalarına uygulanır.
- Son kaynakta build, bundle bütçesi, 166 hedefli test, 44/44 tarayıcı akışı ve 14/14 oturum senaryosu geçti. `P07_SESSION_OUT=/tmp/p07-session node scripts/ui-009-p07-session.mjs` Chromium’da iki genişlikte odaklı tekrar düğmesinin en az 44 × 44 px olduğunu ve yatay taşma olmadığını doğrular. 390 px görüntülerinde erişim açıklamalarının metin ve zemin örnekleri #4a545d ve #fbfcfd, yaklaşık 7,52:1.
- Playwright 1.55.1, tr-TR, Europe/Istanbul, oturum ve P-07 koşucularında sentetik 2026-11-05T06:00:00Z. Son ölçüm JSON’u ilk arşivle aynı. Salt okunur Hydrogen High incelemesi `20261214-151209-hydrogen-c40b` son farkta açık P1/P2 bildirmedi.

## Sonraki tüketiciler ve açık kabul sınırları

- Müşterilerde metin ve filtre birlikteyse sonuç alanında yalnız aramayı temizleme bulunur. Filtreler üstteki mevcut denetimlerden düzenlenir.
- Diğer raporlar ve kullanıcı detayları kapsam dışında. Personel ekranındaki toplu sorgu sonraki tüketici adayı olarak kaldı. Tüm rotalarda canlı oturum değişimi, pano hata varyantları ve bağımsız tekrarlar tarayıcı matrisinde tek tek denenmedi.

Gerçek cihaz, kurulu Safari, fiziksel yakınlaştırma, sanal klavye, ekran okuyucu, gerçek sunucu erişim politikaları ve production ölçülmedi. Mevcut P-12 istisnaları ve NAV-200 korunur.
