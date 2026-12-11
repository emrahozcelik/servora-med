# PM — Geçmiş görüşme kurtarma (PR-2 web) kabul kanıtı

11 Aralık 2026, main hizalaması sonrası. Başlangıç (baseline) noktası güncel main `a71493fcda88ecdd8a7c1b08e8542c022d784a3a` (UI-009 P-01 Option A AppShell kaydırma payı dahil). Adayın derlenen kaynak SHA’sı, bu main’i PR dalına birleştiren `77094f2380cee66215313210818f1ed226774fe2` merge commit’idir (inceleme düzeltmeleri, POST 403/404 erişim denetimi ve terminal durum düzeltmeleri dahil). Aday çekimleri bu commit’in temiz `web/src` ağacından alındı; çalışma ağacında yalnızca yeniden üretilen kanıt dosyaları değişmişti. Sonraki PR başı yalnızca bu kanıt paketini ve README’yi ekler; `web/src` ve `server` aynı kalır.

**Önceki tur:** `7ea637a` baseline’ı ve `76a9285` adayıyla alınan kanıtın README’si, manifesti, ölçümleri ve karşılaştırması [history/39e5072/](history/39e5072/) altında korunur. O turun PNG dosyaları `39e5072` commit’inde git geçmişinde durur. Main hizalaması bu turun sonucunu değiştirmedi: aday PNG sayısı (123), bayrak-kapalı karşılaştırma (35/35 bayt-düzeyinde özdeş) ve PM düğmesi için hedef ihlali yokluğu aynı kaldı.

## Ortam ve sınırlar

- **Tarayıcı:** Playwright Chromium `140.0.7339.186` (headless)
- **Yerel ayar / saat dilimi / sabit saat:** `tr-TR`, `Europe/Istanbul`, `2026-12-01T13:00:00.000Z` (16:00 TRT)
- **Uygulama sınırı:** Gerçek Vite üretim derlemesi (`vite preview` + üretim CSS, `AppShell`, `JobWorkspace`, `JobDetailScreen`), `EventSource` devre dışı, HTTP sınırında sentetik yanıtlar (`mockedEndpoints` listesi [aday ölçümlerinde](candidate/measurements.json) kayıtlıdır).
- **Dosya doğrulama listesi:** [SHA256SUMS](SHA256SUMS)

## Yedi modda önce ve sonra

Her satırda aynı sentetik kayıtlar, `tr-TR` yerel ayarı ve sabit saat kullanıldı. Kompakt modlarda (`320×800`, `390×844`, `768×1024`, `%400` reflow, azaltılmış hareket) `WheelDateTimeField` açılır tekerleği, masaüstü ve `%200` metin modlarında yerel tarayıcı tarih-saat girdisi çalışır.

