# FLOW-C / SALE-003 · Teslim sürekliliği ve telefonla takip araştırması

2 Aralık 2026 · İncelenen main `5f2bd44` (#580 sonrası). **Bu belge araştırma ve karar paketidir. Uygulama, migration, genel aktivasyon veya production yetkisi vermez.** Kabul edilen kararlar, kod ve testlerle birlikte kendi sahip sözleşmesine (SALE-002 → SALE-003 kaydı, JOB-008/ENG-B kaydı) taşınır.

## 0. Kapsam

FLOW-001/A §5’te “FLOW-C paralel araştırması GO” kaydı var. Bu belge FLOW-C’ye bırakılmış iki konuyu ele alır:

1. **SALE-003 · Geç teslim ve yeniden teslim denemesi.** #522’deki D06/D07 önerileri: onaylı satışa sonradan bağlı teslim açmak, iptal veya geçersiz kılınmış bir teslimin yerine yeni deneme açmak ve fiziksel kanıt kuralı.
2. **Sınırlı telefon desteği.** ENG-B-D03 ve ENG-B.1 telefon kanalını buraya bıraktı. 2 Aralık 2026 ürün sahibi kararı (§4–5): saha ziyareti esas; telefon yalnız uygun takip, sipariş teyidi ve satış sonrası takipte yardımcıdır. Uyumlu uygulama kabul edilene kadar açık telefon niyeti T kalır; otomatik saha ziyaretiyle değiştirilmez.

**Kapsam dışı (kendi sahiplerinde açık):** FLOW-A bağlı aksiyon matrisi (D04), FLOW-B satış sonrası ziyaret ilişkisi ve TRAINING satış kaynağı (D05), ENG-C ürün ilgisi (D08), REPORT-FLOW yeni metrikleri (D09), CRM-FLOW ve modül yazımları (D10–D11). Kısmi sevk, kalan miktar, stok ters kaydı ve finans yazımı MOD-001 gereği bu araştırmanın dışındadır.

## 1. Bugünkü davranış (kanıtlı)

Bağlantılar `5f2bd44` sabit ağacına işaret eder.

| # | Gözlem | Kaynak |
|---|---|---|
| B1 | Bir satışa ömür boyu en fazla bir bağlı teslim kartı bağlanabilir. İptal edilen veya geçersiz kılınan teslim de yeri tutar. | [071 indeks](https://github.com/emrahozcelik/servora-med/blob/5f2bd445b95f741a97426bb37b9b775cfdce0b73/server/src/db/migrations/071_sale_standalone_and_delivery_link.sql#L38-L43) · [SALE-002 Q4](https://github.com/emrahozcelik/servora-med/blob/5f2bd445b95f741a97426bb37b9b775cfdce0b73/docs/features/visit-to-sale/sale-002-contract.md#L1160-L1167) |
| B2 | Bağlı teslim yalnız satış onayı sırasında açılabilir. Onayda teslim açılmazsa sonradan bağlı teslim açmanın yolu yoktur. Servis kontrolü durum ayırt etmeden “bu satışa bağlı herhangi bir kart var mı” diye bakar. | [Onayda teslim](https://github.com/emrahozcelik/servora-med/blob/5f2bd445b95f741a97426bb37b9b775cfdce0b73/server/src/modules/job-cards/service.ts#L2907-L2966) · [`hasDeliveryForSale`](https://github.com/emrahozcelik/servora-med/blob/5f2bd445b95f741a97426bb37b9b775cfdce0b73/server/src/modules/job-cards/repository.ts#L3506-L3515) |
| B3 | Bugünkü çıkış yolu, yöneticinin bağsız sıradan bir teslim kartı açmasıdır. Fiziksel iş yapılır, fakat satışla ilişkisi kaybolur. Satış ekranı eski iptal edilmiş teslimi göstermeye devam eder. | SALE-002 Q4 önerilen varsayılan |
| B4 | Yönetim; `IN_PROGRESS`, `REVISION_REQUESTED` ve `WAITING_APPROVAL` durumundaki teslimi iptal edebilir. İptal komutunda “teslim edilmiş kalem var mı” kontrolü yoktur. Yani teslim tarihi girilmiş kalemi olan bir teslim iptal edilebilir. | [Komut listesi](https://github.com/emrahozcelik/servora-med/blob/5f2bd445b95f741a97426bb37b9b775cfdce0b73/server/src/modules/job-cards/policy.ts#L130-L168) |
| B5 | Fiziksel teslimin tek yapılandırılmış kanıtı, kalem satırındaki `delivered_at` alanıdır. Onayda açılan teslimin kalemleri planlıdır (`deliveredAt` boş). Onaya gönderim için her kalemde teslim zamanı zorunludur. Bu yüzden onaya gönderilmiş veya tamamlanmış her teslimde fiziksel kanıt vardır. | [Gönderim hazırlığı](https://github.com/emrahozcelik/servora-med/blob/5f2bd445b95f741a97426bb37b9b775cfdce0b73/server/src/modules/job-cards/policy.ts#L447-L468) · [Planlı kalemler](https://github.com/emrahozcelik/servora-med/blob/5f2bd445b95f741a97426bb37b9b775cfdce0b73/server/src/modules/job-cards/service.ts#L2830-L2855) |
| B6 | Teslim raporları yalnız `COMPLETED` teslim kartlarının kalemlerini sayar. İptal edilmiş bir teslimde girilmiş teslim tarihi rapora girmez. | [Rapor sorgusu](https://github.com/emrahozcelik/servora-med/blob/5f2bd445b95f741a97426bb37b9b775cfdce0b73/server/src/modules/reports/repository.ts#L885-L900) |
| B7 | Satış okuması `linkedDelivery`’yi tek satır varsayar (`rows[0]`). Birden fazla bağlı deneme olursa hangisinin döneceği tanımsızdır. STAFF, teslimi başka bir personel yapıyorsa yalnız durumu görür, kimliği görmez. | [Okuyucu](https://github.com/emrahozcelik/servora-med/blob/5f2bd445b95f741a97426bb37b9b775cfdce0b73/server/src/modules/job-cards/repository.ts#L326-L357) · [Kimlik gizleme](https://github.com/emrahozcelik/servora-med/blob/5f2bd445b95f741a97426bb37b9b775cfdce0b73/server/src/modules/job-cards/service.ts#L9833-L9843) |
| B8 | Satışın geçersiz kılınması teslimi etkilemez (Q5). Teslim ve kalemleri raporda kalır; bağ, köken bilgisi olarak durur. | [SALE-002 Q5](https://github.com/emrahozcelik/servora-med/blob/5f2bd445b95f741a97426bb37b9b775cfdce0b73/docs/features/visit-to-sale/sale-002-contract.md#L1169-L1171) |
| B9 | Görüşme türleri (`engagement_kind`) yalnız SALES_MEETING kartlarında bulunur: SALES_MEETING, CUSTOMER_VISIT, PRODUCT_DEMO, TRAINING, FOLLOW_UP, OTHER. Kanal kavramı yoktur. JOB-008 zorunlu döngüsü yalnız CUSTOMER_VISIT ve FOLLOW_UP için çalışır. | [015 CHECK](https://github.com/emrahozcelik/servora-med/blob/5f2bd445b95f741a97426bb37b9b775cfdce0b73/server/src/db/migrations/015_job_card_engagement_kind.sql#L11-L30) · [Döngü türleri](https://github.com/emrahozcelik/servora-med/blob/5f2bd445b95f741a97426bb37b9b775cfdce0b73/server/src/modules/job-cards/follow-up-policy.ts#L102-L121) |
| B10 | START ve gönderimdeki konum karşılaştırması yalnız uyarı üretir, gönderimi engellemez. Telefonla yapılan bir iş bugün SALES_MEETING olarak açılırsa konum kanıtı “farklı” veya “güvenilmez” görünür. Kart yine de gönderilebilir. | [Konum karşılaştırması](https://github.com/emrahozcelik/servora-med/blob/5f2bd445b95f741a97426bb37b9b775cfdce0b73/server/src/modules/job-cards/submit-location-comparison.ts#L1-L16) |
| B11 | ENG-A2.1, görüşme beyanına ayrı bir `requested_channel` sütunu ekler ve telefonu bir kanal beyanı sayar. ENG-A2.2, telefon niyetine saha ziyareti önerisini engeller; bu niyet FLOW-C kararına kadar T kalır. | [ENG-A2.1](https://github.com/emrahozcelik/servora-med/blob/5f2bd445b95f741a97426bb37b9b775cfdce0b73/docs/backlog/2026-12-01-flow-001a-eng-a/ENG-A2.1-veri-ve-okuma.md#L20) · [ENG-A2.2](https://github.com/emrahozcelik/servora-med/blob/5f2bd445b95f741a97426bb37b9b775cfdce0b73/docs/backlog/2026-12-01-flow-001a-eng-a/ENG-A2.2-komut-sozlesmesi.md#L55) |

**Doğrulanamayanlar.** Production’da kaç satışın iptal edilmiş bağlı teslimi olduğu ve kaç bağsız teslimin aslında bir satışın yeniden denemesi olduğu bilinmiyor. Production verisi bu oturumda okunmadı. Karar öncesi ölçmek istenirse §7’deki salt okunur sorgu yetkili bir ortamda çalıştırılabilir.

## 2. Sahadan örnekler

| Örnek | Bugün ne oluyor | Ne olması gerekiyor |
|---|---|---|
| Yönetici satışı onayladı, depo stoku belli olmadığı için teslimi açmadı. Ürün iki gün sonra geldi. | Bağlı teslim açılamaz. Bağsız teslim açılır, satışta “teslim yok” görünmeye devam eder. | Onaylı satıştan sonradan bağlı teslim açılabilmeli. |
| Teslim personeli araç arızası nedeniyle gidemedi; yönetici teslimi yola çıkılmadan iptal etti. | Satış kalıcı olarak “teslim iptal” durumunda kalır. | Yönetici gerekçe yazıp yeni bir deneme açabilmeli. Eski deneme geçmişte kalmalı. |
| Personel ürünü klinikte bıraktı, kalemlere teslim saatini girdi. Klinik faturada itiraz edince yönetici kartı iptal etti. | İptal yapılabilir. Kalem satırında teslim saati kalır, raporda sayılmaz. Satıştan yeni bağlı teslim açılamaz. | Ürün fiziksel olarak müşteride olabilir. Yeni deneme açmak çift teslim riski taşır. Önce mutabakat (iade veya düzeltme) gerekir. Bu, depo/satış sözleşmesinin konusudur. |
| Klinik “Salı 10.00’da arayın” dedi. | Personel niyeti beyan eder. Sistem telefonla takip için otomatik öneri üretmez; yönetici elle plan seçer. | Telefonla takip, döngüyü sessizce bitirmeden ve saha ziyareti gibi sayılmadan planlanabilmeli. |

## 3. SALE-003 · Seçenekler ve öneri

### 3.1 Fiziksel kanıt sınıflandırması

Yeni deneme açılabilmesi, önceki denemenin hangi kanıtı taşıdığına bağlıdır. Önerilen üç sınıf:

| Sınıf | Tanım (öneri) | Yeni bağlı deneme |
|---|---|---|
| **Kanıt yok** | Deneme iptal edilmiş; hiç `START` yok, hiçbir kalemde hiçbir zaman teslim zamanı kaydedilmemiş, hiç onaya gönderilmemiş. | Yönetici gerekçesiyle açılabilir. |
| **Belirsiz** | `START` var (personel yola çıkmış veya müşteriye varmış) fakat kalem teslimi ve gönderim yok. | Yönetici “ürün teslim edilmedi” teyidini ve gerekçesini açıkça vermeden açılamaz. Teyit, denetim kaydına yazılır. |
| **Fiziksel kanıt** | Herhangi bir kalemde bir kez bile teslim zamanı kaydedilmiş veya deneme bir kez onaya gönderilmiş. | **Bu dilimde engellenir.** Yönetici incelemesi engeli kaldırmaz (D06/D07). Satış “mutabakat gerekiyor” durumunu gösterir. |

**Geçmişe bakan kural.** Kanıt, kalemin son haline göre değil, geçmişine göre değerlendirilmeli. Aksi halde teslim tarihi silinmiş bir kalem kanıtsız görünür. Kalem değişiklikleri zaten etkinlik kaydında tutuluyor. Uygulamada bu kontrolün aynı işlem içinde, kilitli satış satırı altında güvenilir biçimde okunması gerekir.

**Sonuç (B5’ten).** Tamamlanmış ve sonradan geçersiz kılınmış her teslimde fiziksel kanıt vardır. Bu yüzden pratikte yeniden deneme yalnız gönderilmeden iptal edilmiş denemeler için mümkün olur. Geçersiz kılınmış teslimin yerine bağlı yeni teslim bu dilimde açılmaz.

### 3.2 Depolama seçenekleri

| Seçenek | Açıklama | Değerlendirme |
|---|---|---|
| **S1 · Kısmi indeks + önceki deneme bağı (önerilen)** | `delivery_source_sale_id` job_cards’ta kalır. 071 indeksi ileri bir migration ile kaldırılıp yerine `status NOT IN ('CANCELLED','INVALIDATED')` koşullu tekil indeks konur. Bu tek indeks hem “aynı anda bir canlı deneme” hem “tamamlanmış teslim varsa yenisi yok” kuralını korur. Yeni `delivery_predecessor_id` (aynı kurum FK, tekil) hangi denemenin yerine açıldığını tutar. Gerekçe, aktör ve zaman etkinlik kaydında durur. | Mevcut okuyucular ve raporlar aynı kolonu okur. Fiziksel kanıt kuralı satırlar arası olduğu için indeksle ifade edilemez; servis, satış satırı kilidi altında kontrol eder. 071 değişmez. |
| S2 · Ayrı `sale_delivery_attempts` tablosu | Her deneme ayrı satır; job_cards bağı yalnız güncel deneme. | Okuyucuların iki yerden okuması gerekir. Eski satırlar için doldurma veya “tarihsel deneme yok” anlamı gerekir. Bu dilim için ağır. |
| S3 · Bağı taşımak | Eski denemenin `delivery_source_sale_id`’sini boşaltıp yenisine vermek. | Geçmişi yeniden yazar. AGENTS §3 ve veri yaşam döngüsü sözleşmesiyle çelişir. **Reddedilir.** |

**Göç güvenliği (S1).** Bugünkü veride satış başına en fazla bir bağlı kart var. Bu yüzden yeni kısmi indeks mevcut satırlarda çakışma üretemez. Migration, indeksi değiştirmeden önce bunu doğrulamalı ve beklenmedik veri varsa açıkça hata vermelidir. Geri alma: yeni yazar kapatılır; birden fazla deneme yazılmışsa eski 071 indeksi geri konamaz. Bu durumda okuyucular çoklu denemeyi okumaya devam etmeli. Bu, geri dönüşün açık bir sınırı olarak kayda geçmeli.

### 3.3 Komut ve yetki

- **Ayrı, adlandırılmış komut.** Önerilen uç: `POST /api/job-cards/:saleId/delivery-attempts`. Genel “dönüştür” ucu yok. Alan adları uygulama tasarımında kesinleşir.
- **Yetki.** Yalnız MANAGER/ADMIN. STAFF talep edebilir mi (JOB-010 değişiklik talebi gibi), ayrıca karar ister; öneri: bu dilimde hayır.
- **Ön koşullar.** Satış `COMPLETED` ve geçersiz kılınmamış, BUSINESS, müşteri aktif. Canlı deneme yok. Tamamlanmış deneme yok. Yeniden denemede önceki deneme terminal ve “kanıt yok” veya teyitli “belirsiz” sınıfında.
- **Girdi.** `clientActionId`, `expectedVersion` (satış), yeniden denemede `previousDeliveryId` + `expectedPreviousVersion` + gerekçe; atanan kişi, planlı başlangıç/bitiş, kalemler, not. Kalemler satıştan (veya önceki denemenin planından, açıkça etiketlenerek) doldurulur; yönetici tümünü gözden geçirir.
- **Yeniden kullanım.** Onaydaki teslim oluşturma yolu (`createSaleApprovalDelivery`): atanan kişi politikası, müşteri doğrulaması, takvim doluluğu (SCH-001), ürün uygunluğu, kalem ekleme ve JOB-010 teklif penceresi. Yeni teklif nedeni ve yeni etkinlik olayı sözlükleri ileri migration ile genişletilir.
- **Eşzamanlılık.** Satış satırı kilidi; geç teslim, yeniden deneme ve onay yolunu sıraya sokar. Kilit sırası SALE-002 ile aynı: kullanıcılar → müşteri → kişiler/ürünler → sıralı kartlar → niyetler. İki eşzamanlı istekte tek kazanan; kaybeden türlü 409 alır. Aynı anahtarla tekrar ilk makbuzu döndürür; farklı yük aynı anahtarla reddedilir.
- **Otomatik zincir yok.** İptal, yeni deneme açmaz. Satışın geçersiz kılınması teslimi iptal etmez.

### 3.4 Okuma uyumluluğu

- `linkedDelivery` tek nesne olarak kalır. Seçim kuralı (öneri): canlı deneme varsa o; yoksa tamamlanmış deneme; yoksa en son terminal deneme. STAFF kimlik gizleme kuralı aynen geçerli.
- Yeni, yetkiye göre süzülmüş `deliveryAttempts` listesi eklenir (durum, sınıf, gerekçe, zaman). Satış ekranı denemeleri “önceki deneme” etiketiyle gösterir.
- Raporlar değişmez: yalnız tamamlanmış teslim kalemleri sayılır. Deneme sayısı satış veya teslim sayısını katlamaz. Ayrı “teslim denemesi” metriği REPORT-FLOW’un konusudur.

### 3.5 UI (UI-007 ile)

Satış detayındaki teslim bölümü durum önce gösterilir: “Teslim yok”, “Atama bekliyor”, “Planlandı”, “Sürüyor”, “Teslim edildi”, “İptal edildi”, “Mutabakat gerekiyor”. Birincil işlem duruma göre tek: “Teslim aç” veya “Yeni teslim denemesi aç”. Form `ResponsiveFormDrawer` ile açılır ve onaydaki `SaleApprovalDeliverySection` alanlarını yeniden kullanır. Engellenen durumda düğme gizlenmez, neden ve sonraki adım yazılır (örnek: “Önceki denemede ürün teslim edilmiş görünüyor. Yeni teslim açmadan önce iade veya düzeltme kaydı gerekir.”). Sonuç sayfa makbuzuyla gösterilir; belirsiz yazma otomatik tekrarlanmaz.

## 4. Sınırlı telefon desteği · Ürün sahibi kararı (2 Aralık 2026)

**Ana ilke:** Opnex'in önceliği aktif saha ziyareti, müşterinin ve bağlı satış/teslimat gibi işlerin canlı takibidir. Telefonla iletişim ilişkiyi sürdürür; saha ziyaretinin alternatifi veya personelin işi tamamlamadan kapatabileceği bir kaçış mekanizması değildir. Bu karar önceki geniş telefon kanalı önerisinin yerine geçer. Yeni telefon kartı, modül, genel görev yolu veya tüm kartlara yayılan kanal seçicisi açılmaz.

### 4.1 İdeal müşteri yaşam döngüsü

```mermaid
flowchart TD
    A["1. İlk müşteri ziyareti<br/>Tanışma, ihtiyaç, ürün tanıtımı"] --> B{"Numune gerekiyor mu?"}
    B -->|Evet| C["Fiziksel numune teslimi"]
    B -->|Hayır| D["Takip işi<br/>Saha varsayılan"]
    C --> D
    D --> E{"İlk fiziksel ziyaret tamamlandı<br/>ve yönetici telefon takibini seçti mi?"}
    E -->|Hayır| F["Fiziksel takip ziyareti"]
    E -->|Evet| G["Telefonla takip<br/>Numune, teklif, ihtiyaç"]
    F --> H{"Müşteri ürün istiyor mu?"}
    G --> H
    H -->|Henüz değil| D
    H -->|Evet| I["Satış<br/>Sipariş telefonla da teyit edilebilir"]
    I --> J["Fiziksel ürün teslimatı"]
    J --> K["Satış sonrası takip<br/>Memnuniyet ve tedarik"]
    K --> L{"Yönetici telefon takibini seçti mi?"}
    L -->|Evet| M["Telefonla memnuniyet / tedarik takibi"]
    L -->|Hayır| N["Fiziksel takip ziyareti"]
    M --> O["Sonraki saha ziyareti<br/>Yeni ihtiyaçlar ve tekrar satış"]
    N --> O
    O --> D
    classDef field fill:#e6f3e9,stroke:#397d50,color:#173b23
    classDef phone fill:#e4eefb,stroke:#4776aa,color:#1b3558
    class A,C,F,J,N,O field
    class G,I,M phone
```

Yeşil adımlar fiziksel işlemi, mavi adımlar telefonun yardımcı olabildiği noktaları gösterir. Satış kutusunun mavi olması satışın yalnız telefonla yapılacağı anlamına gelmez. Şema örnek bir canlı müşteri ilişkisini anlatır; numune, satış ve teslim her görüşmede zorunlu değildir. Her bağlantı mevcut sahip sözleşmesine tabidir. Takip ihtiyacı otomatik öneri veya yönetici planıyla karşılanır; kabul edilmiş D03 sonlandırma kuralları korunur. Şemadaki dönüş okları yeni otomatik komut veya kesin saha sıklığı tanımlamaz.

| Aşama | Telefon |
|---|---|
| İlk müşteri ziyareti / ilk ürün tanıtımı | Hayır; fiziksel ziyaret zorunlu. |
| Fiziksel ürün tanıtımı ve numune teslimi | Hayır; fiziksel işlem zorunlu. |
| Numune geri bildirimi, fiyat teklifi ve ihtiyaç takibi | Evet; uygun takipte yönetici planıyla. |
| Sipariş alınması ve tekrar sipariş | Evet; mevcut satış formunda basit müşteri teyidi beyanı. |
| Fiziksel ürün teslimatı | Hayır; telefon teslim kanıtı değildir. |
| Satış sonrası memnuniyet ve tedarik takibi | Evet; uygun takipte yönetici planıyla. |
| Sonraki rutin saha ziyareti ve yeni fiziksel tanıtım | Saha öncelikli; telefon fiziksel ziyaret yerine sayılmaz. |

### 4.2 Örnek saha senaryosu · Örnek Diş Kliniği

Tarihler ve miktarlar temsili olup gerçek müşteri/production verisi değildir.

| Tarih | İş | Sonuç |
|---|---|---|
| 1 Aralık | İlk fiziksel ziyaret | Ürün tanıtıldı; 2 adet numune bırakıldı (teslim olgusu ayrı kaydedilir). |
| 5 Aralık | Telefonla takip | Yönetici planıyla numune değerlendirmesi; müşteri ürünü beğendi. |
| 8 Aralık | İkinci fiziksel ziyaret | İhtiyaçlar ve ticari koşullar görüşüldü. |
| 10 Aralık | Satış | Müşteri telefonla 20 adet sipariş verdi; mevcut satış ve yönetici onay akışı çalışır. |
| 12 Aralık | Fiziksel teslimat | 20 adet ürün teslim edildi. |
| 19 Aralık | Satış sonrası telefon takibi | Müşteri memnun; tedarik ihtiyacı takip ediliyor. |
| 26 Aralık | Sonraki fiziksel ziyaret planı | Ürün tüketimi ve yeni ihtiyaçlar değerlendirilecek. |

```mermaid
flowchart TD
    A["1 Aralık · Saha<br/>İlk ziyaret ve 2 numune"] --> B["5 Aralık · Telefon<br/>Numune geri bildirimi"]
    B --> C["8 Aralık · Saha<br/>İhtiyaç ve ticari koşullar"]
    C --> D["10 Aralık · Satış<br/>Telefonla 20 adet sipariş teyidi"]
    D --> E["12 Aralık · Fiziksel teslim<br/>20 adet"]
    E --> F["19 Aralık · Telefon<br/>Memnuniyet ve tedarik"]
    F --> G["26 Aralık · Saha planı<br/>Yeni ihtiyaçlar"]
    classDef field fill:#e6f3e9,stroke:#397d50,color:#173b23
    classDef phone fill:#e4eefb,stroke:#4776aa,color:#1b3558
    class A,C,E,G field
    class B,D,F phone
```

Satış, teslim, görüşme ve sonraki takip kendi gerçeklerini korur; telefon adımı kaynak bağını koparmaz veya sahte ziyaret/teslim oluşturmaz. Satış sonrası takip bağının teknik kurulumu FLOW-B'nin sahip sözleşmesinde tasarlanır.

### 4.3 Telefonun kaçış mekanizması olmaması

- Telefonla takip yalnız aynı müşterinin gerçekleşmiş ve tamamlanmış ilk fiziksel ziyaretinden sonra uygun takip bağlamında açılır. Sunucu uygunluğu doğrular; eski ve doğrulanamayan kayıttan telefon hakkı veya sahte fiziksel ziyaret geçmişi üretilmez. Legacy kanıt ölçütü fiziksel tasarımda kesinleştirilir.
- Otomatik rutin takip varsayılan olarak sahadır. Açık telefon niyeti yalnız uygun takip için telefon önerisine dönüşebilir; nihai kanal yönetici kararıdır. Destek hazır değilse telefon niyeti T kalır, sessizce saha önerisine çevrilmez.
- Personel saha işini kendi başına telefona çevirip kapatamaz. Mevcut not/beyan yolunda telefonla iletişimi kaydedebilir, ancak saha işi açık kalır. Kanal değişikliği uygun takipte yalnız yönetici tarafından, sürüm ve plan denetimleriyle yapılabilir. İlk ziyaret, fiziksel tanıtım ve teslimat için yönetici de telefonla tamamlama muafiyeti veremez.
- Ulaşılamayan müşteri gerçekleşmiş görüşme sayılmaz; NOT_HELD ve uygun neden/özet kullanılır. Rutin döngü D03/JOB-008/009 yönetici kararı olmadan sessizce kapanmaz.
- Telefon son fiziksel ziyaret tarihini güncellemez veya saha ihtiyacını ortadan kaldırmaz. Şimdilik ardışık telefon sayısı veya saha sıklığı için yeni katı eşik yoktur; müşteri ihtiyacı ve yönetici planı esastır.

```mermaid
flowchart TD
    A["Telefonla takip talebi"] --> B{"İlk fiziksel ziyaret tamamlandı mı?"}
    B -->|Hayır veya kanıt belirsiz| C["Telefonla takip planlama yok<br/>Fiziksel ziyaret"]
    B -->|Evet| D{"Uygun takip ve yönetici onayı var mı?"}
    D -->|Hayır| E["Mevcut saha planı korunur<br/>Telefon notu işi kapatmaz"]
    D -->|Evet| F["Mevcut takip işinde PHONE"]
    F --> G{"Müşteriye ulaşıldı mı?"}
    G -->|Evet| H["Gerçekleşen temas ve sonuç"]
    G -->|Hayır| I["NOT_HELD ve neden"]
    H --> J["D03 takip kararı<br/>Son fiziksel ziyaret değişmez"]
    I --> J
```

### 4.4 Dar temsil, zaman sorumluluğu ve uygulama sınırı

| Seçenek | Karar |
|---|---|
| T1 · Yeni PHONE_CALL türü | Reddedildi; iş türünü kanalla karıştırır, JOB-008/009 döngüsünü bozar. |
| T2 · Sınırlı takip kanalı | Seçildi: uygun mevcut SALES_MEETING/FOLLOW_UP işinde FIELD/PHONE planı; satışta ayrı basit sipariş teyidi beyanı. |
| T3 · GENERAL_TASK ile telefon | Reddedildi; görüşme sonucu ve rutin döngü kaybolur. |
| T4 · Geçici T | Uyumlu uygulama hazır olana kadar güvenli davranış; otomatik saha önerisi yok. |

ENG-A2.1'in requested_channel beyanı, yönetici tarafından planlanan kanal ve gerçekleşen takip kanalı aynı anlam değildir. Gönderim/onay kanıtında kayıpsız korunur. Fiziksel model, sürümlü okuyucu ve 027/onay snapshot'ı tasarımı ENG-A2/B sahiplerinde kesinleşir; her karta üç kanal sütunu eklenmesi bu kararın gereği değildir.

Satışta mevcut formda “Müşteri siparişi telefonla mı teyit etti?” şeklinde basit beyan yeterlidir. Beyan imza, yönetici onayı, ayrı görüşme kaydı veya teslim kanıtı değildir. Mevcut SALE-002 kaynak ve bağımsız satış kuralları, yetki, hazırlık, tekli/çiftli onay ve makbuz değişmez. Yapay ilk ziyaret bağı veya bilinmeyen tarihsel kanal üretilmez. Satış alanı satış sözleşmesinin sahibinde dar dilim olarak tasarlanır.

**Zaman ve sorumluluk güvenliği.** Yönetici tarafından yetkili olarak telefonla planlanan uygun takipte fiziksel START/konum zorunluluğu aranmaz. Ancak işin zamanında yapılması ve sonucun bildirilmesi yükümlülüğü devam eder. ACCEPTED → SUBMIT yolu ancak JOB-010, JOB-015, OVR (LATE_START/LATE_SUBMISSION ve açık olayların kapanışı), RESCUE üyeliği, tekli/çiftli submit ve SQL/TS zaman eşdeğerliğiyle birlikte tasarlanıp test edildikten sonra açılır. Telefon seçimi gecikmeyi gizleyemez, geçmişi silemez veya sahte START üretemez. Saha kuralları ve SCH-001 doluluk, 15 dk taban, 08–19 ve pazar dışı planlama korunur.

**UI:** Mevcut ResponsiveFormDrawer, Job Detail, yönetici karar formu ve makbuz korunur. Takipte yalnız uygun bağlamda kanal; satışta tek basit teyit sorusu. İlk ziyaret, fiziksel tanıtım ve teslimat formuna telefonla tamamla seçeneği eklenmez. UI-007 ve yedi AppShell modu kabulü geçerlidir.

### 4.5 Müşteriler 2.0 ve raporlama

Gerçekleşmiş telefon görüşmesi fiziksel ziyaret değildir, ancak müşteri temasıdır. Ulaşılamayan arama ayrı girişimdir; gerçekleşmiş temas değildir. Satıştaki telefon teyidi ikinci görüşme/ziyaret sayacı üretmez. Bilinmeyen tarihsel kanal otomatik saha veya telefon sayılmaz. REPORT-FLOW/CRM-FLOW sahipleri kohort ve projeksiyonu tasarlar; mevcut sayaçlar bu docs-only PR ile değiştirilmez.

| Müşteri detayında (19 Aralık itibarıyla, temsili) | Gösterim |
|---|---|
| Son fiziksel ziyaret | 8 Aralık · 11 gün önce |
| Son gerçekleşen müşteri iletişimi | 19 Aralık · Telefonla |
| Son satış ve teslim | 10 Aralık satış · 12 Aralık teslim |
| Sonraki plan | 26 Aralık · Fiziksel müşteri ziyareti |

Bu ayrım, telefonla düzenli temas eden personelin müşteriyle fiziksel ilişkiyi ihmal edip etmediğini görünür kılar. Yeni ekran veya sabit saha eşiği kararı değildir.

## 5. Karar durumu

**SALE-003 (C-1…C-8):** öneriler ürün sahibi kararı için açık; telefon kapsamı kararı bu sekiz soruyu kabul edilmiş yapmaz.

**Telefon (C-T1…C-T4):** 2 Aralık 2026 ürün sahibi kapsam kararı aşağıda netleştirildi. Bu karar uygulama yetkisi değildir; PR merge'ü belge kabul kaydı olacaktır.

| Kod | Soru | Öneri |
|---|---|---|
| C-1 | Onaylı, teslimi olmayan satışa sonradan bağlı teslim açılabilsin mi? | Evet, yalnız MANAGER/ADMIN. |
| C-2 | Kanıtsız iptal edilmiş denemenin yerine yeni bağlı deneme açılabilsin mi? | Evet, gerekçe zorunlu, önceki deneme bağı kayıtlı. |
| C-3 | Yalnız `START` içeren (belirsiz) deneme nasıl ele alınsın? | Yönetici “teslim edilmedi” teyidi ve gerekçesiyle izin; teyit denetim kaydına. Alternatif: bu dilimde engelle. |
| C-4 | Fiziksel kanıt, kalemin son haline mi geçmişine mi göre belirlensin? | Geçmişine göre. |
| C-5 | Fiziksel kanıtlı iptal/geçersiz denemeden sonra ne olsun? | Bağlı yeni deneme yok; satış “Mutabakat gerekiyor” gösterir. Bağsız teslim bugünkü gibi mümkün kalır ama satışa bağlanmaz. İade/düzeltme kuralı ayrı depo/satış kararıdır. |
| C-6 | STAFF yeni deneme talep edebilsin mi? | Bu dilimde hayır. |
| C-7 | Depolama S1 (kısmi indeks + önceki deneme bağı) kabul mü? | Evet. |
| C-8 | `linkedDelivery` seçim kuralı (canlı → tamamlanmış → son terminal) kabul mü? | Evet. |
| C-T1 | Telefonla takip, rutin döngünün üyesi sayılsın mı? | **Kabul:** yalnız tamamlanmış ilk fiziksel ziyaret sonrası uygun takip (satış sonrası dahil); mevcut iş türü ve bağlar korunur. Satışta ayrı sipariş teyidi beyanı. İlk ziyaret/tanıtım/teslimat telefonla tamamlanamaz. |
| C-T2 | Telefon kanallı işte konum kanıtı ve START zorunluluğu kalksın mı? | **Kabul, koşullu:** yalnız yönetici tarafından yetkili telefon planında; zaman ve sonuç sorumluluğu korunur. §4.4 uygulama önkoşulu. Personel saha işini kendi başına çeviremez. |
| C-T3 | Sistem telefon niyetinde telefon kanallı otomatik öneri üretsin mi? | **Kabul, sınırlı:** rutin varsayılan saha; uygun açık telefon niyetinde telefon önerisi, nihai kanal yönetici kararı. Destek yoksa T; sessiz saha dönüşümü yok. |
| C-T4 | Telefon görüşmesi raporlarda ziyaret sayılsın mı? | **Kabul: hayır.** Gerçekleşmiş müşteri teması olarak ayrı ölçülür; son fiziksel ziyareti güncellemez. Rapor tasarımı REPORT-FLOW sahibi. |

## 6. Kabul örnekleri (taslak)

1. Onayda teslim açılmamış satıştan yönetici geç teslim açar; tek kart, satışa bağlı, `NEW`, JOB-010 teklif penceresiyle.
2. Aynı satış için iki eşzamanlı geç teslim isteği: biri kazanır, diğeri türlü 409; ikinci kart yok.
3. Aynı `clientActionId` ile tekrar: ilk makbuz döner, satır sayısı değişmez. Farklı yük + aynı anahtar: ret.
4. Satış onayı ile geç teslim yarışı: onay yolu ve geç teslim aynı satış kilidinde sıraya girer; en fazla bir canlı deneme.
5. Kanıtsız iptal edilmiş denemeden sonra gerekçeli yeni deneme: yeni kart, `delivery_predecessor_id` eski deneme; eski deneme değişmez.
6. Belirsiz (yalnız START) denemede teyitsiz istek reddedilir; teyitli istek kabul edilir ve teyit denetim kaydında görünür.
7. Kalemine teslim zamanı girilmiş, sonra silinmiş ve iptal edilmiş deneme: yeni deneme reddedilir (geçmişe bakan kural).
8. Tamamlanmış teslim varken yeni deneme: reddedilir. Tamamlanmış ve geçersiz kılınmış teslimden sonra: reddedilir.
9. Geçersiz kılınmış satış: yeni deneme reddedilir; mevcut teslim değişmez.
10. STAFF bu komutu çağıramaz; başka personelin teslimini yapan satış sahibi denemelerin kimliğini görmez.
11. Mevcut veride migration: satış başına tek bağlı kart; yeni indeks çakışmasız kurulur; beklenmedik çoklu bağ varsa migration açık hata verir.
12. Raporlar: iki denemeli bir satış, satış ve teslim raporlarında bir kez sayılır; yalnız tamamlanan denemenin kalemleri sayılır.
13. Opsiyonel modüller kapalıyken (takvim, mesajlaşma) çekirdek geç teslim çalışır; stok ve finans yazımı yok.
14. İlk fiziksel ziyaret yok, gerçekleşmemiş veya doğrulanamıyor: telefonla takip planlama reddedilir; ilk ziyaret telefonla kapatılamaz. Fiziksel ürün tanıtımı, numune/ürün tesliminde telefonla tamamlama yoktur.
15. Geçerli ilk fiziksel ziyaret sonrası açık telefon niyeti: yönetici uygun PHONE takip planını onaylar; mevcut tür/bağ korunur, tek çocuk ve açık döngü; sessiz saha önerisi üretilmez. Telefon desteği hazır değilse niyet T kalır.
16. Açık telefon niyeti olmayan otomatik rutin takip saha olarak önerilir; ardışık telefonlar için yeni katı eşik yoktur.
17. STAFF saha kartını kendi başına PHONE yapamaz; telefon notu saha görevini tamamlamaz. Yetkili yönetici uygun takipte planı değiştirebilir; özgün niyet ve değişiklik geçmişi korunur. Eski istemci/API/replay de kuralı atlayamaz.
18. Yetkili PHONE takipte START olmadan gönderim ve konum muafiyeti yalnız §4.4 zaman/yaşam döngüsü koşulları sağlanınca kabul edilir. Gecikmiş telefon işi görünür, sonuç yükümlülüğü işler; açık OVR olayı sahte START veya sessiz kapanış almaz. Saha/telefon SQL/TS, RESCUE, tekli/çiftli submit ve replay regresyonları doğrulanır.
19. Müşteri telefonu açmaz: NOT_HELD ve geçerli neden; gerçekleşmiş temas sayılmaz, rutin döngü yetkisiz sonlanmaz.
20. §4.2 saha senaryosunun tamamı: tüm kaynak bağları korunur; tek satış, gerçek numune/ürün teslimi, sahte ziyaret veya ikinci onay yok.
21. Satıştaki telefon teyidi yalnız beyan: mevcut SALE-002 tekli/çiftli onay, bağımsız satış, yetki, hazırlık ve makbuz değişmez; telefonla teslim kanıtı üretilemez.
22. Gerçekleşmiş telefon takibi son iletişim tarihine girer, fiziksel ziyaret tarihini ve sayısını değiştirmez. Sipariş teyidi aynı teması ikinci kez saymaz; eski kanal belirsizliği korunur.
23. Mevcut drawer ve yönetici kararı yalnız uygun takipte kanal, satışta basit teyit sorusu gösterir. İlk ziyaret/teslimat ve diğer kartlara genel kanal seçicisi eklenmez; UI-007, yedi AppShell modu, Jobs paneli, odak ve makbuz regresyonları korunur.

## 7. Ölçüm sorgusu (çalıştırılmadı)

Yetkili bir ortamda, salt okunur bağlantıyla, karar öncesi büyüklüğü görmek için:

```sql
SELECT d.status,
       EXISTS (SELECT 1 FROM job_card_delivery_items i
                WHERE i.job_card_id = d.id AND i.delivered_at IS NOT NULL) AS has_delivered_line,
       count(*)
  FROM job_cards d
 WHERE d.type = 'PRODUCT_DELIVERY' AND d.delivery_source_sale_id IS NOT NULL
 GROUP BY 1, 2
 ORDER BY 1, 2;
```

Bu sorgu yalnız mevcut kalem durumunu ölçer; geçmişte silinmiş teslim zamanlarını görmez.

## 8. ENG-A2/ENG-B ile ilişki ve sıra

- SALE-003, ENG-A2 veya ENG-B şemasına bağlı değildir (FLOW-001/A §7). Kararlar kabul edilirse ayrı, dar bir kod PR’ı olarak ilerleyebilir. Ortak dosyalar (`service.ts`, `repository.ts`, `types.ts`, `JobDetail.tsx`, `SaleApprovalDeliverySection.tsx`) FLOW-001/A §7’deki entegrasyon sırasına uyar; migration numarası uygulama anında alınır.
- Sınırlı telefon takibi ENG-A2.1’in `requested_channel` tasarımına ve ENG-B.1’in onay/çocuk tasarımına bağlıdır. #581 ve sahip belgeleri fiziksel şema onayından önce §4 ile uzlaştırılmalı; JOB-008/009, OVR/JOB-010/JOB-015 ve RESCUE uyumu ayrı kabul gerektirir. Telefon yazımı ve aktivasyon bu şartlardan önce açılmaz. Satıştaki basit sipariş teyidi beyanı satış sözleşmesinde ayrı dar dilim olarak planlanır; FLOW-B satış sonrası bağlı aksiyonun, REPORT-FLOW/CRM-FLOW projeksiyonların sahibidir. Kabul edilen kurallar kodla birlikte DECISIONS kaydı ister.
- Kabul edilen SALE-003 kuralları, SALE-002 §6 ve Q4’ü açıkça ve yalnız bu konuda değiştiren yeni bir DECISIONS kaydıyla koda birlikte gelir.

**Durum:** FLOW-C araştırması tamamlandı. Telefon kapsamı (C-T1…C-T4) 2 Aralık ürün sahibi kararıyla netleşti; SALE-003 (C-1…C-8) ve uygulama tasarımı/kabulü açık. SALE-003 ve telefon desteği kodlaması, migration, genel aktivasyon ve production **HOLD**.
