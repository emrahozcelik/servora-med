# SALE-003.1 · Teslim denemeleri uygulama mimarisi

2 Aralık 2026 · Tasarım tabanı main `d6824d7` (#582 sonrası). Bu belge, [FLOW-C / SALE-003 kararlarının](FLOW-C-SALE-003-arastirma.md) (C-1…C-8) uygulanabilir mimarisini önerir. **Tasarım incelemesi içindir. Kodlama, migration, genel aktivasyon veya production yetkisi vermez.** Kabul edilen kurallar, kod ve testlerle aynı PR’da `DECISIONS.md` SALE-003 kaydıyla gelir (§8).

Bağlantılar `d6824d7` sabit ağacına işaret eder.

## 0. Özet

| Alan | Seçim |
|---|---|
| Veri | `job_cards` üzerinde iki ek: önceki deneme bağı ve geri alınamaz teslim kanıtı işareti. Yeni tablo yok. 071 dokunulmaz. |
| Okuma | `linkedDelivery` biçimi aynı kalır, seçimi zincir sırasına bağlanır. Deneme geçmişi ve sunucunun izin verdiği sonraki işlem **yeni bir okuma ucundan** verilir. |
| Yazma | Adlandırılmış tek komut: `POST /api/job-cards/:id/delivery-attempts`. Mevcut `processed_actions` idempotency yolu ve onaydaki teslim oluşturma parçaları yeniden kullanılır. |
| Yayın | Dört adım: genişlet → kanıt yazarları → okuyucular → yazar. Her adım ayrı geri alınabilir; çoklu deneme yazıldıktan sonra geri alma yalnız okuyucusu uyumlu sürüme yapılır. |

## 1. Tasarımı belirleyen kod bulguları

| # | Bulgu | Tasarıma etkisi | Kaynak |
|---|---|---|---|
| K1 | Satış detayı web ayrıştırıcısı bilinmeyen alanı reddeder (`exact`). | `sale-details` yanıtına yeni alan eklenemez; açık sekmedeki eski istemci satış ekranında hata verir. Deneme geçmişi ayrı uçtan okunur. | [`exact`](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/web/src/jobs/sale-api.ts#L27-L31) · [satış detayı](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/web/src/jobs/sale-api.ts#L55) |
| K2 | `linkedDelivery` web’de `{id, status}` olarak sıkı ayrıştırılır. | Biçim değişmez; yalnız hangi denemenin döndüğü değişir. | [`parseLinkedDelivery`](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/web/src/jobs/jobs-api.ts#L1747-L1751) |
| K3 | Web, bilinmeyen etkinlik olayını genel bir etiketle gösterir; teklif nedenini ayrıştırmaz. | Yeni olay veya teklif nedeni eski istemciyi bozmaz. Yine de mevcut `SALE_DELIVERY_CREATED` yeniden kullanılır (§4.4). | [Olay etiketi](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/web/src/jobs/job-labels.ts#L314-L322) |
| K4 | Etkinlik kaydı yalnız uygulama kuralıyla değişmezdir; veritabanında tetikleyici yoktur ve depoda hiç tetikleyici kullanılmaz. Kalem satırı `DELETE` ile silinir; silme kaydı teslim zamanını taşımaz. | Kanıt, her seferinde JSON geçmişinden yorumlanmaz; tek yönlü bir işaret olarak aynı işlemde yazılır. Tetikleyici yerine depo yazım sorgusu ve CHECK kullanılır. | [Kalem silme](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/server/src/modules/job-cards/service.ts#L4813-L4832) |
| K5 | Kritik işlemler `processed_actions` (kullanıcı + `clientActionId` + `operation_key` + istek özeti) ile tekrar güvenlidir. 049 yaşam döngüsü niyetleri yalnız sekiz komutu kabul eder. | Yeni komut 049’u genişletmez; `executeCriticalAction` ile kendi işlem anahtarını kullanır. | [`executeCriticalAction`](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/server/src/modules/job-cards/repository.ts#L5736) · [049 komutları](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/server/src/db/migrations/049_job_card_lifecycle_intents.sql#L13-L17) |
| K6 | Onaydaki teslim oluşturma, atanan kişi, müşteri, takvim, ürün uygunluğu, kalem ve JOB-010 teklifini tek yolda yapar; satış satırı kilitliyken çalışır. | Yeni komut bu yolu ortak bir iç fonksiyona çıkararak kullanır; ikinci bir kopya yazılmaz. | [Onay teslimi](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/server/src/modules/job-cards/service.ts#L2907) · [Kilit hazırlığı](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/server/src/modules/job-cards/service.ts#L2876) |
| K7 | Satış okuyucusu bağlı teslimi tek satır varsayar; `hasDeliveryForSale` durum ayırmaz. | Okuyucu ve önkoşul kontrolü yazardan önce değişir (§5). | [Okuyucu](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/server/src/modules/job-cards/repository.ts#L326-L357) · [`hasDeliveryForSale`](https://github.com/emrahozcelik/servora-med/blob/d6824d756c5b37be503af7634473ec42870800f5/server/src/modules/job-cards/repository.ts#L3506-L3515) |

## 2. Veri modeli

Migration numaraları uygulama anında main’den ileri alınır (bugün son: 077). Aşağıda **M1** ve **M2** olarak geçer. 071 ve önceki migration’lar değiştirilmez.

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
  ADD COLUMN delivery_evidence_at TIMESTAMPTZ,
  ADD COLUMN delivery_evidence_source VARCHAR(30),
  ADD CONSTRAINT job_cards_delivery_evidence_shape_check CHECK (
    (delivery_evidence IS NULL
      AND delivery_evidence_at IS NULL AND delivery_evidence_source IS NULL)
    OR (type = 'PRODUCT_DELIVERY'
      AND delivery_evidence IN ('DECLARED', 'UNVERIFIABLE')
      AND delivery_evidence_at IS NOT NULL
      AND delivery_evidence_source IN
        ('ITEM_DELIVERED', 'SUBMITTED', 'LEGACY_DERIVED', 'LEGACY_UNVERIFIABLE')));

-- Çatal yok: bir deneme en fazla bir kez önceki deneme olur.
CREATE UNIQUE INDEX job_cards_one_successor_per_delivery_idx
  ON job_cards (organization_id, delivery_predecessor_id)
  WHERE delivery_predecessor_id IS NOT NULL;

-- Tek kök: satış başına önceki bağı boş en fazla bir deneme.
CREATE UNIQUE INDEX job_cards_one_root_delivery_per_sale_idx
  ON job_cards (organization_id, delivery_source_sale_id)
  WHERE delivery_source_sale_id IS NOT NULL AND delivery_predecessor_id IS NULL;
```

- **Alan adları öneridir;** uygulamada kesinleşir.
- **Önceki deneme FK’sı** aynı kurumu kanıtlar. Önceki denemenin aynı satışa bağlı ve terminal olduğunu satır arası kural olarak servis, satış kilidi altında doğrular. 071’deki gibi bu sınır kodda yorumla belgelenir.
- **Kanıt işareti.** `delivery_evidence` yalnız iki değer alır; “kanıt yok” ve “işe başlanmış” saklanmaz, okumada hesaplanır (§3). İşaret boştan doluya bir kez geçer: depo yazımı `WHERE delivery_evidence IS NULL` koşuluyla yapılır ve hiçbir yol işareti boşaltmaz veya değiştirmez. Depoda tetikleyici kullanılmadığından bu kural tetikleyiciyle değil, tek yazım fonksiyonu ve onun testiyle korunur.
- **Sözlük genişletme.** Teklif nedeni CHECK’ine `SALE_DELIVERY_ATTEMPT` eklenir (073’teki tam liste + yeni değer). Etkinlik olayı sözlüğü genişletilmez (§4.4).
- **Doldurma (aynı migration, yalnız bağlı teslimler).** Satışa bağlı her `PRODUCT_DELIVERY` için bir kez:
  - **DECLARED / LEGACY_DERIVED:** Şunlardan biri varsa: teslim zamanı dolu kalem; `new_value->>'deliveredAt'` dolu bir `DELIVERY_ITEM_ADDED` veya `DELIVERY_ITEM_UPDATED` kaydı; `JOB_SUBMITTED_FOR_APPROVAL` kaydı; `staff_completed_at`; ya da durum `WAITING_APPROVAL`, `REVISION_REQUESTED`, `COMPLETED` veya `INVALIDATED`.
  - **UNVERIFIABLE / LEGACY_UNVERIFIABLE:** Kanıt yok ama geçmiş tutarsız: eklenme kaydı olmayan kalem satırı; eklenme kaydı olmayan bir kalem için silme kaydı; teslim zamanı anahtarını hiç taşımayan kalem kaydı.
  - Diğerleri boş kalır.
  - Bağsız eski teslimler doldurulmaz. Bu teslimler SALE-003 kararlarına girmez.
  - `delivery_evidence_at`, kaynak olayın zamanıdır; bulunamazsa migration zamanı kullanılır ve kaynak `LEGACY_*` olarak işaretlenir.
- **Ön doğrulama.** Migration önce satış başına birden fazla bağlı kart olmadığını doğrular; varsa açık bir hata verir ve hiçbir şey yazmaz.

### 2.2 M2 · Yazar açılırken (071 indeksinin yerine)

```sql
DROP INDEX job_cards_one_delivery_per_sale_idx;
CREATE UNIQUE INDEX job_cards_one_open_or_completed_delivery_per_sale_idx
  ON job_cards (organization_id, delivery_source_sale_id)
  WHERE delivery_source_sale_id IS NOT NULL
    AND status NOT IN ('CANCELLED', 'INVALIDATED');
```

Tek kısmi indeks aynı anda iki kuralı korur: satışın en fazla bir canlı denemesi olur, tamamlanmış teslim varsa yeni deneme açılamaz. M2 ayrı tutulur, çünkü 071 indeksi yerindeyken M1 ve okuyucular tek başına geri alınabilir. Geri alma sınırı §5’tedir. `DROP` ve `CREATE` aynı migration işlemindedir. `CONCURRENTLY` kullanılmaz; bağlı teslim satırı az ve migration bakım penceresindedir. Bu varsayım uygulama anında satır sayısıyla doğrulanır.

## 3. Kanıt sınıfının hesaplanması

Sınıf, satışın **bütün** denemeleri için aynı işlemde, kilitli satış ve deneme satırları altında hesaplanır. Okuma ucu da aynı saf fonksiyonu kullanır; kurallar iki yerde yazılmaz.

| Sıra | Koşul (deneme başına) | Sınıf |
|---|---|---|
| 1 | `delivery_evidence = 'UNVERIFIABLE'` | 4 · Geçmiş doğrulanamıyor |
| 2 | `delivery_evidence = 'DECLARED'` | 3 · Fiziksel teslimat beyanı |
| 3 | İşaret boş ama durum `WAITING_APPROVAL`, `REVISION_REQUESTED`, `COMPLETED` veya `INVALIDATED` (beklenmeyen çelişki) | 4 |
| 4 | İşaret boş ve teslim zamanı dolu kalem var (beklenmeyen çelişki) | 4 |
| 5 | `started_at` dolu | 2 · İşe başlanmış |
| 6 | Hiçbiri | 1 · Teslimat kanıtı yok |

Satışın sınıfı, denemelerinin en yüksek sınıfıdır. 3. ve 4. satırlar savunma amaçlıdır. Yazarlar doğru çalışıyorsa bu durumlar oluşmaz; oluşursa izin değil, engel üretir.

**İşaretin yazıldığı yerler** (hepsi mevcut işlemin içinde, bağlı veya bağsız tüm `PRODUCT_DELIVERY` kartlarında):

- `addDeliveryItem` ve `patchDeliveryItem`: yazılan teslim zamanı doluysa `ITEM_DELIVERED`.
- `SUBMIT_FOR_APPROVAL` teslim kartında başarılı olduğunda: `SUBMITTED`.
- Diğer hiçbir komut (iptal, geri çekme, revizyon, geçersiz kılma, kalem silme) işarete dokunmaz.

Bağsız teslimlerde de yazılması, ileride depo ve muhasebe sözleşmelerinin aynı kanıta dayanmasını sağlar. Okuma ve raporlar bu işareti SALE-003 dışında kullanmaz.

## 4. Komut: yeni teslim denemesi

### 4.1 Uç ve girdi

`POST /api/job-cards/:id/delivery-attempts` (`:id` satış). `routes.ts` → `handlers.ts` → yeni `SaleDeliveryAttemptService` metodu (`sale-service.ts` içinde veya yanında). Bilinmeyen anahtar reddedilir.

| Alan | Kural |
|---|---|
| `clientActionId` | Zorunlu. İşlem anahtarı `SALE_DELIVERY_ATTEMPT:<saleId>`. |
| `expectedVersion` | Satışın sürümü. |
| `previousDeliveryId`, `expectedPreviousVersion` | Satışta deneme varsa ikisi de zorunlu ve zincirin son halkasını göstermeli; deneme yoksa ikisi de yasak. |
| `reason` | Önceki deneme varsa zorunlu, boşluk dışı, mevcut not sınırı. İlk sonradan teslimde isteğe bağlı not. |
| `notDeliveredConfirmed` | Yalnız sınıf 2’de `true` zorunlu; diğer sınıflarda gönderilirse reddedilir (sınıf 3/4’ü aşma girişimi açık hata verir). |
| `assignedTo`, `scheduledAt`, `scheduledEndsAt`, `items`, `note` | Onaydaki teslim bölümüyle aynı doğrulama (SALE-002 §5): tam sayı miktar, aktif ürün, BUSINESS uygunluğu, SCH-001 doluluğu. |

İstek özeti, sunucunun çözdüğü değerleri değil istemcinin gönderdiği normalleştirilmiş alanları kapsar; mevcut `critical-action-request-hash` kuralı izlenir.

### 4.2 İşlem adımları

1. `executeCriticalAction`: aynı anahtar + aynı özet → özgün makbuz (o anda satış veya deneme değişmiş olsa bile, yetki yeniden okunur). Aynı anahtar + farklı özet → ret.
2. Kilit sırası SALE-002 ile aynı: atanan kullanıcı → müşteri → ürünler (sıralı) → satış ve satışın bütün denemeleri (kimliğe göre sıralı). Onay yolu da satışı kilitlediği için geç teslim ile onay sıraya girer.
3. Yetki: yalnız MANAGER/ADMIN (C-6). STAFF’a 403 değil, mevcut desene uygun “bulunamadı/yetkisiz” kodu.
4. Satış: `type = 'SALE'`, `COMPLETED`, BUSINESS, sürüm eşit. `INVALIDATED` satışa ret.
5. Denemeler: canlı veya tamamlanmış deneme varsa ret. Zincir geçerli değilse (birden fazla kök, kopuk halka) ret ve sınıf 4 gibi davranılır.
6. Sınıf (§3): 3/4 → `SALE_DELIVERY_RECONCILIATION_REQUIRED` (409, sabit kod). 2 → teyit yoksa `SALE_DELIVERY_CONFIRMATION_REQUIRED`. 1 → devam.
7. Ortak iç fonksiyonla teslim oluştur: `delivery_source_sale_id = sale.id`, `delivery_predecessor_id = previousDeliveryId ?? NULL`, durum `NEW`, kalemler planlı, JOB-010 teklifi `opened_reason = 'SALE_DELIVERY_ATTEMPT'`, takvim hatırlatıcısı mevcut kurala göre.
8. Etkinlik: yeni kartta `JOB_CREATED`; satışta `SALE_DELIVERY_CREATED` (§4.4).
9. Kayıttan sonra gerçek zamanlı yayın; içerikte kimlik, iletişim veya gerekçe metni yoktur.
10. Bütünlük hatası (`23505`) yarış kaybıdır; türlü 409’a çevrilir, ikinci kart oluşmaz.

### 4.3 Yanıt

`{ saleId, saleVersion, deliveryId, deliveryVersion, attemptNumber }`. Kimlik yalnız komutu çalıştırabilen yönetim rolüne döner. Belirsiz yazma (ağ hatası) otomatik tekrarlanmaz; istemci aynı anahtarla bilinçli tekrar yapabilir.

### 4.4 Etkinlik ve sözlük

- Satıştaki olgu mevcut `SALE_DELIVERY_CREATED` olayıyla yazılır. Mevcut “Satıştan teslim işi açıldı” etiketi üç durumda da doğrudur. Yeni değer alanları: `origin` (`APPROVAL` | `LATE` | `REPLACEMENT`), `predecessorId`, `reason`, `evidenceClass`, `notDeliveredConfirmed`. Onay yolu `origin: 'APPROVAL'` yazmaya başlar; eski kayıtlarda alan yoktur ve okuma `APPROVAL` varsayar.
- Teyit, aktör ve zamanla bu kayıtta durur. Ayrı denetim tablosu açılmaz.

## 5. Okuma

### 5.1 Değişmeyen sözleşmeler

- `GET /:id/sale-details` ve iş detayı aynı anahtarları döndürür (K1, K2).
- `linkedDelivery` = güncel deneme. Seçim: canlı deneme; yoksa tamamlanmış deneme; yoksa zincirin son halkası. Sorgu `rows[0]`’a bırakılmaz; zincir sırası kökten önceki bağlar izlenerek, sınırlı derinlikle (satış başına deneme sayısı küçük) belirlenir. STAFF kimlik gizlemesi aynen sürer.
- Teslim kartındaki `deliverySourceSaleId` değişmez.

### 5.2 Yeni okuma ucu

`GET /api/job-cards/:id/delivery-continuity` (`:id` satış). Yanıt:

```json
{
  "saleId": "…", "saleVersion": 7,
  "current": { "attemptNumber": 3, "id": "…|null", "status": "COMPLETED", "scheduledAt": "…" },
  "previous": [
    { "attemptNumber": 2, "id": "…|null", "status": "CANCELLED", "scheduledAt": "…", "reason": "…" }
  ],
  "evidenceClass": "NONE | STARTED | DECLARED | UNVERIFIABLE",
  "reconciliationRequired": false,
  "availableAction": "OPEN_FIRST | OPEN_REPLACEMENT | NONE",
  "blockedReason": "LIVE_ATTEMPT | COMPLETED | RECONCILIATION | SALE_NOT_ELIGIBLE | null",
  "confirmationRequired": false
}
```

- Satışı okuyabilen herkes çağırabilir. Kimlikler mevcut kurala göre gizlenir; gerekçe metni yalnız satışı ve ilgili denemeyi okuyabilen rollere döner.
- `availableAction` yalnız yönetim rolü için `NONE` dışında olabilir. İstemci kuralı kendisi hesaplamaz.
- `reconciliationRequired` saklanmaz; her okumada §3’ten hesaplanır.
- Sayfalama gerekmez (satış başına deneme sayısı küçük). Uygulamada üst sınır konur ve aşılırsa sınıf 4 gibi davranılır.

### 5.3 Raporlar

Değişiklik yok. Teslim raporları yalnız `COMPLETED` kartların kalemlerini sayar (#582 B6). M2’den sonra bir satışın en fazla bir tamamlanmış denemesi olabildiği için satış ve teslim sayıları katlanmaz. Bunu kanıtlayan bir rapor testi yazılır.

## 6. UI

- **Satış detayı** (`JobDetail.tsx` içindeki `LinkedDeliveryPanel`, `SaleDeliveryLinks.tsx`, yerine “Teslimat” bölümü): yeni uçtan beslenir. Güncel deneme önde, “Önceki denemeler” katlanmış, mutabakat ayrı uyarı satırı. Uç başarısız olursa bölüm mevcut `linkedDelivery` bilgisiyle tek satır gösterir ve yeniden deneme düğmesi sunar; satış ekranının geri kalanı etkilenmez.
- **Form:** `ResponsiveFormDrawer`. Alanlar `SaleApprovalDeliverySection` ile aynı bileşenler (`sale-approval-delivery.ts` doğrulaması). Sınıf 2’de bilgi metni, teyit kutusu ve zorunlu gerekçe. Gönder düğmesi tek; teyit işaretlenmeden pasif.
- **Engel durumları:** Düğme görünür ama pasif; neden ve sonraki adım yazılır. Bağsız teslim önerilmez.
- **Makbuz:** Mevcut sayfa makbuzu deseni. Sürüm çakışmasında girdi korunur, güncel durum yeniden okunur; otomatik tekrar yok.
- **Kabul:** UI-001, UI-003 (gerçek bileşenlerle Playwright), UI-007, Connected Workflows UI kapısı; 320/390/768/1440 genişlik, %200 metin, %400 reflow, klavye ve odak dönüşü.

## 7. Yayın sırası ve geri alma

| Adım | İçerik | Davranış etkisi | Geri alma |
|---|---|---|---|
| R1 | M1 + kanıt işareti yazarları (§3) | Kullanıcıya görünür değişiklik yok. | Kod geri alınabilir; işaret kolonları zararsız kalır. |
| R2 | Okuyucular: `linkedDelivery` seçimi, `delivery-continuity` ucu, satış ekranı bölümü (yazma düğmesi gizli) | Tek denemeli satışlarda bugünkü görünüm. | Kod geri alınabilir; veride çoklu deneme yok. |
| R3 | M2 + komut + form (özellik bayrağı veya yetki ile kapalı başlatılabilir) | Geç teslim ve yeniden deneme açılır. | Komut kapatılabilir. Çoklu deneme yazıldıysa R2 öncesine dönülemez ve M2 geri alınamaz (071 indeksi ikinci kartla çakışır). |
| R4 | Production aktivasyonu | Ayrı kapı | — |

R1–R3 ayrı PR’lar olabilir veya tek PR’da ayrı commit’ler; her biri normal CI ile ve exact-SHA yeşil sonuçla ilerler. Bu bir docs-only karar değildir; kod PR’larında `[skip ci]` kullanılmaz.

## 8. DECISIONS kaydı (kodla birlikte)

`SALE-003 — Late delivery and delivery attempts for an approved sale`:

- SALE-002 §6 “at most one delivery per sale” ve Q4’ü yalnız bu konuda değiştirir: satış başına zincirli denemeler, aynı anda bir canlı deneme, en fazla bir tamamlanmış deneme.
- C-1…C-8’in kural metni ve dört kanıt sınıfı.
- Kanıt işaretinin tek yönlü olduğu ve SALE-003 dışında rapor veya stok anlamı taşımadığı.
- `SALE_DELIVERY_CREATED` olayının `origin` alanı.
- MOD-001 sınırı: stok, iade, kalan miktar ve finans yazımı yok.

## 9. Test planı

Server testleri PostgreSQL 17 ve açık `TEST_DATABASE_URL` ile; numaralar #582 §6’daki kabul örnekleridir.

| Katman | Kapsam |
|---|---|
| Migration | Temiz kurulum; 077’den yükseltme; çoklu bağlı kartla M1’in açık hatası; doldurma örnekleri (her `LEGACY_*` dalı); M2 sonrası mevcut satırlar; şema kontrolü ve `HEALTH_SCHEMA_VERSION` kataloğu. |
| Saf politika | §3 sınıf tablosu, satış sınıfı, zincir geçerliliği, `availableAction` / `blockedReason` eşlemesi. |
| Kanıt yazarları | Kalem ekleme/güncelleme, gönderim; iptal, revizyon, geri çekme ve kalem silmenin işareti değiştirmemesi; işaretin ikinci yazımda değişmemesi (örnek 18). |
| Komut | Örnekler 1–11, 14–15: geç teslim, yarışlar (iki istek, onay + geç teslim), replay ve farklı özet, sınıf 1/2/3/4, tamamlanmış ve geçersiz kılınmış deneme, geçersiz satış, STAFF reddi, çatal ve ikinci kök, başka satışın denemesi, kendine bağ, kilit sırası. |
| Okuma | Örnekler 10, 12, 16–17: `linkedDelivery` seçimi, gizleme, eski biçimin korunması, `delivery-continuity` yetkisi, mutabakatın durum üretmemesi, raporların katlanmaması. |
| Modüller | Örnek 13: takvim ve mesajlaşma kapalıyken çekirdek akış; stok/finans yazımı yok. |
| Web | Sıkı ayrıştırıcı testleri (eski `sale-details` yanıtı + yeni uç), form doğrulaması, teyit kutusu, makbuz ve çakışma, Playwright görsel kanıtı. |
| Regresyon | SALE-002 onaydaki teslim, tekli/çiftli onay ve geri alma; JOB-010 teklif; SCH-001 doluluk. |

## 10. İncelemeye açık noktalar

1. **Alan adları ve uç adları** (`delivery_predecessor_id`, `delivery_evidence*`, `delivery-attempts`, `delivery-continuity`).
2. **Bağsız teslimlerde kanıt işareti** yazılsın mı? Öneri: evet, ileride depo ve muhasebe için; SALE-003 dışında okunmaz.
3. **R3’ün özellik bayrağı** ile mi yoksa doğrudan mı açılacağı. Öneri: mevcut modül/kurulum bayrağı deseni varsa onunla, yoksa yalnız yetkiyle doğrudan.
4. **Sınıf 2 teyit metni** UI’da birebir: “Önceki denemede müşteriye hiçbir ürün teslim edilmediğini teyit ediyorum.”
5. **Deneme üst sınırı** (öneri: 10). Bu sınırın aşılması mutabakat gerektirir.

**Durum:** Uygulama mimarisi incelemeye sunuluyor. SALE-003 kodlaması, migration, genel aktivasyon ve production **HOLD**.
