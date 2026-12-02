# SALE-003.1 · Teslim denemeleri uygulama mimarisi

2 Aralık 2026 · **Revizyon 1: 3 Aralık 2026.** Tasarım tabanı main `d6824d7` (#582 sonrası). Bu belge, [FLOW-C / SALE-003 kararlarının](FLOW-C-SALE-003-arastirma.md) (C-1…C-8) uygulanabilir mimarisini önerir. **Tasarım incelemesi içindir. Kodlama, migration, genel aktivasyon veya production yetkisi vermez.** Kabul edilen kurallar, kod ve testlerle aynı PR’da `DECISIONS.md` SALE-003 kaydıyla gelir (§8).

Revizyon 1, dış incelemenin altı P2 ve üç P3 bulgusunu işler (§11). Bütün bulgular kodla doğrulandı. S1 modeli ve #582 kararları değişmedi.

Bağlantılar `d6824d7` sabit ağacına işaret eder.

## 0. Özet

| Alan | Seçim |
|---|---|
| Veri | `job_cards` üzerinde iki ek: önceki deneme bağı ve geri alınamaz teslim kanıtı işareti. Yeni tablo yok. 071 dokunulmaz. |
| Kanıt | İşaret hızlı yoldur. Yeni deneme komutu, ayrıca satışın denemelerinin etkinlik geçmişini aynı işlemde yeniden okur. Böylece sürüm geri alımı sırasında yazılmamış bir işaret izne dönüşmez. |
| Okuma | `linkedDelivery` biçimi aynı kalır, seçimi zincir sırasına bağlanır. Deneme geçmişi, sürümler ve sunucunun izin verdiği sonraki işlem **yeni bir okuma ucundan** verilir. |
| Yazma | Adlandırılmış tek komut: `POST /api/job-cards/:id/delivery-attempts`. Güncel yetki, makbuzdan önce denetlenir. Onaydaki teslim oluşturma parçaları yeniden kullanılır. |
| Yayın | Üç dilim: **A** şema, kanıt yazarları, eski veri doğrulaması; **B** okuyucular; **C** M2, komut ve form. C, varsayılanı kapalı bir ortam bayrağının arkasındadır. Bir dilimin merge’ü sonrakini veya production’ı onaylamaz. |

## 1. Tasarımı belirleyen kod bulguları

| # | Bulgu | Tasarıma etkisi | Kaynak |
|---|---|---|---|
| K1 | Satış detayı web ayrıştırıcısı bilinmeyen alanı reddeder (`exact`). | `sale-details` yanıtına yeni alan eklenemez; açık sekmedeki eski istemci satış ekranında hata verir. Deneme geçmişi ayrı uçtan okunur. | [`exact`](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/web/src/jobs/sale-api.ts#L27-L31) · [satış detayı](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/web/src/jobs/sale-api.ts#L55) |
| K2 | `linkedDelivery` web’de `{id, status}` olarak sıkı ayrıştırılır. | Biçim değişmez; yalnız hangi denemenin döndüğü değişir. | [`parseLinkedDelivery`](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/web/src/jobs/jobs-api.ts#L1747-L1751) |
| K3 | Web, bilinmeyen etkinlik olayını genel bir etiketle gösterir; teklif nedenini ayrıştırmaz. | Yeni olay veya teklif nedeni eski istemciyi bozmaz. Yine de mevcut `SALE_DELIVERY_CREATED` yeniden kullanılır (§4.4). | [Olay etiketi](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/web/src/jobs/job-labels.ts#L314-L322) |
| K4 | Etkinlik kaydı yalnız uygulama kuralıyla değişmezdir; depoda tetikleyici yoktur. Kalem satırı `DELETE` ile silinir; silme kaydı teslim zamanını taşımaz. Kalem güncelleme kaydı eski ve yeni teslim zamanını birlikte saklar. | Kanıt tek yönlü bir işaretle aynı işlemde yazılır. Geçmiş okunurken hem `new_value` hem `old_value` incelenir. | [Kalem silme](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/server/src/modules/job-cards/service.ts#L4813-L4832) · [Güncelleme kaydı](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/server/src/modules/job-cards/service.ts#L4795-L4810) |
| K5 | Kritik işlemler `processed_actions` ile tekrar güvenlidir. 049 yaşam döngüsü niyetleri yalnız sekiz komutu kabul eder. | Yeni komut 049’u genişletmez; `executeCriticalAction` ile kendi işlem anahtarını kullanır. | [`executeCriticalAction`](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/server/src/modules/job-cards/repository.ts#L5736) · [049 komutları](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/server/src/db/migrations/049_job_card_lifecycle_intents.sql#L13-L17) |
| K6 | Onaydaki teslim oluşturma; atanan kişi, müşteri, takvim, ürün uygunluğu, kalem ve JOB-010 teklifini tek yolda yapar ve her kalemde kart sürümünü artırır. Girdisinde `deliveryPurpose` ve `pastStartAcknowledgement` vardır. | Yeni komut bu yolu ortak bir iç fonksiyona çıkararak kullanır. Makbuz, son kalemden sonraki sürümü döndürür. | [Onay teslimi](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/server/src/modules/job-cards/service.ts#L2907) · [Girdi tipi](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/server/src/modules/job-cards/sale-approval-delivery-input.ts#L18-L29) |
| K7 | Satış okuyucusu bağlı teslimi tek satır varsayar; `hasDeliveryForSale` durum ayırmaz. | Okuyucu ve önkoşul kontrolü yazardan önce değişir (§7). | [Okuyucu](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/server/src/modules/job-cards/repository.ts#L326-L357) · [`hasDeliveryForSale`](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/server/src/modules/job-cards/repository.ts#L3506-L3515) |
| K8 | Geçersiz kılma, zaten `INVALIDATED` olmayan her durumdaki karta uygulanabilir; başlamamış bir teslim de geçersiz kılınabilir. | `INVALIDATED` durumu tek başına fiziksel kanıt değildir (§2.3, §3). | [Servis](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/server/src/modules/job-cards/service.ts#L1758-L1790) · [Depo](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/server/src/modules/job-cards/repository.ts#L3629-L3653) |
| K9 | Tamamlanmış bir makbuz bulunduğunda kritik işlem altyapısı, işlem fonksiyonunu çalıştırmadan özgün yanıtı döndürür. | Güncel rol ve erişim, makbuz aranmadan önce denetlenir (§4.2). | [`critical-action.ts`](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/server/src/db/critical-action.ts#L175-L203) |
| K10 | Ürün okuması `FOR SHARE` kilidi alır. `addDeliveryItem` önce kartı `FOR UPDATE`, sonra ürünü `FOR SHARE` kilitler. | Paylaşımlı kilitler birbirini beklemez; yine de yeni komutun kilit sırası PostgreSQL yarış testleriyle doğrulanır (§4.2). | [`getProduct`](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/server/src/modules/job-cards/repository.ts#L5352-L5361) · [`addDeliveryItem`](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/server/src/modules/job-cards/service.ts#L4706-L4746) |

## 2. Veri modeli

Migration numaraları uygulama anında main’den ileri alınır (bugün son: 077). Aşağıda **M1** ve **M2** olarak geçer. 071 ve önceki migration’lar değiştirilmez. Alan adları öneridir (§10).

### 2.1 M1 · Genişletme (davranış değişmez)

```sql
ALTER TABLE job_cards
  ADD COLUMN delivery_predecessor_id UUID,
  ADD CONSTRAINT job_cards_delivery_predecessor_fk
    FOREIGN KEY (organization_id, delivery_predecessor_id)
    REFERENCES job_cards (organization_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT job_cards_delivery_predecessor_shape_check
    CHECK (delivery_predecessor_id IS NULL
      OR (type = 'PRODUCT_DELIVERY' AND delivery_source_sale_id IS NOT NULL)),
  ADD CONSTRAINT job_cards_delivery_predecessor_self_check
    CHECK (delivery_predecessor_id IS DISTINCT FROM id),
  ADD COLUMN delivery_evidence VARCHAR(20),
  ADD COLUMN delivery_evidence_source VARCHAR(30),
  ADD COLUMN delivery_evidence_occurred_at TIMESTAMPTZ,
  ADD COLUMN delivery_evidence_recorded_at TIMESTAMPTZ,
  ADD CONSTRAINT job_cards_delivery_evidence_shape_check CHECK (
    (delivery_evidence IS NULL
      AND delivery_evidence_source IS NULL
      AND delivery_evidence_occurred_at IS NULL
      AND delivery_evidence_recorded_at IS NULL)
    OR (delivery_evidence IS NOT NULL
      AND delivery_evidence_source IS NOT NULL
      AND delivery_evidence_recorded_at IS NOT NULL
      AND type = 'PRODUCT_DELIVERY'
      AND (
        (delivery_evidence = 'DECLARED'
          AND delivery_evidence_source IN ('ITEM_DELIVERED', 'SUBMITTED')
          AND delivery_evidence_occurred_at IS NOT NULL)
        OR (delivery_evidence = 'DECLARED'
          AND delivery_evidence_source = 'LEGACY_DERIVED')
        OR (delivery_evidence = 'UNVERIFIABLE'
          AND delivery_evidence_source = 'LEGACY_UNVERIFIABLE'
          AND delivery_evidence_occurred_at IS NULL))));

-- Çatal yok: bir deneme en fazla bir kez önceki deneme olur.
CREATE UNIQUE INDEX job_cards_one_successor_per_delivery_idx
  ON job_cards (organization_id, delivery_predecessor_id)
  WHERE delivery_predecessor_id IS NOT NULL;

-- Tek kök: satış başına önceki bağı boş en fazla bir deneme.
CREATE UNIQUE INDEX job_cards_one_root_delivery_per_sale_idx
  ON job_cards (organization_id, delivery_source_sale_id)
  WHERE delivery_source_sale_id IS NOT NULL AND delivery_predecessor_id IS NULL;
```

- **CHECK ve `NULL`.** PostgreSQL bir CHECK’i yalnız `FALSE` sonucunda reddeder. Bu yüzden her dal açık `IS NULL` / `IS NOT NULL` koşulları taşır ve hiçbir alt ifade `UNKNOWN` üretmez. Kanıt türü ile kaynak eşleşir: `DECLARED` ↔ `ITEM_DELIVERED`, `SUBMITTED`, `LEGACY_DERIVED`; `UNVERIFIABLE` ↔ `LEGACY_UNVERIFIABLE`. Yarım kayıtları (örnek: işaret boş, zaman ve kaynak dolu) reddeden negatif testler zorunludur (§9).
- **İki zaman.** `delivery_evidence_occurred_at` kanıtın oluştuğu zamandır ve yalnız kaynak olayın zamanı biliniyorsa dolar. `delivery_evidence_recorded_at` işaretin yazıldığı zamandır. Eski kayıttan türetmede migration zamanı yalnız `recorded_at` olur, hiçbir zaman fiziksel kanıt zamanı yerine kullanılmaz.
- **Önceki deneme FK’sı** aynı kurumu kanıtlar. Önceki denemenin aynı satışa bağlı ve terminal olduğunu satır arası kural olarak servis, satış kilidi altında doğrular.
- **Geri alınamazlık.** CHECK yalnız kaydın biçimini korur; işaretin boşaltılmamasını tek başına sağlamaz. İşaret tek depo fonksiyonuyla `WHERE delivery_evidence IS NULL` koşulunda yazılır. Başka hiçbir sorgu bu dört kolona yazmaz; bu, depo kodunda tek yazım noktasıyla ve bir testle korunur. Restore doğrulaması, işaretli kartların sayısını ve kaynak dağılımını yedekten önce ve sonra karşılaştırır.
- **Sözlük genişletme.** Teklif nedeni CHECK’ine `SALE_DELIVERY_ATTEMPT` eklenir (073’teki tam liste + yeni değer). Etkinlik olayı sözlüğü genişletilmez (§4.4).

### 2.2 M2 · Yazar açılırken (071 indeksinin yerine)

```sql
DROP INDEX job_cards_one_delivery_per_sale_idx;
CREATE UNIQUE INDEX job_cards_one_open_or_completed_delivery_per_sale_idx
  ON job_cards (organization_id, delivery_source_sale_id)
  WHERE delivery_source_sale_id IS NOT NULL
    AND status NOT IN ('CANCELLED', 'INVALIDATED');
```

Tek kısmi indeks aynı anda iki kuralı korur: satışın en fazla bir canlı denemesi olur, tamamlanmış teslim varsa yeni deneme açılamaz. M2 ayrı tutulur, çünkü 071 indeksi yerindeyken A ve B dilimleri tek başına geri alınabilir. `DROP` ve `CREATE` aynı migration işlemindedir. `CONCURRENTLY` kullanılmaz; bu, bağlı teslim satırının az olduğu varsayımına dayanır ve uygulama anında satır sayısıyla doğrulanır.

### 2.3 Eski veri doğrulaması (A dilimi)

Doldurma M1’in içinde değil, ayrı ve tekrar çalıştırılabilir bir doğrulama işiyle yapılır. İş yalnız boş işaretleri doldurur, var olanı değiştirmez. Satışa bağlı her `PRODUCT_DELIVERY` için:

- **DECLARED / LEGACY_DERIVED.** Şunlardan biri varsa:
  - teslim zamanı dolu kalem;
  - `DELIVERY_ITEM_ADDED` kaydında dolu `new_value.deliveredAt`;
  - `DELIVERY_ITEM_UPDATED` kaydında dolu `new_value.deliveredAt` **veya** `old_value.deliveredAt`;
  - `JOB_SUBMITTED_FOR_APPROVAL` kaydı veya dolu `staff_completed_at`;
  - durum `WAITING_APPROVAL`, `REVISION_REQUESTED` veya `COMPLETED`.

  Kaynak olayın zamanı biliniyorsa `occurred_at` olur; bilinmiyorsa boş kalır.
- **INVALIDATED tek başına kanıt değildir (K8).** Tamamlanıp geçersiz kılınmış kart yukarıdaki kanıtlarla zaten `DECLARED` olur. Başlamadan geçersiz kılınmış ve başka kanıtı olmayan kart işaretlenmez; sınıfı geçmişine göre hesaplanır (§3).
- **UNVERIFIABLE / LEGACY_UNVERIFIABLE.** Yukarıdaki kanıtlardan hiçbiri yok ama geçmiş tutarsızsa:
  - eklenme kaydı olmayan kalem satırı;
  - eklenme kaydı olmayan bir kalem için silme kaydı;
  - teslim zamanı anahtarını hiç taşımayan kalem kaydı;
  - geçmişi zincir kurallarıyla çelişen kart.
- Diğerleri boş kalır.
- **Ön doğrulama.** İş önce satış başına birden fazla bağlı kart olmadığını doğrular; varsa açık bir hata verir ve hiçbir şey yazmaz.
- **Çıktı.** Bir özet kaydedilir: incelenen kart sayısı, her dalın sayısı, çalışma zamanı, uygulama SHA’sı. Bu, C dilimi aktivasyonunun girdisidir (§7).

**Bağsız eski teslimler doldurulmaz.** Bu kartlarda boş işaret “kanıt yok” değil “değerlendirilmedi” anlamına gelir. İleride Depo/Stok sözleşmesi bu kartları otomatik olarak kanıtsız kabul edemez; A diliminin yayın zamanı bu sınırı belirler ve DECISIONS kaydına yazılır.

## 3. Kanıt sınıfının hesaplanması

Sınıf, satışın **bütün** denemeleri için aynı işlemde, kilitli satış ve deneme satırları altında hesaplanır. Okuma ucu da aynı saf fonksiyonu kullanır; kurallar iki yerde yazılmaz.

**Komutta ek güvence (P2-01).** Komut, işarete ek olarak satışın denemelerinin etkinlik geçmişini (§2.3’teki kanıt kuralları) aynı işlemde yeniden okur ve yalnız boş işaretleri doldurur. Eski sürüme dönülen bir dönemde kalem eklenip silinse bile, eski kod da ekleme/güncelleme kayıtlarını teslim zamanıyla yazdığı için kanıt kaybolmaz. Satış başına deneme sayısı küçük olduğundan maliyet sınırlıdır. Okuma ucu bu yeniden okumayı yapmaz, yalnız işareti kullanır. İşaretle geçmiş arasında fark bulunursa komut engeller ve fark bir uyarı olarak loglanır.

| Sıra | Koşul (deneme başına) | Sınıf |
|---|---|---|
| 1 | `delivery_evidence = 'UNVERIFIABLE'` | 4 · Geçmiş doğrulanamıyor |
| 2 | `delivery_evidence = 'DECLARED'` | 3 · Fiziksel teslimat beyanı |
| 3 | İşaret boş ama durum `WAITING_APPROVAL`, `REVISION_REQUESTED` veya `COMPLETED`, ya da teslim zamanı dolu kalem var (beklenmeyen çelişki) | 4 |
| 4 | `started_at` dolu | 2 · İşe başlanmış |
| 5 | Hiçbiri (iptal edilmiş veya kanıtsız geçersiz kılınmış dahil) | 1 · Teslimat kanıtı yok |

Satışın sınıfı, denemelerinin en yüksek sınıfıdır. 3. satır savunma amaçlıdır; yazarlar doğru çalışıyorsa oluşmaz, oluşursa engel üretir.

**Kanıtsız geçersiz kılınmış deneme.** 5. satır onu iptal edilmiş deneme gibi değerlendirir. Bu ürün kuralı §10-6 ile kabul edildi; bu yüzden ayrı bir `INVALIDATED_ATTEMPT` engeli yoktur. Geçersiz kılınmadan fiziksel teslim sonucu çıkarılmaz.

**Teknik okuma sınırı (P3-01).** Zincir okuması bir derinlik sınırıyla korunur. Sınırın aşılması sınıf 4 veya mutabakat değildir; ayrı bir teknik hata (`DELIVERY_CHAIN_LIMIT`) olarak döner ve işlem açılmaz. Sınır bir ürün kuralı değildir.

**İşaretin yazıldığı yerler** (hepsi mevcut işlemin içinde, bağlı veya bağsız tüm `PRODUCT_DELIVERY` kartlarında):

- `addDeliveryItem` ve `patchDeliveryItem`: yazılan teslim zamanı doluysa `ITEM_DELIVERED`, `occurred_at` = teslim zamanının yazıldığı işlem zamanı.
- `SUBMIT_FOR_APPROVAL` teslim kartında başarılı olduğunda: `SUBMITTED`.
- Diğer hiçbir komut (iptal, geri çekme, revizyon, geçersiz kılma, kalem silme) işarete dokunmaz.

Kanıt işareti kaydedilmiş bir **fiziksel teslim beyanıdır**. Stok hareketi, stok düşme yetkisi veya muhasebe kaydı değildir. Bunlar Depo/Stok sözleşmesinin ([#517](https://github.com/emrahozcelik/servora-med/pull/517)) sorumluluğundadır.

## 4. Komut: yeni teslim denemesi

### 4.1 Uç ve girdi

`POST /api/job-cards/:id/delivery-attempts` (`:id` satış). `routes.ts` → `handlers.ts` → yeni `SaleDeliveryAttemptService` metodu (`sale-service.ts` içinde veya yanında). Bilinmeyen anahtar reddedilir.

| Alan | Kural |
|---|---|
| `clientActionId` | Zorunlu. İşlem anahtarı `SALE_DELIVERY_ATTEMPT:<saleId>`. |
| `expectedVersion` | Satışın sürümü. |
| `previousDeliveryId`, `expectedPreviousVersion` | Satışta deneme varsa ikisi de zorunlu ve zincirin son halkasını göstermeli; deneme yoksa ikisi de yasak. Okuma ucu bu sürümü verir (§5.2). |
| `reason` | Önceki deneme varsa zorunlu, boşluk dışı, mevcut not sınırı. İlk sonradan teslimde isteğe bağlı not. |
| `notDeliveredConfirmed` | Yalnız sınıf 2’de `true` zorunlu; diğer sınıflarda gönderilirse reddedilir. |
| `assignedTo`, `scheduledAt`, `scheduledEndsAt`, `deliveryPurpose`, `items`, `note`, `pastStartAcknowledgement` | `SaleApprovalDeliveryInput` ile aynı alanlar ve aynı doğrulama (SALE-002 §5, K6). JOB-010 teklif penceresi ve geçmiş başlangıç onayı davranışı değişmez. |

İstek özeti, istemcinin gönderdiği normalleştirilmiş alanları kapsar; mevcut `critical-action-request-hash` kuralı izlenir.

### 4.2 İşlem adımları

```mermaid
flowchart TD
    A["İstek"] --> B{"Güncel rol, aktiflik,<br/>kurum ve satış erişimi"}
    B -->|Yok| R["Ret · kimlik yok"]
    B -->|Var| C{"Aynı anahtarla<br/>tamamlanmış işlem?"}
    C -->|Evet, aynı özet| O["Özgün makbuz"]
    C -->|Evet, farklı özet| R2["Ret"]
    C -->|Hayır| D["Kilitler + sürüm ve iş kuralları"]
    D --> E["Yeni teslim denemesi"]
```

1. **Güncel yetki (P2-04).** Oturumdaki rol değil, kullanıcı satırından okunan güncel rol, aktiflik ve kurum denetlenir. Yalnız MANAGER/ADMIN geçer. Satış, kullanıcının kurumunda ve okuyabileceği bir kayıt olmalıdır. Yetkisi kalmamış kullanıcı, eski anahtarla tekrar istese bile makbuz, satış veya teslim kimliği alamaz; mevcut desene uygun “bulunamadı/yetkisiz” kodu döner. Bu denetim `executeCriticalAction` çağrılmadan önce yapılır, çünkü altyapı tamamlanmış makbuzda işlem fonksiyonunu çalıştırmaz (K9).
2. **Tekrar.** Aynı anahtar + aynı özet → özgün makbuz. Satış veya deneme sonradan değişmiş olsa bile ikinci teslim üretilmez. Aynı anahtar + farklı özet → ret.
3. **Kilitler (P2-05).**
   1. Atanan kullanıcı → müşteri → ürünler (sıralı, `FOR SHARE`).
   2. Satış `FOR UPDATE`. Satışa bağlı teslim üreten her yazar (onay yolu ve bu komut) önce satışı kilitlediği için, satış kilidi alındıktan sonra deneme kümesi büyüyemez.
   3. Satışın denemeleri okunur ve kimliğe göre sıralı `FOR UPDATE` kilitlenir.
   4. Küme yeniden okunur. Kilitlenen kümeden farklıysa işlem eksik kilitle sürdürülmez; tekrar edilebilir 409 (`SALE_DELIVERY_ATTEMPTS_CHANGED`) döner.

   Bu sıra SALE-002’nin kullanıcı → müşteri → ürün → kart düzenini izler. Satışın denemelerden önce kilitlenmesi, kart grubunun içinde bilinçli bir sapmadır ve kodda yorumla belgelenir. `addDeliveryItem`, iptal ve onay yollarıyla birlikte deadlock testleri PostgreSQL üzerinde zorunludur (K10).
4. **Satış.** `type = 'SALE'`, `COMPLETED`, BUSINESS, sürüm eşit. `INVALIDATED` satışa ret.
5. **Zincir.** Canlı veya tamamlanmış deneme varsa ret. Zincir geçerli değilse (birden fazla kök, kopuk halka, başka satışın denemesi) ret ve mutabakat gerekir.
6. **Kanıt.** §3’teki geçmiş yeniden okuması ve sınıf. 3/4 → `SALE_DELIVERY_RECONCILIATION_REQUIRED` (409). 2 → teyit yoksa `SALE_DELIVERY_CONFIRMATION_REQUIRED`. 1 → devam.
7. **Oluşturma.** Ortak iç fonksiyonla teslim oluşturulur:
   - `delivery_source_sale_id = sale.id`
   - `delivery_predecessor_id = previousDeliveryId ?? NULL`
   - durum `NEW`, kalemler planlı
   - JOB-010 teklifi `opened_reason = 'SALE_DELIVERY_ATTEMPT'`
   - takvim hatırlatıcısı mevcut kurala göre
8. **Satış sürümü.** Satışın sürümü aynı işlemde artırılır. Böylece eski görünümle gelen ikinci istek sürüm çakışması alır.
9. **Etkinlik.** Yeni kartta `JOB_CREATED`; satışta `SALE_DELIVERY_CREATED` (§4.4).
10. **Bütünlük hataları.** `23505` yalnız kısıt adına göre eşlenir:
    - `job_cards_one_open_or_completed_delivery_per_sale_idx` → `SALE_DELIVERY_OPEN_OR_COMPLETED` (409);
    - `job_cards_one_root_delivery_per_sale_idx` ve `job_cards_one_successor_per_delivery_idx` → `SALE_DELIVERY_CHAIN_CONFLICT` (409).

    Diğer bütünlük hataları yarış kaybı sayılmaz, olduğu gibi yükselir. Mevcut 071 eşlemesi M2 ile birlikte güncellenir.
11. **Yayın.** Kayıttan sonra gerçek zamanlı yayın yapılır. İçerikte kimlik, iletişim veya gerekçe metni yoktur.

### 4.3 Yanıt

`{ saleId, saleVersion, deliveryId, deliveryVersion, attemptNumber }`.

- `saleVersion` artırılmış satış sürümüdür.
- `deliveryVersion` bütün kalemler eklendikten sonraki nihai sürümdür.
- Belirsiz yazma (ağ hatası) otomatik tekrarlanmaz. İstemci aynı anahtarla bilinçli tekrar yapabilir; tekrar da 1. adımdaki güncel yetki denetiminden geçer.

### 4.4 Etkinlik ve sözlük

- Satıştaki olgu mevcut `SALE_DELIVERY_CREATED` olayıyla yazılır. Mevcut “Satıştan teslim işi açıldı” etiketi üç durumda da doğrudur.
- Yeni değer alanları: `origin` (`APPROVAL` | `LATE` | `REPLACEMENT`), `predecessorId`, `reason`, `evidenceClass`, `notDeliveredConfirmed`.
- Onay yolu `origin: 'APPROVAL'` yazmaya başlar. Eski kayıtlarda alan yoktur; okuma bu durumda `APPROVAL` varsayar.
- Teyit, aktör ve zamanla bu kayıtta durur. Ayrı denetim tablosu açılmaz.

## 5. Okuma

### 5.1 Değişmeyen sözleşmeler

- `GET /:id/sale-details` ve iş detayı aynı anahtarları döndürür (K1, K2).
- `linkedDelivery` = güncel deneme. Seçim: canlı deneme; yoksa tamamlanmış deneme; yoksa zincirin son halkası. Sorgu `rows[0]`’a bırakılmaz; zincir sırası kökten itibaren önceki bağlar izlenerek, teknik derinlik sınırıyla belirlenir (§3). STAFF kimlik gizlemesi aynen sürer.
- Teslim kartındaki `deliverySourceSaleId` değişmez.

### 5.2 Yeni okuma ucu

`GET /api/job-cards/:id/delivery-continuity` (`:id` satış). Yanıt:

```json
{
  "saleId": "…", "saleVersion": 7,
  "current": { "attemptNumber": 3, "id": "…|null", "version": 5, "status": "COMPLETED", "scheduledAt": "…" },
  "previous": [
    { "attemptNumber": 2, "id": "…|null", "status": "CANCELLED", "scheduledAt": "…", "reason": "…" }
  ],
  "evidenceClass": "NONE | STARTED | DECLARED | UNVERIFIABLE",
  "reconciliationRequired": false,
  "availableAction": "OPEN_FIRST | OPEN_REPLACEMENT | NONE",
  "blockedReason": "LIVE_ATTEMPT | COMPLETED | RECONCILIATION | SALE_NOT_ELIGIBLE | FEATURE_DISABLED | null",
  "confirmationRequired": false
}
```

- **Tutarlı görünüm (P2-06).** Satış sürümü, güncel denemenin sürümü, kanıt sınıfı ve izin verilen işlem tek bir veritabanı görünümünden hesaplanır (tek sorgu veya tek `REPEATABLE READ` salt okunur işlem).
- **Sürüm.** `current.version` yalnız komutu çalıştırabilen yönetim rolüne döner; komutun `expectedPreviousVersion` girdisi buradan gelir. Diğer rollerde `null`.
- **Erişim.** Satışı okuyabilen herkes çağırabilir. Kimlikler mevcut kurala göre gizlenir; gerekçe metni yalnız satışı ve ilgili denemeyi okuyabilen rollere döner.
- **İşlem.** `availableAction` yalnız yönetim rolü için ve bayrak açıkken `NONE` dışında olabilir. İstemci kuralı kendisi hesaplamaz.
- `reconciliationRequired` saklanmaz; her okumada §3’ten hesaplanır.
- Okuma ucu B diliminde yazma düğmesi olmadan yayına girer. Bayrak kapalıyken `availableAction: NONE`, `blockedReason: FEATURE_DISABLED` döner.

### 5.3 Raporlar

Değişiklik yok. Teslim raporları yalnız `COMPLETED` kartların kalemlerini sayar (#582 B6). M2’den sonra bir satışın en fazla bir tamamlanmış denemesi olabildiği için satış ve teslim sayıları katlanmaz. Bunu kanıtlayan bir rapor testi yazılır.

## 6. UI

- **Satış detayı.** `JobDetail.tsx` içindeki `LinkedDeliveryPanel` (`SaleDeliveryLinks.tsx`) yerine “Teslimat” bölümü gelir ve yeni uçtan beslenir. Güncel deneme önde, “Önceki denemeler” katlanmış, mutabakat ayrı uyarı satırı.
- **Okuma hatası (P2-06).** Uç başarısız olursa bölüm mevcut `linkedDelivery` bilgisiyle tek satır gösterir ve yalnız **bilgiyi yeniden yükleyen** bir düğme sunar. Kanıt durumu okunamadığı sürece “Teslimat oluştur” ve “Yeni teslimat denemesi oluştur” işlemleri açılmaz. Satış ekranının geri kalanı etkilenmez.
- **Form.** `ResponsiveFormDrawer`. Alanlar `SaleApprovalDeliverySection` ile aynı bileşenler ve `sale-approval-delivery.ts` doğrulaması (`deliveryPurpose`, geçmiş başlangıç onayı dahil). Sınıf 2’de bilgi metni, teyit kutusu ve zorunlu gerekçe görünür. Gönder düğmesi tektir ve teyit işaretlenmeden pasiftir.
- **Engel durumları.** Düğme görünür ama pasiftir; neden ve sonraki adım yazılır. Bağsız teslim önerilmez.
- **Makbuz.** Mevcut sayfa makbuzu deseni. Sürüm çakışmasında girdi korunur, güncel durum yeniden okunur; otomatik tekrar yok.
- **Kabul (P3-03).**
  - UI-001, UI-003 (gerçek bileşenlerle Playwright), UI-007 ve Connected Workflows UI kapısı.
  - Gerçek AppShell, rota ve üretim CSS’iyle 320×800, 390×844, 768×1024, 1440×900 ekran görüntüleri.
  - %200 metin, kalibre %400 reflow, reduced motion.
  - Klavye, odak dönüşü ve ekran okuyucu.
  - Jobs paneli ve Job Detail regresyonu.
  - Önce/sonra PNG ve exact-SHA kanıtı.

## 7. Dilimler, yayın sırası ve geri alma

```mermaid
flowchart LR
    A1["A · M1 şema"] --> A2["A · Kanıt yazarlarının tamamı"]
    A2 --> A3["A · Eski veri doğrulama işi"]
    A3 --> B1["B · Uyumlu okuyucular ve okuma ucu"]
    B1 --> G{"Kanıt güvenilirlik kontrolü<br/>son A aktivasyonundan sonra"}
    G --> C1["C · M2 + komut + form<br/>bayrak kapalı"]
    C1 --> C2["Ayrı aktivasyon onayı"]
```

| Dilim | İçerik | Kullanıcıya etkisi | Geri alma |
|---|---|---|---|
| **SALE-003.1A** | M1; kanıt yazarlarının tamamı (§3); eski veri doğrulama işi (§2.3); restore bütünlük kontrolü. | Görünür değişiklik yok. | Kod geri alınabilir; kolonlar zararsız kalır. Geri alma süresince yazılmayan işaretler, A yeniden devreye alındıktan sonra doğrulama işi tekrar çalıştırılarak tamamlanır. Komut bu boşluğu ayrıca kendi geçmiş okumasıyla kapatır (§3). |
| **SALE-003.1B** | Zincir okuyucuları; `linkedDelivery` seçimi; `delivery-continuity` ucu; satış ekranında yazma düğmesi olmayan “Teslimat” bölümü; eski istemci uyumluluk testleri. | Tek denemeli satışlarda bugünkü görünüm. | Kod geri alınabilir; veride çoklu deneme yok. |
| **SALE-003.1C** | M2; komut; drawer; makbuz; birleşik kabul. `SALE_DELIVERY_ATTEMPTS_ENABLED` ortam bayrağı, mevcut `*_ENABLED` deseninde açıkça okunur ve varsayılanı `false`’tur. | Bayrak açılınca geç teslim ve yeniden deneme açılır. | Bayrak kapatılabilir. Çoklu deneme yazıldıysa B öncesine dönülemez ve M2 geri alınamaz (071 indeksi ikinci kartla çakışır). |

**Aktivasyon kapısı (P2-01).** Bayrak, yönetici yetkisi tek başına yeterli sayılmadan, ayrı bir onayla açılır. Önkoşullar:

- A, B ve C main’de ve exact-SHA CI yeşil.
- Eski veri doğrulama işi, A diliminin son (yeniden) devreye alınmasından **sonra** çalıştırılmış; özeti sıfır ön doğrulama hatası gösteriyor.
- İşaretli kart sayısı ile geçmişten türetilen sayı eşleşiyor.

A veya B’nin merge’ü C’yi, C’nin merge’ü bayrağın açılmasını veya production aktivasyonunu onaylamaz. Her kod PR’ı normal CI ile ilerler; `[skip ci]` kullanılmaz.

## 8. DECISIONS kaydı (C dilimiyle birlikte)

`SALE-003 — Late delivery and delivery attempts for an approved sale`:

- SALE-002 §6 “at most one delivery per sale” ve Q4’ü yalnız bu konuda değiştirir: satış başına zincirli denemeler, aynı anda bir canlı deneme, en fazla bir tamamlanmış deneme.
- C-1…C-8’in kural metni ve dört kanıt sınıfı.
- Kanıt işaretinin tek yönlü olduğu, bir fiziksel teslim beyanı olduğu ve stok hareketi, stok düşme yetkisi veya muhasebe kaydı olmadığı.
- Bağsız eski teslimlerde boş işaretin “değerlendirilmedi” anlamı ve A diliminin yayın zamanı.
- `SALE_DELIVERY_CREATED` olayının `origin` alanı.
- MOD-001 ve Depo/Stok (#517) sınırı: stok, iade, kalan miktar, fiziksel stok mutabakatı ve finans yazımı yok. Rota, filo ve sevkiyat ileride gerekirse ayrı bir lojistik sözleşmesinin konusudur.

A diliminin kanıt yazarları ve doğrulama işi, kendi PR’ında kısa bir DECISIONS notuyla (veya SALE-003 kaydının ilk bölümü olarak) belgelenir.

## 9. Test planı

Server testleri PostgreSQL 17 ve açık `TEST_DATABASE_URL` ile çalışır. Numaralar #582 §6’daki kabul örnekleridir.

| Dilim | Katman | Kapsam |
|---|---|---|
| A | Migration | Temiz kurulum; 077’den yükseltme; M1 CHECK’inin bütün `NULL` / yarım kayıt / yanlış kaynak eşleşmelerini reddetmesi; şema kontrolü ve `HEALTH_SCHEMA_VERSION` kataloğu. |
| A | Doğrulama işi | Her dal: kalem, `new_value`, `old_value`, gönderim, durum; kanıtsız `INVALIDATED`; tutarsız geçmiş; çoklu bağlı kartta açık hata; ikinci çalıştırmada değişiklik olmaması; `occurred_at`’in bilinmeyen kaynakta boş kalması. |
| A | Kanıt yazarları | Kalem ekleme/güncelleme ve gönderim işareti yazar. İptal, revizyon, geri çekme, geçersiz kılma ve kalem silme yazmaz. İkinci yazım değişiklik yapmaz. İşaret yalnız tek depo fonksiyonundan yazılır (örnek 18). |
| A | Restore | Sentetik yedek/geri yükleme: işaretli kart sayısı, kaynak dağılımı ve zincir bağları korunur. |
| A | Geri alım boşluğu | İşaret yazılmadan teslim zamanı girilip kalemi silinen deneme: doğrulama işi ve komutun geçmiş okuması onu sınıf 3 yapar. |
| B | Okuma | Örnekler 10, 12, 16–17: `linkedDelivery` seçimi; gizleme; eski `sale-details` biçimi; okuma ucunun yetkisi ve sürümleri; tutarlı görünüm; mutabakatın durum üretmemesi; teknik zincir sınırının sınıf 4 olmaması; raporların katlanmaması. |
| B | Web | Sıkı ayrıştırıcı testleri (eski `sale-details` yanıtı + yeni uç); okuma hatasında yazma işlemlerinin kapalı kalması. |
| C | Saf politika | §3 sınıf tablosu; satış sınıfı; zincir geçerliliği; `availableAction` / `blockedReason` eşlemesi. |
| C | Komut | Örnekler 1–11 ve 14–15. Ayrıca rolü düşürülmüş kullanıcının eski anahtarla tekrarının makbuz ve kimlik alamaması; kilit kümesi değişiminde 409; satış sürümünün artması; nihai `deliveryVersion`; kısıt adına göre `23505` eşlemesi; `deliveryPurpose` ve `pastStartAcknowledgement`. |
| C | Eşzamanlılık | İki istek; onay + geç teslim; komut + `addDeliveryItem`; komut + iptal. Deadlock ve tek kazanan PostgreSQL üzerinde doğrulanır. |
| C | Modüller | Örnek 13: takvim ve mesajlaşma kapalıyken çekirdek akış; stok/finans yazımı yok; bayrak kapalıyken komutun reddi. |
| C | Web | Form doğrulaması, teyit kutusu, makbuz ve çakışma, Playwright görsel kanıtı (§6). |
| C | Regresyon | SALE-002 onaydaki teslim, tekli/çiftli onay ve geri alma; JOB-010 teklif; SCH-001 doluluk. |

## 10. Kararlar (3 Aralık 2026, ürün sahibi kabulü)

Aşağıdaki altı öneri ürün sahibi tarafından kabul edildi. Kabul uygulama yetkisi değildir; PR merge’ü belge kabul kaydıdır.

| # | Konu | Karar |
|---|---|---|
| 1 | Alan ve uç adları (`delivery_predecessor_id`, `delivery_evidence*`, `delivery-attempts`, `delivery-continuity`) | Kabul. |
| 2 | Bağsız teslimlerde kanıt işareti | Evet, A diliminden sonra yazılır. Bağsız eski kayıtlarda boş işaret “değerlendirilmedi” anlamındadır; ileride Depo/Stok bunları otomatik kanıtsız sayamaz. |
| 3 | Özellik bayrağı | Zorunlu: `SALE_DELIVERY_ATTEMPTS_ENABLED`, varsayılanı `false`. Yönetici yetkisi tek başına yayın kapısı değildir. Açılması §7’deki önkoşullara ve ayrı onaya bağlıdır. |
| 4 | Sınıf 2 teyit metni | Kabul: “Önceki denemede müşteriye hiçbir ürün teslim edilmediğini teyit ediyorum.” |
| 5 | Deneme üst sınırı | Ürün kuralı yok. Yalnız teknik okuma sınırı vardır; aşılması mutabakat veya sınıf 4 sayılmaz (§3). |
| 6 | Kanıtsız geçersiz kılınmış deneme | İptal edilmiş deneme gibi değerlendirilir: sınıf 1/2 kuralları uygulanır. Geçersiz kılma tek başına fiziksel teslim sonucu üretmez. |

## 11. Dış inceleme izlenebilirliği (Revizyon 1)

| Bulgu | Doğrulama | İşlendiği yer |
|---|---|---|
| P2-01 Geri alımda işaret güvenilirliği | Geçerli. Eski kod işareti yazmaz; ancak ekleme/güncelleme kayıtlarını teslim zamanıyla yazmaya devam eder. | §0, §2.3, §3 komut geçmiş okuması, §7 aktivasyon kapısı |
| P2-02 CHECK ve `NULL` | Geçerli. İlk taslakta `NULL IN (...)` alt ifadesi `UNKNOWN` üretiyordu ve yarım kayıt geçiyordu. | §2.1 |
| P2-03 Eski kayıt sınıflandırması | Geçerli. Güncelleme kaydı `old_value.deliveredAt` taşır (K4); geçersiz kılma her durumda yapılabilir (K8). | §2.1 iki zaman, §2.3, §3 |
| P2-04 Tekrar ve yetki | Geçerli. Altyapı tamamlanmış makbuzda işlemi çalıştırmaz (K9). | §4.2 adım 1–2, §4.3 |
| P2-05 Kilit ve sürüm | Geçerli. Satış kilidi deneme kümesini dondurur; küme yeniden doğrulanır; satış sürümü artar; nihai sürüm döner; `23505` kısıt adına göre eşlenir. | §4.2 adım 3, 8, 10; §4.3 |
| P2-06 Okuma ucu sürümü | Geçerli. | §5.2, §6 |
| P3-01 Deneme sınırı | Kabul. | §3, §10-5 |
| P3-02 Eksik alanlar | Geçerli (K6). | §4.1, §6 |
| P3-03 Görsel kabul | Kabul. | §6 |
| §5 Depo/Stok ve lojistik sınırı | Kabul; #517 açık araştırma PR’ı olarak sahipliğini korur. | §3, §8 |
| §6 Üç dilim | Kabul. | §0, §7, §9 |

**Durum:** Revize uygulama mimarisi ve §10’daki altı karar 3 Aralık’ta kabul edildi. Uygulama A dilimiyle başlar; her dilimin kodlaması ayrı onayla açılır. SALE-003.1A/B/C kodlaması, migration, bayrak aktivasyonu ve production **HOLD**.
