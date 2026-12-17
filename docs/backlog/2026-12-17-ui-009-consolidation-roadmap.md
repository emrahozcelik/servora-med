# UI-009 Standartlaştırma Değerlendirmesi ve Ortaklaştırma Yol Haritası

17 Aralık 2026 · Taban `main` SHA `1b1b13b` · Durum: **Öneri / Taslak (Dokümantasyon — uygulama ve politika güncellemeleri ayrı onay gerektirir; Production HOLD)**

[UI-009 program yol haritası](2026-12-12-ui-009-standardization-roadmap.md) · [DESIGN.md](../../DESIGN.md) · [DECISIONS.md](../../DECISIONS.md) · [P-06.5 kanıtı](../evidence/ui-009-p065/README.md)

## 1. Amaç ve ölçüm tabanı

P-06.5 (#733 ve #737) sonrasında `WheelDateTimeField` (0 ham tarih/saat input'u) ve `ListSearch` (0 ham `type="search"` input'u) uygulama genelinde tam kapsama ulaştı. Bu doküman, yeni ürün modüllerine (Muhasebe, Bakım, Depo vb.) geçmeden önce mevcut UI-009 standartlaştırma mimarisinin `1b1b13b` üzerindeki bağımsız denetimini, tespit edilen somut hataları, ortaklaştırma fırsatlarını ve fazlandırılmış uygulama yol haritasını kaydeder.

## 2. Korunması gereken güçlü yönler

- **Tek token kaynağı:** `web/src/ui/servora-visual-tokens.ts` (OKLCH → CSS custom properties → Ant sRGB köprüsü) ve `web/tests/visual-token-contract.test.ts` sayesinde `web/src/styles.css` içinde sıfır sabit hex renk bulunuyor.
- **Sıkı Ant Design sınırı:** `web/tests/antd-boundary.test.ts` özellik ekranlarından doğrudan `antd` import'larını ve statik `message/notification/Modal` çağrılarını engelliyor.
- **Sıfır istisnalı statik sınır modeli:** `WheelDateTimeField` ve `ListSearch` (`web/tests/live-search-boundary.test.ts`) ortak bileşen + hafif Vitest envanter testi ikilisinin tekrar eden gerilemeleri en düşük maliyetle engellediğini kanıtladı.
- **Kapsamlı skill yönetimi:** `.claude/skills/impeccable/` yalnızca metin olarak vendor'lanmış, OPNEX scope başlığı ile sınırlandırılmış ve `modern-web-guidance` opsiyonel bırakılmış durumda.

## 3. Somut hatalar ve SSoT çelişkileri

| # | Konum | Bulgu | Etki |
| --- | --- | --- | --- |
| H-1 | `web/src/styles.css:802` ve `:2762` | `var(--surface)` ve `var(--text)` hiçbir yerde tanımlı değil (`--canvas`/`--paper` ve `--ink` olmalı). | İlgili kurallar sessizce düşüyor; `visual-token-contract.test.ts` yalnızca `:root` tanımlarını kontrol ediyor, tanımsız `var(--*)` kullanımlarını yakalamıyor. |
| H-2 | `DESIGN.md:335-338`, `:875` vs `2026-12-12-ui-009-standardization-roadmap.md` | Wave 2/3 paketleri (P-04, P-06, P-07, P-08, P-09, P-10, P-11) kapanmış ve P-12 uygulanmış olmasına rağmen `DESIGN.md` `## Pattern catalog` altında yalnızca 5 Wave 1 kartı duruyor; satır 337 hâlâ *"not accepted new patterns by implication"* diyor ve `P-06.5` katalog yerine `## Components` altında. | Yeni modül yazan geliştirici/ajan tek kaynak olarak `DESIGN.md`'ye baktığında kapanmış kuralları göremiyor; kurallar 18 ayrı `docs/backlog/*ui-009*` dosyasına dağılmış durumda. |
| H-3 | `DESIGN.md:753` vs `web/tests/antd-boundary.test.ts:107` | `DESIGN.md` Ant `Tabs` bileşenini hâlâ izinli bileşenler listesinde gösteriyor; ancak sınır testi P-05 sonrası Ant `Tabs` import'unu aktif olarak yasaklıyor. | Politika metni ile çalışan koruma testi birbiriyle çelişiyor. |

## 4. Yapısal riskler ve aşırı maliyet alanları

1. **Git reposunda kanıt şişmesi:** `docs/evidence/` 190 MB / 2.572 dosya (çoğu PNG), `docs/ui/screenshots/` 83 görsel dosya tutuyor. Repo geçmişi büyüdükçe klonlama, worktree açma ve inceleme maliyeti artıyor; eski ekran görüntüleri birkaç PR sonra canlı uygulamayı temsil etmez hale geliyor.
2. **CI'da çalışmayan kabul betikleri:** `web/scripts/` altında 42 UI smoke/acceptance betiği bulunuyor ancak `.github/workflows/ci.yml` içindeki `web` işi hiçbir `ui-009-p02..p09` veya `ui-009-p065-*` betiğini çalıştırmıyor. Sürekli koşmayan betikler zamanla sessizce kırılıyor (bit-rot).
3. **Monolitik CSS ve kırılım dağınıklığı:** `web/src/styles.css` 9.482 satır (toplam CSS 12.792 satır), 28 farklı `@media` kırılımı (kanonik 4 `rem` kırılımına karşılık `390px`, `479px`, `720px`, `600px`, `620px` gibi `px` ve ara `rem` değerleri) ve 26 yinelenen üst-düzey seçici içeriyor. Geniş seçiciler (`.report-filters button`, `.staff-search button` vb.) ortak bileşen eklendiğinde iç butonları eziyor.
4. **Tek kullanımlık adaptörler ve çift standartlar:** `web/src/ui/` altında tek tüketicili bileşenler birikmiş durumda (`ServoraCheckbox` 1, `ServoraTable` 1, `StaffPerformanceTable` 1, `MetricStatistic` 1, `ContentAnchor` 1, `ServoraCalendar` 1, `RouteNavStrip` 1). Özellikle **tablolar** (`OperationalTable` 3, `ServoraTable` 1, `StaffPerformanceTable` 1, ham `<table>` 3 dosya) ve **checkbox** (`ServoraCheckbox` 1 vs 14 dosyada 17 ham checkbox) yeni modüllerde karar belirsizliği yaratıyor.
5. **Ajan bağlam vergisi (Context Tax):** Her UI görevi için `AGENTS.md` (527 satır), `DESIGN.md` (1.161 satır), `DECISIONS.md` (5.086 satır), `PRODUCT.md`, `.claude/skills/impeccable/SKILL.md` + `reference/*.md` + ilgili feature gate'lerin okunması gerekiyor. `DESIGN.md` en üstünde kısa bir "Ekran Tipine Göre Zorunlu Bileşen Matrisi" olmaması bağlam tüketimini artırıyor.

## 5. Ortak bileşen fırsatları ve sınır kararları

### 5.1 Ortaklaştırma adayları (öncelik sırasıyla)

| Aday bileşen | Mevcut durum (`1b1b13b`) | Önerilen hedef ve sınır testi |
| --- | --- | --- |
| **`PhoneInput`** (hazır: `web/src/ui/PhoneInput.tsx`) | 4 yerde kullanılıyor (`CustomerEnrichmentForm`, `CustomerList` müşteri tel, `CustomerCompletenessAction`, `MeetingDetails`); **5 dosyada 6 ham `type="tel"`** kalmış (`ContactManagement` 2, `CustomerDetail` 1, `CustomerList` ilk kişi 1, `StaffProfiles` 1, `UserManagement` 1). | Kalan 6 alanı `PhoneInput`'a taşı; `phone-input-boundary.test.ts` ile sıfır istisna koy. |
| **`StaffSelect` / `AssigneeSelect`** (yeni) | **16+ ekranda** `listStaff` çağrısı, `loading / error / retry / denied` durumları ve `<select>` kalıbı tekrarlanıyor; ayrıca `JobFilters.tsx` gelişmiş filtrelerinde sorumlu ve müşteri hâlâ 36 karakterlik ham UUID `<input>`. | Tek ortak personel seçici (`StaffSelect`) çıkar; `JobFilters`'taki ham UUID filtrelerini `StaffSelect` ve mevcut `CustomerSearchSelect`'e taşı. |
| **`PasswordInput`** (yeni) | `App.tsx` (göz ikonu) ve `OperatorLogin.tsx` (`Göster`/`Gizle` metni) iki farklı toggle kullanıyor; `PasswordChange.tsx` (3), `SettingsPages.tsx` (3) ve `UserManagement.tsx` (2) içindeki **8 ham `type="password"`** alanında göster/gizle yok. | Tek `PasswordInput` ile 44×44 erişilebilir göster/gizle, `autoComplete` ve `password-policy.ts` kurallarını birleştir. |
| **`QuantityInput`** (yeni) | **5 ekranda 6 adet** `1..999999999` ürün adedi alanı (`DeliveryCreate`, `SaleCreate` ×2, `FollowUpCreatePage`, `SaleApprovalDeliverySection`, `SaleCorrection`); `inputMode="numeric"` tutarsız. | Tek tam sayı adet bileşeniyle mobil sayısal klavye, sınır ve erişilebilir etiket sözleşmesini sabitle. |
| **`ServoraCheckbox` & Tablo kararı** | `ServoraCheckbox` (1) vs 14 dosyada 17 ham checkbox; tabloda 3 ayrı adaptör + 3 ham `<table>`. | İkisi için de tek net kural koy: ya yaygınlaştır ya da tek kullanımlık gereksiz sarmalayıcıyı kaldır (K-2 ve K-3). |
| **`SignalGlyph` tamamlama** (`web/src/ui/signal-icons.tsx`) | Grafik bileşenleri dışında 10+ dosyada satır içi `<svg>` (`ProductSelect`, `StaffProfiles`, `NotificationCenter`, `StaffPerformanceTable` vb.). | Ortak UI ikonlarını `SignalGlyph` içinde topla; grafik/şema SVG'lerini açıkça ayrı tut. |
| **`UI-GUARD-001` form envanteri** | 41 dosyada `<form>`, 29 dosyada guard hook'u (`useUnsavedChanges` / `useFormChanges` / `useGuardedForm`) var. | Salt-okunur filtre/arama formlarını dışlayan bir envanter testiyle yeni mutasyon formlarının guard'ı atlamasını engelle. |

### 5.2 Bilinçli olarak ortaklaştırılmayacaklar

- **Kısa, sabit seçenekli `<select>` alanları (37 dosyada 80 adet):** Durum, öncelik, iş türü, rol gibi kısa sabit listeler P-12 kararı doğrultusunda hafif ve erişilebilir native `<select>` + FormControl CSS sözleşmesinde kalır.
- **Genel `<textarea>` (29 dosyada 42 adet) ve `<details>` (22 dosyada 31 adet):** Hepsini sarmalamak gereksiz soyutlama üretir. Yalnızca `maxLength` sınırı olan not/gerekçe alanlarında (18'inde var, 24'ünde yok) ileride ortak karakter sayacı gerekirse tek bir `NoteTextarea` değerlendirilir.

## 6. Fazlandırılmış yol haritası (Faz 0 → Faz 3)

Her faz ayrı bir PR (veya listelenen küçük PR'lar) olarak açılır; tek tek sahip onayı, odaklanmış testler ve exact-head Hosted CI ile ilerler.

### Faz 0 — Anlık hata ve SSoT onarımı (1 PR)

- **Kod & test:** `web/src/styles.css:802` (`--surface`) ve `:2762` (`--text`) tanımsız değişkenlerini kanonik token'larla düzelt; `web/tests/visual-token-contract.test.ts` içine tüm CSS dosyalarındaki `var(--*)` kullanımlarını doğrulayan kuralı ekle (inline dinamik değişkenler `--ratio`, `--intensity` ve runtime shell ölçüleri açık istisna listesinde).
- **Doküman (`DESIGN.md`):**
  - Satır 753'teki Ant `Tabs` çelişkisini `antd-boundary.test.ts` ile hizala.
  - `P-06.5`'i `## Pattern catalog` altına taşı; kapanmış Wave 2/3 paketleri (`P-04`, `P-06`, `P-07`, `P-08`, `P-09`, `P-10`, `P-11`) ve `P-12` için kısa normatif özet kartları ekle (`docs/backlog/` yalnızca tarihçe/kanıt arşivi olarak kalsın).
  - `DESIGN.md` üstüne 1 sayfalık **"Ekran Tipine Göre Zorunlu Bileşen Matrisi"** (Liste / Oluşturma-Düzenleme Formu / Karar-Yan Akış / Okuma Ekranı) ekle.
- **Çıkış kapısı:** `npm run build`, `npm run bundle:check`, `npm test -- --run`, Hosted CI yeşil.

### Faz 1 — Eksik form primitifleri ve sıfır-istisna sınır testleri (3 PR)

- **PR 1A (`PhoneInput`):** Kalan 5 dosyadaki 6 ham `type="tel"` alanını `PhoneInput`'a taşı; `web/tests/phone-input-boundary.test.ts` ekle.
- **PR 1B (`StaffSelect`):** Ortak `StaffSelect` bileşenini ve `useStaffOptions` yükleme/retry/401/403 sözleşmesini ekle; en yüksek tekrarlı oluşturma/düzenleme formları ile `JobFilters.tsx`'teki ham UUID filtrelerini geçir (diğer tüketiciler kademeli).
- **PR 1C (`PasswordInput`, `QuantityInput` ve envanterler):** `PasswordInput` (8 ham parola + 2 giriş ekranı toggle birleştirmesi), `QuantityInput` (6 adet alanı), K-2/K-3 kararlarına göre Checkbox/Tablo netleştirmesi ve `UI-GUARD-001` mutasyon formu envanter testi.
- **Çıkış kapısı:** Her PR kendi birim + regresyon testleri, ilgili Playwright kontrolleri ve Hosted CI ile kapanır.

### Faz 2 — CSS hijyeni ve sürdürülebilir CI/kanıt düzeni (2 PR)

- **PR 2A (CSS dondurma ve kırılım temizliği):**
  - `DESIGN.md`'ye **"`web/src/styles.css` dondurma"** kuralı ekle: yeni modüller kendi kapsamlı CSS dosyalarını taşır (`messaging/messaging.css` modeli); yeni global seçici eklenmez.
  - 26 yinelenen üst-düzey seçiciyi ve 200% metin büyütmede yanlış tetiklenen `px` `@media` bloklarını (`390px`, `479px`, `720px`) 4 kanonik `rem` kırılımına (`40rem`, `56rem`, `64rem`, `90rem`) veya container query'lere çek.
- **PR 2B (Çekirdek UI-009 CI paketi ve kanıt depolama kararı):**
  - 42 dağınık betikten çekirdek çapraz sözleşmeleri (odak dönüşü, `ListSearch`, `WheelDateTimeField`, `DrawerCloseButton`, `PhoneInput`, 403/boş/hata durumları) kapsayan tek bir hızlı `smoke:ui-009-core` paketini `.github/workflows/ci.yml` içine bağla.
  - K-4 onayıyla `DECISIONS.md` UI-003 güncellemesi: yeni görsel kanıt PNG'leri git reposu yerine CI artifact / etiketli GitHub Release asset olarak saklansın; repo içinde yalnızca kısa özet + reprodüksiyon komutu + bağlantı tutulsun (mevcut arşivlenmiş `docs/evidence/` dosyaları geçmiş bütünlüğü için ayrı karar olmadan silinmez).

### Faz 3 — UI-009 kapanışı ve yeni modül zemini

- Kurulu macOS Safari ve fiziksel klavye ile P-12 doğrulamasının tamamlanması (`2026-12-12-p12-native-date-time-keyboard-follow-up.md`).
- P-13 (Rhythm: boşluk/yoğunluk/tipografi/azaltılmış hareket) paketinin kapsamlı kapanışı.
- UI-009 programının resmen kapatılarak yeni ürün modüllerinin (Muhasebe, Bakım, Depo) doğrudan `DESIGN.md` matrisi + sınır testleri üzerinden geliştirilmesi.

## 7. Sahip karar tablosu (uygulama öncesi netleştirilecekler)

| Karar | Seçenekler | Önerilen yön |
| --- | --- | --- |
| **K-1 · `DESIGN.md` katalog birleştirme** | A) Wave 2/3 özet kartlarını `DESIGN.md`'ye al · B) Backlog dosyalarında bırak | **A** — tek kaynak (SSoT) geri kazanılır, ajan bağlam yükü düşer. |
| **K-2 · Checkbox tek standardı** | A) Operasyonel checkbox'ları `ServoraCheckbox`'a taşı · B) Native checkbox + CSS sözleşmesini standart yapıp tek kullanımlık `ServoraCheckbox`'ı kaldır | **B** (daha hafif, sıfır Ant yükü) veya **A** (tutarlı Ant görünümü) — ikisinden biri seçilip çift standart kapatılmalı. |
| **K-3 · Tablo tek standardı** | A) Operasyonel veri tablolarında `OperationalTable` (hafif, native `<table>`) standart + yalnızca sıralama/karmaşık kolon gerektiren raporlarda `ServoraTable` · B) Tümünü `ServoraTable`'a taşı | **A** — kural açıkça `DESIGN.md`'ye yazılsın. |
| **K-4 · Yeni görsel kanıt depolama** | A) Yeni PNG'ler CI artifact / Release asset, repoda yalnızca README + bağlantı · B) Repoya PNG eklemeye devam | **A** — 190 MB'lık büyüme durur; mevcut tarihsel kanıtlar korunur. |
| **K-5 · `JobFilters` canlı arama geçmişi** | A) Canlı arama `replace: true` (`CustomerList`/`ProductList` ile uyumlu), explicit `Ara`/filtre `push` · B) Mevcut `push` davranışı kalsın | **A** — 3 ana listede Geri tuşu davranışı tutarlı olur. |

## 8. Kapsam sınırı ve yetki notu

Bu doküman yalnızca denetim özeti ve önerilen yol haritasıdır. Tek başına kod değişikliği, `DESIGN.md` / `DECISIONS.md` / `AGENTS.md` politika güncellemesi, CI değişikliği, kanıt silme veya production yayını yetkisi vermez. Her faz ve karar noktası kendi PR'ında sahip onayı ve gereken doğrulama kapılarıyla yürütülür.
