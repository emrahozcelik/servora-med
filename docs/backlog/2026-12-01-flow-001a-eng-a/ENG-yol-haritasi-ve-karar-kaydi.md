# ENG — Yol haritası, karar kaydı ve uygulama handoff

**20 Aralık 2026 · ENG-1–3 ve A2.2 hazırlığı ana dalda.** [ENG-A2.2-A](ENG-A2.2-uygulama-baslangic-plani.md) taslak incelemede. 088 ve V11, V5b profil v2 ile eşleşir. [ENG Space](https://chatgpt.com/space/page_4553d07873e4819190a4b33c4e656aa5) koordinasyon kaydıdır. Bu belge merge, migration, dağıtım veya aktivasyon izni vermez.

## Bağımlılık haritası

Revizyon 2 sırası A · DB koruması ve profil v2 → B · taslak ve teyit → C · gönderim → D · yönetici kararı ve devir → E · bütünleşik testler. Kesikli çizgiler paralel işlerden beklenen kararları gösterir.

```mermaid
flowchart TD
    base["Hazır · ENG-A1, ENG-PRE, #596 ve PM/V3 Core"] --> schema["ENG-1 · Şema ve katalog · Tamamlandı"]
    schema --> reader["ENG-2 · Sürümlü okuma ve geri yükleme tamamlandı"]
    reader --> profile["ENG-3 · V5b ve BR7 izole kabulü tamamlandı"]
    profile --> history["ENG-A2.2 · Hazırlık tamamlandı · A taslak incelemede"]
    history --> cycle["ENG-B.1 · Rutin ve takip kararları"]
    design["#692 · AK-03 teknik incelemesi"] -.-> cycle
    cycle --> ui["ENG-UI · A Personel → B Yönetici → C Müşteri"]
    ui --> accept["ENG-ACCEPT · Bütünleşik kabul"]
    accept --> rehearsal["BR5 · Resmî paketle izole prova"]
    rehearsal --> access["V5b · Ayrı aktivasyon ve etkin yetki doğrulaması"]
    access --> launch["Genel form ve tarihçe yazıcısı için açılış kararı"]
    observation["B1 · 11–24 Aralık gözlemi"] --> measure["25 Aralık · İlk değerlendirme"]
    measure -.-> baseline["Başlangıç ölçümünün kabulü"]
    baseline -.-> launch
    baseline -.-> pilot["AK-01 ve AK-08 · Ayrı pilot kararı"]
```

B1 gözlemi, #692 incelemesi ve genel R4 çalışmaları A2.2 planlamasıyla paralel yürür. Harita korumalı yazımın açılışına kadar olan sırayı gösterir. [OPNEX yol haritası](../2026-12-09-opnex-roadmap/README.md) Faz 3–4 uyarınca, gerekiyorsa uyumlu bir hazırlık sürümü ayrı onayla daha önce yayımlanabilir. Bu sürümde genel form ve korumalı yazım kapalı kalır.

## 1. Amaç ve ürün ilkeleri

OPNEX personelin işini hazırlayan, yönlendiren bir iş partneri olmalıdır; yeni takip yükü, baskı veya kişi puanı üretmemeli. Yönetici iş, müşteri, ürün ve personel bağlamını kolay izlemeli; personel günlük, haftalık ve aylık işini anlayabilmeli. Saha geri bildirimi: takip işlerinin sık reddedilmesi/yeniden değerlendirilmesi iyileştirme hedefidir; ölçülmeden oran ve neden atfetme. Gerekli insan kararı, gerçek saha kanıtı ve ticari veri bütünlüğü korunur.

ENG-A görüşme beyanı, gerçekleşme, sonuç, niyet, sürümlü okuma ve değişmez gönderim/karar geçmişi; ENG-B rutin döngü kimliği, yönetici kararı ve gerçek takip planı; ENG-UI mevcut JobCard yüzeyleri ve ENG-ACCEPT bütünleşik kabul. Yeni CRM/ERP, genel karar motoru veya görev sistemi değil. RESCUE/JOB-010/JOB-018, PM, V3, SALE-002/003, PEOPLE, takvim ve rapor temelini yeniden yazma.

## 2. Güncel taban ve gerçekleşme

[Ana dal e6fd9292](https://github.com/emrahozcelik/servora-med/commit/e6fd929249a164e3d0ba034b7d5212ccab94c405) · [CI](https://github.com/emrahozcelik/servora-med/actions/runs/50542892131) ilk denemede PostgreSQL istemcisi kurulurken durdu. İkinci deneme 20 Aralık 09.09 TSİ’de tamamlandı. 12/12 iş geçti ve aynı commit için yayın paketi üretildi. [Son doğrulanan dağıtım](https://github.com/emrahozcelik/servora-med/actions/runs/50503651399) 19 Aralık’ta `74b95e51` sürümüne yapıldı. #782 ve #785 bu sürümde yok. Son oturumda V5b ve tarihçe yazıcısı kapalıydı. Bu güncellemede canlı sistem sorgulanmadı.

### 14–15 Aralık · B1 ölçümü için tarihsel yayın kaydı

[Main fa96fed346730c41ac6939112733b8d502a67c26](https://github.com/emrahozcelik/servora-med/commit/fa96fed346730c41ac6939112733b8d502a67c26); [main CI 49375656014](https://github.com/emrahozcelik/servora-med/actions/runs/49375656014) 10/10 PASS (platform PG ve release-package dahil). [Deploy 49386191030](https://github.com/emrahozcelik/servora-med/actions/runs/49386191030) 14 Aralık 20:37:54 UTC / 23:37:54 TSİ; aynı SHA, önceki a8e849bb, 3 migration, browser smoke/postdeploy backup/observation PASS. Bu GitHub yayın kanıtı; 15 Aralık ayrıca canlı DB/rol/flag/restore ölçümü yapılmadı.

### 20 Aralık · Teslim durumu

| Dilim | Durum |
| --- | --- |
| RESCUE ve bağlı iş temel akışları | Kabul edilmiş mevcut temel (#571/#589 ve hardening). |
| ENG-A1 | #567 drawer tamamlandı. |
| ENG-PRE | #584 tekli/çiftli rezervasyon ve özgün replay tamamlandı. |
| ENG-A2.1 ve ENG-1 | [#706](https://github.com/emrahozcelik/servora-med/pull/706) ile 087/V10 ana dalda. Fiziksel tasarım #665 Rev.4.6. |
| ENG-2 | [#723](https://github.com/emrahozcelik/servora-med/pull/723) sürümlü okuma ve [#724](https://github.com/emrahozcelik/servora-med/pull/724) geçmişin geri yükleme kontrolleri tamamlandı. |
| ENG-3 | [#770](https://github.com/emrahozcelik/servora-med/pull/770) yetkiler, [#772](https://github.com/emrahozcelik/servora-med/pull/772) profil, [#774](https://github.com/emrahozcelik/servora-med/pull/774) geçiş ve [#782](https://github.com/emrahozcelik/servora-med/pull/782) BR7 format 2 kabulü tamamlandı. |
| ENG-A2.2 | [#785](https://github.com/emrahozcelik/servora-med/pull/785) makbuz yetkisi ve tarihsel V1 süre kuralları tamamlandı. Profil v2 ve yazıcı bekliyor. |
| ENG-B.1 | #580 tasarım main'de, #692 ek tasarım açık draft. |
| ENG-UI | #581 handoff main'de, genel ENG formu henüz kabul edilmedi. |
| BR5 / platform | #596 hazırlık main'de; gerçek split-role ve final operasyon kabulü ayrı. |
| PM/V3 | 082–086 ve MOD-011 Core ana dalda. |
| ENG-ACCEPT | Bekliyor. |

[Migration kataloğu](../../../server/src/db/migrations) ve [platform-access.ts](../../../server/src/db/platform-access.ts) gerçek kaynak:

| Migration | Marker | İş |
| --- | --- | --- |
| 078 | V1 | Satış teslimat denemesi |
| 079 | V2 | Satış teslimat yazıcısı |
| 080 | V3 | DEMO-RETIRE |
| 081 | V4 | Avatar |
| 082 | V5 | PM |
| 083 | V6 | V3 |
| 084 | V7 | V3 sürekliliği |
| 085 | V8 | Sonuç geri çekme incelemesi |
| 086 | V9 | Takip geri çekme |
| 087 | V10 | ENG-1 görüşme geçmişi |

087/V10 mevcut tabandır. Yeni numarayı uygulama gününde katalog ve migration geçmişinden belirle. V5b profil sürümü ile katalog sürümünü ayrı doğrula. Eski SQL dosyalarını değiştirme.

## 3. Tarihli kararlar ve diğer oturumlarla uzlaştırma

| Tarih / kaynak | Karar ve gerçekleşme |
| --- | --- |
| 26 Kasım · MOD-001–004, #522 | Core ve opsiyonel modül ayrımı, ortak registry; ilk Connected Workflows taslağı tarihsel, tüm dal yeniden uygulanmaz. |
| 1–2 Aralık · #558/#577, FLOW-001/A | K1–K4, D03-1–6, gerçekleşme/sonuç/niyet ayrı; ek takip önermemek bitiş değil; gerekçeli bitiş ayrı; telefon sınırı. |
| 2–3 Aralık · #578–581/#584/#592 | Immutable snapshot ve kapanış, A/B/C, 027/044/049, UUID/membership, sürümlü okuma, mevcut drawer; tasarım rev.3 ve replay altyapısı. |
| 5–9 Aralık · BR5 #596 ve #648 | V5a/V5b K2 ayrımı. Test → PR → CI → merge → main CI → ayrı deploy. Merge için production-only exact PR deploy veya özel lab imza/paket sistemi icat edilmez. Final entegre ops kabulü ayrı. |
| 8–9 Aralık · Connected Workflows Durumu / ENG Space §8–10 | AK-01–10 fikir havuzu; mevcut işi bitir, yeni ürün alanına geçme; kabul edilmiş kapsam ve adaylar ayrı. |
| 10 Aralık · #657/#659 | B1 11–24 Aralık, 25 Aralık ayrı sorgu onaylı ilk değerlendirme; genel yayın ambargosu yok; ENG paralel. |
| 10–12 Aralık · #658/#661/#662/#665/#671 | PM geciken yöneticiye rağmen gerçekleşmiş görüşmeyi aynı kartta sonuçlandırır, V3 uygun istisnaları gerçek kanıtla normal akışa döndürür. Haftalık raporla çözme fikri iptal. |
| 12–13 Aralık · #674–677 MOD-005/006 | Ürün aktivasyonu uygulama sorumluluğuna taşındı; PM/V3 geçici runtime kontrolleri. |
| 13 Aralık · #680/#682/#683/#684/#686/#687/#689/#691 | MOD-007–011 Core PM/V3, R4 altyapı/kurtarma; mevcut bridge ile teknik switch'leri emekliye ayır, geçmişi koru; #695 kapanış docs PR'ı açık. |
| 13–14 Aralık · ENG Space §0/§3.1 ve #692 | ENG-1 kodlama GO; mevcut takip keşfi/öne alma, personel zaman tercihi ve yönetici revizyonu ürün yönü kabul. #692 teknik tasarım önerileri ayrı inceleme. |
| 14 Aralık · #696 ve teslimat incelemesi | V3 bildirim, olumsuz yanıt ve teyit düzeltmeleri; kısmi teslimat ayrı DELIVERY-001; geniş mutabakat önerisi iptal. |
| 14–15 Aralık · #694/#697/#699/#701 | UI-009 P-04/P-06/P-07/P-08 main'de, eski arayüz baseline'ına dönme. |
| 15 Aralık · ENG-1 öncesi kod değerlendirmesi | V3 (083–086) `servora_guard` şemasını, guard envanterini ve restore reseal'ini kurdu. ENG-1 bunları sıfırdan kurmaz, genişletir. K-ENG1-1 tarihçe yetkisi (runtime'a SELECT/INSERT), K-ENG1-2 ENG kısıt/indeks özeti ve K-ENG1-3 ENG-1/ENG-2 sınırı [başlangıç planı §2.1](ENG-A2.1-uygulama-baslangic-plani.md#21-v3-altyapısı-ve-eng-1-kapsam-kararları-15-aralık-2026)'dedir. |

Bu kararların dayanakları arasında [FLOW denetimi](FLOW-001A-ENG-A.md), [D03](ENG-B-D03-karar-paketi.md), [fiziksel rev.4.6](ENG-A2.1-fiziksel-sema-ve-restore.md), [OPNEX yol haritası](../2026-12-09-opnex-roadmap/README.md), [BR5 Space](https://chatgpt.com/space/page_3924327b97f48191a47b676b77bb87a9), [R4 karar geçmişi](https://chatgpt.com/space/page_5a6cef4cc9f081918f5bc4b420160ea0), [R4 kapanış kaydı](https://chatgpt.com/space/page_14bcdbda5044819195c31b11972636ab), [DECISIONS](../../../DECISIONS.md) ve [PM](PM-past-meeting-recovery-contract.md) yer alır. Önceki oturumların geri getirilebilen kararları ve ENG Space §8–10 AK özeti kullanıldı. 8 Aralık dış inceleme dosyasının tüm revizyonları ayrıca karşılaştırılmış değildir.

## 4. Kanonik ürün semantiği

### Görüşme ve karar

Personel: atandı → kabul edildi → uygulanıyor → görüşme beyanını kaydet → kayıtlı sürümden server değerlendirmesi → gerekiyorsa rutin plan etkisini teyit → kontrole gönder → yönetici kararı. P-14 yaşam döngüsü göstergesi form sihirbazı değildir. Gerçek temas, zaman, görüşülen kişi, ticari sonuç, takip niyeti ve yönetici kararı ayrı. K1 HELD kanonik alanları; NOT_HELD geçerli yapılandırılmış neden ve özet, gerçek zaman/kişi/ticari sonuç boş. OTHER açıklama gerektirir; amaç, sonuç ve neden ayrı. Kaydetme yeni 027 commit'i, çocuk kart veya takvim rezervasyonu değil. Teyit kayıtlı sürüm ve bağlama bağlı; değişen bağlamı submit'te doğrula. İlk müşteri ziyareti fiziksel; telefon yalnız uygun takip/sipariş teyidi sınırında, kaçış yolu değil. Telefon isteğinden sessizce saha işi üretme; FLOW-C kanal temsili kararından önce otomatik telefon önerisi yok. Satış, teslimat ve gerçek görüşme ayrı kanıtlar.

### D03-1–6

| Durum | Kabul edilmiş davranış |
| --- | --- |
| DECISION_PENDING | Rutin devamda açık tarih veya 7 gün hedef; niyet boşsa etki göster/teyit. |
| INTERESTED | Teyitli rutin devamda 14 gün hedef; müşteri tarihi ayrı; ilgi satış/randevu kanıtı değil. |
| NOT_HELD | Geçerli neden, 7 gün hedef; gerçekleşmiş başarısız görüşme sayılmaz. OTHER bitiş değil. |
| Sonlandırma | Ayrı gerekçeli talep ve yönetici kararı; kabul yalnız ilgili döngüyü kapatır, ret geçerli devam planı ister. |
| Eğitim/PRODUCT_DEMO | Ek ihtiyaç yoksa takipsiz tamamlanabilir; tek seferlik FOLLOW_UP rutin üye değil. Yeni rutin ayrı yetkili kök. |
| Zaman sözü | Personel beyanı, submit önerisi, yönetici kararı, oluşan takip ayrı; müşteriyle kesinleşmiş zaman ile tercih ayrı. #692 genişletir. |

Rutin CUSTOMER_VISIT/FOLLOW_UP'ta “Bu görüşmeye özel ek takip önermiyorum” geçerli HELD ve gerekçeli NOT_HELD'de yöneticiye gider. Seçim başlangıçta boş: rutin planla onay (INTERESTED 14 gün, DECISION_PENDING/NOT_INTERESTED/OTHER/NOT_HELD 7 gün), farklı geçerli tarihle onay (ikisinde bir halef) veya gerekçeli revizyon (çocuk yok, döngü açık). Geçerli plan yoksa sahte başarı yok; manuel plan veya revizyon. Tarihsiz tur atlama ve otomatik END_CYCLE yok. JOB-009 mevcut yetkili iptal/ikame/bitiş yolu ayrı. 7/14 uygunluk hedefi, kesin randevu değildir. D03 değişen JOB-008 kuralını uygulama PR'ı DECISIONS ve testlerle kaydeder.

### A/B/C, replay ve döngü

A özgün submit + o andaki 027; B karar anındaki geçerli değerlendirme; C gerçekten commit edilen karar/plan/çocuk, ilk başlangıç/bitiş sonraki revizyondan bağımsız. APPROVE dışı B/C boş. Kapanış doğru snapshot ve özgün kanıt ucuna bağlı. 044 kapsam, 049 tekli/çiftli rezervasyon, özgün makbuz ve hash; replay yeni pair routing'inden önce. Değişmeyen eş satış katılımcısına sahte activity yok. Bir açık snapshot, iki yönlü zincir küme eşitliği, kanonik teyit digest'i, offboarding ve atomik rollback [rev.4.6 §2–6/§11](ENG-A2.1-fiziksel-sema-ve-restore.md) uyarınca korunur. Kayıplı eski istemci tipli submit/approve yapamaz, salt legacy sözleşmesi sürer.

ENG-B.1: yeni rutin kök, kanıtlı rutin üye, tek seferlik, UNKNOWN_LEGACY. UUID ilk başarılı rutin etkide, membership ayrı, bir ACTIVE güncel üye. ACTIVE uç doğrudan INVALIDATE ile terminal bırakılamaz. Aynı müşteride implant rutini ve cihaz eğitimi bağımsız; müşteri ID/metin benzerliği amaç eşitliği değil. Sahte geçmiş/membership yok, modern bozuk veri legacy muafiyeti değil. Yetkili bağımsız kök ayrı komut; manuel devir ve yerinde dönüştürme ilk sürüm dışı.

### PM/V3 ve satış/teslimat

PM yalnız gecikmiş, ilgili talep/beyanlı ACCEPTED SALES_MEETING kurtarması; actual kabul ile istek arasında, sahte START ve LATE_SUBMISSION 1 üretmez; bağlı satış mevcut akışta. V3 uygun hiç kabul edilmemiş/önceki çevrim istisnalarını gerçek kanıtla çözer; ödeme fiziksel teslimat değildir. T1/T2/E1 ve gecikmiş G vakalarını mevcut kanıtla koru; iş yapılmışsa genel ret/yeniden açma ile sahte faaliyet üretme. Müşteri teyidi yönetici beyanıdır, bağımsız fiziksel doğrulama değil. #696 bildirim/realtime, olumsuz yanıt ve yönetici çözümünü koru. 082–086 sözlükleri, teklif, geri çekme, onay ve rapor anlamına regresyon yok. Haftalık raporla istisna çözümü iptal.

## 5. ENG-B / AK-03 — takip keşfi, öne alma ve zaman tercihi

[#692](https://github.com/emrahozcelik/servora-med/pull/692) · [exact tasarım 7178bfb](https://github.com/emrahozcelik/servora-med/blob/7178bfb8d4136b4382aea1ab2d76ba15bced722c/docs/backlog/2026-12-01-flow-001a-eng-a/ENG-B-follow-up-planning.md) · 15 Aralık açık draft; iki doküman P2 düzeltildiği raporlanmış, FP-01–FP-16 planlı, runtime/PG/browser NOT RUN. Bu belge #692'yi birleştirmez veya ayrıntılı sözleşmesini çoğaltmaz.

**Kabul edilen ürün yönü:** Müşteri seçilince açık takipleri bul, “X tarihinde planlanmış takip var, öne almak ister misiniz?” sor. Birden fazla adayda tarih/amaç/sorumlu ile seçim. Öne alma seçilirse bilinen iş oluşturma deneyimi ve tür seçimi; ayrı ihtiyaçta normal ayrı iş. 20 gün sonraki plan 15. günde öne alınıyorsa aynı ihtiyaca eski tarihte ikinci yükümlülük kalmaz. Yeni takipte sistem önerisi hazır, farklı zaman için yapılandırılmış gerekçe; yönetici gerektiğinde değiştirir. PM/V3 tarzı kısa bağlamsal form, yeni bağımsız yüzey yok.

**Teknik öneri, ayrı kabul gerekir:** Uygun başlamamış mevcut kart ID'si, kaynak/döngü üyeliği korunarak atomik plan değişikliği; keşif ile işlem yetkisi ayrı, okunamayan detay/sayı yok. Calendar kapalıyken Core plan/doluluk geçerli, tarih ufku keyfî daraltılmaz. Farklı amaç ayrı; tür uyumluluğu ve personelin kendi başlamamış takibini öne alma yetkisi JOB-010 ile açık karara bağlanacak. Başka personel, başlamış/terminal kart ve teklif kurtarma mevcut yetkili yolda. Sahte ACCEPT/START/APPROVE yok. Daha erken geçerli zaman, version/idempotent komut, eski/yeni plan, teklif/rezervasyon/audit/receipt tek commit; yarışta 409, ikinci kart yok. Genel PATCH ile üyelik/amaç değiştirme yok.

**Zaman:** Gösterilmiş kayıtlı sürümün server önerisi, personel tercihi/nedeni, submit snapshot, güncel hesap, yönetici kararı ve oluşan takip ayrı. Öneriyi kullanırsa gerekçe yok. Taslak nedenler: müşteri farklı tarih istedi, müşteri uygun değil, değerlendirme bekleniyor, personel programı, rota planı, erken takip, diğer (açıklama). Sözlük ve komut/şema öneri. Geçerli öneri yoksa taslağı kaydet/evaluate, client tarih tahmin etmez. Gerekçe gösterilen öneriye bağlı, geç onay eski tercihi ezmez; müşteriyle kesinleşmiş zaman değişince yeni teyit varsayılmaz. Takipsiz bitebilen işte tarih zorunlu değil. Çocuk normal yönetici onayında oluşur.

**#692 incelemesinde sonuçlandırılacak kararlar**

| Karar | İlgili teslim | İncelemede kullanılacak örnekler |
| --- | --- | --- |
| Hangi amaç ve iş türleri aynı takipte kalabilir? | ENG-B.1 kapsamında kimlik, kaynak bağı ve döngü üyeliği | FP-01–04 · Aynı ihtiyacı öne alma, birden çok aday ve ayrı eğitim/teslimat |
| Personel kendi başlamamış takibini hangi koşullarda öne alabilir? | ENG-B.1 ile JOB-010 yetki sınırı | FP-05–06, FP-12–13 · Başka sorumlu, müşteri değişimi, güncelliğini yitiren aday ve erişim |
| Hangi gerekçeler saklanacak, komut veya şema değişikliği gerekecek mi? | D03-6, A2.2 ve UI-A/B için öneri sürümü, tercih, müşteri teyidi ve nihai plan | FP-07–10 · Farklı zaman, geç onay, dolu saat ve yalnız onayda takip oluşturma |

Bu kararlar ENG-1 şemasını genişletmez. İlgili dilimlerdeki kanıtlar ENG-ACCEPT’te [FP-01–FP-16](https://github.com/emrahozcelik/servora-med/blob/7178bfb8d4136b4382aea1ab2d76ba15bced722c/docs/backlog/2026-12-01-flow-001a-eng-a/ENG-B-follow-up-planning.md#8-acceptance-scenarios--implementation-evidence-required) ile birlikte doğrulanır. FP-11 ve FP-14–16, eşzamanlı işlem ve tekrar, rutin kararları, geri alma, eski istemci ve yedi arayüz modunu kapsar. Teknik kabul ve birleştirme ayrı kararlardır.

## 6. MOD-005–011, R4, BR5

[MOD-007/009/011](../../../DECISIONS.md#mod-011--retiring-pm-and-v3-operator-controls) son karardır. PM ve V3 kalıcı Core JobCard; ayrı ticari modül veya kalıcı switch değil. [#691](https://github.com/emrahozcelik/servora-med/pull/691) komut zamanı modül okumasını/operator mutation'ı kaldırdı; tarihsel state/version/audit, restore ve geçiş denetimi korunuyor. Assignment window ve lateness prerequisites korunur. [MOD-011 runbook](../../operations/mod-011-core-admission.md) ve açık [#695](https://github.com/emrahozcelik/servora-med/pull/695) kapanış kaydı. Eski MOD-005/006 PM/V3 aç-kapat talimatı Core sürüm için geçerli değil.

- Yalnız gerçekten opsiyonel modüller (Genel Bakış/Mesajlaşma) mevcut operator registry, versioned state ve atomic audit. Her yeni kabiliyet switch değil. Calendar kapalı olsa da Core doluluk; JOB-010/OVR-6 sürekliliği korunur. Sessiz cascade, env fallback ve audit silme yok.
- R4 kritik altyapı config, DB/host kimliği, host mutual exclusion, forward recovery; BR7 backup/restore. Full env baseline ve gerçek host readiness korunur. Ürün state'i R4 girdisi değil; per-feature root/SSH/reseal/nonce/restart zinciri yok. MOD-008 read-only readiness, MOD-010 risk bazlı BR7.
- Normal [OPS-DEPLOY-002](../../operations/production-deployment.md): test/PR/review, exact CI, merge, main CI/release-package, ayrı environment onayı, backup, ordered-prefix/migration izni, health/smoke/observation. Zero migration tek başına rollback güvenliği değil, önceki binary persisted state/schema/audit ile uyumlu olmalı. Gerçek host değişikliği ve kesilmiş işlem kurtarma ayrı.
- **ENG-3 V5b gerçek DB yetki/guard korumasıdır**, ürün anahtarı değil. Rev.4.6 §7.3 pending/active, role/ACL, restore seal ve release/ledger kimliğini koru. §7.3/10 rebind uygulama yöntemi MOD-007/008 ve normal deploy ile ENG-3'te uzlaştırılacak: yeni per-feature R4 zinciri veya her normal release için elle root onayı üretme; fail-closed korumayı gevşetme. Bu açık teknik konu ENG-1 şema hazırlığını engellemez.
- #596 platform hazırlığı ve mevcut BR7 exact restore kanıtını kullan. ENG sonrası ilgili korumalı deploy/hotfix/restore/abort/forward recovery/izinli rollback/reboot/reseal provası resmî main paketiyle, gerçek bağımlılığa uygun izole ortamda. Önceki NOT RUN'u PASS sayma; bütün BR5-R2 kapanmadan ENG başlatılmaz kapısı yok. [BR5 yol haritası](../../operations/backup-recovery/br5-recovery-roadmap.md), [platform erişimi](../../operations/platform-db-access.md). Production DB/aktivasyon/cutover/restore ayrı yetki.

## 7. Öneri ve tartışma havuzu

[OPNEX yol haritası](../2026-12-09-opnex-roadmap/README.md) Faz 2–3 ve §5, 8 Aralık fikir havuzundan üç dar senaryoyu ENG kabulüne aldı. AK-03’ün aynı amaçta açık plan kontrolü ENG-B.1’e, revizyonda değişen alanın gösterimi (AK-05) UI-A’ya, yöneticinin öneri ile nihai kararı karşılaştırması (AK-06) UI-B’ye aittir. #692’nin teknik önerileri §5’te ayrı değerlendirilir. Ek özetler ve yeni ölçüm araçları için uygulama onayı verilmedi.

| Aday | Öneri / kapsam sınırı |
| --- | --- |
| AK-09 | Gerekçeli ret/revizyon, yanlış amaç/tarih/mükerrer plan; JOB-018 ve ENG kimliği, kişi puanı yok. |
| AK-01 | Bekleyen işe bağlamsal yardım; mevcut Core/RESCUE, ayrı B1 sonrası pilot; gönderildi/okundu/kabul ayrı, expiry iptal değil. |
| AK-08 | Bildirim olay anı ve güncel durum farkı; ayrı B1 sonrası pilot, kanonik detay; yeni bildirim ailesi/sessiz saat yok. |
| AK-02 | RESCUE doğru bağlam, aday/slot karşılaştırması; yeni karar motoru yok. |
| AK-04 | Bugün/hafta/ay hazırlık özeti; dar read-only Genel Bakış/takvim, yeni rota optimizasyonu yok. |
| AK-07 | Gerçek eksik bağlı sonraki adım; isteğe bağlı teslim veya onay bekleyen child yokluğu hata değil. |
| AK-10 | Önceden yetkilendirilmiş dar rutin yürütme; gelecekte ayrı yetki kararı, zorunlu onay değişmez. |

**Reddedilen/ertelenen:** otomatik END_CYCLE, varsayılan yönetici seçimi, tarihsiz tur atlama, uydurma legacy geçmişi, aynı müşteri diye rutin birleştirme, genel PATCH üyelik taşıma, ilk ziyareti telefonla ikame, haftalık rapor PM çözümü, sahte START/receipt/teslimat, her kabiliyete root aktivasyon aracı, genel karar/görev motoru. Kısmi teslimat 10/6 ve DA-P1-01/02 ayrı [DELIVERY-AUDIT-001](../../architecture/DELIVERY-AUDIT-001.md) / [DELIVERY-001](../../architecture/DELIVERY-001.md); geniş mutabakat önerisi iptal. Müşteri 2.0/360, duplicate önleme, Maps keşfi/rota, Calendar sync, depo/stok, bakım, ön muhasebe, lojistik ve ATLAS ayrı hatlar; ENG'ye dış API/bağımlılık/modül eklenmez.

## 8. Uygulama sırası ve kabul

| Sıra | Dilim | Çıkış |
| --- | --- | --- |
| 0 | ENG-PRE / #596 / Rev.4.6 | Tamamlanan temel ve tasarım korunur. |
| 1 | ENG-1 | #706 tamamlandı. K-ENG1-1–3 ve V1–V9 uyumu korunur. |
| 2 | ENG-2 | #723 ve #724 tamamlandı. [Okuma ve restore sözleşmesi](ENG-2-uygulama-baslangic-plani.md) korunur. |
| 3 | ENG-3 | #770, #772, #774 ve #782 tamamlandı. [Profil ve geçiş planı](ENG-3-uygulama-baslangic-plani.md) korunur. Aktivasyon ayrı karar. |
| 4 | ENG-A2.2 | [Revizyon 2 uygulama planı](ENG-A2.2-uygulama-baslangic-plani.md). PATCH/readiness/teyit, 049 single/pair submit, immutable A/B/C, kapanış/replay/offboarding. Writer gerçek güvenlik kapısında, ayrı GO. |
| 5 | ENG-B.1 / #692 | D03/K3/JOB-008/009/010, UUID/membership, lock/kapsam, tek halef/END/INVALIDATE, ayrı kök; keşif/öne alma/zaman teknik sözleşme ve FP. Ayrı GO. |
| 6a | ENG-UI-A · Personel | AK-05 kapsamında revizyonda değişen alanı öne çıkar, kayıtlı bağlamı yeniden sorma. Taslak kaydı, güncel öneri, teyit ve gönderim ayrı adımlardır. |
| 6b | ENG-UI-B · Yönetici | AK-06 kapsamında özgün gönderimi, güncel öneriyi ve kesinleşen etkiyi ayır. Karar önceden seçilmez. Personel değişen planı görür. |
| 6c | ENG-UI-C · Müşteri | Yetkiye göre açık işleri ve bağımsız rutin başlangıcını göster. Tek seferlik işleri ve belirsiz geçmişi aktif rutin sayma. |
| 7 | [ENG-ACCEPT](ENG-ACCEPT-preflight.md) | İzole PG17, gerçek Fastify/Vite ve personel/yönetici oturumlarıyla eski istemci, rapor, PM/V3 ve bağlı satış akışlarını doğrula. AK-03/05/06, yedi AppShell modu, aynı commit için CI ve bağımsız inceleme. |
| 8 | BR5 · İzole operasyon provası | ENG-ACCEPT sonrasında resmî ana dal paketiyle §6’daki kurtarma yollarını ve ilgili V5b adayını doğrula. |
| 9 | ENG genel açılışı | Başlangıç ölçümü kabul edildikten, hedef sürüm ve etkin V5b yetkileri doğrulandıktan sonra genel form ve tarihçe yazıcısı için ürün sahibi ve operasyon onayı al. |

**Teslim kanıtı** — ENG-1’in test dağılımı ve teslim listesi [başlangıç planı §3–5](ENG-A2.1-uygulama-baslangic-plani.md#3-kabul) içinde tutulur. Sonraki dilimlerde 027/044/049/056, özgün makbuz ve hash, işlem yarışları, geri alma, geri yükleme sonrası zincir eşitliği ve C zamanları kendi sözleşmelerine göre doğrulanır. Kanıtlara kişisel veri, sır veya ham istek gövdesi eklenmez.

**UI/UX:** [AGENTS](../../../AGENTS.md), [DESIGN](../../../DESIGN.md), [PRODUCT](../../../PRODUCT.md), [Connected Workflows UI gate](../../features/connected-workflows-ui-acceptance.md), UI-009 P-01–08/P-14 ve vendored Impeccable. Mevcut ReasonDialog, ResponsiveFormDrawer, FormControl, WheelDateTimeField, JobWorkflowDialog, FollowUpProposalSection ve slot altyapısı; tek birincil işlem + Vazgeç; ortak yatay tab/filtre şeridi, 44×44 hedef, seçili görünür, geri bağlam. Conditional fields, server authority, 409/draft preservation, confirmed receipt vs stale read/unknown write, otomatik retry yok. 320×800, 390×844, 768×1024, 1440×900, %200 text, kalibre %400 reflow, reduced motion; actual AppShell/route/CSS, before/after PNG, focus/keyboard/touch, exact SHA/manifest, bağımsız review. P3 sınırlamasını işlevsel/güvenlik blokajıyla karıştırma.

Kanonik [veri/okuma](ENG-A2.1-veri-ve-okuma.md), [fiziksel PG01–14](ENG-A2.1-fiziksel-sema-ve-restore.md), [komut](ENG-A2.2-komut-sozlesmesi.md), [döngü](ENG-B.1-dongu-ve-karar.md), [UI handoff](ENG-UI-uygulama-handoff.md).

## 9. B1 ölçüm ve yayın

[#659](https://github.com/emrahozcelik/servora-med/pull/659) ve [baseline SQL](../../operations/sql/faz-1-4-baseline-v1.sql): 11–24 Aralık TSİ 14 günlük gözlem, 25 Aralık ayrı sorgu onaylı ilk değerlendirme. Sınırlı salt-okunur rol tercih, oluşturma ayrı ops onayı. B1 normal yayın veya ENG PR/merge ambargosu değil. Yayın zamanı/SHA, flag/Core davranışı, aktivasyon ve ölçüm etkisi özel kohort kaydında; karşılaştırılamayan kohort birleştirilmez; ölçüm/payda/olay kaynağını değiştiren yayın ayrı değerlendirilir, gerekirse uzat. AK-01/08 pilotu B1 kabulüne kadar HOLD; pre-activation baseline, V5b ve ENG-ACCEPT/ayrı writer onayı korunur.

**25 Aralık karar noktası** — #691 ile PM/V3’ün Core’a geçişini ve §2’deki üç migration içeren yayını özel ölçüm kaydıyla karşılaştır. Sürüm öncesi ve sonrasındaki olaylar karşılaştırılamıyorsa dönemleri ayrı değerlendir. Olay sayısı yetersizse gözlemi uzat. İlk değerlendirme tarihi tek başına pilot veya ENG açılışı için onay sağlamaz.

Ölçüm önerileri: gerçek öneri, iş, teklif, döngü, karar ayrı payda; ret, bırakma, değişiklik talebi, yönetici revizyonu ayrı. Öneri/sürüm/gerekçe, yanlış amaç/zaman/mükerrer takip, yeniden planlama, adım/tekrar açıklama, insan müdahalesi, bildirim teması, hazırlık/kayıt süresi. Karşı kontrol gerekli takibin kaybolmaması/gecikmemesi, yanlış otomatik eylem. Gerçek A/B/C ve #692 kanıtı sonrası ölçülebilir; proxy kesin neden değil. Yeni production sorgusu yok.

## 10. Ajan teslim ve belge yönetimi

Her dilim güncel main → sahipli sözleşmeler → küçük PR/izole test → exact-head CI ve bağımsız inceleme → ayrı merge → resulting-main CI/release-package → sonraki dilim kararı. Merge deploy değil. Docs-only [skip ci] tercihi, uygulama CI atlanmaz. Ajan kendi uygulamasını bağımsız kabul edilmiş saymaz. Kalıcı değişen kural sahipli DECISIONS/feature/ops belgesinde, tarihli Space raporu koordinasyon için.

Teslim: dilim/yetki, base/head tam SHA ve PR, dosyalar ve invariantlar, bulgu önem/satır/karşı örnek, RED/GREEN, gerçek PG17/fixture/test counts/skip/todo/retry/NOT RUN, CI job ve UI evidence SHA256, host/restore sınırı, geri dönüş ve gerçek blokaj. Gereksiz hazırlık projesi veya tekrar aynı bilgi talebi yok. Dış incelemeciye teknik içerik repo/PR'da erişilebilir. A2.2-A kodlama onayı bekliyor.
