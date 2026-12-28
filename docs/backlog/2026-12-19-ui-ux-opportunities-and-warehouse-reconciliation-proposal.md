# Yeni Modüller İçin UI/UX Fırsatları, Native Bileşen İlkeleri ve Depo/Stok Ortaklaştırma Önerisi

**19 Aralık 2026 · Taban `main` SHA `13698ff` · Durum: Öneri Dokümanı (Dokümantasyon — uygulama, migration, politika değişikliği, birleştirme veya production yayını yetkisi vermez)**

İlgili sahip ve referans belgeler: [UI-009 program yol haritası](2026-12-12-ui-009-standardization-roadmap.md) · [17 Aralık ortaklaştırma yol haritası](2026-12-17-ui-009-consolidation-roadmap.md) · [OPNEX yol haritası ve karar günlüğü](2026-12-09-opnex-roadmap/README.md) · [ENG yol haritası](2026-12-01-flow-001a-eng-a/ENG-yol-haritasi-ve-karar-kaydi.md) · [DESIGN.md](../../DESIGN.md) · [DECISIONS.md](../../DECISIONS.md) · [Modül ve yetenek kataloğu](../product/module-catalog.md)

> **Kapsam sınırı:** Bu belge, UI-009 programının ve 18–19 Aralık A/B/C3 iyileştirmelerinin ardından yeni çevre modülleri (öncelikle Depo/Stok, ardından Müşteri 2.0, Günüm/Takvim 2.0, Belge/POD, Bakım ve Ön Muhasebe) için ortak UI/UX fırsatlarını, native-first bileşen stratejisini ve 26 Kasım Depo/Stok araştırmasının (`#517`) güncel `main` ile ortaklaştırılması için iskelet ve karar listesini kayıt altına alır. Her uygulama dilimi ayrı sahip onayı (GO) gerektirir.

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

**Native-first ve paket sınırı notu (`#780` açık PR bağlamı):** `web/src/ui/antd/` adaptörleri desteklenmeye devam eder; ancak yeni modüllerde etkileşimi temiz çözen durumlarda yerel HTML + OPNEX token'ları (`web/src/ui/`) öncelikli tercih edilir. Mevcut kabul edilmiş Ant adaptörleri katı bir yasak olmadan gerektiğinde (ör. çoklu sıralama, takvim ızgarası) doğrudan alt-yol import'uyla (`ui/antd/<Adapter>`) ve tercihen lazy-loaded route içinde kullanılabilir.

---

## 2. En Yüksek Kaldıraçlı 5 UI/UX Fırsatı

Yeni modüllerde tekrarlayan hataları ve paralel bileşen dağınıklığını önlemek için kod tabanındaki gerçek boşluklara dayanan beş fırsat:

1. **`useReportRead` + `ReportDenied` desenini modül-bağımsız veri okuma standardına taşımak**
   - `web/src/reports/report-read.tsx` (66 satır) query anahtarına bağlı ilk render, `useLayoutEffect` ile stale istek iptali, `401` → `SessionReadError`, `403` → veriyi temizle + yetki reddi ve `5xx`/ağ kesintisinde opsiyonel mevcut veriyi koruma davranışlarını tek yerde topluyor.
   - Bu desen `web/src/ui/` veya `web/src/services/` altına genel bir `useScopedRead` + `AccessDeniedState` olarak çıkarıldığında Depo, Bakım, Müşteri 2.0 ve Ön Muhasebe ekranlarında A2/A3 sınıfı oturum/kapsam hataları baştan engellenir.

2. **Varlık seçici ailesini (`EntitySearchSelect` tabanı) netleştirmek**
   - `13698ff` taramasında `StaffSelect` 1 dosyada kullanılırken 17 doğrudan `listStaff()` çağrısı sürüyor; `CustomerSearchSelect` (7 dosya) ve `ProductSelect` (5 dosya) arama/hata akışlarını ayrı taşıyor.
   - Yeni modüllerde **Depo/Konum, Tedarikçi, Cihaz/Varlık ve Cari Hesap** seçicileri eklenecek. İnce bir ortak seçici tabanı 5 davranışı tek yerden garanti etmeli: canlı arama (`ListSearch` mantığı), pasif/silinmiş veya URL'den gelen ID için yer tutucu (A1 dersi), yüklenirken seçimi kaybetmeme, satır içi hata/tekrar dene ve `401`/`403` uyumu.

