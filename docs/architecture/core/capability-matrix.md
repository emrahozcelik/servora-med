# Core yetenek olgunluk matrisi

**Gözlem:** 2026-12-03 · main `bf62b83`; durumlar main `005f62d` ile güncellendi.
**Statü:** Bağlayıcı olmayan bilgi/araştırma referansı. Uygulama, migration, aktivasyon veya production yetkisi vermez. Mevcut kabul edilmiş sözleşmeler geçerlidir.

Analitik sınıflandırma; ikinci sektör veya production kanıtı değildir.

| Kabiliyet | Olgunluk yorumu | Kanıt/sınır |
| --- | --- | --- |
| Kimlik, yetki, işlem güvenliği | Ortak mekanik | ARC-001/002, SEC-001 |
| JobCard, atama, approval, audit | Mevcut medikal kapsamda kanıtlı | JOB-004…018 |
| Planlama ve sorumluluk | Gelişen ortak mekanik | SCH-001, JOB-007/010/015 |
| Kurulum kayıt sistemi | 3 Aralık gözleminde Genel Bakış ve Mesajlaşma. 13 Aralık itibarıyla PM ve V3 için iki teknik kontrol daha var. | [Kayıtlar](../../../server/src/modules/installation-modules/registry.ts) · MOD-002…006 |
| Geçmiş görüşme kaydı ve sonuçlandırma incelemesi | Core / JobCard yaşam döngüsü | [MOD-007](../../../DECISIONS.md#mod-007--jobcard-ownership-and-r4-boundaries) |
| Müşteri ve ürün | Domain olgunlaşması | ARC-003, DOM-004 |
| Satış ve teslim | Domain yeteneği | SALE-002; SALE-003 kabul, SALE-003A temeli main'de |
| Rapor ve müdahale | Gelişen operasyon | REPORT-002, JOB-018 |
| Depo, bakım, muhasebe | Gelecek modül tasarımı | #515–517 |
| Portal, offline, rota, AI, SLA | Araştırma adayları | Ayrı gerçek ihtiyaç ve onay |
| GL, generic workflow, global bus, fiziksel Core split | Erken/kapsam dışı | MOD-001, UI-002, AGENTS §13 |

[Ayrıntılı katalog](../../product/module-catalog.md), [ilk gözlemin karar kaydı](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/DECISIONS.md).
