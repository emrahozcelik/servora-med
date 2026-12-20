# Core kabul ve ayrıştırma araştırma kapıları

**Gözlem:** 2026-12-03 · main `bf62b83`.
**Statü:** Bağlayıcı olmayan bilgi/araştırma referansı. Uygulama, migration, aktivasyon veya production yetkisi vermez. Mevcut kabul edilmiş sözleşmeler geçerlidir.

Araştırma soruları; Core'a yeni kabiliyet veya fiziksel çıkarım yetkisi değildir.

- Aynı kavram birden fazla gerçek iş alanında aynı invariant ve güvenlik anlamını taşıyor mu?
- Kanonik sahibi olan modülde kalması daha doğru mu? Yatay mekanik ile dikey iş kuralını ayır.
- Modül kapalıyken Core çalışıyor mu? Restore, replay, tenant ve audit testleri var mı?
- Bir ikinci gerçek veri kaynağı veya gereksiz genel soyutlama ortaya çıkıyor mu?
- Fiziksel ayrıştırma için en az somut bağımsız tüketici ihtiyacı, bağımlılık yönü ve uyumluluk/migration kanıtı gerekir. Eşiği yeni kararla belirle.

[DECISIONS.md](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/DECISIONS.md) MOD-001, MOD-002/003, SCH-001; [mimari araştırma](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/docs/backlog/2026-11-25-core-modules-architecture-research.md).
