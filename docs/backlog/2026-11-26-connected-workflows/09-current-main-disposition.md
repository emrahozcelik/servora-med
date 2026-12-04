# Connected Workflows · güncel main ile karar eşlemesi

30 Kasım 2026 · İncelenen main `0a6b71bbf78a34f11f5fbff811007c2f3448e056` (#551). Bu belge #522’nin tarihsel önerileri için bir karar dizinidir. Uygulama ve production yetkisi vermez.

## Kararların sahipleri

| #522 kararı | Durum ve güncel sahip |
| --- | --- |
| D01–D02, D08 · Görüşme sonucu, gerçekleşme ve ilgi | ENG-A/C önerileri açık. Mevcut [görüşme sözleşmesi](../../features/assignment-acceptance-sla.md) ve [JOB/DOM kararları](../../../DECISIONS.md) yürürlükte. Yeni sonuç alanı veya geçmiş kayıt eşlemesi için ayrı sahip kararı gerekir. |
| D03 · NOT_HELD ve takip | ENG-B açık. Aşağıdaki iki konuda sözleşme uzlaştırması ve ürün kararı gerekir. JOB-008/009/010’un mevcut 7/14 gün, iz, onay ve süre kuralları korunur. |
| D04–D07 · Bağlı aksiyonlar, satış kaynağı ve teslimat | FLOW-A/B/C ve SALE-003 önerileri açık. [SALE-002](../../features/visit-to-sale/sale-002-contract.md) ve [JOB-014](../../../DECISIONS.md#job-014--neutral-change-request-acknowledgement-atomic-correction-closure-and-unified-manager-recovery-surface-rescue-003b) sınırları geçerli. Yeni bağlantı ve fiziksel kanıtlı replacement davranışı ayrı kabul ister. |
| D09 · Raporlama | REPORT-FLOW açık. [REPORT-001/002](../../../DECISIONS.md) ve mevcut kohort sözleşmeleri geçerli. Dönüşüme yeni süre eşiği eklenmesi veya gecikme sorumluluğunun geriye dönük değiştirilmesi onaylanmadı. |
| D10–D12 · CRM, modüller ve yetkiler | CRM-FLOW/MOD-FLOW teklifleri açık. Güncel MOD-001/002/003 ve sahip yetki sözleşmeleri uygulanır. Core akışın opsiyonel modüllere bağlanması, finans/stok yazımı veya otomatik cascade bu dizinle yetkilendirilmez. |
| D13 · Personel önerisi | RESCUE-002 tamamlandı. [JOB-013 ve zaman önerisi](../../features/assignment-time-proposal.md), #531. |
| D14 · Tek yönetici kararı ve tarafsız kapatma | RESCUE-003/A/B tamamlandı. #541, #543, JOB-014 ve OVR-7. İlişkisiz işin replacement olarak kullanılması veya eski API’nin davranışının sessizce değiştirilmesi bu kapsamın parçası değildir. |
| D15 · Rezervasyon, aday, zaman, risk | RESCUE-004/A–D3B tamamlandı. #544–#549 ve #551. SCH-001 ekinde `DECLINED` ve `RELEASED` koşulları, [JOB-015’te](../../features/assignment-recovery-risk.md) türetilmiş risk ve [D3B kabulünde](../../evidence/rescue-004d3b/README.md) gösterim ve yenileme kayıtlı. |
| D16 · Çekirdek müdahale merkezi | Tasarım [#553](https://github.com/emrahozcelik/servora-med/pull/553) altında. Uygulama HOLD. JOB-010 eski sıralama ve Genel Bakış bağlantısı ile OVR-6 sahipliği, testli sahip değişikliği kabul edilene kadar geçerli. |
| D17 · Operasyonel rapor | RESCUE-006 açık. Teklif ve talep epizotları, yönetici kararı ile sonraki kabul ve personel performansı ayrı ele alınır. |
| D18 · Yönetici karar geri bildirimi | UI-FEEDBACK/A–B, #525 ve #530 ile mevcut kapsamda tamamlandı. Sonraki yüzeyler aynı sayfa makbuzunu, kanonik yenilemeyi ve [UI/UX kabul kapısını](../../features/connected-workflows-ui-acceptance.md) kullanır. |

## Açık üç sözleşme noktası

1. **ENG-B önerilen takip zamanı.** [007](../../../server/src/db/migrations/007_sales_meeting.sql) mevcut gerçekleşme alanı ile `next_follow_up_at` bağını korur. [027’de](../../../server/src/db/migrations/027_follow_up_proposals.sql) onaya sunulan takip planı için zaten `follow_up_proposed_at` vardır. Önerilen `proposedFollowUpAt` alanı için yeni depolama varsayılmamalı. Önce taslak aşamasında mevcut teklif yapısının yeniden kullanılabilirliği, yetki, sürüm, onay anlık görüntüsü ve legacy uyumluluğu doğrulanır. Ayrı depolama gerekirse sahip sözleşmesi ve ileri migration ayrı onaylanır.
2. **ENG-B döngü kararı.** `REQUEST_END` önerilen bir personel talebidir. Öneride işin veya döngünün kapanması ayrı ve gerekçeli yönetici kararına bağlıdır. `NOT_HELD` ile `OTHER` birlikte olduğunda devam zorunluluğu ve rutin olmayan işlerde isteğe bağlı takip açık kural ve kabul senaryosu ister. Bugünkü JOB-008/009/010 davranışları bu karar verilene kadar kalır.
3. **SALE ve `POST_SALE_VISIT`.** Mevcut takip soy zinciri `source_job_card_id`, ticari kaynak `sale_source_visit_id` ve teslimat bağı `delivery_source_sale_id` ayrı amaçlara sahiptir. [SALE-002](../../features/visit-to-sale/sale-002-contract.md) ve [takip politikası](../../../server/src/modules/job-cards/follow-up-policy.ts) mevcut SALE sınırlarını korur. FLOW-B ayrı isimli bir ilişki önerir. İzin, rol, aynı müşteri/organizasyon, onaylanmış kaynak ve rapor anlamı sahip kararında tanımlanmadan mevcut soy zinciri kuralı genişletilmez.

## Uygulama kapısı

#549, #551 ve #552 main’de, #542 kapalıdır. [#550](https://github.com/emrahozcelik/servora-med/pull/550) güncel UI/UX ve kanıt sözleşmesini taşır. #522’nin tarihsel dosyaları topluca birleştirilmez. Kabul edilen kalan değişiklikler kendi sahip sözleşmesine, dar kapsamlı ve testli PR ile taşınır. #553’ün güncel main ile son uyumu, dokümantasyon kapıları tamamlandığında değerlendirilir. **RESCUE-005 tasarım GO. Uygulama HOLD. Production HOLD.**