3. **Ticari ve stok ekranları için eksik 3 primitif: Sayısal/Tutar, Tablo Hizalama ve Kalem Satırı**
   - **`OperationalTable` genişlemesi:** Sağa hizalı sayısal kolon (`tabular-nums`), birim/para formatlama ve alt toplam (`footer`) satırı desteği eklendiğinde stok/cari listelerinin büyük bölümü Ant `Table` yüküne girmeden çözülebilir.
   - **Sayısal / Para / Ondalıklı Miktar girdisi:** `web/src/jobs/product-quantity.ts` tam sayı adedi (DELIVERY-QTY-001, SALE-QTY-001) çözüyor; Ön Muhasebe (tutar, KDV, iskonto, TRY/USD/EUR) ve ileride ondalıklı ölçü gerektiren kalemler için `tr-TR` ondalık/binlik ayrımlı + `inputMode="decimal"` ortak girdi/formatlayıcı çifti gerekecek.
   - **Çok satırlı belge/fiş kalem düzeni (`LineItemsEditor`):** Genel bir form motoru kurmadan; mobilde yığılı satır, masaüstünde hizalı ızgara, satır ekleme/silme ve silme sonrası erişilebilir odak dönüşünü ortaklaştıran hafif düzen bileşeni (Depo transfer/sayım, Bakım parça listesi, Ön Muhasebe teklif/belge kalemleri).

4. **`web/src/styles.css` büyümesini dondurmak ve ortak form-satırı boşluklarını kapatmak**
   - `13698ff` itibarıyla 22 CSS dosyası toplam `13.094` satır, tek başına `web/src/styles.css` `9.751` satırdır.
   - Yeni modüller kendi kapsamlı CSS dosyalarını taşımalı; `styles.css`'e yeni modül seçicisi eklenmemeli. Ortak form-satırı kuralları (`.field-group`, `.form-checkbox-row`, `.form-actions`) ayrı ve küçük bir `form-primitives.css` içinde toplanarak `web/src/jobs/FieldVerification.tsx:250–253` gibi düz `<label><input type="checkbox">` kaçakları kapatılmalıdır.

5. **Yeni Modül Ekran Şablonu + `MetricStatistic` & `FilterSheet` kompozisyonu**
   - `MetricStatistic` (1 dosya) ve `FilterSheet` (2 dosya) hâlihazırda az kullanılıyor. Yeni modüllerin ana ekranları iki net kompozisyona oturtulabilir:
     - **Operasyon / Liste Ekranı:** `PageHeader` → (opsiyonel 2–4 `MetricStatistic` özet bandı) → `ListSearch` + `PressedFilterStrip` + `FilterSheet` → `OperationalTable` (veya alan kartları) → `ServoraListPagination`.
     - **Belge / Kayıt Detay Ekranı:** `PageHeader` (geri dönüş + tek birincil aksiyon) → durum/risk bandı (`StatusChip`) → `RecordDescriptions` → bağlı kalemler/akış (`OperationalTable` / zaman çizelgesi) → `ResponsiveFormDrawer` aksiyonları.
   - Bu iki kompozisyonun `DESIGN.md` içine kısa bir *"Yeni Modül Başlangıç Reçetesi"* olarak eklenmesi, her yeni modülde sıfırdan yerleşim tartışması yapılmasını engeller.

---

## 3. Her Yeni Native Bileşeni İlk Gerçek Tüketicisiyle Birlikte Üretmek

Soyut ve tüketicisiz bir "UI kit sprinti" açmak yerine, açık kaynak araştırmasından (14 Aralık 2026) süzülen desenler **yalnızca ilk gerçek modül ekranıyla birlikte** native OPNEX bileşeni olarak kodlanır. Açık kaynak projeler (Twenty, Plane, Paperless-ngx, DocuSeal, Atlas CMMS, OpenMAINT, InvenTree, OpenBoxes, Odoo, Invoice Ninja) kod kopyalama kaynağı değil, **ekran/akış ve sözleşme ilhamıdır**; lisans sınırları korunur.

