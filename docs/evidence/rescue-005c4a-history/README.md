# RESCUE-005/C4-a Geçmiş kabulü

Uygulama tabanı `4943784ab15c90cf976b1426e81bd51adfa66ae5`. Görsel ve çalışma zamanı kaynağının commit kimliği ile dosya SHA-256 değerleri ham ölçümlerde bulunur. Playwright koşuları Chromium 140.0.7339.186, `tr-TR` ve `Europe/Istanbul` kullanır. Geçmiş koşusu derlenmiş Vite paketi üzerinden gerçek uygulama girişini ve AppShell’i açar. Oturumlar, API yanıtları ve EventSource sentetiktir.

## AppShell ve etkileşim kanıtı

| Mod | Geçmiş | Aktif kuyruk |
| --- | --- | --- |
| 320 × 800 CSS px | [Geçmiş](history/screenshots/history-small-mobile.png) | [Aktif](active/screenshots/intervention-small-mobile-ready.png) |
| 390 × 844 CSS px | [Geçmiş](history/screenshots/history-standard-phone.png) | [Aktif](active/screenshots/intervention-standard-phone-ready.png) |
| 768 × 1024 CSS px | [Geçmiş](history/screenshots/history-tablet.png) | [Aktif](active/screenshots/intervention-tablet-ready.png) |
| 1440 × 900 CSS px | [Geçmiş](history/screenshots/history-desktop.png) | [Aktif](active/screenshots/intervention-desktop-ready.png) |
| %200 kök yazı boyutu | [Geçmiş](history/screenshots/history-text-200.png) · [İş bağlantısı](history/screenshots/history-text-200-action.png) | [Aktif](active/screenshots/intervention-text-200-ready.png) |
| %400 yeniden akış eşdeğeri, 320 × 225 CSS px ve DPR 4 | [Geçmiş](history/screenshots/history-reflow-400-equivalent.png) · [İş bağlantısı](history/screenshots/history-reflow-400-equivalent-action.png) | [Aktif](active/screenshots/intervention-reflow-400-equivalent-ready.png) |
| Hareket azaltma, 390 × 844 CSS px | [Geçmiş](history/screenshots/history-reduced-motion.png) | [Aktif](active/screenshots/intervention-reduced-motion-ready.png) |

- Yedi boyutta sayfa genişliği görünüm alanına sığdı. Etkin görünümde ölçülen etkileşim hedefleri en az 44 × 44 CSS px. %200 yazı boyutu 16 px’ten 32 px’e çıktı. [Geçmiş ölçümleri](history/measurements.json) · [Aktif kuyruk ölçümleri](active/measurements.json)
- Tarih girişleri ve tekerleğin onay düğmesi dar, standart, büyütülmüş ve kısa görünümde ölçüldü. Tekerlek 44 px seçim satırını koruyarak 400 px’te üç, 256 px’te bir görünür satıra geçer. [Standart telefon](history/screenshots/history-standard-phone-wheel.png) · [%200 metin](history/screenshots/history-text-200-wheel.png) · [Kısa görünüm](history/screenshots/history-reflow-400-equivalent-wheel.png)
- Görünüm oklarla odaklanır ve Enter/Space ile etkinleşir. Tarih taslağı yalnız Uygula ile okunur. Filtre yenilemede kalır, kuruluş saat dilimi başlangıç yanıtından gelir ve Bugün seçimi yerel gece yarısından sonra ilerler. İş detayından dönüş ilk sayfayı tekrar okur. Kayda ya da boş durum mesajına odaklanır.
- [İlk yükleme](history/screenshots/history-loading.png), [boş aralık](history/screenshots/history-empty.png), [geçersiz tarih](history/screenshots/history-invalid-range.png), [ilk okuma hatası](history/screenshots/history-error.png), [devam sayfası hatası](history/screenshots/history-append-error.png), [süresi dolan cursor](history/screenshots/history-stale.png), [geri yükleme düğmesi ve mobil 25 kayıt](history/screenshots/history-pagination-phone.png), [realtime sonrası bayat okuma](history/screenshots/history-realtime-stale.png) ve [erişim kaybı](history/screenshots/history-forbidden.png) farklı durumlar olarak ölçüldü. Görünüm değişimi bekleyen devam isteğini iptal etti.
- 390 × 844 görünümünde aktif kuyruğun ilk iş bağlantısı alt navigasyonun üzerinde kaldı. Jobs paneli 62 px, ilk işin başlangıcı 405,59 px, bitişi 743,33 px. Önceki ve yeni Jobs panel görüntüsünün SHA-256 değeri eşleşti. [Aday](jobs/screenshots/jobs-panel-baseline-phone.png) · [005/B başlangıç kaydı](../rescue-005b-intervention-center/jobs-baseline/screenshots/jobs-panel-baseline-phone.png)

