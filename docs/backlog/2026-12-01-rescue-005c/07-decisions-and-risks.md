# RESCUE-005/C — 07 Kararlar ve riskler (C2 taslağı)

**Durum:** Ürün sahibi kararları 2026-12-01'de verildi ve
[10](10-owner-decisions-2026-12-01.md) içinde K-01…K-08 olarak kayıtlı.
Depolama ölçümü [09](09-c2-storage-comparison.md) içindedir.
Uygulama, migration, merge ve production **HOLD**.
Kanıt: [01-c2-evidence-matrix.md](01-c2-evidence-matrix.md). Bağımsız eleştiri
(Hydrogen, `20261201-150934-hydrogen-a9d1`) bu sürüme işlendi.

## C2-D01 / D02 — Mevcut kanıt yeterli mi, hangi model?

Takibe aday her müdahale bugün en fazla **yapısal** kanıt bırakıyor; geçmiş
başlangıçlı işin ileri zamana taşınması hiç kanıt bırakmıyor. Açık kanıt yalnız
JOB-012'de var ve o takibe girmiyor. **Cevap: mevcut kanıt yeterli değil.**

Aynı işte en fazla **bir** açık talep (migration 064) ve en fazla bir OPEN teklif
(migration 065) olabilir. Teklif ve past-start kaynakları birbirini dışlar.
Bir karar en çok iki aktif kaynakla ilişkilidir.

| Seçenek | Ne yapar | Artı | Eksi |
| --- | --- | --- | --- |
| A. Yapısal kanıtı kabul et | Yazma yolu değişmez; C3 her okumada sıralama ve transaction zamanından çıkarım yapar. | Kod ve migration yok. | Talep bağı ortak kimliğe dayanmaz. R1/R2 araya teklif sokup öncülü değiştirebilir. Past-start → ileri zaman vakası hiç görünmez. **Önerilmez.** |
| **B. İleriye dönük açık kanıt, migration yok** (önerilen) | Doğrudan yönetici üreticileri (REASSIGN, RESCHEDULE, REOFFER) mevcut `JOB_ASSIGNMENT_OFFER_OPENED` metadata'sına sunucunun hesapladığı bir `recovery` nesnesi ekler. | Sonuçla aynı transaction'da sunucu yazar; JOB-012 ile aynı açıklık. Tablo, sütun, migration yok. Presenter, realtime, request hash, test, demo ve yedekleme yüzeyleri yeni anahtardan etkilenmiyor (eleştirmen kontrol etti). | Eski açık teklifler UNKNOWN kalır; geçiş, yayın öncesi açılmış teklifler kapanınca biter. JSONB'de DB kısıtı yok. |
| **B′. Teklif satırında nullable JSONB** | `job_card_assignment_offers.recovery_context`; eski kayıtlar NULL, backfill yok. | Teklif başına tek değer, activity join'i gerektirmez. | Ayrı sahip kararı, migration ve readiness güncellemesi gerekir. JSON referansları yine SQL'de doğrulanır. |
| C. Teklif satırına tipli sütunlar | `recovery_*` sütunları + FK/CHECK. | En güçlü bütünlük ve indeks. | Migration; §5 ve IC-14 değişikliği. C3 için ağır. |
| D. Ayrı ilişki tablosu | — | — | Bu sınırlarda gereksiz. Önerilmez. |

**Karar: V1 için B** ([10](10-owner-decisions-2026-12-01.md) K-01). B genel
amaçlı ilişki deposu değildir; daha geniş ilişki sorguları ayrı mimari karar
ister. Geçmişe dönük doldurma yoktur.
Ayrıntılar: [02](02-c2-storage-architecture.md), [03](03-c2-transaction-contract.md).

### B'nin yazma kuralı

1. **Değişiklikten önce anlık görüntü.** PATCH talebi çözmeden ve OPEN teklifi
   WITHDRAWN yapmadan; REOFFER gecikmiş teklifi EXPIRED yapmadan **önce**,
   iş kilidi altında şunlar okunur: kanonik son teklif, açık talep, işin
   past-start durumu (mevcut SQL yüklemleriyle, `requestTime` anında).
   `openAssignmentOffer` bu olguları parametre olarak alır; kendi okuması
   değişiklik sonrası olduğundan kullanılamaz.
2. **Ne zaman yazılır:** karar anında iş aktif kuyruktaysa (öncül teklif aktif
   kaynak, açık talep veya UNACCEPTED_PAST_START) ve karar yeni bir teklif açtıysa.
   O andaki aktif kaynaklar rolleriyle (`INTERVENED`/`RESOLVED`/`CONTEXT`,
   K-03) yazılır. REOFFER açık talebi `CONTEXT` kaydeder. Yalnız `CONTEXT`
   olacaksa kanıt yazılmaz. Talep sonradan kapansa da kanıt değişmez.
   Yalnız past-start kaynaklı müdahale kapsamdadır (K-02). Kesin hesap:
   [03 §3](03-c2-transaction-contract.md).
3. **Ne yazılır:** `recovery = { v: 1, sources: [...] }`; alanlar
   [02 §2](02-c2-storage-architecture.md). Serbest metin, not, isim ve
   `clientActionId` yazılmaz.
4. **Zincir (C2-D09):** Öncül, `recovery` taşıyan ve henüz yanıtlanmamış bir OPEN
   teklifse (takipteki teklif yeniden düzenlendi), yeni teklif
   `recovery = { v: 1, continuesOfferId: <öncül>, sources: <öncülünkiyle aynı> }`
   alır. Öncül kaydı yazma anında tam doğrulamadan geçmezse zincir kurulmaz;
   okuma yalnız tek adım denetler (K-04).