| Native OPNEX Bileşeni / Kabiliyeti | İlham Kaynağı | İlk Gerçek Tüketici (Doğuran Modül) | Beslediği Sonraki Modüller |
| --- | --- | --- | --- |
| **`OperationalTable` (sayısal/toplam) + `LineItemsEditor`** | InvenTree (hareket/lot/SKT), OpenBoxes, Invoice Ninja | **Depo / Stok (W1a)** — açılış sayımı, transfer, bakiye/hareket | Araç stoku, Konsinye ekstresi, Bakım parça listesi, Ön Muhasebe |
| **`EntitySearchSelect` tabanı** | Mevcut `StaffSelect` / `CustomerSearchSelect` / `ProductSelect` | **Depo / Stok (W1a)** — konum/depo seçici + mevcut personel/müşteri seçicileri | Tedarikçi, Cihaz/Varlık, Cari Hesap seçicileri |
| **`UnifiedTimeline` (Filtreli Zaman Çizelgesi) + `NextActionCard`** | Twenty ilişki zaman çizelgesi | **Müşteri 2.0** — birleşik müşteri geçmişi ve sıradaki eylem | Bakım cihaz geçmişi, Belge/Sözleşme geçmişi |
| **`RouteStopList` + `SavedViewBar` + `CsvExport`** | Odoo 20 My Map, Jobber mobil, Plane/Linear Views | **Günüm / Takvim 2.0** — günlük durak sırası + kayıtlı liste görünümleri | İşler, Müşteriler, Depo/Stok, Ön Muhasebe, Raporlar |
| **`AttachmentStrip` + `SignatureCanvas` + `OfflineDraftQueue`** | Paperless-ngx, DocuSeal, Jobber POD, RxDB/PowerSync kuyruk fikri | **Belge Merkezi / Teslimat Kanıtı (POD)** | Bakım teknik servis raporu, Müşteri belgeleri, Ön Muhasebe irsaliye/fatura eki |

**Açık kaynak kullanım sınırı:** Ürün koduna yalnızca kendi native kodumuz veya izin verici (MIT / Apache-2.0 / BSD) kütüphaneler girer; AGPL/GPL ve kaynak-erişimli (BUSL/ELv2/BSL/SUL) projelerden kod kopyalanmaz. İleride gerçek ihtiyaç doğduğunda ayrı servis/araç olarak değerlendirilebilecek izin verici adaylar: rota optimizasyonu için VROOM (`BSD-2`) + OSRM/Valhalla (`BSD`/`Apache-2.0`), operasyon/ürün gözlemi için Uptime Kuma (`MIT`) ve self-host Umami (`MIT`), API/kuyruk için Scalar (`MIT`) ve BullMQ (`MIT`). MOD-006–011 sadeleştirmesi gereği sırf modül aç/kapa için harici feature-flag aracı (Unleash/Flagsmith) eklenmez; Müdahale Merkezi varken ikinci bir yönetici gelen kutusu açılmaz.

---

## 4. Açık Kaynak Raporunun Ötesinde 3 Pratik Fikir

1. **Tek `Bağlamdan İş Aç` sözleşmesi ("Mesajdan JobCard'a" fikrinin genelleştirilmesi)**
   - Sadece mesajlaşmaya özel tekil bir buton yazmak yerine, kaynak kayıt bağlantısını taşıyan ortak bir aksiyon sözleşmesi kurmak: bugün **Mesaj**'dan, yarın **Müşteri 2.0** zaman çizelgesinden, **Depo/Konsinye** istisna satırından veya **Bakım** cihaz QR kartından mevcut iş oluşturma akışına kaynak iziyle geçiş sağlanır.
