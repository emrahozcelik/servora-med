# OPNEX Core — mantıksal mimari referansı

**Gözlem:** 2026-12-03 · main `bf62b83`.
**Statü:** Bağlayıcı olmayan bilgi/araştırma referansı. Uygulama, migration, aktivasyon veya production yetkisi vermez. Mevcut kabul edilmiş sözleşmeler geçerlidir.

**13 Aralık 2026 güncellemesi.** [MOD-007](../../../DECISIONS.md#mod-007--jobcard-ownership-and-r4-boundaries) uyarınca PM ve V3, JobCard yaşam döngüsüne aittir. Aşağıdaki şema ilk gözlemdeki modül örneklerini gösterir. Güncel teknik kontroller için [yetenek matrisine](capability-matrix.md) bakın.

Modüler monolit; tek organizasyonlu kurulum; her iş alanı kendi kanonik kaydının ve kurallarının sahibi. Core ortak operasyon mekaniklerini sağlar; fiziksel Core çıkarımı onaylanmış değildir.

```mermaid
flowchart TB
 A[OPNEX AppShell] --> C[Ortak operasyon çekirdeği]
 C --> J[JobCard lifecycle / atama / planlama / audit]
 C --> M[Kurulum registry ve yetki]
 J --> V[Müşteri / saha / satış / teslim]
 J -. katkı .-> CAL[Takvim]
 M --> O[Overview ve Messaging]
 V -. ayrı tasarım .-> W[Depo / Stok]
 V -. ayrı tasarım .-> T[Bakım / Teknik Servis]
 V -. ayrı tasarım .-> F[Ön Muhasebe]
 W -. tek otorite .-> ERP[Dış ERP]
 F -. ayrı sözleşme .-> ERP
```

- Kimlik, authorization, lifecycle, atama, onay, audit, idempotent transaction ve planlama ortak mekanikler. JobCard risk türetimli, durum veya kalıcı öncelik değildir.
- SCH-001: planlama/doluluk Core; Takvim açıkken manuel kayıt katkısı. JOB-007: staff submit kalan doluluğu bırakır; onay işi kapatır.
- MOD-002/003: operatör ayrı kimlik; kodda sabit registry, bilinmeyen key fail closed; tek sefer env takeover, default-off yeni key. Dinamik plugin yok.
- MOD-004: Messaging kapalıyken ilgili yüzey/kanal kapanır; veri/audit ve personel devir korunur. Diğer modüller kendi sözleşmesini gerektirir.
- MOD-001: genel bus/outbox yok, somut üretici/tüketici gereksinimi ile dar entegrasyon.

### İlk gözlemin kaynakları

[DECISIONS.md](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/DECISIONS.md), [mimari temel](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/SERVORA_MED_ARCHITECTURE_PLAN.md), [25 Kasım araştırması](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/docs/backlog/2026-11-25-core-modules-architecture-research.md). [Modül sınırları](module-boundaries.md).
