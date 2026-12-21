# RESCUE-006/C ölçüm ve kapanış kaydı

[JOB-018 API sözleşmesi](../../../SERVORA_MED_API_DRAFT.md#job-018-intervention-operations-report) ve [V1 rapor sözleşmesi](../../features/intervention-operations-report.md) kapsamı belirler. Ölçüm tabanı `3af45f3be54eb92c903bd4b6c403528d47618c5f` main commit’idir.

## Kapanış doğrulaması

RESCUE serisinin geliştirme ve kabul aşamaları tamamlandı. 006/C, bağımsız inceleme ve PR CI 8/8 sonrasında normal merge ile birleştirildi.

- Merge SHA `97ddf88273cdf0b9df4ab3c7b35f989499a65ec3`. [PR #604](https://github.com/emrahozcelik/servora-med/pull/604)
- Bu SHA’ya ait main CI, `release-package` dahil **9/9** geçti. [Main CI](https://github.com/emrahozcelik/servora-med/actions/runs/47198906020)
- İndirilen `tar.gz` paketinin SHA-256 değeri yanındaki doğrulama dosyasıyla eşleşti. Paket içindeki web derlemesinin kimliği merge SHA’sını taşıyor. [Release paketi](https://github.com/emrahozcelik/servora-med/actions/runs/47198906020/artifacts/15771363848)

`0d432c2340d06e1e7569f939df56db1ef11ed2f8c5be2d8c6750e2c19dc0cc2d`

## Teslim edilen aşamalar

| Aşama | Teslim | Kanıt |
| --- | --- | --- |
| RESCUE-001 | Atama kurtarma davranışının karakterizasyonu | [#524](https://github.com/emrahozcelik/servora-med/pull/524) |
| RESCUE-002 | Ret ve bırakma için türü belirli personel önerisi | [#531](https://github.com/emrahozcelik/servora-med/pull/531) |
| RESCUE-003 | İş Detayı içindeki yönetici müdahalesi ve tarafsız talep onayı | [#541](https://github.com/emrahozcelik/servora-med/pull/541) · [#543](https://github.com/emrahozcelik/servora-med/pull/543) |
| RESCUE-004 | Personel rezervasyonunun kurtarılması, alternatif zaman karşılaştırması, zamanlama ve türetilmiş risk | [#544](https://github.com/emrahozcelik/servora-med/pull/544) · [#545](https://github.com/emrahozcelik/servora-med/pull/545) · [#546](https://github.com/emrahozcelik/servora-med/pull/546) · [#547](https://github.com/emrahozcelik/servora-med/pull/547) · [#549](https://github.com/emrahozcelik/servora-med/pull/549) · [#551](https://github.com/emrahozcelik/servora-med/pull/551) |
| RESCUE-005 | Müdahale Merkezi, C1 geçmişi, C2 nedensel kanıtı ve C3 yanıt takibi | [005/C kapanış kaydı](../2026-12-01-rescue-005c/README.md) |
| RESCUE-006/0 | V1 rapor sözleşmesi ve metrikler | [#576](https://github.com/emrahozcelik/servora-med/pull/576) |
| RESCUE-006/A | JOB-018, salt okunur API, PostgreSQL ve ortak veri kapsamı | [#583](https://github.com/emrahozcelik/servora-med/pull/583) |
| RESCUE-006/B | Müdahale Operasyon Analizi ve yedi AppShell görünümü | [#589](https://github.com/emrahozcelik/servora-med/pull/589) · [Görsel kabul](../../evidence/rescue-006b-followup/README.md) |
| RESCUE-006/C | Karşılaştırmalı JOB-018 ölçümü, ayrı C3 tekrarı ve kapanış kaydı | [#604](https://github.com/emrahozcelik/servora-med/pull/604) · [Ölçüm sonuçları](../../evidence/rescue-006c-performance/README.md) |

## Açık riskler ve karar

- Üretim verisinde C1 ve C2 kapsamı ölçülmeyi bekliyor. Geçmiş metriklerin yorumu kaydedilmiş kanıtla sınırlı.
- Soğuk cache, eşzamanlı istekler, üretim donanımı ve gerçek tenant veri dağılımı ölçüm dışında. Sentetik süreler bir üretim SLO’su oluşturmaz.
- JOB-018 imleci değerlendirme zamanını sabitler. Sonraki istekte kohortun kanıtı değişirse ilk sayfadan tutarlı yeniden başlatma gerekir. Detay devam isteği bu nedenle özet ve kohort parmak izini de yeniden hesaplar.
- 12.400 işlik sentetik tenant’ta 31 günlük ALL / REASONS tekrarında ilk ve devam sayfası p95 süreleri 812,41 ve 769,81 ms. Bu iki plan ve aynı tenant’ın ALL / REPEAT planları 3.688 geçici okuma ve 1.620 geçici yazma bloğu kullandı. Üretimde kapasite kararı için yoğun tenant dağılımı ve eşzamanlı isteklerdeki disk kullanımı ölçülmeyi bekliyor. [Ölçüm sonuçları](../../evidence/rescue-006c-performance/README.md#ba%C4%9Flant%C4%B1-do%C4%9Frulamas%C4%B1-sonras%C4%B1-tekrar)
- Production ve yerel kaynak emekliliği HOLD.
