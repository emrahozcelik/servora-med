# OPNEX — Bilgi tabanı ve araştırma navigasyonu

**Gözlem:** 2026-12-03 · main `bf62b83`.
**Statü:** Bağlayıcı olmayan bilgi/araştırma referansı. Uygulama, migration, aktivasyon veya production yetkisi vermez. Mevcut kabul edilmiş sözleşmeler geçerlidir.

**OPNEX — Bütünleşik Kurumsal Operasyon Yönetim Platformu**  
*Integrated Enterprise Operations Management Platform*

Bu dizin, v1.0 bilgi tabanı dosya mimarisinin açık repo için seçilmiş ilk dilimidir. Özel sohbetler, özgün araştırma arşivleri, ticari fiyatlandırma stratejisi ve ajana özel görev brifleri bu aktarımda yer almaz. Repo görünürlüğü herkese açıktır; draft PR da gizli değildir. Bu kaynaklar yalnız ayrı, yetkili çalışma alanında tutulur. Bu belge bir karar defteri veya kapsam genişletme değildir.

## Okuma sırası

**Güncellik kapısı:** Bu paketteki commit'e sabitlenmiş bağlantılar yalnız gözlem/provenans kanıtıdır. Her yeni görevde önce hedef dalın güncel `main` tabanını, `AGENTS.md`, `DECISIONS.md`, `PRODUCT_REQUIREMENTS.md`, `PRODUCT.md`, `DESIGN.md` ve ilgili feature sözleşmesinin güncel sürümünü oku. Açık PR durumlarını ve gerekirse kod/testleri yeniden doğrula. Daha yeni kabul edilmiş karar varsa eski snapshot uygulanmaz; farkı kaydet ve sahibi belge üzerinden uzlaştır. Tarihsel bağlantı hiçbir zaman güncel otorite değildir.

1. [AGENTS.md §15](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/AGENTS.md#15-document-authority-and-reading-map), [DECISIONS.md](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/DECISIONS.md), [repo belge indeksi](../README.md) ve ilgili feature sahibi. Kod/test gözlenen davranışı, kabul edilen sözleşme beklenen davranışı gösterir.
2. [Marka](../product/brand-and-positioning.md), [ürün stratejisi](../product/product-strategy.md), [modül ve yetenek kataloğu](../product/module-catalog.md), [yol haritası referansı](../product/product-roadmap.md).
3. [Core referansı](../architecture/core/architecture-reference.md), [veri sınırları](../architecture/core/module-boundaries.md), [entegrasyon](../architecture/core/integration-boundaries.md), [olgunluk matrisi](../architecture/core/capability-matrix.md), [Core kabul kapıları](../architecture/core/core-admission-rules.md).
4. [Programlar](programs/README.md), [modül araştırmaları](modules/README.md), [karar uzlaştırma](RECONCILIATION-REGISTER.md), [açık konular](OPEN-DECISIONS.md), [kaynaklar](SOURCE-INDEX.md).
5. [Araştırma yöntemi](agent-research-playbook.md), [rakipler](competitors/README.md), [fiyat](pricing/README.md), [sektörler](industries/README.md), [müşteri ihtiyaçları](customer-needs/README.md), [fırsatlar](product-opportunities/README.md).

## Otorite ve statüler
- En yeni açık ürün sahibi kabulü ürün yönünü belirler; repo dışındaki yeni karar, uygulamadan önce sahibi belgeyle uzlaştırılır. Yeni tarih tek başına kabul veya supersession değildir.
- Araştırma, tasarım merge'ü, kod merge'ü, canlı aktivasyon ve ticari paket ayrı durumlar. Tarihsel Servora Core v1.1 karar sahibi değildir.
- Karar: ACCEPTED / DIRECTION / PENDING_RECORD / RESEARCH_ONLY / DECISION_REQUIRED / SUPERSEDED / REVALIDATION_REQUIRED / OUT_OF_SCOPE.
- Uygulama: OBSERVED_MAIN / MERGED_CODE / MERGED_DOCS / OPEN_PR / DESIGN / NOT_STARTED / UNKNOWN / LIVE_REPORTED / HOLD. Canlı durum bu pakette ölçülmedi.
- Kaynak ve exact ref, gözlem tarihi, statü, sahibi, çelişki ve açık soru her kayıtta bulunmalı. Bir kararın tek kanonik sahibi olmalı. Çelişkiyi raporla, eski ekranı veya davranışı sessizce geri getirme.
- Açık repo için veri sınıflandırması yapılmadan müşteri verisi, ham sohbet, credential, host ayrıntısı, ticari strateji veya özel iş talimatı yazılmaz.

## Dosya mimarisi
`docs/product/`: ürün/marka ve katalog; `docs/architecture/core/`: bağlayıcı olmayan mantıksal Core referansı; `docs/research/`: keşif, program, modül ve kaynak kayıtları; `docs/features/` ve `docs/backlog/`: mevcut feature/dilim sahipleri; `docs/archive/`: mevcut tarihsel kaynaklar, yeni ham kaynak aktarımı ayrı inceleme gerektirir. Kök sahip dosyaları değiştirilmez.