| Mod | Ayar | Baseline (Bayrak kapalı — A/B/C) | Aday — Personel (`PastMeetingRecordDrawer`) | Aday — Yönetici (`MEETING_HELD`) & Onay özeti |
| --- | --- | --- | --- | --- |
| Küçük telefon | `320 × 800`, dokunmatik | [A](baseline/a-flag-off-phone-320-decision.png) · [B](baseline/b-flag-off-phone-320-options.png) · [C-Liste](baseline/c-flag-off-list-phone-320.png) | [Giriş](candidate/a-flag-on-phone-320-entry.png) · [Alanlar](candidate/a-flag-on-phone-320-fields.png) | [Seçenekler](candidate/b-flag-on-phone-320-options.png) · [Seçili](candidate/b-flag-on-phone-320-selected.png) · [Çift zaman](candidate/d-approval-two-times-phone-320.png) |
| Standart telefon | `390 × 844`, dokunmatik | [A](baseline/a-flag-off-phone-390-decision.png) · [B](baseline/b-flag-off-phone-390-options.png) · [C-Liste](baseline/c-flag-off-list-phone-390.png) | [Giriş](candidate/a-flag-on-phone-390-entry.png) · [Alanlar](candidate/a-flag-on-phone-390-fields.png) · [Tekerlek](candidate/a-flag-on-phone-390-wheel.png) · [Doğrulama](candidate/a-flag-on-phone-390-validation.png) · [Bekleyen](candidate/a-flag-on-phone-390-pending.png) · [Yerleşik](candidate/a-flag-on-phone-390-settled.png) | [Seçenekler](candidate/b-flag-on-phone-390-options.png) · [Seçili](candidate/b-flag-on-phone-390-selected.png) · [Tekerlek](candidate/b-flag-on-phone-390-wheel.png) · [Bekleyen](candidate/b-flag-on-phone-390-pending.png) · [Makbuz](candidate/b-flag-on-phone-390-receipt.png) · [Çift zaman](candidate/d-approval-two-times-phone-390.png) |
| Tablet | `768 × 1024`, dokunmatik | [A](baseline/a-flag-off-tablet-decision.png) · [B](baseline/b-flag-off-tablet-options.png) · [C-Pano](baseline/c-flag-off-board-tablet.png) | [Giriş](candidate/a-flag-on-tablet-entry.png) · [Alanlar](candidate/a-flag-on-tablet-fields.png) | [Seçenekler](candidate/b-flag-on-tablet-options.png) · [Seçili](candidate/b-flag-on-tablet-selected.png) · [Çift zaman](candidate/d-approval-two-times-tablet.png) |
| Masaüstü | `1440 × 900` | [A](baseline/a-flag-off-desktop-decision.png) · [B](baseline/b-flag-off-desktop-options.png) · [C-Pano](baseline/c-flag-off-board-desktop.png) | [Giriş](candidate/a-flag-on-desktop-entry.png) · [Alanlar](candidate/a-flag-on-desktop-fields.png) · [Doğrulama](candidate/a-flag-on-desktop-validation.png) · [Bekleyen](candidate/a-flag-on-desktop-pending.png) · [Yerleşik](candidate/a-flag-on-desktop-settled.png) | [Seçenekler](candidate/b-flag-on-desktop-options.png) · [Seçili](candidate/b-flag-on-desktop-selected.png) · [Bekleyen](candidate/b-flag-on-desktop-pending.png) · [Makbuz](candidate/b-flag-on-desktop-receipt.png) · [Çift zaman](candidate/d-approval-two-times-desktop.png) |
| %200 metin | `1280 × 900`, kök font %200 | [A](baseline/a-flag-off-text-200-decision.png) · [B](baseline/b-flag-off-text-200-options.png) · [C-Liste](baseline/c-flag-off-list-text-200.png) | [Giriş](candidate/a-flag-on-text-200-entry.png) · [Alanlar](candidate/a-flag-on-text-200-fields.png) · [Eylemler](candidate/a-flag-on-text-200-actions.png) | [Seçenekler](candidate/b-flag-on-text-200-options.png) · [Seçili](candidate/b-flag-on-text-200-selected.png) · [Eylemler](candidate/b-flag-on-text-200-actions.png) · [Çift zaman](candidate/d-approval-two-times-text-200.png) |
| %400 reflow eşdeğeri | `1280 × 900` üzerinden `320 × 225` CSS px | [A](baseline/a-flag-off-reflow-400-decision.png) · [B](baseline/b-flag-off-reflow-400-options.png) · [C-Detay](baseline/c-flag-off-detail-reflow-400.png) | [Giriş](candidate/a-flag-on-reflow-400-entry.png) · [Alanlar](candidate/a-flag-on-reflow-400-fields.png) · [Tekerlek](candidate/a-flag-on-reflow-400-wheel.png) · [Eylemler](candidate/a-flag-on-reflow-400-actions.png) | [Seçenekler](candidate/b-flag-on-reflow-400-options.png) · [Seçili](candidate/b-flag-on-reflow-400-selected.png) · [Eylemler](candidate/b-flag-on-reflow-400-actions.png) · [Çift zaman](candidate/d-approval-two-times-reflow-400.png) |
| Azaltılmış hareket | `390 × 844`, `prefers-reduced-motion: reduce` | [A](baseline/a-flag-off-reduced-motion-decision.png) · [B](baseline/b-flag-off-reduced-motion-options.png) · [C-Detay](baseline/c-flag-off-detail-reduced-motion.png) | [Giriş](candidate/a-flag-on-reduced-motion-entry.png) · [Alanlar](candidate/a-flag-on-reduced-motion-fields.png) · [Tekerlek](candidate/a-flag-on-reduced-motion-wheel.png) | [Seçenekler](candidate/b-flag-on-reduced-motion-options.png) · [Seçili](candidate/b-flag-on-reduced-motion-selected.png) · [Çift zaman](candidate/d-approval-two-times-reduced-motion.png) |

## Senaryolar (A–E) ve doğrulanmış davranış

