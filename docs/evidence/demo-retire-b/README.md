# DEMO-RETIRE/B görsel kabul kanıtı

`DECISIONS.md` DATA-001 slice B. Müdahale Merkezi ve Müdahale Operasyon Analizi, veri kapsamı
seçicisi (Tümü / Gerçek veriler / Demo) kaldırıldıktan sonra. Tek veri evreni.
İş akışı: [UI-003 rendered evidence](../../ui/visual-review-workflow.md); kabul kapısı:
[Connected Workflows UI acceptance](../../features/connected-workflows-ui-acceptance.md).

## Kaynak

- Kaynak commit `8619cc647081bd97ee31ed28416349cf4ad21718`, ağaç
  `22ff7e3af52788b65dc262b413a72b6d14d87a09`; çalışma ağacı temizdi (`measurements.json` → `sha`, `tree`, `status`).
- Sonraki ürün kodu değişikliği: `git diff 8619cc647081bd97ee31ed28416349cf4ad21718 HEAD -- web server/src .github ops`
  yalnızca cursor reddi hata yolunu değiştirir (`web/src/jobs/cursor-rejected.ts` ve üç hook; önceki
  süreç cursor'ı için 400 de ilk sayfaya dönüşü tetikler). Düzen, metin veya stil değişmedi.
- Son head yeniden doğrulaması ([recheck-f7b9519](recheck-f7b9519/)): runner temiz
  `f7b9519b84febed9ea273f3b1c77000778e15634` (ağaç `6b28138041b026254a1e80572f7f5775365bdc27`) üzerinde iki kez
  koşturuldu; ikisi de 19 ölçümle geçti. `measurements.json`, `sha`/`tree` dışında kayıtlı ölçümlerle
  birebir aynı (bütün koordinatlar, kontroller, `scopeSelectors: 0`). 46 görüntünün 41–43'ü kayıtlı
  SHA-256 ile aynı; farklı olanlar en çok 30 piksellik kenar yumuşatma farkıdır ve aynı commit'in iki
  koşusu da birbirinden 6 dosyada ayrılır. Yani bayt farkı koşu gürültüsüdür, render farkı değildir.
  Kayıtlı görüntüler değiştirilmedi.
- Runner: [`web/scripts/rescue-006b-operations-acceptance.mjs`](../../../web/scripts/rescue-006b-operations-acceptance.mjs)
  (RESCUE-006/B kabul runner'ı; bu slice kapsam seçici varsayımlarını kaldırdı ve eski
  `?dataScope=` bağlantısı ile cursor yeniden başlatma senaryosunu ekledi).
- Komut (`web/` içinden): `RESCUE_006B_EVIDENCE_DIR=../docs/evidence/demo-retire-b/screenshots node scripts/rescue-006b-operations-acceptance.mjs`
  (`measurements.json` sonra bu dizine taşındı).
- Playwright Chromium 140.0.7339.186, production Vite preview; `tr-TR`, `Europe/Istanbul`,
  sabit saat `2026-12-02T09:00:00Z`; sahte API yanıtları `measurements.json` → `mocks`.

## Sonuç

`RESCUE-006/B AppShell acceptance passed (19 measured captures)`; 46 ekran görüntüsü,
[screenshots.sha256](screenshots.sha256), ölçümler [measurements.json](measurements.json).

| Kontrol | Sonuç |
| --- | --- |
| Merkez ve rapor 320 × 800, 390 × 844, 768 × 1024, 1440 × 900 | passed |
| %200 metin (390 × 844) ve %400 reflow eşdeğeri (320 × 225, DPR 4) | passed |
| Azaltılmış hareket | passed |
| Şerit klavye ve dokunma (`strip-keyboard-and-native-touch`) | passed |
| Her ölçümde `scopeSelectors: 0`, kapsam metni yok | passed |
| Eski `?dataScope=` bağlantısı normal sayfa açar, parametre URL'den düşer, cursor yeniden başlatma | passed |
| Çift yönlü dönüş, geçersiz tarih aralığı ve yenileme | passed |

Seçilmiş görüntüler: [merkez 390](screenshots/center-standard-phone.png) ·
[rapor 1440](screenshots/report-desktop.png) · [eski bağlantı, merkez](screenshots/center-retired-scope-url.png) ·
[eski bağlantı, rapor](screenshots/report-retired-scope-url.png) · [merkez %200](screenshots/center-text-200.png) ·
[rapor %400 eşdeğeri](screenshots/report-reflow-400-equivalent.png).

## Bağımsız görsel inceleme

Hydrogen (görsel eleştirmen) **kabul** verdi: kaldırmanın getirdiği blocker veya düzen gerilemesi
yok. 390 × 844'te merkez koordinatları [RESCUE-006/B ölçümleriyle](../rescue-006b-followup/README.md)
birebir aynı (ilk **İşi incele** konumu değişmedi; `center-standard-phone.png` aynı SHA-256). Raporda
seçicinin kalkması dar ekranlarda tarih alanlarını ilk ekrana taşıdı.

Önceden var olan, bu slice'ın değiştirmediği bulgular: %200 metinde alt menü etiketlerinin kelime
ortasından kırılması; 320 × 225 eşdeğerinde yapışkan üst çubuk ile alt menünün dar görünür alan
bırakması; bazı rol/bağlantı görüntülerinde iOS kurulum bandının görünmesi (runner zamanlaması).
`report-retired-scope-url.png` rapora merkezden geçilerek alındı; raporun doğrudan eski bağlantıyla
açılması birim testinde (`web/tests/intervention-operations-report.test.tsx`) doğrulanıyor.

## Sınırlar

Chromium emülasyonu; fiziksel cihaz, Safari/WebKit, gerçek %400 tarayıcı yakınlaştırması, ekran
okuyucu ve kontrast ölçümü **not run**.