5. **Yazılmaz:** rutin ilk teklif, offboarding, JOB-012, iptal/yerine yeni iş,
   iş aktif kuyrukta değilken yapılan zincir dışı rutin düzenleme ve yalnız `CONTEXT` kaynaklı karar.

### Bağlam ve zincir (CTX)

Ortak sözleşme; sahibi [03 §3a](03-c2-transaction-contract.md#3a-bağlam-ve-zincir-sözleşmesi). Değişiklik yalnız orada yapılır ve bu kopyalar aynı PR'da eşitlenir.

| ID | Senaryo | Sonuç |
| --- | --- | --- |
| CTX-1 | Yalnız `CONTEXT` (açık talep, çözülmedi), geçerli önceki kanıt yok | `recovery` yazılmaz. Teklif, talep sonradan kapansa da Yanıt beklenenlere girmez. |
| CTX-2 | Yalnız `CONTEXT`, geçerli önceki zincir var | Zincir korunur: yeni teklif `continuesOfferId` ile öncülün `observedAt` ve `sources` değerini aynen taşır. Açık talep yeni kanıta eklenmez. |
| CTX-3 | Geçerli zincir var, açık talep devam ediyor | İş **Müdahale gerekenler**'de kalır (açık talep aktif üyeliktir); Yanıt beklenenlerde görünmez. |
| CTX-4 | Açık talep ayrı bir komutla kapanır (sonucu ne olursa olsun), iş terminal değil ve teklif hâlâ uygun | **Yanıt beklenenler**'e döner; kanıt değişmez. Talep iptal ile kapanıp iş iptal olursa uygun değildir. |
| CTX-5 | Yeni talep aynı işlemde (`RESCHEDULED`/`CORRECTED`) çözülür | Yeni nedensel kaynak oluşur: `role: RESOLVED`; zincir kurulmaz, yeni `observedAt` yazılır. |

## Diğer C2 kararları

| ID | Karar |
| --- | --- |
| C2-D03 Çoklu kaynak | `sources` en çok iki girdi: açık talep ve varsa aktif öncül teklif ya da past-start. |
| C2-D04 Teklif üretmeyen kararlar | Yeni kayıt yok. Reddet, "alındı", iptal ve geçersiz kılma zaten açık activity bırakıyor; C1 bunları gösteriyor. |
| C2-D05 UNACCEPTED_PAST_START | **Kabul (K-02).** Past-start, `recovery.observedAt`, `jobVersion`, `previousScheduledAt` ile kilitli **karar anı olgusu** olarak yazılır; tek kaynak olsa da takibe girer. C1'e episode eklenmez, sahte teklif veya talep oluşmaz. |
| C2-D06 Doğrulama ve idempotency | Kaynaklar sunucuda, kilit altında, değişiklikten önce belirlenir; istemcinin gönderdiği talep kimliği yalnız doğrulanır. REOFFER tekrar oynatması saklı receipt'i döner. PATCH `expectedVersion` ile tek sefer yazar. |
| C2-D07 Eski kayıtlar | `recovery` yoksa UNKNOWN; takibe girmez, backfill yok. |
| C2-D08 Yaşam döngüsü | Activity log append-only; iş ile birlikte saklanır. Ayrı retention yok. |
| C2-D09 Zincir | **Kabul (K-04).** Yukarıdaki kural 4. |

## Kapsam kararları

| ID | Soru | Karar |
| --- | --- | --- |
| C3-S1 | Offboarding devri sonucu açılan teklif takibe girer mi? | **Kabul: Hayır** (K-06). Merkez kararı değil. |
| C3-S2 | İptal + yerine yeni ziyaret (başka iş) takibe girer mi? | **Kabul: Hayır** (K-06). Yeni işin ilk teklifi rutin. |
| C3-S3 | Yalnız `UNACCEPTED_PAST_START` kaynaklı müdahale takibe girer mi? | **Kabul: Evet** (K-02). Kilitli karar anı olgusu; C1 için episode üretilmez. |
| C2-PRE | R1 (JOB-012 eşit zaman) ve R2 (offboarding monotonluk) | **Kabul (K-05): C2 yazımından önce iki ayrı küçük PR.** JOB-012 tek `acceptedAt` ile C1 halef bağlantısını korur. Offboarding son teklifi kilit altında okur ve beklenmedik OPEN karşısında kontrollü durur. [Kabul](06-test-and-acceptance.md#2-pre--r1-ve-r2). |
| §5 | Metadata'ya `recovery` eklemek "yeni correlation store" sayılır mı? | **Kabul (K-01): mevcut activity'nin sınırlı kullanımı yeni depo sayılmaz.** C2 uygulama PR'ı `intervention-center.md` §5'e ve IC-14'e bunu açıkça yazar. |
| C3-D02/D03 | Takip sırası ve sayaçlar | **Kabul (K-06).** En yakın kabul süresi önce; aktif, takip ve geçmiş sayaçları ayrı okumalar, toplanmaz ([04](04-c3-tracking-architecture.md) §4, §6). |

## Riskler

- `recovery` anahtarları zaman çizelgesinde gösterilmemeli; presenter testleri
  bunu sabitlemeli (bugün `JOB_ASSIGNMENT_OFFER_OPENED` için `NONE` döner).
- C3 okuması aday işleri önce `status = 'NEW'` + kanonik son teklif OPEN ile
  daraltır, sonra kurum ve işe bağlı OPENED activity'sini tekillik ve
  referans doğrulamasıyla okur. Ölçülen plan ve kullanılan indeksler [09](09-c2-storage-comparison.md)
  içindedir. Yeni indeks gerekirse ayrı migration ve sahip kararıdır.
- Geçiş döneminde takip listesi eksiktir. C4 bunu dürüstçe göstermeli veya C3,
  yayın öncesi açılmış teklifler kapandıktan sonra açılmalı.
