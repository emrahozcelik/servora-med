# V3 Outcome Review Continuity — kabul kanıtı

**Kanıt tarihi:** 14 Aralık 2026
**Kaynak:** `origin/main` tabanı `d9a473e` (MOD-011 Core geçişini içerir); dal `fix/v3-outcome-review-continuity`.
**Ortam:** İzole PostgreSQL 17.11 (`servora_med_test_v3cont`, `servora_med_v3cont_runtime`), gerçek Fastify API (`127.0.0.1:3000`) ve gerçek Vite sunucusu (`127.0.0.1:5173`). Sentetik kurumlar, kullanıcılar, müşteriler, ürünler, satış ve teslimat kartları kullanıldı. Production bağlantısı ve gerçek veri yok.

Bu klasör OPNEX kanıt yayımlama sözleşmesine (`docs/evidence/`) uygun, depo içinde kalıcı kanıttır. Ham tarayıcı trace/video dosyaları ve oturum çerezleri depoya **alınmadı**.

## Yöntem sınırı

* Tarayıcı senaryolarında API yanıtı taklit edilmedi. Tüm istekler gerçek API'ye gitti.
* İşletme durumunu doğrudan değiştiren SQL kullanılmadı. Sentetik başlangıç verisi ve S14'teki geçici hata tetikleyicisi test kurulumudur; tetikleyici koşudan sonra silindi.
* Playwright `channel: 'chrome'` (Google Chrome 158.0.8127.108) ve Playwright Chromium ayrı ayrı çalıştırıldı. Her tarayıcı koşusundan önce izole şema sıfırlanıp yeniden tohumlandı.
* Yönetici ve personel ayrı browser context ve bağımsız oturumlarla aynı anda açık tutuldu.
* Kurulum modülü (V3, PM) izole veritabanında depo yetkili yazıcısı ile sağlandı: `takeOverInstallationModules` (`server/src/modules/installation-modules/takeover.ts`), MOD-011'in denetlediği `installation_module_state` + `operator_audit_events` zincirini üretti. Elle modül satırı yazılmadı.

## Sonuç özeti

| Senaryo | Chrome | Chromium | Not |
|---|---|---|---|
| S01 — sonuç talebi + bildirim + reopen | PASS | PASS | Bildirim, kuyruk ve açık detay realtime güncellendi |
| S02 — tam teslimat + teyit kapısı | PASS | PASS | Teyitsiz onay `FIELD_VERIFICATION_REQUIRED` ile reddedildi |
| S03 — eksik teslimat | PASS | PASS | 10/6 açıklaması korundu, teslim kaydı yok |
| S04 — hiç teslim yok | PASS | PASS | Kart `NEW`, olumsuz yanıt bekleyen karar |
| S05 — belirsiz teslimat | PASS | PASS | Başarılı teslimat olarak yorumlanmadı |
| S06 — yönetici kararını kapatma | PASS | PASS | Kuyruktan düştü, olay geçmişi kaldı |
| S08 — bağlantı kesintisi | PASS | PASS | Açık form taslağı korundu, otomatik tekrar yok |
| S10 — yetki sınırları | PASS | PASS | Başka kurum 404, atanmamış personel 403 |

Tarayıcı dışı, gerçek API + gerçek PostgreSQL üzerinde koşan senaryolar (`remaining-results.json`, her iki tarayıcı için aynı API yüzeyi):

| Senaryo | Sonuç | Not |
|---|---|---|
| S07 — revizyon + ilk beyan | PASS | İlk teslim zamanı korundu, yeni onay yeniden teyit istedi |
| S09 — tekrar ve çakışma | PASS | Aynı makbuz, tek bildirim, yeni isteğe 409 |
| S11 — PM/E1/S1/G | NOT_TESTED | PostgreSQL suite'inde PASS; tarayıcı fixture'ları PM'e uygun değil |
| S12 — normal teslimat | PASS | V3 adımı eklenmedi |
| S13 — modül durumu / tekrar | PASS | V3 açık, reader korumaları yerinde |
| S14 — geç işlem hatası | PASS | Yetim kayıt yok, tekrar başarılı |

Ayrıntılı sonuçlar: [`browser-results-chrome.json`](browser-results-chrome.json), [`browser-results-chromium.json`](browser-results-chromium.json), [`remaining-results.json`](remaining-results.json).
Ön inceleme (düzeltmeden önceki davranış): [`baseline-findings.json`](baseline-findings.json).

## Baseline bulguları

* V3-FIX-01: `REQUEST` sonrası **0** bildirim, **0** realtime olay, **0** aktivite.
* V3-FIX-02: olumsuz yanıt `WITHDRAWN` ile incelemeyi kapattı; yönetici kuyruğu boş, bildirim yok, yönetici görünümü yeniden `REQUEST` gösteriyordu.
* V3-FIX-03: “Müşteri teyidi” ve “Bağımsız saha doğrulaması” başlıkları sistem doğrulaması izlenimi veriyordu.

## UI/UX

Yedi koşulun her birinde yönetici karar çekmecesi ve personel teslim formu ayrıca görüntülendi: 320×800, 390×844, 768×1024, 1440×900, %200 metin, 400% eşdeğeri reflow (320×225 @4×) ve reduced motion. Toplam 14 ölçüm: [`ui-measurements.json`](ui-measurements.json).

| Koşul | Yatay taşma | Küçük hedef sayısı (yönetici / personel) | Görsel inceleme |
|---|---|---|---|
| 320×800 | Yok | 6 / 4 | [`manager`](manager-decision-focused-320x800.png), [`staff`](staff-staff-delivery-form-320x800.png) |
| 390×844 | Yok | 6 / 4 | Ölçüm kaydı |
| 768×1024 | Yok | 6 / 4 | Ölçüm kaydı |
| 1440×900 | Yok | 6 / 3 | [`manager`](manager-decision-focused-1440x900.png), [`staff`](staff-staff-delivery-form-1440x900.png) |
| %200 metin | Yok | 6 / 4 | Ölçüm kaydı |
| 400% reflow eşdeğeri | Yok | 6 / 4 | Ölçüm kaydı |
| Reduced motion | Yok | 6 / 4 | Ölçüm kaydı |

Görüntüler incelendi: 320 px'de bildirim başlığı ve açıklaması okunabilir, seçenek kartları tam genişlikte ve dokunulabilir; yönetici olumsuz yanıt bandı ve “Personel açıklaması” aynı ekranda, karar seçenekleri aşağı kaydırıldığında görünür. Form hata mesajı, bekleme ve başarı/başarısızlık geri bildirimi ilgili testlerde doğrulandı; ekran görüntülerinde hata durumu yoktu. Küçük hedef sayıları mevcut AppShell bileşenlerinden geliyor; bu çalışma P-01/P-02/P-14 düzenini değiştirmediği için bunlar ayrı UI-009 kapsamı olarak bırakıldı.

## Kanıt sınırı

* Hosted CI, production activation, gerçek cihazda ekran okuyucu ve gerçek tarayıcı zoom'u bu pakette yok.
* Tarayıcı trace/video alınmadı; API ve DB durum kayıtları JSON olarak saklandı.
* Oturum çerezi, parola veya production erişim bilgisi içeren dosya eklenmedi.
