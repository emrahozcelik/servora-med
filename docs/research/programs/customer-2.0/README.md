# Müşteri 2.0

**Gözlem:** 2026-12-03 · main `bf62b83`.
**Statü:** Bağlayıcı olmayan bilgi/araştırma referansı. Uygulama, migration, aktivasyon veya production yetkisi vermez. Mevcut kabul edilmiş sözleşmeler geçerlidir.

Hedef deneyim: müşteri kaydının veri kalitesi, personelin ilişki bağlamı ve sahipliği, ziyaret/satış/teslim geçmişi, sonraki işlerin planlanması; Customer 360° mevcut ekran iddiası değildir.

Dört araştırma alanı: (1) mükerrer önleme, yönetici incelemesi, güvenli merge; (2) sahiplik ve müşteri portföyü; (3) izinli birleşik zaman çizelgesi; (4) şube/lokasyon ve gelecekte cihaz/servis bağlantıları. Aynı isim tek başına kimlik kanıtı değildir; sentetik örneklerle doğrula. Otomatik merge, yeni rol, müşteri durum komutu veya ikinci master oluşturma yetkisi yok. Müşteri oluşturma kolaylığı korunur.

Açık konular: 4A davranışının exact ref ile yeniden ölçülmesi, idempotency ve yarışlar, lokasyon sınırı, 4B merge'in açık işler ve tarihsel bağlantılarla güvenliği, kanonik satış/teslim okuması, ENG-B bağımsız döngü üyeliği. Telefon teması fiziksel ziyaret değildir. UI-007 ve yedi AppShell kabulü korunur.

Kaynak: [CRM 4A](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/docs/features/crm-duplicate-review/README.md), [DECISIONS.md](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/DECISIONS.md) ARC-003, CRM-S2-001, CRM-S4A-001; [#580](https://github.com/emrahozcelik/servora-med/pull/580), [#581](https://github.com/emrahozcelik/servora-med/pull/581), [#582](https://github.com/emrahozcelik/servora-med/pull/582), [OPNEX vizyonu](../../../product/opnex-vision.md).
