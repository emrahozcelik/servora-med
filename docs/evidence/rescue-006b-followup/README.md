# RESCUE-006/B ek UI/UX kabulü

Ürün sahibinin [UI-01, P2 ve P3 kararı](https://github.com/emrahozcelik/servora-med/pull/589#issuecomment-7370954716)
ve sonraki yerleşim düzenlemesi uygulandı. Görsel ve çalışma zamanı kaynağı
`756b27d525ce9c409aeebb1e7d95bdf1c6124395`, kaynak ağacı
`02f3103703d114b5ce24fbcb6a7417e40500b9d2`. Üretim derlemesi bu SHA ile damgalandı.
Kanıtı ekleyen commit için `git diff 756b27d525ce9c409aeebb1e7d95bdf1c6124395 HEAD -- web server .github ops`
eşdeğerliği doğrular.

## 390 × 844 dikey alan kazanımı

Aynı RESCUE-005/B hazır kuyruk fixture'ı, 30 iş ve 31 açık vaka ile üç kez ölçüldü.
İlk düzenin kaynağı `60bcdbc`. Seçicili tek satır düzeninin ölçüm kaynağı
`464bac2`, kayıtlı PR head'i `631ea90`. Son düzen ve Merkez regresyonları
`756b27d` üzerinden çalıştırıldı.

| Ölçüm | İlk düzen | Seçicili tek satır | Son düzen |
| --- | ---: | ---: | ---: |
| İlk **İşi incele** düğmesinin alt kenarı | 775,14 px | 633,14 px | 549,80 px |
| AppShell alt menüsünün üst kenarı | 782,30 px | 782,30 px | 782,30 px |
| Düğmenin altında kalan görünür alan | 7,16 px | 149,16 px | 232,50 px |

İlk iş aksiyonu kaydırma gerektirmeden alt menünün üstünde. Son düzenin dikey
kazanımı seçicili tek satıra göre **83,34 CSS px**, ilk düzene göre
**225,34 CSS px**. [İlk düzen](../rescue-006b/screenshots/center-first-action-390.png) ·
[Seçicili tek satır](https://github.com/emrahozcelik/servora-med/blob/631ea90d6d814433767649d0415ce459614f383d/docs/evidence/rescue-006b-followup/screenshots/center-390-same-fixture.png) ·
[Son düzen](screenshots/center-390-same-fixture.png) · [Ham koordinatlar](center-comparison.json)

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
  dönüşünde seçili filtre ve şerit içi odak görünür alana geldi. Seçili Aktif
  veya Geçmiş sekmesine tekrar basıldığında mevcut filtre korundu.
  [Klavye odağı](screenshots/center-filter-keyboard-focus.png) ·
  [Dokunma sonunda](screenshots/center-filter-touch-end.png) ·
  [Geri dönüş](screenshots/center-filter-browser-return.png) ·
  [Büyütülmüş seçili filtre](screenshots/center-selected-filter-text-200.png)
- Operasyon Analizi bağlantısı başlığa taşındı. Standart telefonda varsayılan
  kapsamda İşler'e dönüşle aynı satırda. Kapsam Rapor'da seçiliyor. Merkez, BUSINESS ve DEMO
  kapsamlarını başlıkta metin olarak gösteriyor.
- Rapor'daki BUSINESS ve DEMO seçimi her iki yönde korundu. Geçmiş'te uygulanan dönem, AppShell
  dönüşünde rapor metriği ve bağlantı bağlamıyla taşındı. Varsayılan dönem de
  Merkez'e geçip dönüldüğünde sunucunun çözdüğü tarihlerle korundu. Merkez
  başlığından yapılan tekrarlı dönüşlerde rapor metriği ve ayrıntı bağlantısı korundu.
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
