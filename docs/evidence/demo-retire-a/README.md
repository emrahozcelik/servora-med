# DEMO-RETIRE/A görsel kabul kanıtı

`DECISIONS.md` DATA-001, slice A. "Demo verileri" Ayarlar maddesi ile Veri Yönetimi kartı
kaldırıldıktan sonraki **Ayarlar** ana sayfası ve **Ayarlar → Veri Yönetimi** ekranı.
İş akışı: [UI-003 rendered evidence](../../ui/visual-review-workflow.md).

## Kaynak

- Kaynak commit: `aff3be14ea401062ea28053639b513f29aac077c`, ağaç
  `d0090bff7129b1be558f064f6701904bd64171eb`. Çalışma ağacı yakalama sırasında temizdi
  (`checks.json` → `source.worktreeDirty: false`).
- Kanıtı ekleyen commit ile kaynak arasındaki eşdeğerlik:
  `git diff aff3be14ea401062ea28053639b513f29aac077c HEAD -- web server .github ops` boş olmalıdır.
- Runner: [`web/scripts/demo-retire-settings-capture.mjs`](../../../web/scripts/demo-retire-settings-capture.mjs),
  fixture: [`web/scripts/demo-retire-settings-fixture.tsx`](../../../web/scripts/demo-retire-settings-fixture.tsx).
- Komut (`web/` içinden):
  `DEMO_RETIRE_CAPTURE_DIR=../docs/evidence/demo-retire-a/screenshots node scripts/demo-retire-settings-capture.mjs`
  (`checks.json` ve `measurements.json` sonra bu dizine taşındı; yerel mutlak yollar `<repo>` ile değiştirildi.)
- Tarih 2026-12-03; Playwright Chromium 140.0.7339.186; `tr-TR`, `Europe/Istanbul`, sabit saat
  `2026-12-03T09:00:00+03:00`.

## Senaryo

Gerçek `AppShell`, `SettingsLandingPage` ve `DataManagementPage`; ürün Ant provider'ı ve üretim CSS'i.
Rol: ADMIN, `capabilities.backup = true`. Sunucu ve veritabanı yok; yalnızca fetch sınırında iki
istek sahte yanıtlanır: `/api/admin/data-management/summary` (müşteri 128/102/14/12, ilgili kişi
241/230/11, ürün 86/79/7, personel 9/8/1) ve `/api/notifications/unread-count` (0). Dış istek yok.

## Ekran görüntüleri

| Mod | Görünüm alanı | Ayarlar | Veri Yönetimi |
| --- | --- | --- | --- |
| Küçük telefon | 320 × 800 | [ayarlar](screenshots/settings-landing-small-mobile.png) | [veri](screenshots/data-management-small-mobile.png) |
| Standart telefon | 390 × 844 | [ayarlar](screenshots/settings-landing-standard-phone.png) | [veri](screenshots/data-management-standard-phone.png) |
| Tablet | 768 × 1024 | [ayarlar](screenshots/settings-landing-tablet.png) | [veri](screenshots/data-management-tablet.png) |
| Masaüstü | 1440 × 900 | [ayarlar](screenshots/settings-landing-desktop.png) | [veri](screenshots/data-management-desktop.png) |
| %200 metin | 390 × 844, `html { font-size: 200% }` | [ayarlar](screenshots/settings-landing-text-200.png) | [veri](screenshots/data-management-text-200.png) |
| %400 reflow eşdeğeri | 320 × 225, DPR 4 | [ayarlar](screenshots/settings-landing-reflow-400-equivalent.png) | [veri](screenshots/data-management-reflow-400-equivalent.png) |
| Azaltılmış hareket | 390 × 844, `prefers-reduced-motion: reduce` | [ayarlar](screenshots/settings-landing-reduced-motion.png) | [veri](screenshots/data-management-reduced-motion.png) |
| Klavye odağı | 390 × 844 | [ayarlar](screenshots/settings-landing-keyboard-focus.png) | [veri](screenshots/data-management-keyboard-focus.png) |

Bütünlük: [screenshots.sha256](screenshots.sha256). Ölçümler: [measurements.json](measurements.json).

## Kontroller — [checks.json](checks.json)

267 kontrol **passed**, 0 failed; sayfa hatası 0, konsol hatası 0.

- Her modda yatay taşma yok (`scrollWidth <= innerWidth`).
- İki sayfada da "Demo verileri" / "demo veri" metni ve `/settings/data-management/demo-data` bağlantısı yok.
- Veri Yönetimi tam dört yaşam döngüsü kartı gösterir: Müşteriler, İlgili kişiler, Ürünler, Personel;
  Yedekleme ve Kurtarma ayrı altyapı kartı olarak altta kalır.
- Ayarlar maddeleri: Profil, Güvenlik, Bildirimler, Uygulama, Veri Yönetimi, Yedekleme ve Kurtarma.
- 320 ve 390 ile %200 metin ve %400 eşdeğerinde kart bağlantıları ≥ 44 px.
- Azaltılmış hareket modunda sayfa `prefers-reduced-motion: reduce` görür.
- Klavye: 390'da Tab sırası kaydedildi; her kart bağlantısı odak alır ve görünür odak göstergesi vardır.

## Gözlemler ve sınırlar

- Kaldırma temiz: boşluk, dengesiz son satır veya kalıntı demo metni yok. 1440'ta Veri Yönetimi 2 × 2,
  Ayarlar 3 × 2 düzende.
- Önceden var olan, bu slice'ın değiştirmediği bulgu: Ayarlar kart başlıkları %200 metinde
  açıklamalardan küçük kalıyor (`settings-landing-text-200.png`). Ayrı düzeltme:
  [#599](https://github.com/emrahozcelik/servora-med/pull/599). Alt menü etiketleri %200 metinde
  kelime ortasından kırılıyor (AppShell, kapsam dışı).
- Tam sayfa mobil görüntülerde sabit alt menünün görüntü ortasında görünmesi Playwright `fullPage`
  davranışıdır, yerleşim hatası değildir.
- Chromium emülasyonu; fiziksel cihaz, Safari/WebKit ve gerçek tarayıcı %400 yakınlaştırması
  çalıştırılmadı. Ekran okuyucu ve kontrast ölçümü çalıştırılmadı (**not run**).
- `DEMO_USER` silme engeli metin değişikliği (`UserManagement.tsx`) bu pakette render edilmedi; yalnızca
  eski `DEMO` kullanıcılarda görünür.
