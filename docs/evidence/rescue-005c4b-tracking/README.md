# RESCUE-005/C4-b Yanıt beklenenler

Main tabanı `2077777dc1d0a8cd84f003ff3a798fbd7bdc6390` ([#569 main CI](https://github.com/emrahozcelik/servora-med/actions/runs/46836834633)).
Takip ve Jobs paneli ölçümü `39ad84e1663e30cc7775fe16f4afb79fdece2f4d`
kaynağından alındı. Geçmiş ve aktif kuyruk ölçümleri
`a832dda97028d51bc788f4d5d1b89d6eb9fc8a72` kaynağından. Ham kayıtlar kaynak
dosya SHA-256 değerlerini taşır. Chromium 140.0.7339.186, `tr-TR`,
`Europe/Istanbul` ve 30 Kasım 2026 sabit saati kullanıldı. Takip ve Geçmiş
derlenmiş Vite paketi üzerinden gerçek uygulama girişini ve AppShell’i açar.
Aktif kuyruk regresyonu mevcut Vite geliştirme koşusunu kullanır.
Oturumlar, API ve EventSource sentetik. Production HOLD.

## AppShell kayıtları

| Mod | Yanıt beklenenler | Geçmiş | Aktif kuyruk |
| --- | --- | --- | --- |
| 320 × 800 CSS px | [Ekran](tracking/screenshots/tracking-small-mobile.png) | [Ekran](history/screenshots/history-small-mobile.png) | [Ekran](active/screenshots/intervention-small-mobile-ready.png) |
| 390 × 844 CSS px | [Ekran](tracking/screenshots/tracking-standard-phone.png) | [Ekran](history/screenshots/history-standard-phone.png) | [Ekran](active/screenshots/intervention-standard-phone-ready.png) |
| 768 × 1024 CSS px | [Ekran](tracking/screenshots/tracking-tablet.png) | [Ekran](history/screenshots/history-tablet.png) | [Ekran](active/screenshots/intervention-tablet-ready.png) |
| 1440 × 900 CSS px | [Ekran](tracking/screenshots/tracking-desktop.png) | [Güncel iş başlığı](history/screenshots/history-desktop.png) | [Ekran](active/screenshots/intervention-desktop-ready.png) |
| %200 kök yazı | [Ekran](tracking/screenshots/tracking-text-200.png) · [İş bağlantısı](tracking/screenshots/tracking-text-200-action.png) | [Ekran](history/screenshots/history-text-200.png) | [Ekran](active/screenshots/intervention-text-200-ready.png) |
| %400 eşdeğeri, 320 × 225 CSS px ve DPR 4 | [Ekran](tracking/screenshots/tracking-reflow-400-equivalent.png) · [İş bağlantısı](tracking/screenshots/tracking-reflow-400-equivalent-action.png) | [Ekran](history/screenshots/history-reflow-400-equivalent.png) | [Ekran](active/screenshots/intervention-reflow-400-equivalent-ready.png) |
| Azaltılmış hareket | [Ekran](tracking/screenshots/tracking-reduced-motion.png) | [Ekran](history/screenshots/history-reduced-motion.png) | [Ekran](active/screenshots/intervention-reduced-motion-ready.png) |

Takip ekranı yedi modda etkileşim hedefleri için en az 44 × 44 CSS px ölçtü.
320 px ve %200 metinde sekmeler satıra sarıldı. Ok tuşları odağı taşıdı,
Enter ve Space görünümü açtı. Devam isteği görünüm değişince iptal oldu.
Takip sayacının ilk ve devam sayfalarında sunucu sırası korundu.

[İlk yükleme](tracking/screenshots/tracking-loading.png),
[boş liste](tracking/screenshots/tracking-empty.png),
[ilk okuma hatası](tracking/screenshots/tracking-error.png),
[devam hatası](tracking/screenshots/tracking-append-error.png),
[devam sayfası](tracking/screenshots/tracking-continuation.png),
[bayat okuma](tracking/screenshots/tracking-realtime-stale.png),
[süresi dolan cursor](tracking/screenshots/tracking-cursor-expired.png) ve
[erişim kaybı](tracking/screenshots/tracking-forbidden.png) ayrı ayrı doğrulandı.
Cursor süresi dolunca yenileme eylemi sayfalama kontrolünün yerinde kaldı ve
klavye odağını korudu. Son devam sayfasında odak ilk eklenen iş bağlantısına
geçti. Yenileme sayfalama düğmesini kaldırdığında odak liste başlığına veya
boş durum mesajına geçti. Kullanıcı istek sürerken odağı başka yere taşıdıysa
orada kaldı. Sunucu zamanı sınırında yalnız bir ilk sayfa okundu.
Job Detail dönüşünde yalnız takip ilk sayfası okundu. İş listeden çıktıysa
boş durum mesajı odaklandı.

Devam sayfasındaki ikinci kartta önceki planın tarih ve saati, yeni zaman
kararı ve zincir eki tek bir metin eşleşmesiyle doğrulandı. 390 × 844
görünümünde kartın iki ucu da sabit gezinme elemanlarından bağımsız olarak
görülebilir durumdayken ekran kaydı alındı.

Geçmiş’te güncel başlık, olay kartının tarihsel başlığından çıkarıldı ve
güncel kayıt alanında “Güncel iş başlığı” etiketiyle gösterildi. Jobs paneli
390 × 844 görünümünde 62 CSS px, ilk iş başlangıcı 405,59 CSS px ölçüldü.
[Yeni Jobs kaydı](tracking/screenshots/jobs-panel-baseline-phone.png) ve
[önceki Jobs kaydı](../rescue-005c4a-history/jobs/screenshots/jobs-panel-baseline-phone.png)
aynı SHA-256 değerine sahip.

Ham ölçümler ve ek ekranlar [Takip](tracking/measurements.json),
[Geçmiş](history/measurements.json) ve [Aktif kuyruk](active/measurements.json)
klasörlerinde. %400 eşdeğeri gerçek tarayıcı zoom’u yerine kısa CSS görünümü
ve DPR 4 ile ölçüldü. Ekran okuyucu, Safari ve fiziksel cihaz denenmedi.

Web derlemesi ve Vitest’in tamamı başarılı, 291 dosyada 3.960 test.
Chromium’da takip için 18, Geçmiş için 22 ve aktif kuyruk için 12 ek kontrol
geçti. İkinci kart ve sayfalama odağı düzeltmelerinde derleme ve 14 hedefli
Vitest testi tekrar geçti. Aktif form regresyonundaki POST slot önizlemesi
sentetik ve salt okunur.
Takip koşusunun Vite günlüğünde sayfa kapanırken yerel Web Push proxy uyarısı
görüldü. Kabul kaydında beklenmeyen API isteği ve sayfa hatası bulunmadı.

## Kabul durumu

| IC | Yerel durum |
| --- | --- |
| IC-01/03 | PASS. Aktif üyelik ve risk sırası regresyonu. Takip sunucu sırasında gösterildi. |
| IC-02 | PASS. Aktif iş/vaka, takip işi ve geçmiş kaydı sayaçları kendi görünümünde. |
| IC-04 | C3’ün [PostgreSQL ölçümü](../rescue-005c3-tracking/README.md) geçerli. C4-b yalnız web değişikliği. |
| IC-05/06 | PASS. Devam, bayatlık, odak, görünüm değişiminde iptal ve tek sınır okuması. |
| IC-07/08 | PASS. Yönetim rolleriyle doğrudan rota ve STAFF engeli, opsiyonel modüller kapalı erişim, Jobs paneli regresyonu. |
| IC-09/10 | PASS. Aktif kuyruk, mevcut ManagerRecoveryDrawer, Job Detail dönüşü. Mevcut karar ve makbuz testleri owning workflow kapsamı. |
| IC-11 | PASS. Yedi AppShell modu ve bağımsız görsel inceleme. |
| IC-12 | PASS. C3’ün doğrulanmış nedensel kaynakları kullanılır. CONTEXT ayrı satırda. |
| IC-13 | PASS. Geçmiş tarih, filtre, sayfalama ve aktör regresyonu. Güncel başlık etiketi ayrıldı. |
| IC-14 | Yerel PASS. Bağımsız kaynak incelemesi açık bulgu bırakmadı. Hosted CI PR kontrollerinden izlenir. |

MF-01/10/11/12/13 için kanonik detay, salt okunur hata ve odak akışları,
ölçülen hedefler ve rol matrisi doğrulandı. MF-02/03/04/05/06/08/09 mevcut
karar formu/komut kapsamı. MF-07’de nötr bekleme ve bağlam bilgisi ayrı
gösterildi. MF-14 için kaynak, ölçüm ve bağımsız inceleme kaydedildi. Hosted
CI PR kontrollerinden izlenir. UI-F04/06/10/11/12 için zaman verisi, erişim, nötr durum,
erişilebilirlik ve bayatlık yerel PASS. Kalan UI-F ve R-A yazma senaryoları
mevcut karar formu kapsamı, C4-b bu komutları değiştirmiyor.

## Bağımsız inceleme

Kaynak ve ekran incelemesinde ikinci kartın metni ve tam görünümü, Geçmiş
başlığının güncel veri alanında yer alması ve Jobs paneli regresyonu
doğrulandı. Son devam sayfasında klavye odağının kaybolduğu P3 bulgusu
giderildi. Bağımsız kaynak incelemesi odak aktarımını ve mevcut odağın
korunduğu durumları doğruladı. Ortak erişim kutusu ikonu ve hover stili
C4-b kapsamı dışında değerlendirildi.

## Tekrar üretim

```sh
cd web
npm run build
npm test -- --run
RESCUE_005C4B_TRACKING=1 RESCUE_005B_BASELINE_ONLY=1 FLEET_EVIDENCE_DIR=/tmp/c4b-tracking node scripts/rescue-005b-intervention-acceptance.mjs
RESCUE_005C4A_HISTORY=1 FLEET_EVIDENCE_DIR=/tmp/c4b-history node scripts/rescue-005b-intervention-acceptance.mjs
FLEET_EVIDENCE_DIR=/tmp/c4b-active node scripts/rescue-005b-intervention-acceptance.mjs
```
