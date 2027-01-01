# Açık karar ve araştırma konuları

**Gözlem:** 2026-12-03 · main `bf62b83`; durumlar main `005f62d` ile güncellendi.
**Statü:** Bağlayıcı olmayan bilgi/araştırma referansı. Uygulama, migration, aktivasyon veya production yetkisi vermez. Mevcut kabul edilmiş sözleşmeler geçerlidir.

Bu liste karar vermek veya kodlamak için yetki değildir. Açık PR'ların kendi karar listesi kanonik; statüler yeniden doğrulanır.

| Konu | Durum / sonraki kanıt |
| --- | --- |
| Müşteri kimliği, lokasyon ve Contact | RESEARCH_ONLY; ARC-003 ve ilgili CRM tasarımı |
| Mükerrer önleme, veri kalitesi, güvenli manuel tekilleştirme ve 4A emekliliği | RESEARCH_ONLY / REVALIDATION_REQUIRED; [Müşteri 2.0](programs/customer-2.0/README.md); 4A olduğu haliyle etkinleştirilmez, mevcut runtime ayrıca doğrulanır |
| Müşteri adresi, konumu, harita ve keşif | RESEARCH_ONLY; [Müşteri 2.0](programs/customer-2.0/README.md#5-harita-ve-navigasyon--dış-veri-içe-aktarımı-yok); Google dış yardımcı araç, veri içe aktarımı yok, ücretsiz URL/opsiyonel Embed |
| Müşteri 360° ve sahiplik | DIRECTION; yetkili bağlı kayıtlar |
| Takvim 2.0 ve registry geçişi | DIRECTION; Core invariant korunur |
| ENG-PRE | MERGED_CODE #584 (3 Aralık) |
| ENG-A2/B | MERGED_DOCS #580/581; uygulama sırası sahibi |
| SALE-003.1 | MERGED_DOCS #586; 3.1A MERGED_CODE #590 (SALE-003A, migration 078); B/C kodlama ve `SALE_DELIVERY_ATTEMPTS_ENABLED` aktivasyonu HOLD |
| RESCUE-006/B | MERGED_CODE #589 (UI); #583 read API; production aktivasyonu bu kayıtla doğrulanmadı |
| Warehouse WH-A | OPEN_PR #517; uygulama onayı ayrı |
| Maintenance MNT | OPEN_PR #516; uygulama onayı ayrı |
| Accounting ACC-A | OPEN_PR #515; uygulama onayı ayrı |
| Lojistik, portal, entegrasyon | RESEARCH_ONLY; gerçek ihtiyaç ve sahiplik |
| Sektörel genişleme | RESEARCH_ONLY; PROD-001 kapsamı değiştirmez |

[Ürün yol haritası](../product/product-roadmap.md), [uzlaştırma](RECONCILIATION-REGISTER.md).