2. **Harici BI yerine "Metrik Sözlüğü" (Lightdash *metrics-as-code* ilhamı)**
   - Metabase/Superset gibi harici BI araçlarının getireceği yetki/tenant ve bakım yükü olmadan; her KPI'ın (gecikme, tamamlama oranı, onay bekleme, ileride satış hunisi ve stok devri) tek bir paylaşılan TypeScript/JSON sözlüğünde tanımı, dönem kapsamı ve açıklama metni tutulur. Genel Bakış, Raporlar ve ilerideki Sabah Özeti aynı tanımdan beslenir.
3. **Storybook yerine sıfır-bağımlılık dahili `/dev/ui-catalog` yüzeyi**
   - Ayrı build ve bağımlılık bakım yükü getiren Storybook yerine, yalnızca geliştirme ortamında açılan tek bir dahili katalog sayfası (`100%`/`200%` metin, boş/hata/yükleniyor durumlarıyla) hem yeni modül geliştirme/onboarding hızını artırır hem de mevcut Vite + Playwright regresyonlarına doğrudan hedef verir.

---

## 5. Önerilen Uygulama Yaklaşımı (Aşırı Mühendisliğe Kaçmadan)

Yeni bileşenleri peşinen soyut bir "UI framework" projesine çevirmeden iki aşamalı ve kanıt odaklı ilerlenir:

### Aşama 1 — Hemen / Mevcut Kodla Doğrudan Kazanımlar (Düşük Risk)
- **Barrel sızıntısı ve esnek native kuralı:** PR `#780` ile `ui/antd` barrel import sızıntısını kapat (`-429,3 KiB` ham / `-129,7 KiB` gzip ilk açılış kazanımı) ve `DESIGN.md` içine esnek *native-first* yönünü yerleştir.
- **Küçük teknik açıkların kapanışı:** `web/src/styles.css` büyüme kilidi, `FieldVerification.tsx:250–253` onay kutusunun ortak `.form-checkbox-row` stiline hizalanması ve `job-schedule-compact-geometry.mjs` betiğinin CI `smoke:responsive` zincirine alınmasının değerlendirilmesi.
- **Veri okuma standardı:** `useReportRead` + `ReportDenied` deseninin ilk rapor-dışı tüketiciyle birlikte `useScopedRead` olarak genelleştirilmesi.
- **Ekran reçetesi:** `DESIGN.md` içine 2 standart modül kompozisyonu (Operasyon/Liste + Belge/Detay) ve yeni modül kontrol listesinin eklenmesi.

### Aşama 2 — ENG ve İlk Çevre Modülü (Depo/Stok) Zamanlaması
- **Uygulama sırası (kodlama):** ENG altyapısının en riskli parçaları (`ENG-1` `087`, `ENG-2` `#723/#724`, `ENG-3a/3b/3c` `#770/#772/#774`) `main`'de tamamlandığı için kodlama hattında önce `ENG-A2.2 → ENG-B.1 → ENG-UI` sırası kapatılır. Aksi hâlde Depo/Stok'un yeni tabloları ve `APPROVE`/`INVALIDATE` kancaları, `ENG-A2.2`'nin migration (`088+`), V5b profil `v2` (`activeAclDigest`/`fencedAclDigest`) ve `job-cards/service.ts` değişiklikleriyle çakışır.
- **Paralel istisna (isteğe bağlı):** `ENG-A2.2` merge edilip V5b profil `v2` oturduktan sonra, JobCard onay akışına hiç dokunmayan **Depo W1a** (yalnız konumlar, açılış sayımı, depo→araç transferi, bakiye/hareket ekranları) `ENG-UI` ile paralel başlatılabilir.
- **Doküman hattı (şimdi, sıfır çakışma):** Depo/Stok Ortaklaştırma Dokümanı güncel `main` (`13698ff`) üzerine şimdiden hazırlanır ve sahip kararları kesinleştirilir.

---

## 6. Depo/Stok Ortaklaştırma Dokümanı — İskelet ve Karar Listesi

### 6.1 26 Kasım Araştırması (`#517`) ile Güncel `main` (`13698ff`) Arasındaki 6 Kayma

