# Yeni Modüller İçin UI/UX Fırsatları, Native Bileşen İlkeleri ve Depo/Stok Ortaklaştırma Önerisi

**19 Aralık 2026 · Revizyon kanıtı `02021b8` · İlk UI envanter ölçüm tabanı `13698ff` · Dokümantasyon ve inceleme sırası; uygulama ya da yayın onayı değil.**

İlgili sahip ve referans belgeler: [UI-009 program yol haritası](2026-12-12-ui-009-standardization-roadmap.md) · [17 Aralık ortaklaştırma yol haritası](2026-12-17-ui-009-consolidation-roadmap.md) · [OPNEX yol haritası ve karar günlüğü](2026-12-09-opnex-roadmap/README.md) · [ENG yol haritası](2026-12-01-flow-001a-eng-a/ENG-yol-haritasi-ve-karar-kaydi.md) · [DESIGN.md](../../DESIGN.md) · [DECISIONS.md](../../DECISIONS.md) · [Modül ve yetenek kataloğu](../product/module-catalog.md)

> **Kapsam:** Belgede yeni çevre modülleri için UI/UX fırsatları ve Depo/Stok uzlaştırması var. Modül önceliği, uygulama, migration veya production izni vermez. Warehouse yönü için son #517; öncelik için kanonik OPNEX yol haritası geçerli.

---

## 1. Yeni Modüller İçin Hazır Ortak Çekirdek (`main` `13698ff`)

UI-009 (Dalga 1–3, P-06.5, 17 Aralık ortaklaştırma adımları 1–7 ve A/B/C3 düzeltmeleri) sonrasında yeni modüllerde sıfırdan yazılmaması gereken, 33 sınır/sözleşme testi ve tarayıcı smoke paketiyle korunan çekirdek katman hazır durumdadır:

| Katman | Hazır Ortak Bileşenler (`web/src/`) | Mevcut Kullanım (`13698ff`) |
| --- | --- | --- |
| **Kabuk & Gezinme** | `AppShell`, `PageHeader`, `RouteNavStrip`, `PressedFilterStrip`, `HorizontalControlStrip`, `CommandPalette`, `shell/context-return.ts` | `PageHeader`: 31 dosya / 63 kullanım |
| **Arama, Filtre & Sayfalama** | `ListSearch` (P-06.5), `FilterSheet`, `ServoraListPagination` | `ListSearch`: 12 dosya · `ServoraListPagination`: 14 dosya |
| **Form & Girdi** | `ResponsiveFormDrawer`, `WheelDateTimeField` (ölçeklenebilir çark), `PhoneInput`, `PasswordInput`, `navigation/unsaved-changes.tsx` | `WheelDateTimeField`: 25 dosya / 38 kullanım · `ResponsiveFormDrawer`: 11 dosya |
| **Durum, Onay & Geri Bildirim** | `ResultState`, `EmptyState`, `LoadingSkeleton`, `SessionReadError`, `ConfirmationAction`, `ReasonDialog`, `useAppFeedback` | `ResultState`: 33 dosya · `EmptyState`: 22 dosya · `LoadingSkeleton`: 20 dosya |
| **Detay & Sinyaller** | `RecordDescriptions`, `StatusChip`, `PriorityChip`, `UserAvatar`/`InlineAvatar`, `MetricStatistic`, `WorkflowSteps` (P-14, korumalı) | `RecordDescriptions`: 9 dosya · `ConfirmationAction`: 13 dosya |
| **Tablo & Rapor Okuma** | `OperationalTable` (1,3 KiB native tablo + mobil kart), `reports/report-read.tsx` (`useReportRead`, `ReportDenied`) | `OperationalTable`: 4 dosya / 6 kullanım |