## PostgreSQL ve kapsam

Aynı izole PostgreSQL 17.11 ortamında 1.200 ve 12.000 sentetik iş ile 1/31 günlük aralıklar ölçüldü. C1 ile C4-a arasında bütün örneklerde kohort sayısı ve dönen sayfa boyutu eşleşti. Sorgu, bağlam birleştirmelerini sınırlandırılmış sayfadan sonra aynı PostgreSQL snapshot’ında yapıyor. 12.000 iş, 31 gün ve 100 sonuç için ilk sayfa p95’i 44,43 ms’den 47,21 ms’ye, devam sayfası 45,62 ms’den 46,93 ms’ye çıktı. En büyük aday JSON yanıtı 105.551 bayt. Test sıcak yerel veritabanında gerçekleşti. [C1 ve C4-a ham plan özetleri](postgres-measurements.json) · [Ortak ölçüm betiği](../rescue-005c1-history/benchmark.mjs)

| IC | Yerel karar |
| --- | --- |
| IC-01 | PASS, etkin kuyruk ve C1 PostgreSQL roller, işçi ve intent vakaları. |
| IC-02 | PASS, aktif iş/vaka ve geçmiş kayıt sayısı ayrı, aynı işte birden fazla geçmiş satırı var. |
| IC-03 | PASS, mevcut risk sırasına ilişkin hedefli PostgreSQL testleri. |
| IC-04 | PASS, sınırlı projeksiyon, sentetik önce/sonra plan ve yanıt boyutu. |
| IC-05 | PASS, C1 cursor paritesi, sorgu iptali, sayfanın korunması ve yeniden başlatma. |
| IC-06 | PASS, mevcut aktif zaman sınırı ve etkin okuma davranışı. |
| IC-07 | PASS, yönetim ve tenant kapsamı, pasif ve eksik kişi bağlamı, özel metin dışlama. |
| IC-08 | PASS, çekirdek rota, yönetim erişimi, modül bayrakları ve Jobs önizleme regresyonu. |
| IC-09 | PASS, aktif kuyruğun yedi modu ve hâlâ erişilebilir ilk iş bağlantısı. |
| IC-10 | PASS, kanonik iş detayı, tek mevcut karar formu ve geri dönüş. Yazım sözleşmesi için 005/B kanıtı geçerli. |
| IC-11 | PASS yerel, yedi Geçmiş ve Aktif AppShell modu, tekerlek ve sayfalama etkileşimi. Ekran okuyucu ve fiziksel cihazlar bu kapsamda denenmedi. |
| IC-12 | DEFERRED, nedensel takip C2/C3/C4-b kapsamı. |
| IC-13 | PASS, kuruluş günü, ters ve 31 gün üstü aralıklar, sayfalama, aktörler ve nötr kayıt etiketleri. |
| IC-14 | PASS yerel, mevcut C1 olayları üzerinde salt okunur kapsam. Hosted CI, PR kontrollerinden izlenir. |

C4-a uygulanabilirlik kaydı:

