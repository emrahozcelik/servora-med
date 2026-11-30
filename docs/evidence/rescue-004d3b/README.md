# RESCUE-004/D3B — Yönetici risk değerlendirmesi görsel kabulü

Doğrulama, `3e4e16b65122316f0900376d878d8834cb5bcf04` kaynak commit’inden alındı. D3B’nin tabanı #549’daki `91a2a84d58ab6c5e218ee9a35decbfd178267001` commit’i. [JOB-015 sözleşmesi](https://github.com/emrahozcelik/servora-med/blob/91a2a84d58ab6c5e218ee9a35decbfd178267001/docs/features/assignment-recovery-risk.md)

D3B mevcut yönetici formunda sunucunun risk düzeyini ve ayrı teklif ile talep nedenlerini gösterir. Risk göstergesi tek başına karar formunu açmaz. Zaman sınırında sayfa aynı iş detayını okur. Eski veya doğrulanamayan bilgi risk önerisini yönlendirmez. Geçerli seçim ve taslak korunur. Aynı saatte uygunluğu doğrulanan aday, planlama veya devir önerisini iyileştirebilir. Geçerli personel zaman önerisi ve bilgi düzeltme önceliği korunur.

## Doğrulama

Komutlar `web/` dizininde Node 22.23.3 ve `TZ=UTC` ile çalıştı.

| Kontrol | Sonuç |
| --- | --- |
| `npm run build` | Başarılı |
| `./node_modules/.bin/vitest run` | 289 dosya, **3.928 test** başarılı |
| D3B açık gerçek AppShell | 7 mod, 6 risk düzeyi ve 26 etkileşim grubu başarılı |
| AppShell regresyon koşusu | 7 mod ve 26 etkileşim grubu başarılı |

Tam AppShell komutları

```sh
export TZ=UTC
export CONNECTED_VISUAL_SOURCE=3e4e16b65122316f0900376d878d8834cb5bcf04
FLEET_EVIDENCE_DIR=/tmp/servora-d3b-risk CONNECTED_VISUAL_D3B=1 node scripts/connected-workflows-recovery-acceptance.mjs
FLEET_EVIDENCE_DIR=/tmp/servora-d3b-regression node scripts/connected-workflows-recovery-acceptance.mjs
```

Koşular gerçek uygulama girişini, AppShell’i, yönlendirmeyi ve uygulama CSS’ini Chromium 140.0.7339.186 ile kullandı. İş, oturum ve API yanıtları sentetik. Ekranlar `Europe/Istanbul` saat diliminde, `2026-11-26T11:00:00.000Z` başlangıç anıyla üretildi. 200% metin kök yazı boyutunu 16’dan 32 px’e çıkarır. 400% yeniden akış koşusu 320 × 225 CSS px ve DPR 4 kullanır.

## Yedi görsel mod

| Mod | Görüntü alanı | Yatay taşma | Min. hedef | Ekran |
| --- | --- | --- | --- | --- |
| Küçük telefon | 320 × 800 | 0 px | 44 px | [Görüntü](screenshots/recovery-risk-small-mobile-320.png) |
| Telefon | 390 × 844 | 0 px | 44 px | [Görüntü](screenshots/recovery-risk-phone-390.png) |
| Tablet | 768 × 1024 | 0 px | 44 px | [Görüntü](screenshots/recovery-risk-tablet-768.png) |
| Masaüstü | 1440 × 900 | 0 px | 44 px | [Görüntü](screenshots/recovery-risk-desktop-1440.png) |
| 200% metin | 390 × 844 | 0 px | 88 px | [Görüntü](screenshots/recovery-risk-text-200-390.png) |
| 400% yeniden akış eşdeğeri | 320 × 225 | 0 px | 44 px | [Görüntü](screenshots/recovery-risk-reflow-400-equivalent-320.png) |
| Azaltılmış hareket | 390 × 844 | 0 px | 44 px | [Görüntü](screenshots/recovery-risk-reduced-motion-390.png) |

