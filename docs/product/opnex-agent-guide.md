# OPNEX ajan çalışma talimatları ve yol haritası

**Seviye 3 · 27 Aralık 2026** · [Ürün Anayasası](opnex-constitution.md) · [Genel uygulama ilkeleri](opnex-principles.md)

Bu rehber [AGENTS.md §15](../../AGENTS.md#15-document-authority-and-reading-map) ve ilgili alan sözleşmesiyle birlikte kullanılır. Yalnız görevle ilişkili soruları seç. Bu sayfa yeni bir onay aşaması, çalışma zamanı anahtarı veya kullanıcı formu eklemez.

## Çalışma sırası

1. Görevin sınırını belirle. İlgili sürümü, rolü, başlangıç kaydını, gerçek sorunu ve kullanıcının beklediği sonucu yaz. Belge, araştırma, uygulama ve yayın yetkilerini ayrı tut.
2. Kabul edilen son açık kararı, alan sözleşmesini ve kaynak kodunu karşılaştır. İlgili PHIL kayıtlarını seç. Çelişki varsa iki kaynağın yerini, gözlenen davranışı ve değişmesi gereken kapsamı yaz. Çözülemeyen politika değişikliğini ayır, bağımsız yetkili işe devam et.
3. Her girdinin hangi olguyu, seçimi veya korumayı sağladığını belirle. Sistemin bildiği bilgiyi tekrar isteme. İptal, yönetici onayı, kişisel beyan ve gerçek istisnaları koru. Kullanıcı adına gizli seçim yapma.
4. Değişecek kayıt, korunacak geçmiş ve sonraki sorumluyu belirt. Form, doğrudan istek, arka plan görevi, bildirim, sayaç ve raporda etkilenen yolları kontrol et. Yetkiyi ve güncelliği etkinin oluştuğu noktada yeniden doğrula.
5. Arayüz değişiyorsa mevcut bileşeni, ekran türünü, bilgi sırasını ve ilgili desenleri seç. Gerekli istisnayı gerekçelendir. Aynı rol, veri ve sonuçla önceki ve sonraki adımları karşılaştır.
6. Normal sonuç, gerçek istisna, korunan işlem, değişen yetki veya sürüm ve bağlantı kaybı için uygulanabilir örnekleri sına. Kaynağı, ortamı ve ölçümü belirt. Çalıştırılmayan kontrolü NOT_RUN olarak açıkla.
7. Sonucu ve sınırları PR’a yaz. İlgili kararın hangi hükmünün değiştiğini açıkça belirt. Bağımsız incelemeye doğrulama yolunu bırak. Birleşme, etkinleştirme ve canlı doğrulama durumlarını kendi kanıtlarıyla kaydet.

## İnceleme soruları

1. Hangi kişinin hangi gerçek işini kolaylaştırıyoruz?
2. Sistem zaten hangi bilgiyi biliyor ve neyi ikinci kez soruyor?
3. Kullanıcı seçiminin etkisi açık mı, bilinçli karar nerede gerekli?
4. Aynı amaçlı açık iş varsa kullanıcı onu bulup seçebiliyor mu?
5. Plan, gerçekleşme, beyan ve onay birbirinden ayrılıyor mu?
6. İşletme bu süreci kullanmıyorsa hangi yükler ortadan kalkıyor?
7. Bağlı kaynak okunamadığında güvenle ne devam edebiliyor?
8. Yetki veya sürüm değişirse ve yanıt kaybolursa ne oluyor?
9. Kullanıcı eksik bilgiyi bulup yazdığını kaybetmeden dönebiliyor mu?
10. Bir sayı hangi kişi, dönem, olay ve yetkili kayıtları kapsıyor?
11. Mevcut desen, erişilebilirlik ve ilgili cihaz koşulları korunuyor mu?
12. Hangi iddia karara, hangisi koda, hangisi çalıştırılmış denemeye dayanıyor?

## Roadmap

İlk dilim #850 içindeki dokümantasyondur. Diğer satırlar önerilen çalışma sırasını ve bağımlılıkları gösterir. Mevcut işlerin kendi yetki ve kabul koşulları sürer. Bu sıra bağımsız işleri bekletmez.

| Sıra | Çalışma ve sorumlu | Başlama koşulu ve beklenen sonuç |
| --- | --- | --- |
| 1 · Belge uyumu | Belge sorumlusu üç seviyeyi bağlar, eski REPORT-001 atfını düzeltir. | #850 incelemesinde 12 ilke, 76 kayıt, geçerli karar bağlantıları ve açık kapsamlar doğrulanır. Eski ticari araştırma ayrı depoda tarihsel olarak işaretlenmeyi bekler. |
| 2 · ENG kararları | Ürün, tasarım ve API sorumluları ENG-UI-A (personel), ENG-UI-B (yönetici) ve ENG-UI-C (müşteri) ekranlarında her teyidin nedenini inceler. | Alan gereksinimleri ile mevcut sözleşme karşılaştırılır. D03-5 için eski ve yeni istemci, sunucu, işlem kimliği, tekrar ve geri yükleme birlikte planlanır. |
| 3 · Saha kabulü | Uygulama ve bağımsız inceleme sorumluları aynı klinikte iki farklı amacı sınar. | ENG-B.1 Bring Forward aynı kartı taşır. ENG-UI-C üzerinden farklı amaçla bağımsız başlangıç yalnız bir yeni kök oluşturur. Diğer planlar korunur. Revizyonda takip oluşmaz. Yanıt kaybı işlemi çoğaltmaz. |
| 4 · İşletme profili | MOD-012 sorumlusu kalıcı Genel Bakış geçişini ve 14 alanın bağımlılıklarını inceler. | Kullanılmayan, erişilemeyen ve yetkisiz durumlar ayrılır. Açık işin tamamlanması ve geri açmada borç üretilmemesi sınanır. ENG’den bağımsız ilerleyebilir. |
| 5 · Yardım ve ölçüm | Yardım ve raporlama sorumluları aynı görevde yardım, gösterge ve geri dönüşü sınar. | İlgili akış hazır olduğunda kullanıcı taslağını korur. Yönetici göstergeyle aynı kapsamdaki izinli kayıtlara ulaşır. |
| 6 · Araştırma | Ürün araştırması sorumlusu otomasyon, çevrimdışı kayıt ve entegrasyon adaylarını karşılaştırır. | Mevcut yöntemi aynı görevle ölçer. Süre, tekrar giriş, yanlış seçim ve kayıt kaybını birlikte sunar. Pilot için kapsam ayrıca kararlaştırılır. |

Araştırma hattında rakip ve açık kaynak örneklerini aynı saha görevinde karşılaştır. Tekrar giriş, karar süresi ve hatayı birlikte değerlendir. Model önerisini basit kuralla, çevrimdışı kaydı ilk olarak kayıp yanıtın güvenli çözümüyle, entegrasyonu yetkili elle referansla karşılaştır. Bir adayın araştırılması uygulama veya satın alma kararı oluşturmaz.

## Acceptance cases

Use the [ENG roadmap, steps 6a–6c](../backlog/2026-12-01-flow-001a-eng-a/ENG-yol-haritasi-ve-karar-kaydi.md#8-uygulama-sırası-ve-kabul) for UI scope. The [ENG-B.1 bring-forward command](../../SERVORA_MED_API_DRAFT.md#eng-b1-controlled-bring-forward) can be offered from the customer view. Test its effect separately from [starting an independent routine](../backlog/2026-12-01-flow-001a-eng-a/ENG-UI-uygulama-handoff.md#4-müşteri--döngüyü-tanıma-ve-bağımsız-rutin-başlatma).

Use applicable cases in the owning feature tests. These examples define review targets. No runtime or visual result is claimed here.

| Case | Expected evidence |
| --- | --- |
| ENG-UI-A · Staff declaration and revision | An uncertain or unsaved declaration cannot be submitted. Valid edits survive a recoverable error. A returned submission identifies the requested change. |
| ENG-UI-B · Manager review and approval | Compare the original proposal, the current plan and the selected effect. No decision is preselected. Revision creates no follow-up. A qualifying approval creates one. |
| ENG-UI-C · Customer and independent start (D03-5) | Staff see only permitted customer data. The independent review and start commands require MANAGER or ADMIN. For a distinct purpose, a manager or admin creates one new root. Preserve other plans. Reject duplicates and stale reviews. Test current and proposed inputs separately. Never synthesize a reason or attestation. Verify old receipts, mixed versions, replay and restore before changing the contract. |
| ENG-B.1 Bring Forward · AK-03 | Move the selected follow-up without creating a card. Preserve its identity and the other plan. Remove the old date from future obligations. Explain any acceptance reset. Reject an obsolete selection. Retrying after a lost response has no second effect. |
| Delivery · Record the event | With 10 planned and 6 handed over, never infer delivery of 10, a new shipment of 4 or a warehouse return. Payment cannot confirm the handover. This example does not enable partial fulfillment. |
| Recovery · Retry and access | A lost response reconciles to the original operation. A retry has one effect. Revocation hides protected data. The declarant cannot approve their own historical statement. |
| Installation · Maintain continuity | Unused processes add no new obligation. Open work retains an authorized resolution path. Unavailable data and measured zero remain distinct. |
| Reporting · Trace the metric | Attribute completed work to the assignee at completion. Keep the submission actor separate. Test weekly source selection independently from the live queue. Preserve scope on drill-down and return. |

## UI evidence and PR handoff

Use the existing [UI-009 review](../backlog/2026-12-12-ui-009-standardization-roadmap.md#review-user-effort-in-the-same-four-pr-fields). Preserve [P-14](../backlog/2026-12-03-opnex-ui-pattern-catalog.md), [interaction rules](../../DESIGN.md#decisions-and-user-effort) and the applicable [Connected Workflows UI gate](../features/connected-workflows-ui-acceptance.md). For that gate include the routed AppShell at 320 × 800, 390 × 844, 768 × 1024 and 1440 × 900, 200% text, calibrated 400% reflow and reduced motion. Identify actual versus simulated conditions. Include focus, keyboard, errors, pending state and confirmed outcome where relevant.

| Existing PR field | Include when applicable |
| --- | --- |
| Rule and scope | Role, start, outcome, applicable PHIL ID, accepted decision, UI pattern and affected path. |
| Component and exception | Existing owner, inputs removed or retained, protected evidence, exceptions and compatibility. |
| Tests and visual evidence | Exact revision, commands and results, before/after required fields, repeated entries, confirmations and interactions. For new paths report no baseline. Explain increased effort. |
| Limits | Failed or untested paths, missing devices, unresolved decisions and release status. No success inferred from a green CI run alone. |

## Documentation maintenance

Keep PHIL IDs stable. For each change record the date, source, prior clause, new scope and retained exceptions. Update the owning decision and any affected links. Keep evidence and proposals distinguishable. Review the documentation diff and link targets. Update coordination notes only within the assigned scope.