| Senaryo | Kapsam ve sonuç | Kanıt bağlantıları |
| --- | --- | --- |
| **A — Personel (`RECORD_PAST_MEETING`)** | Bayrak kapalıyken karar panelinde yalnızca birincil **İşi başlat** düğmesi görünür. Bayrak açık ancak `pastMeetingRecordAvailable: false` (planlanan bitiş henüz geçmemiş) iken panel bayrak kapalı durumla metin-özdeştir. Uygun kartta ikincil **Geçmiş görüşmeyi kaydet** düğmesi ve tek satırlık ipucu görünür; drawer açılır, boş gönderimde alan doğrulaması gösterir, beklerken düğmeleri kilitler (`Kaydediliyor…`), `POST /api/job-cards/:id/record-past-meeting` tek kez `{ clientActionId, expectedVersion, meetingAt }` gövdesiyle gönderilir ve başarı sonrası sayfa `Uygulanıyor` durumuna geçip yeşil onay makbuzu ve bilgi çipini gösterir. | [Bayrak açık ama uygun değil (390)](candidate/a-flag-on-false-phone-390-decision.png) · [Masaüstü](candidate/a-flag-on-false-desktop-decision.png) · [Giriş (390)](candidate/a-flag-on-phone-390-entry.png) · [Doğrulama (390)](candidate/a-flag-on-phone-390-validation.png) · [Bekleyen (390)](candidate/a-flag-on-phone-390-pending.png) · [Yerleşik (390)](candidate/a-flag-on-phone-390-settled.png) |
| **B — Yönetici (`MEETING_HELD`)** | Bayrak kapalıyken `Görevi çözüme ulaştır` drawer’ında `MEETING_HELD` seçeneği yoktur. `meetingHeldDecisionAvailable: true` iken **Görüşme gerçekleşti, sonuç kaydı bekleniyor** radyo seçeneği (önerilmemiş, ön-seçimsiz) görünür; seçildiğinde yalnızca zaman alanı, isteğe bağlı not ve nötr bilgi `İşlem sonucu` önizlemesi açılır. Tek `POST /resolve` isteği `{ clientActionId, resolution: "MEETING_HELD", reportedMeetingAt, note }` gövdesiyle gönderilir; başarıda yeşil onay yerine nötr mavi bilgi makbuzu (`detail-feedback-info`) gösterilir. | [Bayrak kapalı (390)](candidate/b-flag-off-phone-390-options.png) · [Seçenekler (390)](candidate/b-flag-on-phone-390-options.png) · [Seçili (390)](candidate/b-flag-on-phone-390-selected.png) · [Bekleyen (390)](candidate/b-flag-on-phone-390-pending.png) · [Nötr makbuz (390)](candidate/b-flag-on-phone-390-receipt.png) · [Seçili (Masaüstü)](candidate/b-flag-on-desktop-selected.png) |
| **C — Sonuç kaydı bekleniyor çipi** | `pastMeetingResultPending: true` olduğunda İş Listesi (`JobRow`), Pano (`JobBoard`) ve İş Detayı başlığında (`JobDetailPanel`) ikonlu **Geçmiş görüşme · Sonuç kaydı bekleniyor** mavi bilgi çipi görünür; bayrak kapalı / `false` durumda hiçbiri çip göstermez. | [Liste kapalı (390)](candidate/c-flag-off-list-phone-390.png) · [Liste açık (390)](candidate/c-flag-on-list-phone-390.png) · [Pano açık (Masaüstü)](candidate/c-flag-on-board-desktop.png) · [Detay açık (390)](candidate/c-flag-on-detail-phone-390.png) |
| **D — Kayıt sonrası gönderim ve onay** | (1) Satışsız `IN_PROGRESS` geçmiş görüşmede `MeetingResultFacts` içinde **Geçmiş kayıt zamanı** yer alır ve tekil **Kontrole gönder** diyaloğu açılır. (2) Bağlı satış taslağı varken gönderim diyaloğu **Bağlı satış kaydı** çift notunu gösterir. (3) `WAITING_APPROVAL` yönetici özetinde beyan yoksa iki zaman bloğu çıkmaz (bağlı satışlı ve satışsız). (4) `meetingHeldDeclaration` varken **Personelin kaydettiği görüşme zamanı** ve **Yöneticinin beyan ettiği görüşme zamanı** yan yana gösterilir (bağlı satışlı ve satışsız). | [Satışsız sayfa (390)](candidate/d-nosale-phone-390-page.png) · [Satışsız gönderim (390)](candidate/d-nosale-phone-390-submit-dialog.png) · [Bağlı satış gönderimi (390)](candidate/d-linked-sale-phone-390-submit-dialog.png) · [Beyansız onay (390)](candidate/d-approval-no-decl-phone-390.png) · [Beyansız bağlı satış (390)](candidate/d-approval-no-decl-pair-dialog-phone-390.png) · [İki zaman (Masaüstü)](candidate/d-approval-two-times-desktop.png) · [İki zaman + bağlı satış (Masaüstü)](candidate/d-approval-two-times-pair-dialog-desktop.png) |
| **E — Normal akış karşılaştırması** | Baseline (main `a71493f`) ve aday (`77094f2`) üzerinde aynı sentetik bayrak-kapalı A, B, C senaryoları 7 modda (35 çift) çalıştırıldı. 35/35 çift bayt-düzeyinde özdeş. Ayrıca bayrak açık ama `pastMeetingRecordAvailable: false` kartında karar paneli metni bayrak-kapalı durumla aynıdır; bu kartın fikstüründe açık talep olmadığı için sayfa yüksekliği ve kaydırma konumu farklıdır (`a-flag-on-false-*`). | [comparison.json](comparison.json) |