Her modda formun altındaki işlem alanına erişildi. Koşu navigasyonu, yaşam döngüsü düzenini, klavye kullanımını ve açık wheel picker’ı da doğruladı. [D3B ham ölçümler](measurements.json) · [Regresyon ölçümleri](regression-measurements.json)

## Arşiv kapsamı ve P3

Yedi zorunlu AppShell modunun PNG’leri ve bu raporda bağlantısı verilen tüm PNG’ler depoda bulunur. Ham ölçümler aşağıdaki 13 ek görüntüye de referans verir. Bu görüntüler depodaki kanıt paketine alınmadı.

| Ek görüntüler | Arşivde bulunmayan |
| --- | --- |
| Masaüstü risk seviyeleri | 5, `recovery-risk-level-*-1440.png` |
| Elle yenileme sonrası güncel risk | 1, `recovery-risk-refresh-current-390.png` |
| Slot karşılaştırması regresyonu | 7, `recovery-slot-comparison-*.png` |

İki ham ölçüm dosyasında da `completed: true` ve `issues: []` kayıtlıdır. Kanıt kaynağı `3e4e16b` ile #551’in incelenen `cbf299c` başı ve `0a6b71b` merge commit’i arasında web kaynakları, CSS ve kabul koşucusu birebir aynıdır. Ek dosyaların arşiv kapsamı ürün sahibinin kabulünde merge engeli olmayan P3 olarak kaydedildi. [#551 kabul kaydı](https://github.com/emrahozcelik/servora-med/pull/551)

## Risk ve form durumları

- [Normal](screenshots/recovery-risk-level-normal-390.png) · [İzlemede](screenshots/recovery-risk-level-watch-390.png) · [Yüksek](screenshots/recovery-risk-level-high-390.png) · [Kritik](screenshots/recovery-risk-level-critical-390.png) · [Bilinmiyor](screenshots/recovery-risk-level-unknown-390.png)
- [Teklif ve talep birlikte](screenshots/recovery-risk-coexisting-reasons-390.png) · [Uygulanamaz](screenshots/recovery-risk-not-applicable-390.png) · [Eski API](screenshots/recovery-risk-legacy-unknown-390.png) · [Personel görünümü](screenshots/recovery-risk-staff-hidden-390.png)
- [Eski riskle açık seçim](screenshots/recovery-risk-refresh-stale-390.png) · [Yenileme bekleniyor](screenshots/recovery-risk-refresh-pending-390.png) · [Yenileme sonrası korunan personel ve karar](screenshots/recovery-risk-refresh-selected-field-390.png)
- [Açık wheel picker](screenshots/decision-reschedule-wheel-open.png) · [Form doğrulama hatası](screenshots/decision-transfer-validation.png) · [Takvim çakışması](screenshots/decision-transfer-calendar-conflict.png) · [İşlem bekleniyor](screenshots/decision-transfer-pending.png) · [Başarı](screenshots/decision-transfer-success.png)

Sınır senaryosunda ilk otomatik detay isteği 500 döndü. Elle yenileme güncel nedenleri yükledi, seçili `REASSIGN_KEEP_TIME` kararı ile personeli korudu ve yazma isteği oluşmadı.

Vitest, zaman sınırı olmayan geçerli risk değerlendirmesi için canlı güncellemenin tetiklediği detay okumasını 500 ile sonlandırdı. Risk yenileme düğmesine art arda iki kez basıldığında bir kanonik GET yapıldı. Beklerken düğme devre dışı kaldı ve güncel yanıtla eski risk uyarısı kalktı. Tarihsel işlem yanıtı regresyonu, güncel riskin sonraki kanonik GET’ten geldiğini ayrıca doğruladı.

Öneri regresyonları `DECLINED` teklif, `OFFER_DECLINED` risk nedeni ve doğrulanmış uygun adayla çalıştı. Geçerli eski tip zaman önerisi ve `CORRECT_DETAILS` önceliği korundu.
