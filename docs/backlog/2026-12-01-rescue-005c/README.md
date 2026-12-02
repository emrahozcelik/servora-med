# RESCUE-005/C — C2, C3, C4 mimari paketi

**Durum — Tamamlandı (2026-12-02).** RESCUE-005/C uygulaması `main` üzerinde
kapandı. Son uygulama merge commit'i `1fafe33a36c126af0e569776d5cf256fd0acd435`
paketleme dahil 9/9 hosted kontrolden geçti. [Main CI](https://github.com/emrahozcelik/servora-med/actions/runs/46855296288)

**Production HOLD.** Aktivasyon ve geri alma kararı ayrı release kapısındadır.

Tasarım incelemesinin tabanı `3889874`, C1'in merge commit'i `dab1ebe`
idi. Ürün sahibi kararları [10](10-owner-decisions-2026-12-01.md) içinde kayıtlı.

## Kapanış kaydı

| Aşama | `main` kaydı | Sonuç |
| --- | --- | --- |
| C1 | [#556](https://github.com/emrahozcelik/servora-med/pull/556) · `dab1ebe` | Kaynak olaylarının Geçmiş API'si. [Kabul](../../evidence/rescue-005c1-history/README.md) |
| Mimari | [#562](https://github.com/emrahozcelik/servora-med/pull/562) · `4943784` | C2, C3 ve C4 sözleşmeleri. |
| PRE-1 | [#564](https://github.com/emrahozcelik/servora-med/pull/564) · `9774854` | JOB-012 teklif zaman sırası ve C1 halef bağlantısı. |
| C4-a | [#565](https://github.com/emrahozcelik/servora-med/pull/565) · `4703031` | Müdahale Merkezi'nde Geçmiş. [Kabul](../../evidence/rescue-005c4a-history/README.md) |
| PRE-2 | [#566](https://github.com/emrahozcelik/servora-med/pull/566) · `b43790f` | Offboarding teklif sırası ve güvenli geri çekme. |
| C2 | [#568](https://github.com/emrahozcelik/servora-med/pull/568) · `c5e0d9e` | Nedensel kanıtın teklif açılışıyla aynı işlemde yazılması. |
| C3 | [#569](https://github.com/emrahozcelik/servora-med/pull/569) · `2077777` | Doğrulanmış kanıta dayalı takip API'si. [Kabul](../../evidence/rescue-005c3-tracking/README.md) |
| C4-b | [#570](https://github.com/emrahozcelik/servora-med/pull/570) · `1fafe33` | Yanıt beklenenler, Geçmiş'te güncel iş başlığı ve sayfalama odağı. [Kabul](../../evidence/rescue-005c4b-tracking/README.md) |

## Özet

- **C1** (main'de): gerçekleşen kaynak olaylarının salt okunur geçmişi.
- **C2:** V1 için **seçenek B** kullanılır. Uygun yönetici komutu yeni teklif açtığında karar anındaki
  kaynakları rolleriyle (`INTERVENED`/`RESOLVED`/`CONTEXT`) aynı
  transaction'da `JOB_ASSIGNMENT_OFFER_OPENED` metadata'sına `recovery`
  olarak yazar. Migration yok; eski veya bozuk kanıt UNKNOWN. B genel amaçlı
  ilişki deposu değildir. B ve B′ [ölçüldü](09-c2-storage-comparison.md).
- **C3:** "Yanıt beklenenler": kanıtlı müdahaleden (yalnız past-start dahil)
  doğan, acil olmayan, zamanında, doğru kişiye ait OPEN teklif; iş aktif kuyrukta değil. Yeni uç nokta
  `GET /api/job-cards/interventions/tracking`.
- **C4:** Aynı rotada görünüm seçici: önce C4-a (Müdahale gerekenler | Geçmiş),
  C3'ten sonra C4-b (Yanıt beklenenler). Yer tutucu sekme yok; mevcut detay ve tek karar formu.
- **Sıra:** PRE-1 → C4-a → PRE-2 → C2 → C3 → C4-b; R1 ve R2 iki ayrı küçük PR.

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
| [10](10-owner-decisions-2026-12-01.md) | Ürün sahibi kararları K-01…K-08 |

## Kararlar

Tasarım kararları verildi: [10](10-owner-decisions-2026-12-01.md). Her dilimin
uygulama, merge ve production onayı ayrıdır ([08](08-implementation-handoff.md)).

## Kanıt sınırı

Statik kaynak incelemesine ek olarak [09](09-c2-storage-comparison.md),
izole PostgreSQL'de gerçek migration tablolarından alınan oturumluk
sentetik karşılaştırmayı belgeler. #562'nin tasarım kanıtı bu araştırmayı,
kapanış tablosu ise uygulamanın PostgreSQL, AppShell ve hosted CI kanıtlarını
gösterir. Ham Fleet inceleme ekleri asıl kaynak SHA ve bulgularıyla saklanır.
