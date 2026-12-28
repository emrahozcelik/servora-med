# UI-009 P-08 · Geri bildirim ve onay

14 Aralık 2026 · Yerel uygulama kabulü · [Ölçümler](results.json) · [SHA-256](SHA256SUMS) · [Tarayıcı koşucusu](../../../web/scripts/ui-009-p08-acceptance.mjs)

Kaynak commit’i `624438e0b9a37a09d2eef69efb596289b04e4c2b`, main tabanı `e9d237e4a12d2025bfebd4da10d8e5227eeef6cd`. Dokümantasyon PR’ı [#700](https://github.com/emrahozcelik/servora-med/pull/700) ayrı tutulmuştur. Bu klasör P-08’in dört dilimi (`1194fc9`, `5a25797`, `94af8ac`, `b4eb328`) ile kabul/inceleme düzeltmeleri (`634c36a`, `624438e`) üzerindeki kalıcı ölçümleri ve ekran görüntülerini kaydeder. Merge ve production kararları ayrıdır. Nihai inceleme düzeltmelerinin (`972dc65`) ölçüm ve görüntüleri [`final-review/`](final-review/) alt klasöründe ayrıca kayıtlıdır.

## Dilimler ve ekranlar

| Dilim | Kaynak ve davranış | Örnek |
| --- | --- | --- |
| P-08.1 · CRM irtibat kaydı (`1194fc9`) | Doğrulanmış kayıt teyidi `İlgili kişi bilgileri` başlığının yanında simge + `Kaydedildi` olarak gösterilir; tam satır başarı kutusu formu aşağı itmez. Yeni düzenlemede, kişi veya sürüm değişiminde kalkar. 409, belirsiz yazma, karşılaştırma, yetki kaybı ve birincil kişi değişikliği ayrı kalır. | [320 px](chromium-phone-320-saved.png) · [390 px](chromium-phone-390-saved.png) · [1440 px](chromium-desktop-1440-saved.png) · [WebKit 390](webkit-phone-390-saved.png) |
| P-08.2 · Personel önerisi (`5a25797`) | Yanıt kaybında `Önerinin durumu` / `Öneriniz ulaşmış olabilir` ve salt okunur `Durumu kontrol et`; kontrol hatasında `Tekrar kontrol et`; açık talep yoksa yalnız güvenli koşullarda `Kontrol sonucu` / `Açık öneri bulunamadı` ve özgün `clientActionId`/sürüm/içerikle `Aynı öneriyi tekrar dene`; kesinleşen kayıtta okuma hatası `Öneriniz iletildi` ve salt okunur `İş bilgilerini yenile` ile ayrılır. P-14 şeridi korunur; 401 `SessionReadError` + `onRevalidate`, 403 terminal erişim engeli üretir. | [Belirsiz](chromium-desktop-1440-unknown.png) · [Kontrol](chromium-desktop-1440-retry.png) · [Makbuz](chromium-desktop-1440-receipt.png) · [WebKit 390](webkit-phone-390-receipt.png) |
| P-08.3 · Bildirim merkezi (`94af8ac`, `634c36a`, `624438e`) | `identityKey` ile oturum ayrımı, `visibilityKey` değişiminde geç yanıt koruması. Başarılı temizleme makbuzu ile başarısız liste ve sayaç okumaları ayrıdır; bilinmeyen sayaç `0` gösterilmez, toplu temizleme yenilemeye kadar kilitlenir. `Bildirim bilgilerini yenile` yalnız eksik okumaları yineler, ikinci temizleme isteği göndermez ve yeni gelen bildirimleri korur. `CompactConfirmationAction` popconfirm yüzeyi panel içinde açılır, `Vazgeç` üzerine odaklanır, ilk `Escape` yalnız onay kutusunu kapatır. 401/403 mevcut P-07 erişim sözleşmesini uygular. | [320 px](chromium-phone-320-clear.png) · [390 px](chromium-phone-390-clear.png) · [1440 px](chromium-desktop-1440-clear.png) · [WebKit 390](webkit-phone-390-clear.png) |
| P-08.4 · Kalıcı silme ve iş iptali (`b4eb328`, `634c36a`) | İlgili kişi silme (`ConfirmationAction`): doğrulanmış kişi adı, bağlı müşteri adı, kırmızı + simgeli `Bu işlem geri alınamaz.`, operasyon geçmişi kısıtı ve müşteri kaydının korunması; `Vazgeç` → `Kalıcı olarak sil`. İş iptali (`JobWorkflowDialog` + `ReasonDialog`): doğrulanmış iş başlığı, mevcut plan (gece yarısını geçenlerde iki tarih; plansız işlerde uydurma saat yok), `İptal edilen iş yeniden açılamaz.`, zorunlu `İptal nedeni · Zorunlu` ve `Yazdığınız neden iş geçmişine eklenir.`; `Vazgeç` → `İşi iptal et`. P-01 düğme sırası ve P-02 odak korunur. | [Silme 1440](chromium-desktop-1440-delete.png) · [Silme 390](chromium-phone-390-delete.png) · [İptal 1440](chromium-desktop-1440-reason.png) · [WebKit 390](webkit-phone-390-reason.png) |

## Doğrulama

Tüm doğrulamalar `web/` dizininde Node `v22.23.3`, Playwright `1.55.1`, `tr-TR`, `Europe/Istanbul` ve sentetik `2026-12-13T10:00:00.000Z` saatiyle `web/dist` üretim paketi üzerinde çalıştırıldı:

- **Web build ve bundle bütçesi:** `npm run build` (`tsc -b && vite build`) ve `npm run bundle:check` (109 JS chunk, tümü ≤ 500.000 byte) PASS.
- **Tam web birim test paketi:** `npm test -- --run` — **314/314 dosya, 4.339/4.339 test PASS** (`notification-center.test.tsx` 56/56, `crm-detail-screen.test.tsx` 35/35, `contact-delete.test.tsx` 7/7, `reason-dialog.test.tsx` 20/20, `confirmation-action.test.tsx` 12/12, `job-detail-committed-refresh.test.tsx` 38/38, `job-detail.test.tsx` 162/162, `manager-review.test.tsx` 27/27, `profile-avatar.test.tsx` 9/9, `accessibility-contract.test.ts` 30/30 dahil).
- **P-08 gerçek tarayıcı kabulü (`scripts/ui-009-p08-acceptance.mjs`):** **39/39 akış PASS, 0 hata.**
  - **Chromium (7 AppShell modu):** `phone-320` (320×800), `phone-390` (390×844), `tablet-768` (768×1024), `desktop-1440` (1440×900), `text-200` (%200 metin), `reflow-400` (320×225), `reduced-motion`.
  - **Playwright WebKit (6 AppShell modu):** `phone-320`, `phone-390`, `desktop-1440`, `text-200`, `reflow-400`, `reduced-motion`.
  - **156/156 gerçek hedef ölçümü** (44 / büyütülmüş yazıda 88 CSS px ve 9/9 isabet testi), yatay taşma yok, uzun Türkçe ad/başlık, gece yarısını geçen plan (`13 Ara 2026 23:30 – 14 Ara 2026 01:30`), klavye Tab/Shift+Tab/Escape/odak dönüşü, okuma/yazma/tekrar istek sayıları ve 70 kalıcı ekran görüntüsü doğrulandı.
- **Birleşik regresyonlar:**
  - `npm run smoke:responsive` (13 betik, P-14 `job-detail-mobile-priority-geometry` ve `job-detail-spacing-geometry` dahil): PASS.
  - `C2_CAPTURE_DIR=/tmp/p08-c2 npm run smoke:c2`: 116/116 kontrol, 40 yüzey, 0 hata PASS.
  - `P024_OUT=/tmp/p08-p024 node scripts/ui-009-p02-4-acceptance.mjs`: 21/21 PASS.
  - `P03_OUT=/tmp/p08-p03 node scripts/ui-009-p03-acceptance.mjs`: 35/35 PASS.
  - `P04_OUT=/tmp/p08-p04 node scripts/ui-009-p04-acceptance.mjs`: 28/28 PASS.
  - `P06_OUT=/tmp/p08-p06 node scripts/ui-009-p06-acceptance.mjs`: 22/22 PASS.
  - `P07_OUT=/tmp/p08-p07 node scripts/ui-009-p07-acceptance.mjs`: 44/44 PASS.
  - `P07_SESSION_OUT=/tmp/p08-p07-session node scripts/ui-009-p07-session.mjs`: 14/14 PASS.

### Yeniden üretim

`web/` dizininde Node 22 ve kurulu Playwright tarayıcılarıyla:

```bash
npm run build
npm run bundle:check
npm test -- --run
P08_OUT=/tmp/p08-review node scripts/ui-009-p08-acceptance.mjs
```

Mevcut `docs/evidence/ui-009-p08/` arşivinin üzerine yazmayın.

## Bağımsız inceleme ve P3 kayıtları

- **Model Fleet salt okunur kaynak incelemesi (`e9d237e..634c36a`):** `20261214-191641-hydrogen-0c1d` (`Gemini 4 Hydrogen (High)`, `served_enum_check: matched`, `modified_files: 0`, `git_changes: 0`, karar: `APPROVE` / `accepted`).
  - **P1:** Yok.
  - **P2:** Yok.
  - **P3 #1 (düzeltildi — `624438e`):** `clearAll` / `clearRead` 503 hatasında kapanan popconfirm sonrası odağın `document.body`'ye düşmemesi için `finally` içinde panel odağı güvenceye alındı ve test eklendi.
  - **P3 #2 (düzeltildi — `624438e`):** Bildirim paneli `Kurulum ve cihaz bildirimleri` (`settings`) görünümündeyken gelen arka plan 401 yanıtında `onRevalidate` gecikmemesi sağlandı ve test eklendi.
  - **P3 #3 (kapsam dışı sonraki tüketici — açık kayıt):** `WeeklyReportDetail.tsx` (`JobWorkflowDialog` iptali `cancelTarget` geçmiyor) ve `ManagerRecoveryDrawer.tsx` (`panel === 'cancel-confirm'` doğrudan `ReasonDialog` kullanıyor) P-08.4 kapsamı dışında bırakıldı.
- **Model Fleet takip fark incelemesi (`634c36a..624438e`):** `20261214-194333-hydrogen-fc41` (`Gemini 4 Hydrogen (High)`, `served_enum_check: matched`, `modified_files: 0`, `git_changes: 0`, **0 P1, 0 P2, 0 P3**, karar: `APPROVE` / `accepted`). P3 #1 ve P3 #2 düzeltmelerinin odak, 401/403, Escape ve oturum korumasında regresyon üretmediği doğrulandı.

## Sonraki tüketiciler ve açık kabul sınırları

- **Sonraki tüketiciler:** `WeeklyReportDetail.tsx` iptal penceresi, `ManagerRecoveryDrawer.tsx` içindeki `cancel-confirm` penceresi, `ManagementChangeRequestPanel` ve diğer `JobDetail` alt bölümleri (`SaleCorrectionSection`, `SaleDeliverySection`, `EarlyStartAuthorizationSection`, `AssignmentOfferSection`), ayrıca `CompactConfirmationAction` tüketicilerinin (`ContactManagement` birincil kişi, `UserManagement` ve `SettingsPages` fotoğraf kaldırma) varsayılan `document.body` yerleşimi korunmuştur.
- **NOT_RUN / ölçülmemiş sınırlar:** Fiziksel mobil/masaüstü cihazlar, kurulu Safari, fiziksel tarayıcı yakınlaştırması, sanal klavye, ekran okuyucu / yardımcı teknoloji ve gerçek sunucu yetki/veritabanı kabulü bu yerel sentetik tarayıcı koşusunda çalıştırılmadı (`NOT_RUN`). Sunucu test paketi ve uçtan uca hosted CI doğrulaması PR üzerindeki GitHub Actions koşusunda doğrulanır. Mevcut P-12 istisnaları ve NAV-200 korunur.

## #701 · Nihai inceleme düzeltmeleri (P2-1, P2-2)

Bağımsız ürün incelemesi güncel main ile birleştirilmiş ağaçta iki P2 bulgusu bildirdi. Düzeltme kaynağı [`972dc65`](https://github.com/emrahozcelik/servora-med/commit/972dc65c786f61ece9b0d3857e917732ee535fff) (`972dc65c786f61ece9b0d3857e917732ee535fff`), main tabanı `73202cb` (`73202cb435ff81dd26cef1aa7b2d7a6092a2a5bf`), birleşim `9f147a3` (`9f147a32185c0e527583017316d6bb4d4ea850d3`). Önceki dört dilim ve kabul düzeltmeleri değiştirilmedi; #700 dokümantasyonu ayrı tutuldu. Bu bölümdeki ölçümler `final-review/` alt klasöründe saklanır; yukarıdaki ilk arşiv `624438e` için olduğu gibi korunmuştur.

- **P2-1 (kapatıldı) — görünürlük kapsamı değişiminde eski DOM:** `NotificationCenter.tsx` görüntülenen listeyi, sayacı, makbuzu, hata mesajını, bekleyen eylem kilitlerini ve ilgili eylemleri `scopeGen` ile geçerli `visibilityKey` kapsamına bağlar (P-07’deki `queryKey`/kapsam eşleştirme yaklaşımı). `visibilityKey` değiştiğinde kapsam nesli render sırasında artırılır; ilk committed DOM yeni kapsamın yükleme durumunu gösterir, eski liste öğesi, eski rozet, eski hata, eski makbuz ve açık Popconfirm ilk DOM’da bulunmaz. Panel açık kalır, kullanıcı görünümü korunur ve odak panel içinde tutulur.
- **P2-2 (kapatıldı) — kapsam değişiminden sonra eski navigasyon:** Mevcut `activationRef` ve istek nesli mekanizmaları kapsam nesliyle birleştirildi. Kapsam değişiminde uçuştaki aktivasyon, dismiss, toplu temizleme (okunanları/tümünü) ve okuma devamları geçersizleşir; gecikmiş başarılı veya başarısız sonuçlar ile 401/403 yanıtları navigasyon, eski içerik, eski hata veya eski makbuz üretmez. Yeni bir genel durum yönetimi altyapısı eklenmedi.
- **Kalıcı regresyon testleri (`notification-center.test.tsx`):** P2-1 için React `Profiler` `onRender` ile ilk committed DOM örneklenir; eski kaynakta ilk örnek `{ oldItem: true, badge: "2", oldError: true, popconfirm: true }` verir, düzeltmede eski öğe/rozet/hata/makbuz/popconfirm içermez ve yükleme durumunu gösterir. P2-2 için gecikmiş başarılı aktivasyon (navigasyon yok, yeni kapsam yeniden yüklenmez), başarısız aktivasyon (genel hata, 401, 403 — eski hata/oturum/erişim durumu yeni kapsama taşınmaz), başarılı ve başarısız dismiss, başarılı ve başarısız toplu temizleme ile okunanları temizleme senaryoları eklendi. Ayrıca güncel main’deki PM/V3 `job.outcome_review_requested` ve `job.outcome_review_answered` bildirimlerinin render ve iş kartı navigasyonu kapsandı. Yeni testlerin 10/11’i düzeltme öncesi kaynakta başarısız olur (`10 failed | 57 passed`); PM/V3 kapsam testi eski kaynakta da geçer.
- **Doğrulama (Node `v22.23.4`, `web/`):**
  - `npm run build` PASS; `npm run bundle:check` PASS (110 JS chunk, tümü ≤ 500.000 byte).
  - `npm test -- --run`: **314/314 dosya, 4.358/4.358 test PASS** (`notification-center.test.tsx` 67/67).
  - `P08_OUT=docs/evidence/ui-009-p08/final-review node scripts/ui-009-p08-acceptance.mjs`: **39/39 akış, 0 hata, 156/156 gerçek hedef, 70 ekran görüntüsü PASS**. Ölçüm ve görüntüler [`final-review/results.json`](final-review/results.json) ve [`final-review/SHA256SUMS`](final-review/SHA256SUMS) (71/71 doğrulandı) içinde.
  - Birleşik regresyonlar: `smoke:responsive` PASS; `smoke:c2` 116/116 kontrol, 40 yüzey PASS; P-02.4 21/21, P-03 35/35, P-04 28/28, P-06 22/22, P-07 44/44, P-07 oturum 14/14 PASS.
- **Ölçülmeyen sınırlar:** Yukarıdaki `NOT_RUN` sınırları geçerlidir. Kapsam değişiminin ilk DOM’u jsdom’da React Profiler ile doğrulandı; gerçek tarayıcıda eski verinin ekranda kalma süresi ayrıca ölçülmedi. #701 exact-head hosted CI sonuçları PR üzerinde izlenir; merge ve production kararı ayrıdır (Wave 3 ve production `HOLD`).
