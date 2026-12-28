# RESCUE-005/B — Müdahale Merkezi görsel kabulü

İnceleme düzeltmelerinin, kuyruk ölçümlerinin ve yeniden üretilen AppShell görsellerinin kaynak commit’i `b1a7930667244d3e6b2a4ca88481c44c78166a8b`. Başlangıç `950ea014f20f426fdb5f0fae7160cc667892aeb7`, kabul edilen tasarım `3953509`. Mevcut formun ayrı regresyon koşusu `af1af4af183b52a3f0a20c42b5cfb29746d4e811` kaynağından alındı. O kaynak ile kuyruk görsellerinin kaynağı arasındaki uygulama değişiklikleri Müdahale Merkezi sayfası, kuyruk yenilemesi ve ona özel CSS ile sınırlı. Yeni koşuda merkezden açılan karar formunun PNG’si arşivdeki görüntüyle bire bir eşleşti. Ekran görüntüleri PNG, geometri ve istek kayıtları ham JSON olarak saklanıyor. [Kuyruk ölçümleri](measurements.json) · [Mevcut form ölçümleri](recovery/measurements.json)

## Yedi AppShell modu

| Mod | Ayar | Görsel |
| --- | --- | --- |
| Küçük telefon | 320 × 800 CSS px | [İlk ekran](screenshots/intervention-small-mobile-ready.png) |
| Standart telefon | 390 × 844 CSS px | [İlk ekran](screenshots/intervention-standard-phone-ready.png) |
| Tablet | 768 × 1024 CSS px | [İlk ekran](screenshots/intervention-tablet-ready.png) |
| Masaüstü | 1440 × 900 CSS px | [İlk ekran](screenshots/intervention-desktop-ready.png) |
| Metin büyütme | 390 × 844 CSS px, kök yazı boyutu %200 | [İlk ekran](screenshots/intervention-text-200-ready.png) · [İş bağlantısı](screenshots/intervention-text-200-first-action.png) |
| Yeniden akış | 320 × 225 CSS px, DPR 4 ile %400 eşdeğeri | [İlk ekran](screenshots/intervention-reflow-400-equivalent-ready.png) · [İş bağlantısı](screenshots/intervention-reflow-400-equivalent-first-action.png) |
| Hareket azaltma | 390 × 844 CSS px, `prefers-reduced-motion: reduce` | [İlk ekran](screenshots/intervention-reduced-motion-ready.png) |

Yedi modda kuyruk denetimleri en az 44 × 44 CSS px ölçüldü. Belgenin yatay taşması 0 px. Standart telefondaki 16 px filtre ve iş bağlantısı metinleri %200 ayarında 32 px oldu. Mobil sayfa başlığı büyütmede satıra sığdığı kadar yer kaplıyor ve kalan bölüm ikinci satıra akıyor. %200 ve %400 eşdeğerinde ilk iş bağlantısına dikey kaydırmayla erişildi ve bağlantının ortası tarayıcıda tıklanabilir kaldı. 390 × 844 görünümde ilk **İşi incele** bağlantısı 95,30 × 47,75 px. Bağlantı 636,83 px’de bitiyor ve alt navigasyon 782,30 px’de başlıyor. Arada 145,47 px var.

390 × 844 görünümde Jobs önizlemesi iki kaynakta da kapalı başladı. Panel yüksekliği 62 px, ilk iş satırının başlangıcı 405,59 px, bitişi 743,33 px olarak aynı kaldı. [Başlangıç PNG](jobs-baseline/screenshots/jobs-panel-baseline-phone.png) · [Aday PNG](jobs-candidate/screenshots/jobs-panel-baseline-phone.png) · [Başlangıç ölçümleri](jobs-baseline/measurements.json) · [Aday ölçümleri](jobs-candidate/measurements.json)

## Durumlar ve etkileşimler