**Native-first ve paket sınırı (`#780` birleşti):** [DESIGN.md](../../DESIGN.md#ant-component-adoption-policy) yeni yüzeyde yerel HTML ve sahipli bileşenleri tercih eder; karmaşık mevcut Ant adaptörleri desteklenir. Doğrudan alt-yol kullanılır. `#780` exact main CI başarılı; §7’deki paket farkı yerel derleme ölçümü, canlı performans sonucu değildir.

---

## 2. En Yüksek Kaldıraçlı 5 UI/UX Fırsatı

Yeni modüllerde tekrarlayan hataları ve paralel bileşen dağınıklığını önlemek için kod tabanındaki gerçek boşluklara dayanan beş fırsat:

1. **`useReportRead` + `ReportDenied` desenini modül-bağımsız veri okuma standardına taşımak**
   - Mevcut hook anahtar değişiminde eski cevabı yok sayar; ağ isteğini iptal etmez. İsteğe bağlı geçici hatada son sonucu saklayabilir. Rapor dışı ilk tüketiciyle ele alın: 401/403, kapsam değişimi ve kapalı/okunamayan modülde (404/503) stok sonucu ile açık yazma formunu temizle. Aynı ve yetkili kapsamda sıradan geçici hatanın son kaydı yalnız açık etiketli okuma içindir, işlem önkoşulu değildir.

2. **Varlık seçici ailesini (`EntitySearchSelect` tabanı) netleştirmek**
   - `13698ff` taramasında `StaffSelect` 1 dosyada kullanılırken 17 doğrudan `listStaff()` çağrısı sürüyor; `CustomerSearchSelect` (7 dosya) ve `ProductSelect` (5 dosya) arama/hata akışlarını ayrı taşıyor.
   - İlk gerçek tüketicide istek ve seçim davranışını paylaşın: açık seçim, eski cevabı yok sayma, yüklenirken seçim koruma, hata/tekrar ve erişim durumları. Tek ortak ekran, endpoint veya varlık sahibi oluşturmayın.

3. **Ticari ve stok ekranları için eksik 3 primitif: Sayısal/Tutar, Tablo Hizalama ve Kalem Satırı**
   - **`OperationalTable` genişlemesi:** Sağa hizalı sayısal kolon (`tabular-nums`), birim/para formatlama ve alt toplam (`footer`) satırı desteği eklendiğinde stok/cari listelerinin büyük bölümü Ant `Table` yüküne girmeden çözülebilir.
   - **Sayısal / Para / Ondalıklı Miktar girdisi:** `web/src/jobs/product-quantity.ts` tam sayı adedi (DELIVERY-QTY-001, SALE-QTY-001) çözüyor; Ön Muhasebe (tutar, KDV, iskonto, TRY/USD/EUR) ve ileride ondalıklı ölçü gerektiren kalemler için `tr-TR` ondalık/binlik ayrımlı + `inputMode="decimal"` ortak girdi/formatlayıcı çifti gerekecek.
   - **Çok satırlı belge/fiş kalem düzeni (`LineItemsEditor`):** Genel bir form motoru kurmadan; mobilde yığılı satır, masaüstünde hizalı ızgara, satır ekleme/silme ve silme sonrası erişilebilir odak dönüşünü ortaklaştıran hafif düzen bileşeni (Depo transfer/sayım, Bakım parça listesi, Ön Muhasebe teklif/belge kalemleri).

4. **`web/src/styles.css` büyümesini dondurmak ve ortak form-satırı boşluklarını kapatmak**
   - `13698ff` itibarıyla 22 CSS dosyası toplam `13.094` satır, tek başına `web/src/styles.css` `9.751` satırdır.
   - Yeni modül CSS'i mevcut DESIGN sahipliğinde kalır; tek başına satır sayısı refaktör gerekçesi değil. FieldVerification hizalaması ancak ölçülen küçük görsel iş olarak, etiket/odak/dokunma hedefini koruyarak değerlendirilir.

5. **Yeni Modül Ekran Şablonu + `MetricStatistic` & `FilterSheet` kompozisyonu**
   - `MetricStatistic` (1 dosya) ve `FilterSheet` (2 dosya) hâlihazırda az kullanılıyor. Yeni modüllerin ana ekranları iki net kompozisyona oturtulabilir:
     - **Operasyon / Liste Ekranı:** `PageHeader` → (opsiyonel 2–4 `MetricStatistic` özet bandı) → `ListSearch` + `PressedFilterStrip` + `FilterSheet` → `OperationalTable` (veya alan kartları) → `ServoraListPagination`.
     - **Belge / Kayıt Detay Ekranı:** `PageHeader` (geri dönüş + tek birincil aksiyon) → durum/risk bandı (`StatusChip`) → `RecordDescriptions` → bağlı kalemler/akış (`OperationalTable` / zaman çizelgesi) → `ResponsiveFormDrawer` aksiyonları.
   - Bu iki kompozisyonun `DESIGN.md` içine kısa bir *"Yeni Modül Başlangıç Reçetesi"* olarak eklenmesi, her yeni modülde sıfırdan yerleşim tartışması yapılmasını engeller.

---

## 3. Her Yeni Native Bileşeni İlk Gerçek Tüketicisiyle Birlikte Üretmek

Soyut ve tüketicisiz bir "UI kit sprinti" açmak yerine, açık kaynak araştırmasından (14 Aralık 2026) süzülen desenler **yalnızca ilk gerçek modül ekranıyla birlikte** native OPNEX bileşeni olarak kodlanır. Açık kaynak projeler (Twenty, Plane, Paperless-ngx, DocuSeal, Atlas CMMS, OpenMAINT, InvenTree, OpenBoxes, Odoo, Invoice Ninja) kod kopyalama kaynağı değil, **ekran/akış ve sözleşme ilhamıdır**; lisans sınırları korunur.

| Native OPNEX Bileşeni / Kabiliyeti | İlham Kaynağı | Olası İlk Tüketici (Ayrı GO Sonrası) | Beslediği Sonraki Modüller |
| --- | --- | --- | --- |
| **`OperationalTable` (sayısal/toplam) + `LineItemsEditor`** | InvenTree (hareket/lot/SKT), OpenBoxes, Invoice Ninja | **Depo / Stok (WH-A)** — açılış sayımı, transfer, bakiye/hareket | Araç stoku, Konsinye ekstresi, Bakım parça listesi, Ön Muhasebe |
| **`EntitySearchSelect` tabanı** | Mevcut `StaffSelect` / `CustomerSearchSelect` / `ProductSelect` | **Depo / Stok (WH-A)** — konum/depo seçici + mevcut personel/müşteri seçicileri | Tedarikçi, Cihaz/Varlık, Cari Hesap seçicileri |
| **`UnifiedTimeline` (Filtreli Zaman Çizelgesi) + `NextActionCard`** | Twenty ilişki zaman çizelgesi | **Müşteri 2.0** — birleşik müşteri geçmişi ve sıradaki eylem | Bakım cihaz geçmişi, Belge/Sözleşme geçmişi |
| **`RouteStopList` + `SavedViewBar` + `CsvExport`** | Odoo 20 My Map, Jobber mobil, Plane/Linear Views | **Günüm / Takvim 2.0** — günlük durak sırası + kayıtlı liste görünümleri | İşler, Müşteriler, Depo/Stok, Ön Muhasebe, Raporlar |
| **`AttachmentStrip` + `SignatureCanvas` + `OfflineDraftQueue`** | Paperless-ngx, DocuSeal, Jobber POD, RxDB/PowerSync kuyruk fikri | **Belge Merkezi / Teslimat Kanıtı (POD)** | Bakım teknik servis raporu, Müşteri belgeleri, Ön Muhasebe irsaliye/fatura eki |

**Açık kaynak kullanım sınırı:** Ürün koduna yalnızca kendi native kodumuz veya izin verici (MIT / Apache-2.0 / BSD) kütüphaneler girer; AGPL/GPL ve kaynak-erişimli (BUSL/ELv2/BSL/SUL) projelerden kod kopyalanmaz. İleride gerçek ihtiyaç doğduğunda ayrı servis/araç olarak değerlendirilebilecek izin verici adaylar: rota optimizasyonu için VROOM (`BSD-2`) + OSRM/Valhalla (`BSD`/`Apache-2.0`), operasyon/ürün gözlemi için Uptime Kuma (`MIT`) ve self-host Umami (`MIT`), API/kuyruk için Scalar (`MIT`) ve BullMQ (`MIT`). MOD-006–011 sadeleştirmesi gereği sırf modül aç/kapa için harici feature-flag aracı (Unleash/Flagsmith) eklenmez; Müdahale Merkezi varken ikinci bir yönetici gelen kutusu açılmaz.

---

## 4. Açık Kaynak Raporunun Ötesinde 3 Pratik Fikir

1. **Tek `Bağlamdan İş Aç` sözleşmesi ("Mesajdan JobCard'a" fikrinin genelleştirilmesi)**
   - İlk kıyas yalnız mesajdan mevcut forma geçiş: düzenlenebilir başlık, yetkili açık onay öncesi sıfır yazım. Müşteri, atama ve tarih otomatik kesinleşmez; okunabilir bağlı iş varsa yenisi açılmaz; JobCard erişimi konuşma erişimi vermez. Çok kaynaklı ortak aksiyon ancak ikinci gerçek tüketiciyle tekrar değerlendirilir.
2. **Harici BI yerine "Metrik Sözlüğü" (Lightdash *metrics-as-code* ilhamı)**
   - Araştırma: önce mevcut tek metriğin sunucu tanımı, dönem ve paydasını belgeleyin. İkinci bir hesap motoru veya doğrulanmamış gösterge (ör. B1 takip önerisi ret oranı) üretmeyin.
3. **Storybook yerine sıfır-bağımlılık dahili `/dev/ui-catalog` yüzeyi**
   - Araştırma: dahili katalog yalnız mevcut Vite/Playwright örneklerinin ölçülebilir bir boşluğunu kapatıyorsa; canlı rotaya veya pakete girmez. Ayrı araç/altyapı projesi açılmaz.

---

## 5. Çalışma Sırası ve Ayrı Kabul Kapıları

1. **Şimdi: yalnız belge.** Bu notu son #517 kararlarıyla hizala ve kanıtı kayda geçir. #780 tamamlandı. Mevcut DESIGN desen kataloğunda örnek kompozisyon, ölçümlü küçük stil düzeltmeleri veya ilk rapor dışı okuma tüketicisi ayrı incelemeye girer. Toplu UI kiti, global CSS taşınması veya ürün kodu bu dokümanla açılmaz.
2. **Önce ENG.** ENG-3a/b/c ana dalda. ENG-A2.2 → ENG-B.1 → ENG-UI → ENG-ACCEPT sırası ve ayrı uygulama geçitleri korunur. A2.2 merge’i V5b aktivasyonu değildir; BR5 izole kabul, platform, writer ve production yetkisi ayrı. B1 gözlemi genel geliştirme yasağı değildir.
3. **ENG-ACCEPT sonrası ayrı Depo GO.** Depo’nun diğer çevre modüllerine göre önceliği bu belgeyle belirlenmez. WH-001/002, kullanılabilir dikey dilimde varsayılan kapalı kayıt, yetkili uçlar, konum, açılış sayımı, doğrulanma durumu ve bakiye/hareket görünümünü beraber taşır. WH-003, normal mal kabulü, çift yönlü transfer, yeniden sayım ve gerekçeli düzeltmeyi tamamlar. İkisi WH-A. Küçük PR'lara bölünebilir; eksik kapsamla gerçek stok pilotu açılmaz. ENG ile paralel Depo kodu ayrı ürün sahibi istisnası olmadan başlamaz.
4. **WH-A’dan sonra ayrı WH-004 GO.** JobCard’dan stok hareketine geçiş için fiilî hareket, kaynak konum, kalem kimliği, sayımın kapsadığı miktar, tekrar ve geçersizleştirme kanıtı gerekir. Tekli/çiftli onay, SALE-003, PM/V3, kapalı modül ve istisna kabulü ayrı. WH-004 öncesi Core stok yazmaz. Gerçek veri, modül etkinleştirme, migration uygulaması ve production yayını ayrı yetki.

---

## 6. Depo/Stok Ortaklaştırma Dokümanı — İskelet ve Karar Listesi

### 6.1 Son #517 ile güncel ürün arasındaki altı kontrol

[Son #517 ürün yönü WH-D01–14](https://github.com/emrahozcelik/servora-med/blob/ddf26e32bc1c4d8b9cc6fcc01cd48815bb8ae8e7/docs/backlog/2026-11-26-warehouse-module-research/README.md#L11-L46) ve [WH-A uygulama taslağı](https://github.com/emrahozcelik/servora-med/blob/ddf26e32bc1c4d8b9cc6fcc01cd48815bb8ae8e7/docs/backlog/2026-11-26-warehouse-module-research/07-wh-a-implementation-contract.md) esas. `89bf6b1` ilk tarihsel taban; 01–06’daki çelişkili ön taslaklar son sözleşme değildir.

| # | Alan | Güncel kontrol |
| --- | --- | --- |
| D-1 | Kurulum | #520 / MOD-003 / 075 mevcut; yeni genelleştirme veya menüden ibaret kayıt yok. WAREHOUSE tanımı yalnız çalışan ilk dilimle. |
| D-2 | Migration | Numara rezerve etme. İlgili kod dilimi açıldığında exact main’in kataloğundan belirle ve restore kapsamını ilk tabloyla doğrula. |
| D-3 | Core kancaları | WH-A bağımsız. WH-004’te güncel SALE-003 ve PM/V3 olayı, kaynak, replay ve sayım kapsamasıyla doğrulanır; onay ya da `delivered_at` tek başına stok kanıtı değil. |
| D-4 | Geçersizleştirme | WH-D06 mevcut: fiziksel dönüş kanıtı yoksa otomatik stok artışı yok. Kayıt hatası, fiilî iade, müşteride kalan ve bilinmeyen farklı sonuçlar. |
| D-5 | Yetki ve restore | Mevcut sahiplik, etkin/restore-fenced yetki ve BR7 kanıtını yeni tablo envanterine göre doğrula. Guard sahipliği, V5b profil numarası ve yedek formatı otomatik varsayılmaz. Ayrılış ve kalıcı silme sınırları korunur. |
| D-6 | UI | UI-009 ve #780 geçerli; ölçülen kapsam ve açık #679 sınırı korunur. Yeni bileşen veya ortak okuma yardımcısı ancak ilk gerçek tüketici ve kabul kanıtıyla. |

### 6.2 Depo/Stok Ortaklaştırma Dokümanı İskeleti (Hazırlanacak Belge Planı)

Önerilen dosya yolu: `docs/backlog/2026-12-19-warehouse-module-reconciliation.md` (kodlamadan önce tek sahip belgesi; `#517` klasörünü silmeden onun üzerine güncel mutabakat olarak bağlanır):

1. **§1 · Amaç, Taban ve Kapsam:** Exact main, son #517 ve ENG-ACCEPT sonrası ayrı Depo GO. WH-A bağımsız, JobCard bağlantısı WH-004.
2. **§2 · 26 Kasım `#517` ile Güncel `main` Uzlaştırması:** Yukarıdaki D-1..D-6 kaymalarının satır satır güncel kod referanslarıyla (`installation-modules/registry.ts`, `job-cards/service.ts`, `platform-access.ts`, `people/offboarding.ts`, `backup/restore/`) kapanışı.
3. **§3 · Veri Modeli ve Depolama Sözleşmesi:** Append-only `stock_movements` (SSoT) + satır kilitli `stock_balances` (Seçenek B), konum tipleri (`WAREHOUSE`, `VEHICLE`), açılış sayımı ve transfer için değişmez başlıklar, tam sayı miktar (`DELIVERY-QTY-001`/`SALE-QTY-001`) + eski kesirli satır kuralı.
4. **§4 · WH-004 için ayrı Core kancası:** Fiilî hareket/kaynak ve kalem olay kimliği, sayım tarafından kapsanmış miktar ve tekrar kontrolü. Tekil/çiftli onay, SALE-003, PM/V3 ve geçersizleştirme; onaydan veya tek bir zamandan fiziksel kanıt çıkarma.
5. **§5 · Güvenlik, DB Profili (V5b), BR7 Restore ve Offboarding:** Yeni tabloların 4-rol (`owner`/`migrator`/`runtime`/`guard`) ACL tanımı, `activeAclDigest`/`fencedAclDigest` güncellemesi, BR7 restore doğrulaması, `PL-D6` / `retire-identity` araç stoku kuralı ve ürün silme engeli mesajı.
6. **§6 · Modül Açma/Kapama ve Fail-Closed Davranışı:** `WAREHOUSE` descriptor'ı (`FRESH_INSTALL`, varsayılan kapalı), kapalıyken `404` / Core onaylarına müdahalesizlik, modül durumu okunamadığında `503` (MOD-002), geriye dönük doldurma yapılmaması.
7. **§7 · UI/UX Tasarım Sözleşmesi:** Mevcut bileşen/desen kataloğunu ve ölçülen kapsamı tekrar kullan; ilk gerçek ekran gerekiyorsa sayısal tablo/kalem düzenini doğrular. Önerilen useScopedRead/LineItemsEditor mevcut hazır kabiliyet değildir.
8. **§8 · Dilimleme ve Kabul Test Matrisi:** WH-001/002 kullanılabilir dikey dilim, WH-003 bağımsız mal kabul/transfer/sayım/düzeltme; WH-004 Core kancası ve fiziksel mutabakat ayrı. WA01–20, izole PG17 ve gerçek bileşen kanıtı korunur.
9. **§9 · Bilinçli Kapsam Dışı ve Dış Doğrulama Kalemleri:** `RETURN` / `CONSIGNMENT` (W3/W4), lot/SKT bloğu (W4), rezervasyon (W5), ERP otorite modu M2 (W6); mali müşavir (araç stoku / sevk irsaliyesi) ve ÜTS danışmanı doğrulamaları.

### 6.3 Korunan kararlar, yeni kararlar ve ayrı GO

W-K etiketleri takip içindir. WH-D01–14, eski B önerileriyle yeniden oylanmaz. Uygulama ayrıntısı ayrı incelemeye girer.

| # | Konu | Karar veya geçit | Durum |
| --- | --- | --- | --- |
| W-K1 | ENG sırası | Kanonik sıra: ENG-ACCEPT sonrası ayrı Depo GO. Paralel W1a veya Depo'nun ilk çevre modülü olması ayrı ürün kararı. | Yalnız istisna istenirse yeni karar |
| W-K2 | İlk dilim | WH-001/002 kullanılabilir dilim + WH-003 bağımsız operasyon; WH-004 ayrı. Menüsüz/hayalî özellik yok; yalnız descriptor teslimi yok. | WH-D02/11 korunur; her kod dilimi ayrı GO |
| W-K3 | Stok defteri | Append-only stok hareketi otorite; bakiye aynı transaction içinde türetilir. Transferin iki zıt hareketi hep birlikte yazılır. | WH-D03 |
| W-K4 | Adet ve toplam | Tamsayı adet, giriş üst sınırı 999.999.999; eski kesirleri yuvarlama. Toplam için güvenli DB/DTO temsili ayrı doğrulanır, INTEGER peşinen seçilmez. | WH-D03 / teknik kabul |
| W-K5 | Fiziksel teslim | SALE/SAMPLE yalnız kanıtlı fiziksel teslim ve teyitli kaynakla; OTHER sadece amacına göre otomatik düşmez. RETURN/CONSIGNMENT ilk entegrasyon dışı. | WH-D04/12 |
| W-K6 | Yetersiz stok | Yalnız güncel jenerasyonda doğrulanmış konum + ürün için yetersiz stok kuralı. Bilinmeyen veya eski stok sıfır değil; ilgisiz Core işi engellenmez. | WH-D05/09 |
| W-K7 | Geçersizleştirme | Otomatik pozitif ters hareket yok. Kanıtlı yanlış kayıt tekil düzeltme; fiilî iade ayrı; müşteride kalan düşülmüş kalır; belirsizlik mutabakata gider. | WH-D06; iş kuralı yeniden açılmaz |
| W-K8 | Ayrılış | Ayrılış sürer. Pasif sahibin aracı geçmişiyle korunur, kurtarmada yalnız kaynak olur. Bağlı iş geçmişi varken kalıcı silme, modül kapalıyken de engellenir. | WH-D07 |
| W-K9 | Denetim | Modül olayı kritik yazımla atomik; operatör aç/kapa denetimi ayrı. | WH-D08 |
| W-K10 | Otorite | Varsayılan kapalı; M0/M1. Miktar, doğrulanma durumu/kapsam ve as-of ayrılır. ERP M2, sonraki açık ve tek otoriteli geçiş. | WH-D05/09/10 |
| W-K11 | Canlı ve restore profili | Etkin/fenced yetki ve BR7 geri yükleme kanıtı zorunlu; kesin profil sürümü, tablo envanteri ve rol sorumluluğuna göre belirlenir. | Yeni uygulama kanıtı; otomatik sürüm veya canlı onay değil |

**İlk belge kabul kontrolü:** [WA01–20](https://github.com/emrahozcelik/servora-med/blob/ddf26e32bc1c4d8b9cc6fcc01cd48815bb8ae8e7/docs/backlog/2026-11-26-warehouse-module-research/07-wh-a-implementation-contract.md#L53-L80) ürün testi olarak NOT_RUN. Sınırları doğrulayan iki vaka: 10 planlandı, 6 fiilen depodan araca geçti, 4 depoda kaldı → depo −6/araç +6. 10 depodan çıktı, yalnız 6 araçta teyitli → kalan 4 konumu bilinmiyor, mutabakat; otomatik iade veya kayıp yok. Müşteriye gönderilen 10’un 6’sı teslim, 4’ü gerçekten geri geldiyse fiziksel iade ayrı kanıtla kaydedilir; işin geçersiz kılınması iadeyi ispatlamaz.

**Sonraki ayrı dilimler:** WH-005 izlemeli stok, lot/seri/SKT, iade ve konsinye; WH-006 bakım bağlantısı; WH-007 rezervasyon; WH-008 ERP/ÜTS ve M2. Düzenlemeye tabi kullanım öncesi mali müşavir (araç = işyeri / sevk irsaliyesi) ve ÜTS danışmanı doğrulamaları.

---

## 7. Teslim Kaydı ve Sınırlar

- Bu belge yalnızca **öneri/uzlaştırma dokümanıdır** (`[skip ci]`); ürün kodu, CSS, migration, test, `DESIGN.md`/`DECISIONS.md` politikası veya production üzerinde hiçbir değişiklik yapmaz.
- Sayısal bileşen/CSS ölçümleri `main` `13698ff` üzerindeki statik kod taramasına; `#780` paket boyutu farkı (`1.586,7 → 1.157,4 KiB`) yerel Vite derlemesine dayanır.
- Depo/Stok kodu, kanonik ENG-ACCEPT ve ayrı Depo uygulama GO öncesi başlatılmaz. Bu revizyon, eski kararları koruyan belge uzlaştırmasıdır.