## Ölçüm özeti

- **Kapsam:** Adayda **123 PNG** (10.335.573 bayt), baseline’da **35 PNG** (2.642.762 bayt); toplam **158 PNG** (~12,38 MiB, ~12 MB hedefi civarında). Kayıtlar: [aday ölçümleri](candidate/measurements.json) ve [baseline ölçümleri](baseline/measurements.json).
- **Yatay taşma (`documentOverflow`, `formOverflow`, `drawerOverflow`, `wheelOverflow`):** Tüm 123 aday ve 35 baseline çekiminde **0 taşma**.
- **Odak döngüsü (`focusChecks`):** Standart telefon (`390×844`) ve masaüstünde (`1440×900`) hem `PastMeetingRecordDrawer` hem `ManagerRecoveryDrawer` için açılış odağı drawer içinde, `Tab` ve `Shift+Tab` drawer içinde kalıyor, `Vazgeç` tıklaması ve `Escape` tuşu odağı tetikleyici düğmeye döndürüyor (4/4 geçti). Tekerlek (`WheelSheet`) `Escape` sonrası odağı tarih tetikleyicisine döndürdü.
- **Sayfa / konsol / ağ hataları:** `0 pageerror`, `0 console.error`, `0` beklenmedik istek.
- **POST gövdeleri:** `record-past-meeting` (`{ clientActionId, expectedVersion: 4, meetingAt }`) ve `resolve` (`{ clientActionId, resolution: "MEETING_HELD", reportedMeetingAt, note }`) her koşuda tam **1 kez** gönderildi.
- **Etkileşim hedefleri (`≥ 44 × 44 CSS px`):**
  - `PastMeetingRecordDrawer` (tüm 7 mod), `WheelSheet` (tüm kompakt modlar), `ManagerRecoveryDrawer` (`MEETING_HELD` tüm 7 mod) ve `JobApprovalReviewPanel` (tüm 7 mod) içinde **0 ihlal** (tüm düğme, radyo satırı ve girdiler `≥ 44 × 44 px`).
  - Tüm mobil/tablet/yakınlaştırma/reflow modlarında (`phone-320`, `phone-390`, `tablet`, `text-200`, `reflow-400`, `reduced-motion`) `JobDecisionPanel` içindeki **İşi başlat** ve **Geçmiş görüşmeyi kaydet** düğmeleri `≥ 44 px`.
  - **Önceden mevcut / masaüstü istisnası (şeffaf rapor):** Masaüstü (`1440 × 900`, `> 48rem`) kırılımında `styles.css` satır 7230 gereği `.review-buttons .compact-button` yüksekliği **43,59 px** ölçülür (`İşi başlat` `120 × 43,59`, `Kontrole gönder` `166,38 × 43,59`, `Not ekle` `120 × 43,59`; baseline’daki `İşi başlat` da `120 × 43,59`). Ayrıca iş listesi başlık bağlantısı (`a.job-row-title-link`, `25 px`), satış/ekmek kırıntısı satır içi bağlantıları (`22–24 px`), `<details><summary>` (`Ayrıntı` `37,98 × 44 px`, `Takip kapsamını düzenle` `24 px`) ve `JobDetail` içindeki ikincil `Not ekle` düğmesi (`43,59 px`) `measurements.json` içindeki `targetViolations` listesinde açıkça kayıtlıdır.

## Karşılaştırma sonucu (`comparison.json`)

- **Toplam çift:** 35 (A bayrak-kapalı 7 mod + B bayrak-kapalı 7 mod + C bayrak-kapalı liste/pano/detay × 7 mod)
- **Bayt-düzeyinde özdeş:** 35 / 35
- **Yalnızca piksel/alt-piksel farkı:** 0 / 35 (ilk koşuda `c-flag-off-detail-tablet.png` 3 baytlık sıkıştırma farkı göstermişti; yeniden üretimde özdeş)
- **DOM veya geometri farkı:** 0 / 35