26 Kasım tarihli `#517` Depo/Stok araştırması (`main @ 89bf6b1`) sağlam bir domain temeli sunar; ancak aradaki 13 migration (`075`–`087`) ve ~260 PR nedeniyle kodlamadan önce şu 6 noktanın ortaklaştırma belgesinde güncellenmesi zorunludur:

| # | Konu | 26 Kasım `#517` Varsayımı (`89bf6b1`) | Güncel `main` Gerçeği (`13698ff`) |
| --- | --- | --- | --- |
| **D-1** | **W0 (Modül kaydı)** | `074` yalnız `OVERVIEW` kabul ediyor; `075` migration ile genelleştirme önerildi | `075_installation_module_registry_widening.sql` (MOD-003/R0) ve `MOD-004` zaten `main`'de. W0'nun DB genelleştirmesi tamamlandı; yalnızca `WAREHOUSE` descriptor/capability ve web menü kapısı kaldı. |
| **D-2** | **Migration sırası** | `075` (W0) ve `076` (W1a) adayları üzerine kurulu | `075`–`087` arası dolu; yeni migration numarası `ENG-A2.2` sonrası (`088+`) ayrılmalı. |
| **D-3** | **Teslimat / Satış kancaları** | `SALE-003` (`078/079`) ve `PM/V3` (`082`–`086`) yoktu | Satış teslimat denemeleri ve V3 sonuçlandırma/geri çekme akışları `APPROVE` ve teslimat yaşam döngüsüne yeni yollar ekledi; kanca noktaları güncel `job-cards/service.ts` üzerinde yeniden doğrulanmalı. |
| **D-4** | **`INVALIDATE → REVERSAL`** | X6/B5 kararı geçersizleştirmede otomatik `REVERSAL` öneriyordu | Son teslimat incelemesinde *"işin geçersizleştirilmesi ürünün fiziksel olarak depoya döndüğünü kanıtlamaz"* şerhi kaydedildi; otomatik ters kayıt ile istisna/iade akışı yeniden karara bağlanmalı. |
| **D-5** | **DB güvenliği, BR7 ve Offboarding** | Eski 3-rol/basit restore ve eski `people/repository.ts` | `ENG-3` 4-rol + `activeAclDigest`/`fencedAclDigest` (`platform-access.ts`), `BR7` `formatVersion: 2` + `peopleCheckpointFixture` ve `PL-D6` (`offboarding.ts`, `retire-identity.ts`) eklendi; yeni depo tabloları bu sözleşmelere tam uymalı. |
| **D-6** | **UI / Bileşen standardı** | UI-009 öncesi | `UI-009` (P-01..P-14, WCAG 2.2 AA, 44/88 px) ve `#780` esnek native-first standardı geçerli; Depo UI ekranları `OperationalTable`, `ListSearch`, `useScopedRead` ve `LineItemsEditor` üzerine kurulmalı. |

### 6.2 Depo/Stok Ortaklaştırma Dokümanı İskeleti (Hazırlanacak Belge Planı)

Önerilen dosya yolu: `docs/backlog/2026-12-19-warehouse-module-reconciliation.md` (kodlamadan önce tek sahip belgesi; `#517` klasörünü silmeden onun üzerine güncel mutabakat olarak bağlanır):

