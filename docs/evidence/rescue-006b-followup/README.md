# RESCUE-006/B ek UI/UX kabulü

Ürün sahibinin [UI-01, P2 ve P3 kararı](https://github.com/emrahozcelik/servora-med/pull/589#issuecomment-7370954716)
uygulandı. Görsel ve çalışma zamanı kaynağı `60a7e6c4bbb76298bb6ce579a4655920ae4b715b`, kaynak ağacı
`2b6570a17ca1b02b80127eb4e14122e1965297c7`. Çekim sırasında çalışma zamanı kaynak farkı yoktu.
Kanıtı ekleyen commit için `git diff 60a7e6c4bbb76298bb6ce579a4655920ae4b715b HEAD -- web server .github ops`
eşdeğerliği doğrular.

## 390 × 844 dikey alan kazanımı

Aynı RESCUE-005/B hazır kuyruk fixture'ı, 30 iş ve 31 açık vaka ile ölçüldü.
Bu karşılaştırmanın ve üç Merkez regresyon koşusunun kaynağı `464bac225b743df9e5a43a5b3b774d03fee76a53`.
Matris kaynağına kadar olan iki çalışma zamanı ve runner farkı, P3 uyarısını
rapordaki filtrelerin üstüne taşır ve ilk görünümde okunurluğunu ölçer.
İki kaynak arasında Merkez, ortak navigasyon, şerit ve üç Merkez runner'ı
için Git farkı boştur.

| Ölçüm | Önce | Sonra |
| --- | ---: | ---: |
| İlk **İşi incele** düğmesinin alt kenarı | 775,14 px | 633,14 px |
| AppShell alt menüsünün üst kenarı | 782,30 px | 782,30 px |
| Düğmenin altında kalan görünür alan | 7,16 px | 149,16 px |

İlk iş aksiyonu kaydırma gerektirmeden alt menünün üstünde. Dikey kazanım
**142,00 CSS px**. [Önce](../rescue-006b/screenshots/center-first-action-390.png) ·
[Sonra](screenshots/center-390-same-fixture.png) · [Ham koordinatlar](center-comparison.json)

## Yedi AppShell modu

| Ayar | CSS görünüm alanı | Müdahale Merkezi | Müdahale Operasyon Analizi |
| --- | --- | --- | --- |
| Küçük telefon | 320 × 800 | [Merkez](screenshots/center-small-mobile.png) | [Rapor](screenshots/report-small-mobile.png) |
| Standart telefon | 390 × 844 | [Merkez](screenshots/center-standard-phone.png) | [Rapor](screenshots/report-standard-phone.png) |
| Tablet | 768 × 1024 | [Merkez](screenshots/center-tablet.png) | [Rapor](screenshots/report-tablet.png) |
| Masaüstü | 1440 × 900 | [Merkez](screenshots/center-desktop.png) | [Rapor](screenshots/report-desktop.png) |
| %200 metin | 390 × 844 | [Merkez](screenshots/center-text-200.png) | [Rapor](screenshots/report-text-200.png) |
| %400 reflow eşdeğeri | 320 × 225, DPR 4 | [Merkez](screenshots/center-reflow-400-equivalent.png) | [Rapor](screenshots/report-reflow-400-equivalent.png) |
| Azaltılmış hareket | 390 × 844 | [Merkez](screenshots/center-reduced-motion.png) | [Rapor](screenshots/report-reduced-motion.png) |

- Üç sekme ve beş aktif filtre birer şerit satırında. Geçmiş filtreleri de
  aynı davranışı kullanıyor. Masaüstünde tüm öğeler görünüyor. Büyütmede geniş
  etiketler kendi kontrolü içinde kırılabiliyor. Kontroller en az 44 × 44 CSS px.
- Gerçek Chromium dokunma jesti ve klavyeyle seçim çalıştı. Sağa devam işareti
  son konumda kayboldu ve geri kaydırmada yeniden göründü. Tarayıcı geri
  dönüşünde seçili filtre ve şerit içi odak görünür alana geldi.
  [Klavye odağı](screenshots/center-filter-keyboard-focus.png) ·
  [Dokunma sonunda](screenshots/center-filter-touch-end.png) ·
  [Geri dönüş](screenshots/center-filter-browser-return.png) ·
  [Büyütülmüş seçili filtre](screenshots/center-selected-filter-text-200.png)
- BUSINESS ve DEMO her iki yönde korundu. Geçmiş'te uygulanan dönem, AppShell
  dönüşünde rapor metriği ve bağlantı bağlamıyla taşındı. Varsayılan dönem de
  Merkez'e geçip dönüldüğünde sunucunun çözdüğü tarihlerle korundu.
  [Geçmiş dönüşü](screenshots/center-history-return-selection.png) · [İş kartı](screenshots/linked-job.png)
- Bozuk, eksik, tekrarlanan ve 31 günü aşan tarih sorguları varsayılan döneme
  düştüğünde filtrelerin üstünde uyarı verdi. Uyarının standart telefonun ilk görünümüne sığdığı ölçüldü. Geçerli bağlantılarda ve parametresiz girişte uyarı
  çıkmadı. Tarih kısayolu seçili kaldı. Manuel yenileme 503'te son başarılı
  sonuç görünür kaldı. 409 imleç yenilemesinde eski sonuç temizlendi.
  [Varsayılan dönem uyarısı](screenshots/report-invalid-url-range.png) ·
  [Yenileme hatası](screenshots/report-refresh-stale.png) · [409 sonrası yeni sonuç](screenshots/cursor-restart-settled.png)

## Koşular ve sınırlar

`web/` dizininde Node 22 ile `npm run build`, `npm run bundle:check`,
`TZ=UTC npm test -- --run` ve
`RESCUE_006B_EVIDENCE_DIR=/absolute/path node scripts/rescue-006b-operations-acceptance.mjs`.
Mevcut etkin kuyruk, Geçmiş ve Yanıt Beklenenler kabul runner'ları sırasıyla
12, 22 ve 18 ek kontrolle yedişer görünümü doğruladı. Yeni Yanıt Beklenenler
kanıtı, ürün kararında değiştirilen eski çok satır beklentisinin yerine tek
satırı ve doğru taşma göstergesini ölçüyor.

Playwright gerçek AppShell ve üretim CSS'ini kullandı. Oturum ve API yanıtları
sentetik. %200 metin kök font boyutuyla, %400 eşdeğeri 320 × 225 CSS px ve
DPR 4 ile simüle edildi. Fiziksel cihaz ve ekran okuyucu bu kanıtın dışında.
[Ham matris](measurements.json) · [Görüntü SHA-256](screenshots.sha256)
