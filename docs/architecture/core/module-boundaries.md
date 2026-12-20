# Modül ve veri sahipliği

**Gözlem:** 2026-12-03 · main `bf62b83`.
**Statü:** Bağlayıcı olmayan bilgi/araştırma referansı. Uygulama, migration, aktivasyon veya production yetkisi vermez. Mevcut kabul edilmiş sözleşmeler geçerlidir.

| Veri / işlem | Sahip / sınır |
| --- | --- |
| Organizasyon, kimlik, personel | Core / People; yetki ve offboarding bağımsız |
| Müşteri ve Contact | ARC-003; kanonik kimlik |
| Ürün katalog bilgisi | DOM-004; stok veya fiyat otoritesi değil |
| JobCard, lifecycle, plan, approval, audit | Core; tür doğrulaması ilgili alan |
| Geçmiş görüşme kaydı (PM) ve sonuçlandırma incelemesi (V3) | Core / JobCard · 13 Aralık 2026 ek kararı [MOD-007](../../../DECISIONS.md#mod-007--jobcard-ownership-and-r4-boundaries). İşlem uygunluğu ve kanıt ilgili iş alanında kalır. |
| Görüşme ve takip | JobCard/CRM; ENG/FLOW tasarımları kendi sahibiyle |
| Satış anlaşması | SALE; fatura, cari, stok değil |
| Fiziksel teslim | Delivery; stok hareketi ayrı |
| Depo, araç stoku, lot, hareket | Gelecek Warehouse; tek fiziksel otorite / mode |
| Cihaz, servis vakası, bakım | Gelecek Maintenance; cihaz → vaka → JobCard |
| Ticari belge, cari, tahsilat | Gelecek Accounting; resmi finansal otorite ayrı; GL Core dışında |
| Rapor | İzinli kanonik okuma; ikinci gerçeklik üretmez |
| Mesajlaşma | Messaging; geçmiş ve audit korunur |
| Portal, lojistik, yeni alanlar | Araştırma; yeni yetki/sahiplik ayrıca belirlenir |

Müşteri 2.0 ilişkili kayıtlara erişim hedefidir; sahipliği devralmaz. Stok, finans, katalog ve fiziksel teslim miktarı birbirinin yerine geçmez. Kaynak: [DECISIONS.md](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/DECISIONS.md) ARC-003, DOM-001/004/006, MOD-001, SALE-001/002; [#515](https://github.com/emrahozcelik/servora-med/pull/515), [#516](https://github.com/emrahozcelik/servora-med/pull/516), [#517](https://github.com/emrahozcelik/servora-med/pull/517).
