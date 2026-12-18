# UI-009 • 7. adım, tarayıcı kontrolleri ve kapanış sınırları

17 Aralık 2026 • [Yol haritası #741](https://github.com/emrahozcelik/servora-med/pull/741)

Ölçülen uygulama `main` üzerindeki `f7f80e9afa561abdee2f864bf8bb76a79e5b15c4`.
Bu sürüme yerelde test betiği, npm komutu, CI adımı ve belgeler eklendi.
Uygulama kodu ve CSS değişmedi. [Modül stili kuralı](../../../DESIGN.md#module-styles)
yeni seçicileri ilgili modül içinde tutar. Mevcut genel CSS için toplu taşıma yapılmadı.

## Hızlı paket

[CI web işi](../../../.github/workflows/ci.yml) mevcut Chromium ve WebKit kurulumunu
kullanır. Önceki adım üretim derlemesini sınar. Ardından üç dakika sınırıyla
[npm run smoke:ui009](../../../web/scripts/ui-009-smoke.mjs) çalışır.
Beklenmeyen yazma istekleri ve dış ağ erişimi engellenir. Saf GET yanıtları
[yerel sentetik API](../../../web/scripts/ui-009-s3b-fixtures.mjs) üzerinden verilir.

Ölçüm ADMIN, 390 × 844 CSS px, tr-TR, Europe/Istanbul, sabit saat
2026-11-05T06:00:00Z. Üç gerçek uygulama rotasında altı kontrol, iki motorda 12/12.

| Kural ve işlem | Chromium 140.0.7339.186 | Playwright WebKit 26.0 |
| --- | --- | --- |
| İşler / P-06, Escape taslak önceliği uygulamadan çekmeceyi kapatır | PASS | PASS |
| İşler / P-02, odak filtre düğmesine döner | PASS | PASS |
| İşler / P-06.5, Enter olmadan arama uygulanır ve sondaki boşluk taslakta kalır | PASS | PASS |
| İşler / 503 sonrası tek tekrar aynı sorguyla çalışır ve boş sonuç gösterilir | PASS | PASS |
| Yeni görev / P-12, mobil çark 09.05 değerini kaydeder, gün değişikliğini iptal eder ve odağı döndürür | PASS | PASS |
| Yeni müşteri / P-12, yabancı numara hata ve odak alır, geçerli numarada maske uygulanır ve hata kalkar | PASS | PASS |

Negatif kontrol için geçici Chromium çalıştırmasında Escape sonrasında odak
zorla arama alanına götürüldü. Odak testi zaman aşımıyla başarısız oldu.
Hata enjeksiyonu depoya eklenmedi. Son betik hem görüntü kaydı açık hem kapalı geçti.
Yerelde derleme, 111 JavaScript parçası için boyut bütçesi ve 4.526 web testi
başarılı. Ayrı P-06.5 dokuz yüzey koşusu 34/34 geçti. Komut paleti yalnızca
masaüstünde ölçüldü. Bu dalın GitHub Actions sonucu henüz yok.

## Tekrarlama ve K-4 arşivi

`web/` dizininde bağımlılıklar ve iki tarayıcı kuruluyken aşağıdaki komutları çalıştırın.
Görüntü kaydı isteğe bağlıdır. CI varsayılan olarak görüntü saklamaz.

```sh
VITE_SERVORA_BUILD_SHA="$(git rev-parse HEAD)" npm run build
npm run bundle:check
npm test -- --run
npm run smoke:ui009
UI009_CAPTURE=../.ui-evidence/step7 npm run smoke:ui009
node scripts/ui-009-p065-nine.mjs
```

[7. adım ZIP dosyası](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-k4-evidence-ba340c6/ui009-step7-f7f80e9.zip) · [K-4 arşivi](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-k4-evidence-ba340c6) · [UI-003 kanıt akışı](../../ui/visual-review-workflow.md#5-evidence-and-handoff)

14 görüntü, sonuçlar, betik ve sentetik API kaynağı arşivdedir. İndirilen ZIP'in
özeti ve içindeki dosyalar 18 Aralık'ta doğrulandı. Açılan dizinde
`shasum -a 256 -c SHA256SUMS` ile kontrol edin. İlk ölçümü tekrarlamak için
`f7f80e9` sürümünün `web/scripts/` dizinine ZIP'teki iki betiği kopyalayın.
Derleme sonrasında `web/` içinde `UI009_CAPTURE=../.ui-evidence/step7 node scripts/ui-009-smoke.mjs`
çalıştırın. npm komutu [#754](https://github.com/emrahozcelik/servora-med/pull/754) ile eklendi.

| Dosya | SHA-256 |
| --- | --- |
| ui009-step7-f7f80e9.zip | `6187d9131428aa582fc1e765074cb3debfdabe106d0cb4be08236033ac50139a` |
| ui-009-smoke.mjs | `b422a147124e80548067f866db81d7e01c977ba03602809e909436774ceb024e` |
| results.json | `0b9fb75c032df74bb4c6376f23b73aaf45f7bbe4d8a42275cdd7ba40f3a9cd7e` |

## Kapanış sınırı

- İlk ölçüm #742 ve #743'ü içerir. #744–#746 ve #749–#753 daha sonra birleşti.
  [Birleşik sürüm](https://github.com/emrahozcelik/servora-med/actions/runs/50159080979) `504d162` ile paketleme dahil 12/12 geçti.
  #745 geçmiş kaydı ve #746 personel seçimi ilk görüntülerin kapsamı dışındadır.
- [6a](https://github.com/emrahozcelik/servora-med/actions/runs/50115429151),
  [6b](https://github.com/emrahozcelik/servora-med/actions/runs/50115444321),
  [6c](https://github.com/emrahozcelik/servora-med/actions/runs/50115461619),
  [6d](https://github.com/emrahozcelik/servora-med/actions/runs/50115474998) ve
  [6e](https://github.com/emrahozcelik/servora-med/actions/runs/50115496266)
  ayrı PR koşularında geçti.
- #752 envanterindeki beş yüzeyin [taslak koruması](../../backlog/2026-12-17-ui-009-form-guard-inventory.md)
  [#758](https://github.com/emrahozcelik/servora-med/pull/758) ile birleşti. [main CI](https://github.com/emrahozcelik/servora-med/actions/runs/50247019059)
  `ba340c6` ile paketleme dahil 12/12 geçti.
- [P-12](../../backlog/2026-12-16-ui-009-p12-inputs.md) kurulu macOS Safari,
  fiziksel klavye, gerçek cihaz ve ekran okuyucu NOT_RUN. [F39/F40](../../backlog/2026-12-12-p12-native-date-time-keyboard-follow-up.md)
  masaüstü yerel tarih/saat ters odak istisnaları açık. Mobil çark ölçümü bu
  dört vakayı kapatmaz.
- [P-13](../../backlog/2026-12-16-ui-009-p13-rhythm.md) üç pilotta kapandı. [#679](https://github.com/emrahozcelik/servora-med/issues/679) açık.
  [NAV-200 ve R37 ölçüm sınırları](../../backlog/2026-12-12-ui-009-standardization-roadmap.md)
  ayrı izlenir. P-14 korumalı. Bu kayıt genel UI-009 kapanış onayı vermez.
