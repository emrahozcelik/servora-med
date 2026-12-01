# RESCUE-005/C — C2, C3, C4 mimari paketi

**İnceleme tabanı:** `origin/main` `8aec9c1`. Sunucu kodu C1'in merge
edildiği `dab1ebe` ile aynı. **Durum:** tasarım; uygulama, migration,
merge ve production **HOLD**. Bu paket karar kaydı ve plandır;
sahip belgeleri (`DECISIONS.md`, `docs/features/`, API taslağı) ancak ilgili
uygulama PR'ında güncellenir.

## Özet

- **C1** (main'de): gerçekleşen kaynak olaylarının salt okunur geçmişi.
- **C2:** Bugün takip için yeterli nedensel kanıt yok. Önerilen **seçenek B**,
  uygun yönetici komutu yeni teklif açtığında karar anındaki kapsam içi
  kaynakları aynı transaction'da `JOB_ASSIGNMENT_OFFER_OPENED` metadata'sına
  `recovery` olarak yazar. Migration yok; eski veya bozuk kanıt UNKNOWN.
  B ve nullable JSONB adayı B′ [ölçüldü](09-c2-storage-comparison.md).
- **C3:** "Yanıt beklenenler": kanıtlı müdahaleden doğan, acil olmayan, zamanında,
  doğru kişiye ait OPEN teklif; iş aktif kuyrukta değil. Yeni uç nokta
  `GET /api/job-cards/interventions/tracking`.
- **C4:** Aynı rotada görünüm seçici: önce C4-a (Müdahale gerekenler | Geçmiş),
  C3'ten sonra C4-b (Yanıt beklenenler). Yer tutucu sekme yok; mevcut detay ve tek karar formu.
- **Ön koşul:** R1 (JOB-012) ve R2 (offboarding) kanonik son teklif açıkları önerilen sırada C2 yazımından önce ele alınır.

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
| [07](07-decisions-and-risks.md) | Karar önerileri ve riskler |
| [08](08-implementation-handoff.md) | Dilim sırası ve devir kuralları |
| [09](09-c2-storage-comparison.md) · [09a](09a-storage-measurement-script.md) | PostgreSQL 17 depolama karşılaştırması ve ölçüm betiği |

## Açık kararlar

1. **C2 depolama ve kapsam:** B/B′ seçimi, C2-D09 zincir, C3-S1/S2,
   C2-PRE, §5 değişikliği, takip sırası ve sayaç önerileri. Sahip kaydı
   #562'de veya bağlantılı sabit kararda tutulur.
2. **C3-S3:** Yalnız past-start kaynaklı müdahale. V1 önerisi takip dışı.
3. **C4-D02:** C1 geçmiş projeksiyonuna güncel, yetkili isim, başlık ve
   müşteri bilgisi eklemek. Kabul edilmiş C1 sözleşmesini değiştirir.
4. **`intervention-center.md` §4:** sekme adı, özet etiketleri, etkin görünüm
   sayaçları ve yalnız görünen görünümü yükleme.

Bkz. [08 §4](08-implementation-handoff.md).

## Kanıt sınırı

Statik kaynak incelemesine ek olarak [09](09-c2-storage-comparison.md),
izole PostgreSQL'de gerçek migration tablolarından alınan oturumluk
sentetik karşılaştırmayı belgeler. Sunucu test paketi, hosted CI ve
AppShell görsel kabulü bu belge PR'ında çalıştırılmadı. Ham Fleet inceleme
ekleri asıl kaynak SHA ve bulgularıyla saklanır.
