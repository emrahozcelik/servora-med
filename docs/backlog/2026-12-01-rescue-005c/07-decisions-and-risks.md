# RESCUE-005/C — 07 Kararlar ve riskler (C2 taslağı)

**Durum:** Ürün sahibi 2026-12-01'de kabul etti: C2-D01/D02 **seçenek B**; ardından
C2-D09 zincir, C3-S1, C3-S2, C2-PRE, §5 sözleşme maddesi ve C3 sıralama/sayaç
önerileri. C2-D03…D08 ayrıntıları bu kararların uygulamasıdır. Uygulama,
migration, merge ve production **HOLD**.
Kanıt: [01-c2-evidence-matrix.md](01-c2-evidence-matrix.md). Bağımsız eleştiri
(Hydrogen, `20261201-150934-hydrogen-a9d1`) bu sürüme işlendi.

## C2-D01 / D02 — Mevcut kanıt yeterli mi, hangi model?

Takibe aday her müdahale bugün en fazla **yapısal** kanıt bırakıyor; geçmiş
başlangıçlı işin ileri zamana taşınması hiç kanıt bırakmıyor. Açık kanıt yalnız
JOB-012'de var ve o takibe girmiyor. **Cevap: mevcut kanıt yeterli değil.**

Aynı işte en fazla **bir** açık talep (migration 064) ve en fazla bir OPEN teklif
(migration 065) olabilir. Bir karar en çok bir öncül teklif, bir talep ve bir
past-start durumuyla ilgilidir; ilişki tablosu gerekmez.

| Seçenek | Ne yapar | Artı | Eksi |
| --- | --- | --- | --- |
| A. Yapısal kanıtı kabul et | Yazma yolu değişmez; C3 her okumada sıralama ve transaction zamanından çıkarım yapar. | Kod ve migration yok. | Talep bağı ortak kimliğe dayanmaz. R1/R2 araya teklif sokup öncülü değiştirebilir. Past-start → ileri zaman vakası hiç görünmez. **Önerilmez.** |
| **B. İleriye dönük açık kanıt, migration yok** (önerilen) | Doğrudan yönetici üreticileri (REASSIGN, RESCHEDULE, REOFFER) mevcut `JOB_ASSIGNMENT_OFFER_OPENED` metadata'sına sunucunun hesapladığı bir `recovery` nesnesi ekler. | Sonuçla aynı transaction'da sunucu yazar; JOB-012 ile aynı açıklık. Tablo, sütun, migration yok. Presenter, realtime, request hash, test, demo ve yedekleme yüzeyleri yeni anahtardan etkilenmiyor (eleştirmen kontrol etti). | Eski açık teklifler UNKNOWN kalır; geçiş, yayın öncesi açılmış teklifler kapanınca biter. JSONB'de DB kısıtı yok. |
| C. Teklif satırına tipli sütunlar | `recovery_*` sütunları + FK/CHECK. | En güçlü bütünlük ve indeks. | Migration; §5 ve IC-14 değişikliği. C3 için ağır. |
| D. Ayrı ilişki tablosu | — | — | Bu sınırlarda gereksiz. Önerilmez. |

**Karar: B (kabul, 2026-12-01).** RESCUE-006 indeksli sorgu isterse B → C yükseltmesi ayrı karardır. Ayrıntılı kural: [02](02-c2-storage-architecture.md), işlem sözleşmesi: [03](03-c2-transaction-contract.md).

### B'nin kesin yazma kuralı

1. **Değişiklikten önce anlık görüntü.** PATCH talebi çözmeden ve OPEN teklifi
   WITHDRAWN yapmadan; REOFFER gecikmiş teklifi EXPIRED yapmadan **önce**,
   iş kilidi altında şunlar okunur: kanonik son teklif, açık talep, işin
   past-start durumu (mevcut SQL yüklemleriyle, `requestTime` anında).
   `openAssignmentOffer` bu olguları parametre olarak alır; kendi okuması
   değişiklik sonrası olduğundan kullanılamaz.
2. **Ne zaman yazılır:** karar anında iş aktif kuyruktaysa (öncül teklif aktif
   kaynak, açık talep veya UNACCEPTED_PAST_START) ve karar yeni bir teklif açtıysa.
   O andaki **bütün** aktif kaynaklar yazılır; açık kalan talep `resolution: null`
   ile yazılır (sonradan kapanınca iş bu kanıtla takibe girer). Kesin hesap:
   [03 §3](03-c2-transaction-contract.md).
