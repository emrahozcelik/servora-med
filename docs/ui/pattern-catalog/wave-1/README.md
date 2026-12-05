# OPNEX — Wave 1 pattern cards / visual references

These five schematic illustrations reproduce the review examples discussed with the product owner. They are explanatory documentation, not screenshots, rendered evidence, a production UI, a fixture, or a second design authority. [DESIGN.md Pattern catalog](../../../../DESIGN.md#pattern-catalog) and accepted decisions own the rules. UI-009 and the five card texts were accepted by the product owner on 2026-12-05; these images remain illustrative. Colors, labels, spacing and synthetic records are illustrative; use the current canonical tokens and existing domain/feature contracts. The SVG hex colors are approximations: never copy them into code or CSS. No dimensions, counts, route behavior or new component readiness are established by these images. The full UI-001/UI-003 and applicable feature acceptance gates are unchanged.

## P-05 — Görünüm seçimi ve kontrol şeritleri

![P-05 — Görünüm seçimi ve kontrol şeritleri](p05-view-selection.svg)

Panel sekmeleri ve hızlı filtreler farklı semantik taşır. Örnekteki sayılar sentetiktir; yeni bir veri veya kontrol sözleşmesi değildir.

[Pattern card](../../../../DESIGN.md#p-05--view-selection-and-control-strips)

## P-01 — Aksiyon grupları ve buton yerleşimi

![P-01 — Aksiyon grupları ve buton yerleşimi](p01-action-groups.svg)

Oluşturma örneği mobil sayfa aksiyonudur; masaüstünde New job control sözleşmesi geçerlidir. Kayıt satırı tek kanonik giriş aksiyonu gösterir. Sahip bir taşma (⋮) menüsü henüz olmadığı için çizilmemiştir; izinli satır aksiyonları görünür kalır, menü ancak S3 kanıtı ve sahip onayıyla S5 adayıdır.

[Pattern card](../../../../DESIGN.md#p-01--action-groups-and-command-placement)

## P-02 — Form anatomisi

![P-02 — Form anatomisi](p02-form-anatomy.svg)

Temsili alanlar ve işlem sonucu, bağlam/alanlar/aksiyon sırasını anlatır. Görüşme formunun yeni davranışına, zorunlu preview'a veya mevcut formun taşınmasına karar vermez.

[Pattern card](../../../../DESIGN.md#p-02--form-anatomy-and-decision-surfaces)

## P-03 — Sayfa başlığı ve bağlam

![P-03 — Sayfa başlığı ve bağlam](p03-page-header-context.svg)

MobilTopBar tek görünür başlığı taşır. PageHeader dönüş/ilgili aksiyon bölgesidir; sekmeler onun altında yer alır. Bir satır tercihi okunabilirliğe bağlıdır.

[Pattern card](../../../../DESIGN.md#p-03--page-header-return-and-context)

## P-14 — Operational Workflow Stepper

![P-14 — Operational Workflow Stepper](p14-workflow-stepper.svg)

Korunan imza deseni: mobil kompakt, masaüstü yatay, her ikisi başlığın altında. Görsel mevcut `WorkflowSteps` uygulamasını izler: tamamlanan adımlar accent renkte ve onay işaretli (başarı yeşili değil), mobilde mevcut adım dolu nokta değil halka, bağlantı çizgileri nötr. Dikkat durumu ayrı bir banner değildir; şeridin içinde Delay Amber `!` işaretçisi ve adım adı yerine `Dikkat gerekiyor` metniyle gösterilir. 64rem ve reflow sözleşmesi, aşamalar, erişilebilirlik ve dikkat semantiği değişmez.

[Pattern card](../../../../DESIGN.md#pattern-catalog)

S3–S6, implementation, CI changes, migration and production remain HOLD.
