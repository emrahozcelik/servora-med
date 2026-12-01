# RESCUE-005/C — C2, C3, C4 mimari paketi

**Kaynak:** `origin/main` `dab1ebe` (#556). **Durum:** tasarım; uygulama,
migration, merge ve production **HOLD**. Bu paket karar kaydı ve plandır;
sahip belgeleri (`DECISIONS.md`, `docs/features/`, API taslağı) ancak ilgili
uygulama PR'ında güncellenir.

## Özet

- **C1** (main'de): gerçekleşen kaynak olaylarının salt okunur geçmişi.
- **C2:** Bugün takip için yeterli nedensel kanıt yok. Ürün sahibi **seçenek B**'yi
  kabul etti: yönetici yeni teklif açtığında sunucu, karar anındaki aktif
  kaynakları aynı transaction'da `JOB_ASSIGNMENT_OFFER_OPENED` metadata'sına
  `recovery` olarak yazar. Migration yok; eski teklifler UNKNOWN.
- **C3:** "Yanıt beklenenler": kanıtlı müdahaleden doğan, acil olmayan, zamanında,
  doğru kişiye ait OPEN teklif; iş aktif kuyrukta değil. Yeni uç nokta
  `GET /api/job-cards/interventions/tracking`.
- **C4:** Aynı rotada görünüm seçici: önce C4-a (Müdahale gerekenler | Geçmiş),
  C3'ten sonra C4-b (Yanıt beklenenler). Yer tutucu sekme yok; mevcut detay ve tek karar formu.
- **Ön koşul:** R1 (JOB-012) ve R2 (offboarding) kanonik son teklif açıkları C3'ten önce düzeltilir.

## Belgeler

| Belge | İçerik |
| --- | --- |
| [00](00-current-main-audit.md) | Mevcut mimari, bağlayıcı kurallar |
| [01](01-c2-evidence-matrix.md) | Müdahale yolları ve nedensel kanıt matrisi |
| [01a](01a-producer-evidence-raw.md) · [01b](01b-independent-critic-raw.md) | Ham tarama ve ilk bağımsız eleştiri |
| [02](02-c2-storage-architecture.md) | `recovery` veri sözleşmesi |
| [03](03-c2-transaction-contract.md) · [03b](03b-design-critic-raw.md) | İşlem sözleşmesi ve ikinci bağımsız eleştiri |
| [04](04-c3-tracking-architecture.md) | Takip okuma modeli ve API |
| [05](05-c4-ui-ux-architecture.md) · [05b](05b-ui-critic-raw.md) | Birleşik arayüz ve üçüncü bağımsız eleştiri |
| [06](06-test-and-acceptance.md) | Test ve kabul matrisi |
| [07](07-decisions-and-risks.md) | Kararlar (kabul edilenler işaretli) ve riskler |
| [08](08-implementation-handoff.md) | Dilim sırası ve devir kuralları |

## Kabul edilen kararlar (ürün sahibi, 2026-12-01)

C2-D01/D02 seçenek B; C2-D09 zincir; C3-S1 offboarding takip dışı; C3-S2
iptal + yeni ziyaret takip dışı; C2-PRE R1/R2 önce; §5 maddesi; C3 sırası ve
ayrı sayaçlar.

## Açık kararlar

1. C4-D02: C1 geçmiş projeksiyonuna isim, başlık ve müşteri eklemek (kabul
   edilmiş C1 sözleşmesini değiştirir).
2. `intervention-center.md` §4 değişiklikleri: sekme adı "Yanıt beklenenler",
   özet "Geçmiş: N kayıt", etkin görünüm sayaçları ve lazy yükleme.

Bkz. [08 §4](08-implementation-handoff.md).

## Kanıt sınırı

Bu paket statik kaynak incelemesidir. Hiçbir test, PostgreSQL ölçümü veya
görsel kanıt bu çalışmada üretilmedi. Fleet çıktıları ham ekler olarak
korunmuş ve lead tarafından kodda doğrulanmıştır.