3. **Ne yazılır:** `recovery = { v: 1, sources: [...] }`; alanlar
   [02 §2](02-c2-storage-architecture.md). Serbest metin, not, isim ve
   `clientActionId` yazılmaz.
4. **Zincir (C2-D09):** Öncül, `recovery` taşıyan ve henüz yanıtlanmamış bir OPEN
   teklifse (takipteki teklif yeniden düzenlendi), yeni teklif
   `recovery = { v: 1, continuesOfferId: <öncül>, sources: <öncülünkiyle aynı> }`
   alır. Takip kesintisiz sürer; kaynak bilgisi korunur.
5. **Yazılmaz:** rutin ilk teklif, offboarding, JOB-012, iptal/yerine yeni iş,
   iş aktif kuyrukta değilken yapılan, zincir dışı rutin düzenleme.

## Diğer C2 kararları

| ID | Öneri |
| --- | --- |
| C2-D03 Çoklu kaynak | `sources` en çok üç girdi: karar anındaki aktif öncül teklif, açık talep (kapandıysa çözümüyle, açık kaldıysa `null`), past-start. |
| C2-D04 Teklif üretmeyen kararlar | Yeni kayıt yok. Reddet, "alındı", iptal ve geçersiz kılma zaten açık activity bırakıyor; C1 bunları gösteriyor. |
| C2-D05 UNACCEPTED_PAST_START | Past-start bir **karar anı olgusu** olarak `sources` içine yazılır. C1'e episode eklenmez, sahte teklif veya talep oluşmaz. Halef acil olursa iş zaten aktif kalır; ileri zamana taşınırsa takibe girer. |
| C2-D06 Doğrulama ve idempotency | Kaynaklar sunucuda, kilit altında, değişiklikten önce belirlenir; istemcinin gönderdiği talep kimliği yalnız doğrulanır. REOFFER tekrar oynatması saklı receipt'i döner. PATCH `expectedVersion` ile tek sefer yazar. |
| C2-D07 Eski kayıtlar | `recovery` yoksa UNKNOWN; takibe girmez, backfill yok. |
| C2-D08 Yaşam döngüsü | Activity log append-only; iş ile birlikte saklanır. Ayrı retention yok. |
| C2-D09 Zincir | **Kabul (2026-12-01).** Yukarıdaki kural 4. |

## Kapsam kararları

| ID | Soru | Öneri |
| --- | --- | --- |
| C3-S1 | Offboarding devri sonucu açılan teklif takibe girer mi? | **Kabul: Hayır.** Merkez kararı değil; açık kapsam kuralı. |
| C3-S2 | İptal + yerine yeni ziyaret (başka iş) takibe girer mi? | **Kabul: Hayır.** Yeni işin ilk teklifi rutin. |
| C2-PRE | R1 (JOB-012 eşit zaman) ve R2 (offboarding monotonluk) | **Kabul.** **C3'ten önce** iki küçük düzeltme: ikisi de `nextAssignmentOfferOpenedAt` kullanmalı; offboarding son teklifi kilit altında okumalı. 005/A'yı da korur. |
| §5 | Metadata'ya `recovery` eklemek "yeni correlation store" sayılır mı? | **Kabul: sayılmaz.** C2 uygulama PR'ı `intervention-center.md` §5'e ve IC-14'e bunu açıkça yazar. |
| C3-D02/D03 | Takip sırası ve sayaçlar | **Kabul.** En yakın kabul süresi önce; aktif, takip ve geçmiş sayaçları ayrı okumalar, toplanmaz ([04](04-c3-tracking-architecture.md) §4, §6). |

## Riskler

- `recovery` anahtarları zaman çizelgesinde gösterilmemeli; presenter testleri
  bunu sabitlemeli (bugün `JOB_ASSIGNMENT_OFFER_OPENED` için `NONE` döner).
- C3 okuması aday işleri önce `status = 'NEW'` + kanonik son teklif OPEN ile
  daraltır, sonra `activity_job_time_idx (job_card_id, created_at, id)` üzerinden
  OPENED activity'sine bağlanır. Yeni indeks yalnız `EXPLAIN (ANALYZE, BUFFERS)`
  ile gerekirse önerilir; bu bir migration ve ayrı karar olur.
- Geçiş döneminde takip listesi eksiktir. C4 bunu dürüstçe göstermeli veya C3,
  yayın öncesi açılmış teklifler kapandıktan sonra açılmalı.
