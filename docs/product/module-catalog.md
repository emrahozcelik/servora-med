# OPNEX modül ve yetenek kataloğu

**Gözlem:** 2026-12-03 · main `bf62b83`; durumlar main `005f62d` ile güncellendi.
**Statü:** Bağlayıcı olmayan bilgi/araştırma referansı. Uygulama, migration, aktivasyon veya production yetkisi vermez. Mevcut kabul edilmiş sözleşmeler geçerlidir.

**21 Aralık 2026 · [MOD-012](../../DECISIONS.md#mod-012--installation-profiles-and-module-dependencies).**
OPNEX tek abonelikle sunulur. Modül başına ücret alınmaz. [14 satırın (kalıcı Genel Bakış + 13 alan) hedef
davranışı ve F-13 yol haritası](../features/mod-012-installation-profiles.md)
işletme tercihlerini, yetkiyi ve veri sahipliğini ayırır. Aşağıdaki tarihli
katalog mevcut operatör anahtarlarının veya ücretli paketlerin listesi değildir.

**13 Aralık 2026 · C-02 ve kurulum kontrolleri.** İlk gözlemde
`OVERVIEW` ve `MESSAGING` vardı. [Teknik kayıt sistemi](../../server/src/modules/installation-modules/registry.ts)
artık `PAST_MEETING_RECOVERY` ve `JOB_OUTCOME_REVIEW` kontrollerini de içeriyor.
[MOD-007](../../DECISIONS.md#mod-007--jobcard-ownership-and-r4-boundaries)
PM ve V3'ü C-02 içinde tutar. Kayıt sayısından satın alınabilir paket sayısı
çıkarılamaz. Takvim kapalıyken de Core personel doluluğunu denetler.
Yedekleme ve mükerrer müşteri karşılaştırması kendi sözleşmelerine tabidir.
Diğer satırlar yukarıdaki tarihli gözlemi yansıtır.

| ID | Alan | Karar / uygulama | Sahip / sınır |
| --- | --- | --- | --- |
| C-01 | Kimlik, oturum, organizasyon, sabit roller (ADMIN/MANAGER/STAFF), audit | ACCEPTED / OBSERVED_MAIN | ARC-002, SEC-001 |
| C-02 | JobCard, genel görev, atama, PM, V3, onay ve yaşam döngüsü | ACCEPTED / OBSERVED_MAIN | JOB-004…018, MOD-005…007 |
| C-03 | Planlama, doluluk, müsait saat | ACCEPTED / MERGED_CODE | SCH-001 / #510 |
| C-04 | İşlem güvenliği, idempotency, concurrency | ACCEPTED / OBSERVED_MAIN | ARC-001 |
| D-01 | Müşteri ve Contact | ACCEPTED / OBSERVED_MAIN | ARC-003, CRM-S2-001 |
| D-02 | Ürün kataloğu | ACCEPTED / OBSERVED_MAIN | DOM-004; stok değil |
| D-03 | Saha görüşmesi, ziyaret, demo, eğitim, takip | ACCEPTED / OBSERVED_MAIN | DOM-007, JOB-008/009 |
| D-04 | Satış ve bağlı teslim | ACCEPTED / MERGED_CODE | SALE-001/002; SALE-003 kabul, 3.1A #590 merged; B/C HOLD |
| D-05 | Ürün teslimatı ve teslim amaçları | ACCEPTED / OBSERVED_MAIN | DOM-001, DELIVERY-QTY-001 |
| D-06 | Personel, profil, offboarding | ACCEPTED / OBSERVED_MAIN | U3-A, SOF |
| D-07 | Operasyon raporları | ACCEPTED / OBSERVED_MAIN | DOM-006, REPORT-002, OVR-7 |
| D-08 | Haftalık rapor | ACCEPTED / OBSERVED_MAIN | WR-WEEK; #519 refactor açık |
| D-09 | Müdahale Merkezi / RESCUE | ACCEPTED / MERGED_CODE; HOLD | JOB-010…018; #583 read API, #589 UI |
| M-01 | Genel Bakış (OVERVIEW) | Kalıcı ana ekran kararı kabul edildi. Geçiş bekliyor. | [MOD-012](../../DECISIONS.md#permanent-overview-amendment) · MOD-002 anahtarı mevcut kodda |
| M-02 | Mesajlaşma (MESSAGING) | ACCEPTED / MERGED_CODE | MOD-004 |
| M-03 | Takvim | ACCEPTED / OBSERVED_MAIN | SCH-001, registry geçişi ayrı |
| S-01 | Bildirim, Web Push, realtime | ACCEPTED / OBSERVED_MAIN | MOD-004; kanal |
| S-02 | Yedekleme, restore, demo, operatör | ACCEPTED / OBSERVED_MAIN | OPS, MOD-002; işletim |
| S-03 | Mükerrer müşteri karşılaştırması (4A) | ACCEPTED / MERGED_CODE; runtime UNKNOWN | CRM-S4A-001 |
| G-01 | Müşteri 2.0 | DIRECTION / DESIGN | CRM, ENG; ayrı kararlar |
| G-02 | Takvim 2.0 | DIRECTION / DESIGN | SCH-001; yeni özellik ayrı |
| G-03 | Connected Workflows | ACCEPTED parçalar / MERGED_DOCS + CODE | #580–583, #586; ilgili dilimler HOLD |
| G-04 | Operasyon analitiği / REPORT-FLOW | ACCEPTED parçalar / MERGED_CODE + DESIGN | JOB-018; #583 API, #589 UI |
| F-01 | Depo / Stok | DIRECTION / OPEN_PR | [#517](https://github.com/emrahozcelik/servora-med/pull/517) |
| F-02 | Bakım ve Teknik Servis | DIRECTION / OPEN_PR | [#516](https://github.com/emrahozcelik/servora-med/pull/516) |
| F-03 | Ön Muhasebe / Ticari Belgeler | DIRECTION / OPEN_PR | [#515](https://github.com/emrahozcelik/servora-med/pull/515) |
| F-04 | Lojistik / dağıtım / filo | RESEARCH_ONLY | Ayrı problem kanıtı |
| F-05 | Müşteri / bayi portalı | RESEARCH_ONLY | Yeni dış aktör yetki sınırı |
| F-06 | ERP / dış entegrasyon | RESEARCH_ONLY | MOD-001; dar sözleşme |
| F-07 | Kalite / uyum | RESEARCH_ONLY | Gerçek sektör ihtiyacı |
| F-08 | Garanti / servis sözleşmeleri | RESEARCH_ONLY | #516 gelecekteki dilimler |
| F-09 | Teslimat kanıtı / doküman | RESEARCH_ONLY | İş bağlamına özgü |
| F-10 | Offline / senkronizasyon | RESEARCH_ONLY | Komut ve çakışma güvenliği |
| F-11 | Gelişmiş analitik / dışa aktarma | RESEARCH_ONLY | Operasyon/finans ayrımı |
| F-12 | AI destekli operasyon | RESEARCH_ONLY | İnsan kontrolü |
| F-13 | Kurulum profilleri ve yeni kurulum runbook'u | DIRECTION / DESIGN | [MOD-012](../features/mod-012-installation-profiles.md) · MOD-002/003, [mimari araştırma §5 adım 4](https://github.com/emrahozcelik/servora-med/blob/005f62d93b551b23150b74c6470100ca1a45f0e2/docs/backlog/2026-11-25-core-modules-architecture-research.md#5-önerilen-sıra); ayrı sözleşme |
| F-14 | İşgücü, izin ve mesai | RESEARCH_ONLY | People ve Takvim ayrımı |
| F-15 | CRM fırsat ve portföy | RESEARCH_ONLY | Müşteri/Sale sahipliği |
| F-16 | Numune, kontrol listeleri, kayıtlı görünümler | RESEARCH_ONLY | İş alanına özgü |
| F-17 | Sektörel yapılandırma / birimler | RESEARCH_ONLY | PROD-001; ayrı kapsam |
| F-18 | Dış takvim / rota | RESEARCH_ONLY | Ayrı entegrasyon |
| F-19 | SLA / eskalasyon / çoklu onay | RESEARCH_ONLY | Genel motor yok |
| F-20 | Satın alma, tedarikçi, gider, kasa, tahsilat | DIRECTION / DESIGN | #515; ileri dilimler ayrı |

43 kayıt; F-04…19 (F-13 hariç) aday başlıklar, ayrı modül taahhüdü veya teslim sırası değildir. Güncel kararlar için [DECISIONS.md](../../DECISIONS.md) ve [AGENTS.md §15](../../AGENTS.md#15-document-authority-and-reading-map) geçerlidir. Bu katalog canlı kurulum durumunu göstermez. [Modül profilleri](../research/modules/README.md), [Core matrisi](../architecture/core/capability-matrix.md).
