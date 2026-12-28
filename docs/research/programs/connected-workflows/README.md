# Connected Workflows / ENG / FLOW / RESCUE

**Gözlem:** 2026-12-03 · main `bf62b83`; durumlar main `005f62d` ile güncellendi.
**Statü:** Bağlayıcı olmayan bilgi/araştırma referansı. Uygulama, migration, aktivasyon veya production yetkisi vermez. Mevcut kabul edilmiş sözleşmeler geçerlidir.

- JOB-008/009: takip teklifinin kanonik koşulları ve açık sona erdirme/ikame; eski roadmap doğrudan uygulama talimatı değil.
- [#580](https://github.com/emrahozcelik/servora-med/pull/580): bağımsız rutin döngü üyeliği; UNKNOWN_LEGACY için sahte üyelik yok; tek seferlik FOLLOW_UP kendiliğinden rutin olmaz.
- [#581](https://github.com/emrahozcelik/servora-med/pull/581): görüşme drawer'ı, yönetici kararı ve müşteri UI; [#584](https://github.com/emrahozcelik/servora-med/pull/584) ENG-PRE merged (3 Aralık).
- [#582](https://github.com/emrahozcelik/servora-med/pull/582): ilk ziyaret, fiziksel tanıtım/numune ve teslim telefonla tamamlanamaz; telefon uygun sonraki temas ve dar sipariş teyidi; rutin varsayılan FIELD, yönetim karar verir. Son temas ile son fiziksel ziyaret ayrı.
- [#586](https://github.com/emrahozcelik/servora-med/pull/586) 3 Aralık altı tasarım kararı kabul ve merged docs. SALE-003.1A [#590](https://github.com/emrahozcelik/servora-med/pull/590) ile merged ([SALE-003A](https://github.com/emrahozcelik/servora-med/blob/005f62d93b551b23150b74c6470100ca1a45f0e2/DECISIONS.md)): kanıt işareti fiziksel teslim beyanıdır, stok hareketi değildir. B/C, `SALE_DELIVERY_ATTEMPTS_ENABLED` aktivasyonu ve production HOLD; kanıt sınıfları, tek çatalsız zincir, güncel deneme ve geçmiş, okuyucu önce/yazar sonra, mutabakat uyarısı durum değildir. Sahip [mimari belge](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/docs/backlog/2026-12-02-flow-c-sale-003/SALE-003.1-uygulama-mimarisi.md).
- [#583](https://github.com/emrahozcelik/servora-med/pull/583): RESCUE-006/A read API merged; 006/B UI [#589](https://github.com/emrahozcelik/servora-med/pull/589) ile merged. JOB-015 risk sunucu türetimli, JOB-017 doğrulanmış ilişki ve JOB-018 rapor.

UI için [kabul kapısı](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/docs/features/connected-workflows-ui-acceptance.md), DESIGN, PRODUCT, UI-001/003/007; eski handoff yalnız tarihsel. [#522](https://github.com/emrahozcelik/servora-med/pull/522) yeni uygulama yetkisi değildir.
