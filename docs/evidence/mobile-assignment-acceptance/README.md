# Mobil iş kabulü

Önceki web sürümü `f4aabe2b0356d746d3652de1904b62da367f6797`, sonuç `708228956616e68de0126451de7b48a3f6af601b`. Yeni taban `5f11526597f14b8f6b7abded26a9b6adc8f85b63` yalnızca #817 sunucu test yardımcısını değiştirdi.

## 390 × 844 ilk ekran

Bağlantılar ekran görüntülerini açar. Değerler kabul düğmesinin alt kenarını CSS pikseliyle gösterir. Alt gezinme Chromium’da 782,3 ve WebKit’te 782,6 px’de başladı. Tüm yeni örneklerde tek düğme 324 × 44 px idi.

| Senaryo | Chromium önce | Chromium sonra | WebKit sonra |
|---|---:|---:|---:|
| Teklifsiz kayıt | [492](before-legacy.png) | [492](after-legacy.png) | [490](webkit-legacy.png) |
| Görüşme | [999](before-meeting.png) | [621](after-meeting.png) | [617](webkit-meeting.png) |
| Teslimat | [885](before-delivery.png) | [568](after-delivery.png) | [565](webkit-delivery.png) |
| Erken sonuç seçeneği | [1109](before-early.png) | [568](after-early.png) | [565](webkit-early.png) |
| Acil teklif | [941](before-urgent.png) | [594](after-urgent.png) | [590](webkit-urgent.png) |
| Görüşme ve öneri yetkisi | — | [665](suggestion-meeting.png) | [661](suggestionWebKit-meeting.png) |

## Yöntem ve sınırlar

- [Ham ölçüler](measurements.json) gerçek AppShell ve uygulama stilleriyle yerel Vite üzerinde alındı. Geçici Playwright denemesi `connected-workflows-recovery-acceptance.mjs` içindeki uygulama açılışını kullandı. Oturum, kart, sonuç incelemesi, notlar, hareketler, bildirimler ve komut yanıtları sentetikti. Saat 26 Kasım 2026 11.00 UTC, dil Türkçe ve saat dilimi İstanbul olarak sabitlendi. Servis çalışanı ve canlı olay akışı kapalıydı.
- Atanmış personel için NEW kartında kabul ve ret yetkileri verildi. Teklifsiz örnekte yalnızca kabul vardı. İlk beş satırda öneri yetkisi yoktu. Son satırda REQUEST_CHANGE ile öneri metni yazıldı ve 390 → 1024 → 390 geçişinde gönderilmeden korundu.
- İlk beş senaryoda 390 × 844 için kaydırmadan önce düğmenin iki ekseninde %10, %50 ve %90 noktaları elementFromPoint ile sınandı. Dokuz noktanın tümü düğmeye ait olduğunda hits doğru olur. Merkeze fare tıklamasıyla tek kabul isteği, beklenen sürüm 4 ve sürüm 5 yanıtından sonra Kabul edildi durumu doğrulandı.
- Her motorda beş senaryo 320 × 800, 390 × 844, 768 × 1024, 1440 × 900, %200 kök yazı boyutu, 1280 × 900 için %400 eşdeğeri 320 × 225 DPR 4, azaltılmış hareket, 1023 ve 1024 × 820, 320 × 225 DPR 1 ile çalıştırıldı. Diğer boyutlarda ilk ölçümden sonra klavyeyle odak ve merkez görünürlüğü kontrol edildi. Dikey kaydırma gerekebilir. Yatay sayfa taşması görülmedi. sections dizisi teklif, sonuç ve sorumluluk seçicilerinin DOM sırasındaki yükseklikleridir.
- İki motorda bekleyen çift tıklama, süresi dolan teklifin 409 ardından yeniden okunması, kesilen ağda tek yazma, uzun Türkçe içerik ve erken sonuç taslağının genişlik geçişi ayrıca sınandı.
- Web dizininde kalıcı denetimler için `node scripts/job-detail-mobile-priority-geometry.mjs` ve `npx vitest run tests/job-detail-mobile-priority.test.tsx` çalıştırılır. Bunlar bileşen kontrolleridir. AppShell ölçümleri ayrı bir geçici denemeden gelir.
- Varsayılan tarayıcı güvenli alanı kullanıldı. Fiziksel çentikli cihaz, gerçek ekran okuyucu, yerel tarayıcı yakınlaştırması ve canlı servis doğrulaması yapılmadı.