- [Yükleme](states/loading/screenshots/intervention-standard-phone-loading.png), [boş kuyruk](states/empty/screenshots/intervention-standard-phone-empty.png), [hata](states/error/screenshots/intervention-standard-phone-error.png), [eski liste](states/stale/screenshots/intervention-standard-phone-stale.png).
- 30 iş ve 31 vaka içeren senaryoda ilk 25 iş aynı sunucu sırasıyla gösterildi. Bekleyen cursor yanıtı realtime olayından sonra tarayıcıya ulaştı, görünür kayıtlara eklenmedi. Eski liste 25 satırı korudu ve sayfalama devre dışı kaldı. Elle yenileme cursor göndermedi. Ardından iki sayfanın 30 iş kimliği sunucu sırasıyla eşleşti. [Eski liste ve yenileme](screenshots/intervention-realtime-stale-phone.png)
- SSE ilk bağlantısı ve yeniden bağlantı, bekleyen ilk sayfa isteğini iptal eder. Yalnızca güncel okuma yayımlanır. Bağlantı yokken fallback cursor içermeyen kanonik okuma başlatır. Önceki satırlar okuma sürerken veya başarısız olduğunda eski veri olarak gösterilir. Tarayıcı zamanlayıcı sınırını aşan süreler parçalar halinde beklenir. Sunucunun bildirdiği sınıra kadar ek istek oluşmaz.
- **İşi incele**, mevcut iş detayına gitti ve var olan tek yönetici karar formunu açtı. Kuyruğa dönünce yeni ilk sayfa okundu ve odak iş bağlantısına geri geldi. [Merkezden ulaşılan mevcut form](screenshots/intervention-existing-recovery-drawer-phone.png)
- Mevcut formun yedi mod ve 26 etkileşim grubu tamamlandı. Görsel karşılaştırma için [açık wheel](recovery/screenshots/decision-reschedule-wheel-open.png), [doğrulama hatası](recovery/screenshots/decision-acknowledged-validation.png), [bekleyen kayıt](recovery/screenshots/decision-transfer-pending.png), [başarılı işlem](recovery/screenshots/decision-transfer-success.png) ve [belirsiz işlem sonucu](recovery/screenshots/decision-transfer-outcome-unknown.png) saklandı. Ham JSON’un işaret ettiği bütün PNG’ler arşivlendi. Runner’ın ölçümde referans vermediği diğer destekleyici görüntüleri yerel koşu üretir. [Form geometrisi ve yaşam döngüsü karşılaştırması](recovery/baseline-comparison.json)
- Yönetici erişimi Overview, Calendar ve Messaging birlikte kapalıyken ve her biri ayrı kapalıyken doğrulandı. Yönetici ve admin doğrudan rotayı yenileyebildi. Admin, boş önizlemeden merkeze ulaşabildi. Staff doğrudan rotada erişim hatası gördü ve kuyruk GET’i oluşmadı. [Rol ve modül kontrolleri](measurements.json)

## Kabul kaydı