1. **§1 · Amaç, Taban ve Kapsam Sınırı:** Güncel `main` SHA, ENG zamanlama bağımlılığı (`ENG-A2.2` / V5b `v2` sonrası veya W1a ayrımı), MOD-001/003/004/006–011 sınırları.
2. **§2 · 26 Kasım `#517` ile Güncel `main` Uzlaştırması:** Yukarıdaki D-1..D-6 kaymalarının satır satır güncel kod referanslarıyla (`installation-modules/registry.ts`, `job-cards/service.ts`, `platform-access.ts`, `people/offboarding.ts`, `backup/restore/`) kapanışı.
3. **§3 · Veri Modeli ve Depolama Sözleşmesi:** Append-only `stock_movements` (SSoT) + satır kilitli `stock_balances` (Seçenek B), konum tipleri (`WAREHOUSE`, `VEHICLE`), açılış sayımı ve transfer için değişmez başlıklar, tam sayı miktar (`DELIVERY-QTY-001`/`SALE-QTY-001`) + eski kesirli satır kuralı.
4. **§4 · Core / JobCard Kancası ve Çift Düşüm Koruması:** `APPROVE` → `COMPLETED` (tekil satış, ziyaret+satış çifti, düz teslimat, SALE-003 deneme akışları ve V3 sonuçlandırma kapsamı), açılış sayımı öncesi `delivered_at` çift düşüm koruması, sayılmış-konum merdiveni (409 kapısı), `INVALIDATE` sonrası stok davranışı ve sınırlı "gönderilmemiş" penceresi.
5. **§5 · Güvenlik, DB Profili (V5b), BR7 Restore ve Offboarding:** Yeni tabloların 4-rol (`owner`/`migrator`/`runtime`/`guard`) ACL tanımı, `activeAclDigest`/`fencedAclDigest` güncellemesi, BR7 restore doğrulaması, `PL-D6` / `retire-identity` araç stoku kuralı ve ürün silme engeli mesajı.
6. **§6 · Modül Açma/Kapama ve Fail-Closed Davranışı:** `WAREHOUSE` descriptor'ı (`FRESH_INSTALL`, varsayılan kapalı), kapalıyken `404` / Core onaylarına müdahalesizlik, modül durumu okunamadığında `503` (MOD-002), geriye dönük doldurma yapılmaması.
7. **§7 · UI/UX Tasarım Sözleşmesi (UI-009 + Native-First):** Ekran envanteri (Konumlar, Açılış Sayımı, Depo→Araç Transferi, Bakiye/Hareket Defteri, Gönderilmemiş Teslimatlar), doğuracağı ortak native bileşenler (`OperationalTable` sayısal/toplam, `LineItemsEditor`, `EntitySearchSelect` konum seçici, `useScopedRead`), 7 AppShell modu ve 44/88 px kabul kriterleri.
8. **§8 · Dilimleme ve Kabul Test Matrisi:** Küçük **W0-delta** (`WAREHOUSE` kaydı/capability), **W1a** (sıfır Core iş kuralı değişikliği: konum + sayım + transfer + bakiye/hareket), **W1b** (Core onay kancası + istisna/ters kayıt + gönderilmemiş liste + silme engelleri); PG17 + Vitest + Playwright kabul senaryoları.
9. **§9 · Bilinçli Kapsam Dışı ve Dış Doğrulama Kalemleri:** `RETURN` / `CONSIGNMENT` (W3/W4), lot/SKT bloğu (W4), rezervasyon (W5), ERP otorite modu M2 (W6); mali müşavir (araç stoku / sevk irsaliyesi) ve ÜTS danışmanı doğrulamaları.

### 6.3 Netleştirilmesi Gereken Sahip Karar Listesi (Depo/Stok W1 Öncesi)

Aşağıdaki kararlar `#517` içindeki B0–B8 kararlarının güncel `main` (`13698ff`) durumuna göre güncellenmiş hâlidir; kodlamadan önce sahip onayı gerektirir:

