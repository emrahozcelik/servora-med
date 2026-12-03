# OPNEX modül ve yetenek kataloğu

**Gözlem:** 2026-12-03 · main `bf62b83`; durumlar main `005f62d` ile güncellendi.
**Statü:** Bağlayıcı olmayan bilgi/araştırma referansı. Uygulama, migration, aktivasyon veya production yetkisi vermez. Mevcut kabul edilmiş sözleşmeler geçerlidir.

Envanter, satın alınabilir paket listesi değildir. Kod registry'sinde yalnız **OVERVIEW** ve **MESSAGING** vardır ([registry.ts](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/server/src/modules/installation-modules/registry.ts)). Takvim ayrı mevcut capability; backup, demo ve duplicate comparison da capability alanlarıdır, otomatik ticari modül değildir.

| ID | Alan | Karar / uygulama | Sahip / sınır |
| --- | --- | --- | --- |
| C-01 | Kimlik, oturum, organizasyon, sabit roller (ADMIN/MANAGER/STAFF), audit | ACCEPTED / OBSERVED_MAIN | ARC-002, SEC-001 |
| C-02 | JobCard, genel görev, atama, onay, lifecycle | ACCEPTED / OBSERVED_MAIN | JOB-004…018 |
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
| M-01 | Genel Bakış (OVERVIEW) | ACCEPTED / MERGED_CODE | MOD-002 |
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
| F-13 | Kurulum profilleri ve yeni kurulum runbook'u | DIRECTION / NOT_STARTED | MOD-002/003; [mimari araştırma §5 adım 4](https://github.com/emrahozcelik/servora-med/blob/005f62d93b551b23150b74c6470100ca1a45f0e2/docs/backlog/2026-11-25-core-modules-architecture-research.md#5-önerilen-sıra); ayrı sözleşme |
| F-14 | İşgücü, izin ve mesai | RESEARCH_ONLY | People ve Takvim ayrımı |
| F-15 | CRM fırsat ve portföy | RESEARCH_ONLY | Müşteri/Sale sahipliği |
| F-16 | Numune, kontrol listeleri, kayıtlı görünümler | RESEARCH_ONLY | İş alanına özgü |
| F-17 | Sektörel yapılandırma / birimler | RESEARCH_ONLY | PROD-001; ayrı kapsam |
| F-18 | Dış takvim / rota | RESEARCH_ONLY | Ayrı entegrasyon |
| F-19 | SLA / eskalasyon / çoklu onay | RESEARCH_ONLY | Genel motor yok |
| F-20 | Satın alma, tedarikçi, gider, kasa, tahsilat | DIRECTION / DESIGN | #515; ileri dilimler ayrı |

43 kayıt; F-04…19 (F-13 hariç) aday başlıklar, ayrı modül taahhüdü veya teslim sırası değildir. Ürün kapsamı ve yetki [DECISIONS.md](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/DECISIONS.md) ve [AGENTS.md §15](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/AGENTS.md#15-document-authority-and-reading-map) tarafından yönetilir; production veya güncel runtime doğrulanmadı. [Modül profilleri](../research/modules/README.md), [Core matrisi](../architecture/core/capability-matrix.md).