| Kriter | Sonuç |
| --- | --- |
| IC-05 | PASS. Sunucu sırası, cursor son kullanımı ve yeniden başlatma hatası, geç devam yanıtının atılması, bağlantı yokken kanonik ilk sayfa okuması. İlk bağlantı ve reconnect sırasında geç gelen ilk sayfa yanıtları reddedildi. |
| IC-06 | PASS. Sunucunun zaman farkına göre tek otomatik ilk sayfa okuması, tarayıcı zamanlayıcısı sınırını aşan bekleme, sayfa eklerken sınırın korunması ve başarısız yenilemenin elle toparlanması. |
| IC-07, IC-08 | PASS. Yönetim rotası, tekil ve birleşik modül bayrakları, üç satırlık önizleme ve R05 bağlantı davranışı. Sunucu yetki denetiminin kanıtı #554’te. |
| IC-09 | PASS. Planlanan ve önerilen zaman, risk ve kayıtlı öncelik ayrı. Kartta sunucunun toplam risk seviyesine karşılık gelen ilk neden ortak etiketiyle gösterildi. Filtre sayıları sunucudan geliyor. Yükleme, boş, hata ve eski veri durumları ayrı. |
| IC-10 | PASS. Kanonik iş detayına geçiş, paylaşılan form, ilk sayfaya ve odağa dönüş. Mevcut formun taslak, receipt, çakışma ve belirsiz yazım regresyonları geçti. |
| IC-11 | PASS. Gerçek AppShell ve stiller, yedi mod, ham geometri, standart telefonda ilk iş bağlantısının kaydırmasız erişimi, klavye odağı, açılabilir wheel ve form durumları. |
| IC-12, IC-13 | DEFERRED. Takip ve geçmiş RESCUE-005/C kapsamı. |
| IC-14 | PASS yerel. Sunucu ve komut sözleşmesine değişiklik yok. Web derlemesi ve 3.942 test UTC’de geçti. Hosted CI sonucu [#555’te](https://github.com/emrahozcelik/servora-med/pull/555) izlenir. |

| Mevcut form kriteri | RESCUE-005/B’de doğrulanan kapsam |
| --- | --- |
| MF-01 | PASS. Kuyruktaki tek iş bağlantısından mevcut tek form açıldı. |
| MF-02 | PASS. Öneri ve zaman uygunluğu mevcut formun regresyonlarında doğrulandı. |
| MF-03 | PASS. Koşullu alanlar, geçerli önizleme ve klavye kullanımı mevcut formda doğrulandı. |
| MF-04 | PASS. Önerilen zamanı kabul etme ve yeni planlama senaryoları mevcut formda geçti. |
| MF-05 | PASS istemci regresyonu. Birleşik devir, çakışma ve başarı akışı geçti. Atomik yazımın sunucu sözleşmesi #554 öncesindeki kapsamda. |
| MF-06 | PASS istemci regresyonu. Bekleyen ve belirsiz işlem yolları tekrar yazım başlatmadı. Sunucu eşzamanlılık testi bu web diliminin dışında. |
| MF-07 | PASS. Düzeltme, yeniden planlama ve reddetme mevcut formda ayrı akışlar olarak geçti. |
| MF-08 | PASS. Nötr kapatma ve zorunlu not doğrulaması geçti. |
| MF-09 | PASS. Başlamış iş ve birlikte açık kaynakların mevcut girişleri korundu. |
| MF-10 | PASS. Görsel hata, bekleme, başarı ve belirsiz sonuç. |
| MF-11 | PASS. Kuyruk ve mevcut form ayrı ayrı yedi gerçek AppShell modunda çalıştı. |
| MF-12 | PASS. Dokunma hedefleri, sayfa ve form genişliği, yaşam döngüsü sırası ve Jobs önizleme karşılaştırması. |
| MF-13 | PASS. Rol ve modül kapsamı. |
| MF-14 | PASS yerel. Uygulama kaynağı ve kanıt kaydı ayrı commit’lerde. Test, hosted CI ve bağımsız inceleme kaydı [#555’te](https://github.com/emrahozcelik/servora-med/pull/555). |

## Tekrar çalıştırma

macOS’ta Chromium `140.0.7339.186`, Playwright `1.55.1`, `tr-TR` ve `Europe/Istanbul`. Gerçek Vite girişi `web/src/main.tsx`, AppShell, gezinme ve uygulama stilleri kullanıldı. API yanıtları, oturumlar ve EventSource sentetik. İş detayının mevcut okundu işaretleme isteği de sentetik yanıta bağlandı. %400 testi tarayıcı yakınlaştırmasının kalibre edilmiş CSS viewport eşdeğeri. Doğrudan ekran okuyucu oturumu bu koşuya dahil değil.

```sh
cd web
npm run build
TZ=UTC npm test -- --run
FLEET_EVIDENCE_DIR=/tmp/rescue-005b-ready \
  CONNECTED_VISUAL_SOURCE="$(git rev-parse HEAD)" \
  node scripts/rescue-005b-intervention-acceptance.mjs
RESCUE_005B_SCENARIO=error FLEET_EVIDENCE_DIR=/tmp/rescue-005b-error \
  node scripts/rescue-005b-intervention-acceptance.mjs
RESCUE_005B_BASELINE_ONLY=1 FLEET_EVIDENCE_DIR=/tmp/rescue-005b-jobs \
  node scripts/rescue-005b-intervention-acceptance.mjs
CONNECTED_VISUAL_D3B=1 FLEET_EVIDENCE_DIR=/tmp/rescue-005b-recovery \
  CONNECTED_VISUAL_SOURCE="$(git rev-parse HEAD)" \
  node scripts/connected-workflows-recovery-acceptance.mjs
```

Jobs karşılaştırması için aynı runner, `950ea01` uygulama kaynaklarının bulunduğu izole çalışma alanına kopyalandı ve `RESCUE_005B_BASELINE_ONLY=1` ile çalıştırıldı. [UI/UX kabul sözleşmesi](../../features/connected-workflows-ui-acceptance.md) · [Müdahale Merkezi sözleşmesi](../../features/intervention-center.md)
