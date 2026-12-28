# Ön Muhasebe / Ticari Belgeler

**Gözlem:** 2026-12-03 · main `bf62b83`; durumlar main `005f62d` ile güncellendi.
**Statü:** Bağlayıcı olmayan bilgi/araştırma referansı. Uygulama, migration, aktivasyon veya production yetkisi vermez. Mevcut kabul edilmiş sözleşmeler geçerlidir.

DIRECTION / OPEN_PR [#515](https://github.com/emrahozcelik/servora-med/pull/515). [07 ürün kapsamı](https://github.com/emrahozcelik/servora-med/blob/7b20ff795a75219a8bd9f1c337d486ffaa3c991b/docs/backlog/2026-11-26-accounting-module-research/07-expanded-product-scope.md), [08 ACC-A](https://github.com/emrahozcelik/servora-med/blob/7b20ff795a75219a8bd9f1c337d486ffaa3c991b/docs/backlog/2026-11-26-accounting-module-research/08-acc-a-implementation-contract.md). Geniş ürün yönü: ticari belge, cari, tahsilat, tedarikçi/alış, gider, kasa/banka ve rapor; ilk dilim ve ileri yetenek ayrı karar.

MOD-001: tam genel muhasebe, bordro, e-Defter ve resmi e-belge motoru Core dışında. MOD-001 §3 hafif ticari katmanı (teklif/ticari belge, fatura referansı, temel cari/alacak, tahsilat) kapsar; tedarikçi/borç, gider ve kasa/banka sahipliği MOD-001'in açık bir genişletme kararını gerektirir (07 belgesinin kendisi de bunu söyler). AGENTS.md §13 tam muhasebe modülü için açık onay ister; her ACC dilimi ayrı kapsam ve uygulama onayı gerektirir. Finansal izin, default-off, kaynak otoritesi, audit ve replay ilk sözleşmede değerlendirilir. Kod, migration ve aktivasyon yetkisi yok.