| # | Karar Başlığı | Seçenekler | Önerilen Yön | Durum / Not |
| --- | --- | --- | --- | --- |
| **W-K1** | **ENG ile zamanlama kapısı** | ENG tam kapanışını bekle / `ENG-A2.2` sonrası W1a paralel / şimdi başla | **`ENG-A2.2` (V5b `v2`) sonrasına kadar kodlamayı beklet; dokümanı şimdi kapat** | Yeni karar (V5b ACL ve `service.ts` çakışmasını önler) |
| **W-K2** | **Yetki kapsamı (`AGENTS.md` §13)** | Yalnız W0-delta + W1a / W0-delta + W1a + W1b / ertele | **W0-delta + W1a (ve ayrı GO ile W1b)** | Eski B0 (075 zaten `main`'de olduğu için W0 küçüldü) |
| **W-K3** | **Depolama modeli** | A: yalnız defter / **B: append-only `stock_movements` + aynı-tx `stock_balances`** / C: genel fiş motoru | **Seçenek B** (transfer ve sayım için değişmez ince başlıklar) | Eski B1 (InvenTree modeliyle uyumlu) |
| **W-K4** | **Miktar tipi** | **Tam sayı (`INTEGER`)** / `NUMERIC(12,3)` | **Tam sayı** (`DELIVERY-QTY-001` / `SALE-QTY-001`; eski kesirli satırlar gönderilmemiş listesinde işaretlenir) | Eski B2 |
| **W-K5** | **Stok düşecek teslimat amaçları** | Yalnız `SALE` / **`SALE + SAMPLE + OTHER`** / beşi | **`SALE + SAMPLE + OTHER`** (`CONSIGNMENT` ve `RETURN` W1 dışı; `DOM-001` değişmez) | Eski B3 |
| **W-K6** | **Yetersiz stok kapısı** | Koşulsuz `409` / **Sayılmış-konum merdiveni (`409` yalnız sayılmış konumda)** | **Sayılmış-konum merdiveni** (modül açılışı saha onaylarını kilitlemez) | Eski B4 |
| **W-K7** | **`INVALIDATE` (geçersizleştirme) stok davranışı** | Otomatik `REVERSAL` / **Stok iade-mutabakat istisnası (insan onaylı iade/telafi)** | **Yeniden karara bağlanmalı:** Son teslimat incelemesi geçersizleştirmenin fiziksel iadeyi kanıtlamadığını vurguladı; W1b öncesi net seçim gerekir | **KRİTİK — Eski B5 ile çelişiyor** |
| **W-K8** | **Offboarding ve `PL-D6` uyumu** | Offboarding'i engelle / hiçbir şey yapma / **Pasif sahibin aracını istisna olarak göster + kalıcı silmeyi engelle** | **Türetilmiş istisna + kalıcı silme engeli** (`offboarding.ts` / `retire-identity.ts` uyumlu) | Eski B6 (PL-D6 ile güncellendi) |
| **W-K9** | **Modül denetim kaydı yeri** | Core `audit_events` / **Modül içi `warehouse_audit_events`** | **Modül içi tablo** | Eski B7 |
| **W-K10** | **İlk kurulum durumu ve otorite modu** | **`FRESH_INSTALL` (kapalı) + V1'de yalnız M0/M1 (Servora otorite)** | **`FRESH_INSTALL` kapalı + M0/M1** (ERP otorite M2 ilk gerçek ERP müşterisiyle; bakiye yanıtı `{quantity, asOf, source}` döner) | Eski B8 + M0/M1 sınırı (`075` `FRESH_INSTALL` zaten hazır) |
| **W-K11** | **V5b profil ve BR7 politikası** | Depo tabloları V5b `activeAclDigest`/`fencedAclDigest` ve BR7 seal içine alınır | **Zorunlu uyum** (yeni tablolar V5b profil sürümünü kontrollü biçimde ilerletir) | Yeni karar (`ENG-3` sonrası) |

**Sonraki dilimlere (W3+) bırakılanlar:** `RETURN` yönü ve müşteri iadesi akışı (W3), konsinye stok defteri ve müşteri ekstresi (W4, `DOM-001` değişikliğiyle), lot/seri/SKT bloğu (W4), rezervasyon (W5), ERP otorite modu M2 (W6), mali müşavir (araç = işyeri / sevk irsaliyesi) ve ÜTS danışmanı doğrulamaları.

---

## 7. Teslim Kaydı ve Sınırlar

- Bu belge yalnızca **öneri dokümanıdır** (`[skip ci]`); ürün kodu, CSS, migration, test, `DESIGN.md`/`DECISIONS.md` politikası veya production üzerinde hiçbir değişiklik yapmaz.
- Sayısal bileşen/CSS ölçümleri `main` `13698ff` üzerindeki statik kod taramasına; `#780` paket boyutu farkı (`1.586,7 → 1.157,4 KiB`) yerel Vite derlemesine dayanır.
- Depo/Stok kodlaması, `W-K1..W-K11` kararlarının onaylanması ve ayrı uygulama GO kararı olmadan başlatılmaz.