| Kriter | Sonuç |
| --- | --- |
| MF-01 | PASS, aktif kuyruktan ulaşılan tek mevcut karar formu ve Geçmiş’in salt okunur detay bağlantısı. |
| MF-02 | N/A, öneri uygunluğu ve sıralaması 005/B form regresyonlarında ele alındı. |
| MF-03 | N/A, karar alanı ve payload mevcut formun kapsamı. |
| MF-04 | PASS, C1 JOB-012 aktör ve halef kayıtları tarihsel olarak korundu. Karar gönderimi 005/B kapsamı. |
| MF-05 | N/A, atomik personel/zaman değişikliği mevcut komutun kapsamı. |
| MF-06 | N/A, C4-a’nın ağ çağrıları salt okunur. |
| MF-07 | PASS, Geçmiş nötr alındı, reddedildi ve düzeltme sonucunu ayırır. |
| MF-08 | N/A, nötr talep kapatma komutu mevcut formun kapsamı. |
| MF-09 | N/A, terminal iş, takip ve satış kısıtları mevcut komutların kapsamı. |
| MF-10 | PASS, okumada hata, bayatlık, erişim kaybı ve odak dönüşü. Yazma makbuzu 005/B form regresyonu. |
| MF-11 | PASS, yedi mod, tarih doğrulaması ve açık tekerlek. |
| MF-12 | PASS, dokunma hedefleri ve kaydırma, ilk aktif iş bağlantısı ve Jobs taban çizgisi. |
| MF-13 | PASS, sentetik yönetim/personel AppShell erişimi ile gerçek PostgreSQL tenant ve rol doğrulaması. |
| MF-14 | PASS yerel, kaynak SHA, ham ölçümler ve bağımsız incelemeler. Hosted CI PR kontrollerinde. |

R-A07 ve R-A09’un geçmişteki karşılıkları, C1 JOB-012 kaydında ve nötr talep sonucunda doğrulandı. R-A05/06/08/10/11 mevcut komut yazımlarının kapsamı. UI-F04, UI-F06, UI-F10, UI-F11 ve UI-F12’nin C4-a ile ilgili kısmı geçmiş sonuçları, tarih doğrulaması/403, nötr kapanış, ölçülen erişilebilirlik ve realtime bayatlık üzerinden doğrulandı. UI-F01/02/03/05/07/08/09 yazma geri bildirimi mevcut karar formu kapsamı. Arşiv ve birleştirme için güncel CRM veri modeli ayrı kayıt durumu içermiyor. Kapsam mevcut tenant kaydını doğrular ve başka müşteriyi tahmin etmez.

## Bağımsız inceleme

Kaynak incelemesinden sonra tarihsel aktör seçimi, görünür nötr ton, episode dönüş anahtarı ve kuruluş günü düzeltildi. İkinci görsel inceleme, kısa tekerleğin kullanılabildiğini, 25 kayıt sonundaki sayfalama hatasında eylemin görünür kaldığını ve güncel veri etiketlerinin açık olduğunu doğruladı. Karar **SHIP**. %200 metinde tekerleğin iki footer etiketi satıra sarıyor ve ikisine de erişilebiliyor. %400 yeniden akış CSS görünüm alanı eşdeğeriyle ölçüldü.

## Tekrar üretim

```sh
cd web
npm run build
RESCUE_005C4A_HISTORY=1 FLEET_EVIDENCE_DIR=/tmp/c4a-history node scripts/rescue-005b-intervention-acceptance.mjs
FLEET_EVIDENCE_DIR=/tmp/c4a-active node scripts/rescue-005b-intervention-acceptance.mjs
RESCUE_005B_BASELINE_ONLY=1 FLEET_EVIDENCE_DIR=/tmp/c4a-jobs node scripts/rescue-005b-intervention-acceptance.mjs
```

```sh
cd server
npm run build
npm test -- --run tests/intervention-history-races-postgres.test.ts tests/intervention-history-postgres.test.ts tests/intervention-queue-postgres.test.ts tests/intervention-queue.test.ts
node --env-file=.env ../docs/evidence/rescue-005c1-history/benchmark.mjs
```