## Bağımsız inceleme ve düzeltmeler

Bağımsız kod ve görsel incelemede P1 bulgu çıkmadı. Kapatılan bulgular (`743d866`): kayıt reddinden sonraki yenilemede 403/404 erişim kaybının mevcut erişim kaybı durumuna bağlanması ve başarısız yenilemede sessiz kalmama; uygunluğu kaybolan formda açıklama satırı; `acceptedAt` alt sınırının tam dakikaya yukarı yuvarlanması; yönetici `reportedMeetingAt` doğrulama hatasının Türkçe gösterilmesi; bilgi çipinin %200 metinde kelime ortasından bölünmemesi ([pano %200](candidate/c-flag-on-board-text-200.png)); kompakt modlarda zaman alanı ile `Şimdi` düğmesinin aynı satırda kalması ([320 alanlar](candidate/a-flag-on-phone-320-fields.png)); ipucunun paneldeki diğer notlar gibi düğmelerin üstüne alınması ([tablet giriş](candidate/a-flag-on-tablet-entry.png)); `MEETING_HELD` önizlemesindeki tekrar eden satırın kaldırılması.

**Son inceleme (`d24612d`, `76a9285`; [Codex P2 inceleme başlığı](https://github.com/emrahozcelik/servora-med/pull/662#discussion_r4884411481)):** `RECORD_PAST_MEETING` POST’u doğrudan 403/404 döndüğünde kanonik GET ile görüntüleme erişimi yeniden denetlenir. GET de 403/404 dönerse çekmece kapanır ve ekran terminal erişim kaybı durumuna geçer. GET başarılıysa güncel yetki ve uygunluk uygulanır. Diğer okuma hatalarında mevcut stale yolu kullanılır. POST otomatik tekrarlanmaz. Yeni **Geçmiş görüşmeyi kaydet** düğmesi her genişlikte en az 44 px yüksekliktedir; aday ölçümlerinde bu düğme için hedef ihlali yoktur. Terminal erişim kaybında, kayıptan önce sıraya giren realtime yenilemeleri yeni bir GET başlatmaz; odak terminal hata ekranına taşınır.

**PR-2 öncesinden kalan, bu PR’ın değiştirmediği durumlar:** masaüstünde `.review-buttons .compact-button` yüksekliği 43,59 px; 1280 × 900 %200 metinde sağ sütunun sol özet tablosuyla çakışması ve 14 px gövde metni; %200 metinde pano kartı kolonunun çok dar kalması (ör. `Uygulanıyor` sözcüğünün bölünmesi); telefonda onay diyaloğu başlığının üst çubuğun arkasında kalması. Hepsi baseline PNG’lerinde de görülür.

## Bilinen sınırlar

- Tüm API yanıtları HTTP sınırında sentetiktir (`page.route('**/api/**')`); gerçek backend/PostgreSQL yazımı veya yetki denetimi doğrulamaz.
- Masaüstü Playwright Chromium emülasyonu kullanılmıştır; fiziksel iOS/Android cihaz veya Safari/WebKit çalıştırılmamıştır.
- `%200` metin ölçeklemesi `html { font-size: 200% !important; }` ile, `%400` reflow `320 × 225` CSS piksel görünüm alanıyla temsil edilmiştir; yerel tarayıcı yakınlaştırması ayrı çalıştırılmamıştır.
- Gerçek ekran okuyucu (VoiceOver / NVDA) oturumu çalıştırılmamıştır.

## Yeniden üretim

```bash
# Aday (candidate)
cd web && npm run -s build >/dev/null
PM_PROFILE=candidate PM_EVIDENCE_DIR=../docs/evidence/pm-past-meeting/candidate \
  node scripts/pm-past-meeting-acceptance.mjs

# Baseline (güncel main a71493f ayrı worktree üzerinde)
PM_PROFILE=baseline \
  PM_WEB_ROOT=<a71493f checkout>/web \
  PM_EVIDENCE_DIR=../docs/evidence/pm-past-meeting/baseline \
  node scripts/pm-past-meeting-acceptance.mjs

# Karşılaştırma
PM_PROFILE=compare \
  PM_BASELINE_DIR=../docs/evidence/pm-past-meeting/baseline \
  PM_CANDIDATE_DIR=../docs/evidence/pm-past-meeting/candidate \
  PM_OUT_FILE=../docs/evidence/pm-past-meeting/comparison.json \
  node scripts/pm-past-meeting-acceptance.mjs
```
