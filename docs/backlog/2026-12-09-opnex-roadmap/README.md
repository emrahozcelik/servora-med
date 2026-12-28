# OPNEX yol haritası ve karar günlüğü · 9 Aralık 2026

> **15 Aralık 2026 — ENG güncel uygulama kaydı:** [ENG yol haritası ve karar kaydı](../2026-12-01-flow-001a-eng-a/ENG-yol-haritasi-ve-karar-kaydi.md) ve [başlangıç planı](../2026-12-01-flow-001a-eng-a/ENG-A2.1-uygulama-baslangic-plani.md) 086/V9, 087/V10 adayını, ENG-1 kodlama GO, MOD-007/011 Core/R4 sınırı ve #692 takip ekini kaydeder. Eski tarihli numara/main freeze/yayın HOLD ifadeleri bu kayıt ve 10 Aralık B1 paralel çalışma kararıyla okunur. K2, PG kabulü, ayrı writer/production ve ölçüm onayları korunur; B1 genel yayın ambargosu değildir.

> **13 Aralık 2026 · [MOD-007](../../../DECISIONS.md#mod-007--jobcard-ownership-and-r4-boundaries).** Aşağıdaki sıra ve bekleme kararları tarihsel kayıttır. [PM](../../operations/pm-runtime.md) ve [V3](../2026-12-12-outcome-review-v3/runtime.md) geçişleri tamamlandı. ENG kendi şema, yetki ve kurtarma koşullarıyla ilerler. R4 ayrıştırmasının tamamlanmasını beklemez.

> **12 Aralık 2026 · Koşullu sıra önerisi, yalnız tasarım.** [Sonuçlandırma İncelemesi v3](../2026-12-12-outcome-review-v3/rollout.md) önce uygulanırsa 082/v5 tabanından sonra inceleme için **083/v6**, ENG-A2.1 için **084/v7** adaydır. Aşağıdaki önceki yayın durumu ve 083/v6 ENG eşlemesi tarihsel tasarım tabanını gösterir. Sayılar ayrılmadı. Kod öncesi güncel main, şema, marker, birleşik guard envanteri ve PG01–PG14 restore koşulları birlikte doğrulanır. V5a/V5b ayrımı, ENG-A2.2 ve ENG-B.1 bağımlılıkları korunur. Main dondurması, uygulama ve production HOLD sürer.

**Durum:** Ürün sahibi 9 Aralık 2026'da K1–K5 kararlarını ve bu sırayı kabul etti.
**Kaynak anı:** main [`a4fa737`](https://github.com/emrahozcelik/servora-med/commit/a4fa737594bfe88095fc351ac62f0f6b033f4fbc).
Bu SHA'nın [push CI](https://github.com/emrahozcelik/servora-med/actions/runs/48312154356) koşusu 10/10 başarılı.
Platform kabulü ve release-package bu koşuya dahil. Bu bir production SHA, flag veya ACL ölçümü değildir.

**Yetki sınırı:** Bu belge sırayı ve çıkış koşullarını belirler. Hiçbir işi kendiliğinden başlatmaz.
Kod, migration, merge, flag aktivasyonu, production sorgusu ve deploy için ayrı onay gerekir.
Her uygulama dilimi kendi açık GO kararıyla başlar.
Ürün politikası `DECISIONS.md` ve sahip belgelerde kalır. Bu belge onları değiştirmez.
Değiştirmesi gereken bir karar çıkarsa, ilgili sahip belgede ayrıca kayda geçer.

## 1. Ölçüt

Her işi tek bir soruyla değerlendiriyoruz:

> Doğru işi hazırlıyor mu, aynı açıklamayı tekrar istemeyi azaltıyor mu, gerekli işi kaybetmeden insan müdahalesini azaltıyor mu?

Sahadaki en güçlü sinyal, takip önerilerine yönelik ret ve yeniden değerlendirme talepleri.
Bu yükü azaltan işler öne alınır.
Başarı tek bir ret oranıyla ölçülmez. Gerekli takiplerin sürmesi ve kullanıcı yükünün azalması birlikte izlenir.
Ürün kararları değişmez kabul edilmez. Kanıt değişirse karar gerekçesiyle güncellenir.

## 2. Ürün sahibi kararları (9 Aralık 2026)

| # | Karar | Gerekçe |
| --- | --- | --- |
| **K1** | **R1 ara yayını.** 080 ve 081'i içeren, yayın anında yeniden doğrulanmış güncel main production'a çıkar. Bu, ENG'den sonra açılacak yeni bir iş değildir; birikmiş riski azaltan bir kapanış adımıdır. Önceki “ENG bitmeden production deploy yok” ifadesinin yerini alır. Her özelliğin aktivasyon durumu yayın öncesi ayrı karara bağlanır. R1, platform aktivasyonu veya açık deploy yetkisi değildir. | ENG dilimleri ve BR5 provası sırasında migration ve özellikler birikir. Tek büyük deploy, geri dönüşü ve teşhisi zorlaştırır. Güncel saha başlangıç ölçümü ENG'nin etkisini ayırmak için gereklidir. |
| **K2** | **V5 ikiye ayrılır.** **V5a**, ENG-A2.1 migration'ıyla aynı PR'da gelir: tablolar, CHECK, FK, UNIQUE, açık slot ve onaylı schema-owner fonksiyon/constraint trigger'ları. Legacy ve split-role ortamda aynı migration baytları çalışır. **V5b**, ayrı platform aktivasyonuyla gelir: guard rolü, sütun ACL'i, SECURITY DEFINER sahipliği ve BR7 seal sahiplik kurulumu. V5a tek başına korumalı yazıcı yetkisi değildir; gerçek veri üzerinde yeni ENG history writer ancak V5b ve etkin rol/ACL kabulünden sonra ayrıca açılır. | Rol adları ortama özeldir; migrator rol oluşturamaz. Legacy tek-owner ortamında DB düzeyinde değişmezlik iddia edilemez. Ayrım ENG-A2.1'i küçültür, güvenlik sözleşmesini zayıflatmaz. |
| **K3** | **AK-01 ve AK-08 dar pilotu,** R1 ve başlangıç ölçümünden sonra ENG'ye paralel yürür. AK-01: bekleyen işte doğru yardım. AK-08: bildirimin güncel anlamı. | ENG'ye bağımlı değiller. Mevcut Core, RESCUE ve bildirim altyapısını kullanıyorlar. Saha yükünü doğrudan hedefliyorlar. |
| **K4** | **ENG-UI-A, P-02'den sonra başlar.** P-03'ü beklemez. | ENG formları P-02 form anatomisini kullanır. Önce ENG-UI yapılırsa iş iki kez yapılır. |
| **K5** | **Teslim sırası ve karar günlüğünün kanonik kaydı bu repo belgesidir (§7).** ChatGPT Space sayfası çalışma/koordinasyon kopyası olarak kalır. Ürün ve teknik sözleşmelerin sahip belgeleri ile DECISIONS.md yürürlüktedir; ilgili değişiklikler orada da ayrı kayıt altına alınır. | Dış incelemecilerin Space erişimi garanti değildir. Taşınabilir özet ve repo dayanağı gerekir. |

## 3. Fazlar ve çıkış koşulları

### Faz 0 · Açık işlerin kapanışı

| İş | Çıkış koşulu |
| --- | --- |
| [#647](https://github.com/emrahozcelik/servora-med/pull/647) BR5 roadmap kaydı | Docs-only merge kararı; önceki main CI bittikten sonra. #648 ile karar sırası uzlaştırılır. [skip ci] kullanılmış belge merge'leri yeni exact-main CI veya paket kanıtı sayılmaz. |
| P-01 kapanışı: [#637](https://github.com/emrahozcelik/servora-med/pull/637), [#645](https://github.com/emrahozcelik/servora-med/pull/645), Final D | Kabul edilmiş P-01 kapanış ölçütleri. Ardından P-02 için GO kararı. |
| [#605](https://github.com/emrahozcelik/servora-med/pull/605) RESCUE kapanışı | Merge veya güncel main'e göre yeniden doğrulama. |
| [#599](https://github.com/emrahozcelik/servora-med/pull/599), [#527](https://github.com/emrahozcelik/servora-med/pull/527) küçük UI düzeltmeleri | Merge ya da kapatma kararı. |
| **OLD 079 kalıcı saklama** ([#631](https://github.com/emrahozcelik/servora-med/issues/631)) | Artefakt `15771363848`, run `47198906020`, kaynak `97ddf88`. GitHub saklama süresi **18 Aralık 2026 00:04:52 TRT**'de dolar. Kaynakta karar hedefi 14 Aralık 17:00 TRT. Doğrulanmış yerel kopya var. Açık olan kalıcı ve değişmez saklama güvencesidir. |
| Bayat draft'lar: CI-PERF #533–#537, [#410](https://github.com/emrahozcelik/servora-med/pull/410), [#416](https://github.com/emrahozcelik/servora-med/pull/416), [#490](https://github.com/emrahozcelik/servora-med/pull/490), [#522](https://github.com/emrahozcelik/servora-med/pull/522) | Her biri için "kapat" ya da "tarihsel kaynak olarak tut" kararı. Kapatma ayrı onayla yapılır. |

### Faz 1 · Yayın ve ölçüm temeli

1. **Canlı durum ölçümü.** Production'daki SHA, migration ledger/head, flag değerleri ve ilgili host profili salt okunur ve ayrı onayla ölçülür. Kaynak anı `a4fa737` canlı durum ölçümü değildir; gerçek başlangıç ve exact pending set doğrulanmadan yayın kararı verilmez.
2. **Yayın önkoşulu.** Host'a kurulu `deployment-db-guard.mjs` onaylı 079/080 uyumlu sürümle değiştirilir ve host profili `dbGuardModuleSha256` ile yeniden mühürlenir; R1'in gerçek kaynak/aday katalogları (081 dahil) ve korumalı recovery yolu için uyum ayrıca doğrulanır. Root işlemi ayrı yetkilidir. Ayrıntı: [DEMO-RETIRE kapanışı](../2026-12-03-demo-retire/closeout.md) ve [production yayın sözleşmesi](../../operations/production-deployment.md).
3. **R1 yayın sözleşmesi.** Faz 0'daki belge merge'leri dahil seçilen güncel remote main SHA sabitlenir. Mevcut [tek tıklık akışın](../../../.github/workflows/deploy-production.yml) istediği exact SHA'ya ait başarılı `push/main` CI ve `release-package`, artefakt adı/checksum ve kaynak kimliği doğrulanır. [skip ci] nedeniyle koşu/paket yoksa kabul edilmiş normal push CI yolu ile yeni güncel main ve paketi elde et; eski SHA'nın paketini yeniden etiketleme, workflow_dispatch CI'ını push kanıtı sayma veya deploy kapısını gevşetme. Canlı başlangıç, exact ordered-prefix migration ve açık migration yetkisi, zero-demo önkoşulu, predeploy backup/restore ve abort/recovery/rollback sınırları, smoke/health ve postdeploy backup gözlemi mevcut runbook'a göre kabul edilir. Her özelliğin mevcut ve hedef flag durumu, aktivasyon koşulu ve geri dönüşü ayrı yazılır; mevcut çalışan özelliği varsayımla kapatma. SALE-003 kendi [aktivasyon koşullarına](../2026-12-02-flow-c-sale-003/SALE-003.1-uygulama-mimarisi.md#7-dilimler-yayın-sırası-ve-geri-alma) bağlıdır; CRM4A ayrı değerlendirilir. R1 yalnız unmarked hazırlık release'inin mevcut desteklenen legacy rol/host düzenindeki normal guarded deploy'udur. ENG sonrası entegre platform/BR5 provası R1 için tamamlanmış sayılmaz; R1'in kendi geçerli release/host güvenlik kapılarından hiçbirisi ertelenmez. Ayrı yayın onayı, aksi halde STOP/HOLD.
4. **Ölçüm sözleşmesi.**
   - Atama reddi, işi bırakma, değişiklik talebi ve yönetici revizyonu ayrı olaylar olarak sayılır.
   - Takip önerisi, açılan takip işi ve rutin döngüsü ayrı paydalardır.
   - Tipli neden ile serbest metin kaynak koddan doğrulanır.
   - Her örneklemde kaynak SHA, flag seti, sayım birimi, veri sahibi, gözlem dönemi ve AK pilotuna maruziyet kaydedilir. Oranlar kendi sürüm/flag kohortunda hesaplanır; farklı sürümler ancak karşılaştırılabilir iş türü/dönem ve açıklanan farklarla karşılaştırılır.
   - R1 sağlıklı ve kararlı çalışırken, AK pilotu ve ENG aktivasyonundan önce ayrı onaylı salt okunur başlangıç örneklemi alınır. Pilot sonrası ve ENG genel aktivasyonu sonrası ölçümler ayrı tutulur; iki değişikliğin etkisi ayrıştırılamıyorsa nedensellik iddiası kurulmaz. Yalnız gerekli toplulaştırılmış sayım/neden sınıfı, kişisel veri veya receipt gövdesi yok. Baseline henüz alınmış değildir.
5. **CI güvenilirliği.** [#628](https://github.com/emrahozcelik/servora-med/issues/628), [#633](https://github.com/emrahozcelik/servora-med/issues/633) ve [#602](https://github.com/emrahozcelik/servora-med/issues/602) mevcut bağımsız vaka/kapsamlarıyla değerlendirilir; yalnız kanıt ortak neden ve ortak çözüm gösterirse birleştirilir. Dar test-only dilimler ayrı GO, RED/GREEN ve exact-SHA CI ister. Aynı belirti aynı kök neden sayılmaz; timeout veya ürün güvenlik kuralı gevşetilmez. Yeni bir birleşik teknik borç paketi bu belgeyle başlatılmaz.

**Çıkış:** Ayrı onaylı exact-main R1 yayını, gerekli host/migration/backup/recovery ve postdeploy sağlık kanıtları başarılı; release SHA/flag durumu kayıtlı ve AK/ENG öncesi başlangıç örneklemi mevcut. Bu koşullar sağlanmadan R1 tamamlanmış sayılmaz.

**Durum (2026-12-10):** Adım 1–3 tamamlandı. R1, `a273411` ile yayında ([R1 yayın kaydı](r1-release-record.md)). Adım 4'teki başlangıç örneklemi ve adım 5 (CI güvenilirliği) açık. Faz 1 çıkış koşulu henüz sağlanmadı.

**B1 penceresi ve paralel ENG (2026-12-10 revizyonu).**

- **B1 başlangıç örneklemi**
  - B1 için planlanan gözlem penceresi 11–24 Aralık 2026 (Europe/Istanbul, 14 tam takvim günü). R1 başlangıç kohortudur; 10 Aralık'ın yayın öncesi kısmı B1'e karışmaz. Pencere boyunca başka sürümler yayınlanırsa her sürüm/flag kohortu ayrı kaydedilir.
  - İlk değerlendirme 25 Aralık'ta planlanır; production sorgusu ayrı onay gerektirir. 14 gün istatistiksel yeterlilik garantisi değil, planlanan asgari gözlem süresidir; yeterli olay hacmi ve karşılaştırılabilirlik ayrıca aranır. Gerekirse gözlem uzatılır; bu süre bir yayın yasağı veya geliştirme kapısı değildir.
  - Ölçüm aracı [`docs/operations/sql/faz-1-4-baseline-v1.sql`](../../operations/sql/faz-1-4-baseline-v1.sql). Yöntem repoda tutulur, sayılar özel operasyon kaydında.
  - Sorgu için uygulama hesabı yerine yalnız gerekli tablolara erişen sınırlı bir salt okunur rol tercih edilir. Rolün oluşturulması ayrı bir operasyon onayıdır.
- **Production davranışı.** B1 gözlemi production yayınlarına genel bir bekleme/yasak getirmez. Hata ve güvenlik düzeltmeleri, UI/UX, performans ve altyapı iyileştirmeleri dahil yayınlar mevcut exact-release CI, migration/host/restore güvenlik kapıları ve ayrı yayın onayıyla normal akışında ilerleyebilir. Her deploy veya flag değişikliği için yayın zamanı, kaynak SHA, flag seti ve ölçülen iş akışlarına etkisi özel B1 kaydına yazılır. Ölçülen davranışları, olay kaynaklarını veya paydaları doğrudan değiştiren yayın/flag değişiklikleri ayrı ürün sahibi değerlendirmesi ve onayı gerektirir. Karşılaştırılamayan kohortlar birleştirilmez; gerekirse yeni kohort veya uzatılmış gözlem kullanılır. Acil düzeltmeler ölçüm uğruna ertelenmez; mevcut operasyon güvenlik kapıları geçerlidir.
- **ENG paralel yürür.** B1 gözlemi ENG'yi durdurmaz. ENG tasarımı, kodlaması, testleri, PR'ları ve merge'leri Faz 2'deki kendi kabul kapılarıyla ilerler: rev.4 kabulünden sonra ayrı GO, sırasıyla A2.1, A2.2 ve B.1. Geliştirme, uyumlu hazırlık yayını ve production aktivasyonu kesin olarak ayrıdır. Main'e giren ENG kodu için yalnız B1 tarihleri nedeniyle deploy yasağı yoktur; Faz 3/4 hazırlık yayını, V5b, ENG-ACCEPT ve ayrı aktivasyon onayı sınırları ile AK/ENG öncesi başlangıç ölçümü koşulu aynen korunur.
- **AK-01/08 pilotu** B1 kabul edilene kadar HOLD'da kalır. Böylece pilotun ve ENG'nin etkisi ayrı kohortlarda değerlendirilebilir.

### Faz 2 · ENG çekirdeği

Her dilim aynı akışı izler: ayrı GO → küçük draft PR → yerel RED/GREEN → exact-head CI → bağımsız inceleme → açık merge yetkisi → main'de exact SHA CI ve release paketi.

| Sıra | Dilim | Kapsam ve eklenenler |
| --- | --- | --- |
| 2.1 | **ENG-A2.1 rev.4 (docs-only)** | [Rev.3](../2026-12-01-flow-001a-eng-a/ENG-A2.1-fiziksel-sema-ve-restore.md) bölüm 7–11 081'e göre güncellenir. V5a/V5b ve §6'daki iki boyutlu sözleşme, legacy/aktivasyon ve writer açılış kapısı yazılır (K2). Rev.3'ün önceki kabulü ile yeniden inceleme sınırı açıkça kaydedilir. AK-03'ün öneri uygunluğu senaryoları ilgili dilim kabulüne eklenir; yeni öneri motoru yetkisi değildir. Rev.3'ün değişmez snapshot, kapanış, zincir, teyit ve eşzamanlılık şartları korunur. |
| 2.2 | **ENG-A2.1 kod** | Sonraki migration (bugünkü katalogda aday `082`, rezervasyon yok), V5a şema sözleşmesi, sürümlü okuma ve BR7 semantik tarama. History writer ve genel tipli form kapalı. Katalog guard testi ve exact platform PG17 kabulü bu PR'da; V5b koruması sağlandı iddiası yok. |
| 2.3 | **ENG-A2.2** | PATCH, readiness, etki teyidi, 049 tekli/çiftli submit, A/B/C, replay ve atomik kapanış. AK-06 karar özetinin verisi ve aşağıdaki öncelikli geçmiş görüşme sonuçlandırma sözleşmesi burada hazırlanır. Writer davranışı izole sentetik testlerde kabul edilir; production açılışı V5b ve ayrı aktivasyon kapısına bağlıdır. |
| 2.4 | **ENG-B.1** | D03, döngü kimliği, üyelik ve INVALIDATE. AK-03'ün "aynı amaçta açık plan" kontrolü bu dilimin kabulüne girer. [13 Aralık takip planlama eki](../2026-12-01-flow-001a-eng-a/ENG-B-follow-up-planning.md): iş oluştururken mevcut takibi bulma, açık seçimle kart kimliğini koruyarak öne alma/uygun tür seçimi ve D03-6 kapsamında personelin gerekçeli zaman tercihi. Dar personel yetkisi JOB-010 ile açıkça uzlaştırılır. Farklı amaçlar birleştirilmez; ayrıntılar tasarım incelemesidir, uygulanmış davranış değildir. |

**Öncelikli saha vakası — geçmişte gerçekleşen görüşmenin sonuçlandırılması (ürün sahibi kararı, 2026-12-10).** ENG-A2.2'ye dar bir kabul dilimi olarak eklenir; ENG-UI-A/B ve ENG-ACCEPT aynı sözleşmeyi taşır. Ayrı yeni iş yaşam döngüsü, yeni satış modülü veya genel AK-02 geliştirmesi değildir. Haftalık rapor değişikliği kapsam dışıdır.

- Kabul edilmiş ve başlaması kaydedilmemiş planlı bir müşteri/takip görüşmesinde açık erteleme talebi veya geciken yönetici kararı, yetkili personelin gerçekten gerçekleşmiş görüşmeyi bildirmesine, sonucunu ve varsa bağlı satışı kaydetmesine engel olmamalıdır. Yönetici önceden karar vermek zorunda değildir. Canlı normal START yolu korunur; geçmiş sonuç kaydı canlı başlangıç gibi gösterilmez.
- Yönetici müdahalesinde “Görüşme gerçekleşti, sonuç kaydı bekleniyor” seçeneği değerlendirilir; yönetici beyanının aktörü, bildirilen fiilî zaman ve sunucu kayıt zamanı ayrı gerçeklerdir. Personel sonucu doğrular/kaydeder; sistem yalnız açık ve kayıtlı beyan/kanıtlardan öneri üretir. Erteleme talebi, satış varlığı veya zaman yakınlığı tek başına gerçekleşme kanıtı değildir. Yönetici beyanı otomatik APPROVE veya COMPLETED değildir.
- İlk plan, talep, gerçekleşme, kayıt ve karar zamanları ile mevcut gecikme/konum/activity/receipt kanıtı korunur. Geçmiş START, konum, personel onayı, takvim revizyonu veya fiilî saat uydurulmaz; güncel konum geçmiş görüşmenin kanıtı olmaz. Müşteri ertelemesi, yönetim beklemesi ve geç kayıt birbirinden ayrılır; mevcut gecikme kayıtları ve rapor metrikleri geriye dönük yeniden yazılmaz.
- Kaynak mevcut `SALES_MEETING` kartıdır. SALE-002 uygunluk, kurum/müşteri/atama yetkisi, tek aktif bağlı satış, 049 tekli/çiftli submit ve birlikte onay kuralları korunur. Yeni görüşme kartı veya aynı satışın mükerrer kaydı oluşturulmaz; açık talep onayla uygun şekilde sonuçlanır. Yeni otomatik satış/takip/teslimat veya otomatik onay yok. Reddedilmiş, süresi dolmuş, iptal edilmiş, invalidated, başkasına atanmış veya diğer yetkisiz işlere bu yol genel muafiyet sağlamaz.
- A2.2 sözleşme incelemesi mevcut `ACCEPTED` → `IN_PROGRESS` geçişini, gerçek START zaman/konum CHECK'lerini, 049/receipt ve A/B/C ile birlikte açıkça çözer; yeni durum veya migration varsayılmaz. Rev.4.1 fiziksel alanlarının yeterliliği A2.1 kod GO'sundan önce kontrol edilir; ek fiziksel alan/invariant gerekirse gerekçeli dar tasarım değişikliği ayrı kabul edilir. Sunucu tek otorite; sürüm, rol, stale/replay, yarış, rollback, eş satış ve restore/karma istemci negatifleri zorunlu. Öncelik: gerçek saha vakası, satışlı/satışsız ve yönetici önce/sonra karar varyantları, mevcut normal akış regresyonu. Erken güvenli legacy uyumlu teslim imkanı yalnız ayrı kabul ve yayın onayıyla değerlendirilir; V5b/history-writer kapısı gevşetilmez.

**Paralel hatlar:**

- **UI:** P-02, ardından P-03. Kabul edilmiş katalog sırası korunur.
- **AK-01 ve AK-08 pilotu (K3).** R1 ve başlangıç örneklemi sonrası ayrı GO. Önce bir sayfalık sözleşme: tetik, gösterilen bilgi/kaynağı, hata ve yenileme davranışı, yapılmayacaklar, ölçüm ve geri alma. Sonra küçük PR. Otomatik iptal, otomatik onay, yeni bildirim ailesi veya sessiz saatlerin genel genişletilmesi yok. Gönderildi, okundu ve kabul edildi ayrı kanıtlardır. Pilot yayın/flag kararı ayrı; R1 baseline, pilot ve ENG etkisi ayrı kohortlarda.

### Faz 3 · ENG arayüzü ve bütünleşik kabul

| Dilim | Kapsam |
| --- | --- |
| **ENG-UI-A** (P-02'den sonra, K4) | Personel drawer'ı. AK-05 eklenir: revizyonda değişen alan öne çıkar, mevcut bağlam tekrar sorulmaz. Geçmiş görüşme sonucu ve varsa bağlı satışa erişim, yönetici kararı bekletilmeden ve sahte START/konum üretmeden gösterilir. |
| **ENG-UI-B** | Yönetici kararı. AK-06 eklenir: özgün beyan, güncel öneri ve kesin etki farkı. Geçmişte gerçekleştiği bildirilen görüşmede dar müdahale seçeneği ve kayıtlı beyan/sonuç/satış bağlamı gösterilir. Otomatik onay yok. |
| **ENG-UI-C** | Müşteri döngüsü ve iş görünümü. Tek seferlik ve belirsiz geçmiş ACTIVE sayılmaz. |
| **ENG-ACCEPT** | Bütünleşik PostgreSQL, legacy ve rapor kabulü, yedi AppShell modu ve bağımsız inceleme. §5'teki senaryolardan yalnız bu fazlara atanmış olanlar (AK-03/05/06 ve öncelikli geçmiş görüşme sonuçlandırma vakası) mevcut kabul matrisine eklenir; AK-01/08 pilotu ayrı kabul, AK-02'nin genel kapsamı ve AK-04/07/09/10 sonraki fikir kapsamı olarak kalır. Kullanıcı yükü ve gerekli takibin kaybolmaması karşı kontrolleri. İzole kabul ile gerçek platform/production aktivasyonu ayrı. |
| **R2 hazırlık yayını (gerekiyorsa)** | Ayrı onaylı unmarked, exact-main release: uyumlu şema ve okur/kod dağıtılabilir; korumalı ENG history writer, tipli genel form ve bunları gerektiren komut etkileri kapalı. Mevcut legacy iş akışları korunur. R2 hazırlık deploy'u zorunlu ara yayın değildir; Faz 4'teki platform/ENG aktivasyonuyla birlikte planlanabilir. V5b etkin yetkisi yokken flag ile writer açılmaz. |

**13 Aralık ENG-B arayüz eki.** [Takip planlama sözleşmesinin](../2026-12-01-flow-001a-eng-a/ENG-B-follow-up-planning.md) mevcut iş oluşturma girişleri ve personel zaman/neden alanı ENG-UI-A'ya, personel tercihi–nihai plan karşılaştırması ENG-UI-B'ye, müşteri bağlamındaki aday görünümü ENG-UI-C'ye eklenir. FP-01–16, ENG-ACCEPT kapsamındadır. Mevcut form sahipleri ve PM/V3 tarzı seçime bağlı sade akış korunur; yeni bir ENG-B.2 fazı veya genel öneri motoru açılmaz.

### Faz 4 · Platform ve BR5

1. ENG-ACCEPT sonrasında resmî exact-main release üzerinde BR5 entegre izole operasyon kabulü: deploy, hotfix, backup/restore, abort, forward recovery, authorized rollback, reboot ve reseal. V5b/activation adayı ve gerçek role-bound guard/ACL doğrulaması da kendi sürümüne bağlı izole kabulden geçer; hazırlık release'inin yeşil CI'ı aktivasyon yetkisi değildir.
2. **Platform aktivasyonu ve V5b:** ayrı kabul, yetkili release/host/DB kimliği ve kalıcı aktivasyon state'i; tüm runtime örnekleri, offboarding ve diğer kaynak yazıcıları ile eski istemci sınırları doğrulanır. Etkin rol/ACL, guard ve BR7 seal/semantik bütünlük, mixed-version drain, fail-closed ve geri dönüş kabulü tamamlanmadan trafik veya korumalı writer açılmaz. [Platform runbook](../../operations/platform-db-access.md) ve [BR5 roadmap](../../operations/backup-recovery/br5-recovery-roadmap.md) geçerlidir.
3. **ENG genel aktivasyonu:** yalnız ENG-ACCEPT, gerekli V5b platform koruması, ilgili exact release ve gerçek etkin yetki/host kanıtı tamamlandıktan sonra ayrı ürün sahibi ve operasyon onayı. Yeni history writer ve genel tipli form kontrollü açılır; flag tek başına yeterli değildir. R1/pilot/ENG kohortları karşılaştırılır. İlk tipli tarihçeden sonra eski binary/down migration veya geçmişi atma güvenli geri dönüş değildir; uyumlu okur ve güvenli kapanış korunarak yeni yazım durdurulur.
4. BR5-R2 ve R3-B/C kendi kabul ve ayrı yetki sıralarında yürür. ENG yazıcı kapısına bütün BR5-R2'nin tamamlanması gibi kaynakta olmayan bir bağımlılık eklenmez.

### Sonraya kalanlar

| Kimlik | Yer |
| --- | --- |
| AK-04 günlük hazırlık | Genel Bakış içinde dar bir "bugün" bölümü. Yeni ekran değil. Gerçek bileşen bağımlılığı gösterilir. |
| AK-07 eksik sonraki adım | ENG-B.1'den sonra. Satışta teslim isteğe bağlıdır. Onay bekleyen işte çocuk olmaması hata değildir. |
| AK-02 RESCUE kullanımı | Genel erişim iyileştirmesi sonraya kalır. Yalnız yukarıdaki öncelikli geçmiş görüşme sonuçlandırma vakası A2.2/UI-A/B kabulüne alınır. Yeni genel karar motoru yok. |
| AK-09 düzeltme kalıpları | JOB-018 kanıtıyla rapor. Personel puanı ve sıralaması yok. |
| AK-10 önceden yetkili rutin | Zorunlu yönetici onayını değiştirir. Uygulama ancak açık bir `DECISIONS.md` kaydıyla gündeme gelir. Seçenek analizi bundan ayrıdır. |
| Depo, Bakım, Ön Muhasebe, Müşteri 2.0 | ENG kabulünden sonra ayrı ürün hatları. ENG koduna entegrasyon, şema, dependency veya flag eklenmez. |

## 4. Korunan sınırlar

- Zorunlu yönetici onayı, rol, tenant ve iptal/devretme yetkileri değişmez. Öneri komut değildir. Önizleme makbuz değildir.
- Rutin sessizce bitmez. Geçmiş sonradan yeniden yazılmaz. Bilinmeyen tarihçe için kanıt uydurulmaz.
- Production'da yalnız gerçek veri bulunur. Testler izole sentetik fixture ve ayrı cluster kullanır.
- Platform aktivasyonu, host kurulumu, R4 cutover, BR5-R2 ve production değişiklikleri ayrı onay ister. R1 kapanış adımı bu kapıları atlamaz. Yeni ENG history writer ve genel tipli form V5b etkin koruması ve ayrı aktivasyon onayından önce kapalıdır; eski legacy akışın var olan yetkisi değişmez.

## 5. ENG çalışma belgesinden alınanlar

9 Aralık tarihli ENG çalışma belgesi bir ChatGPT Space sayfasıdır. Bu bölüm, repo dışında okunamayan o belgenin taşınabilir özetidir.

- **Alınanlar.** Bölüm 1'deki ürün ilkeleri, bölüm 4'teki dilim sırası ve dilim akışı, bölüm 5.1'deki V5 gereksinim tablosu ve bölüm 7'deki ajan ve UI kuralları. V5 tablosu V5a ve V5b olarak bölünür (K2). UI kurallarına yedi görsel mod dahildir: 320×800, 390×844, 768×1024, 1440×900, %200 metin, kalibre %400 reflow ve reduced motion.
- **Değişenler.** "ENG bitmeden deploy yok" ifadesinin yerine K1 geçer. V5 tek parça olmaktan çıkar (K2). AK pilotu ENG'ye paralel yürür (K3). Kanonik kayıt bu belgedir (K5).
- **Aday kabul senaryoları (ENG belgesi bölüm 9).** ENG kapsamına atanmış AK-03/05/06: aynı müşteride aynı kanıtlı amaç için açık plan varken yeni ihtiyaç ayrı mı? Rutin sürerken “ek takip önermiyorum” seçildiğinde hangi karar bekleniyor? Revizyonda değişen alan öne çıkıyor mu? Yönetici A/B/C farkı ve kararın etkisi görünüyor mu? AK-01/08 pilotuna ait bekleyen atama ve eski bildirim durumu ayrı kabul edilir. Günlük hazırlık (AK-04) ve bağlı satış/teslimde gerçekten eksik adım (AK-07) gelecekteki aday örnekleridir, ENG-ACCEPT için yeni zorunlu özellik değildir. Mevcut bağlı iş kurallarının regresyonu ise korunur.

## 6. ENG-A2.1 rev.4 için platform notları

Rev.4 yazılırken, birleşmiş V4 doğrulayıcısının şu anda reddettiği yapılar açıkça ele alınır:

1. Ortama özel rol adları, guard role provisioning ve etkin ACL migration'a gömülmez. Migration'ın iki ortamda baytları aynıdır. Guard sahipliği ve sütun grant'leri V5b `configure` / BR7 seal kapsamında, yetkili operatör ve fiziksel hedef kimliğiyle uygulanır.
2. V4, runtime'ın her uygulama tablosunda tablo düzeyinde SELECT, INSERT, UPDATE ve DELETE yetkisini zorunlu tutar. Sütun ACL'si içeren tabloları da reddeder. V5b'de tablo başına yetki profili ve sütun ACL allowlist'i gerekir.
3. Guard rolüne fonksiyon sahipliği vermek bugünkü tek üyelik kenarı kuralıyla çelişir. Tercih, ayrı yetkili platform yöneticisinin sahipliği vermesi ve gereksiz üyelik eklenmemesidir; yeni bir üyelik zorunluysa exact yön/SET/INHERIT/ADMIN ve bütün transitive yollar açıkça incelemeye sunulur. V1–V4'ün tarihsel rol grafiği gevşetilmez.
4. V4, `public` dışındaki uygulama şemalarını, onaylı pgcrypto dışında rutinleri ve kullanıcı trigger'larını reddeder. V5a, gerekli schema/nesne/kolon/index/FK/CHECK ve fonksiyon/trigger'ları exact allowlist ile tanır: kimlik, definition, owner ve event/timing/enabled/constraint/deferred özellikleri. V5b, korumalı iç schema, guard sahipliği, SECURITY DEFINER ve fixed trusted search_path, EXECUTE/ACL, iki slot sütununa dar UPDATE ve immutable history yetkilerini tanımlar. Beklenmeyen schema/routine/trigger veya ACL drift reddedilir; blanket gevşetme yok.
5. BR7 seal adımındaki `REASSIGN OWNED`, restore edilen fonksiyonları schema owner'a verir. Sahiplik devri kontrolü de `pg_proc` nesnelerini kapsam dışı sayar. V5b'de guard sahipliği seal adımında yeniden kurulmalı, kapsam kontrolü allowlist'teki fonksiyonları tanımalıdır.

### 6.1 Şema kimliği ve aktivasyon profili birbirinden ayrı

Bugünkü `platformContractHead(marker)` ve `platformContractMarker(head)` tekil marker/head ilişkisi kullanır. V5a ve V5b aynı migration ledger/head'inde farklı etkin sahiplik/ACL durumlarıdır. İkisini aynı head'e iki rakip marker ekleyerek veya sıraya göre ilkini seçerek modelleme. Rev.4'te tekil şema/katalog kimliği (V5a) ve ayrı sürümlü yetki/aktivasyon profili (V5b) arasındaki bağ, marker/manifest ve restore evidence biçimleri ile deterministik seçim tablosu kesinleştirilir. V1–V4 exact tarihsel çözümlemesi ve unmarked legacy yolu korunur; eksik/bilinmeyen/çelişkili profil veya ledger fail-closed. Profil seçimi yalnız environment flag veya mevcut tablo listesinden türetilemez; release/physical DB, protected host ve kalıcı aktivasyon state'i ile doğrulanır.

| Mod | Şema/işlev | Yetki ve yazıcı sınırı |
| --- | --- | --- |
| Legacy/unmarked V5a | Aynı eklemeli migration ve kısıtlar, legacy uyumlu okur; schema-owner nesneleri | Legacy owner'a karşı immutability garantisi yok; korumalı writer kapalı. |
| Split-role V5a hazırlık/prova | Exact V5a şeması, explicit hazırlık ACL'leri; gerçek guard/SECURITY DEFINER koruması tamamlanmış sayılmaz | Normal runtime'a V5b koruması veya writer açma yetkisi atfetme; izole test ve gerekli uyumluluk sınırları. |
| V5a + V5b active | Aynı ledger, ayrı reviewed activation profile ve güvenilir release | Gerçek guard ve role/column ACL doğrulaması; ayrı ENG aktivasyon onayı gerekir. |
| Marked BR7 fenced | Exact kaynak release/profile ile restore ve post-data semantik/ACL/owner taraması | Runtime ve migrator CONNECT kapalı; normal configure veya flag ile açılamaz; READY trafik yetkisi değil. |
| Eksik/kısmi/uyumsuz aktivasyon | Hiçbir aktif profil varsayılmaz | Fail-closed; yetkili identity-bound resume/rollback dışında geçiş yok. |

`server/tests/platform-access-catalog.test.ts` her yeni migration head'inde onaylı tekil şema sözleşmesini zorunlu tutar; ayrıca profil eşleşmesi, ters eşleme, yanlış head/profile, eksik guard ve mixed-mode negatif testleriyle genişletilir. V5a migration PR'ı, mevcut exact V1/078–V4/081 restore, 079→080→081 ve 081→ENG upgrade, 080 zero-demo, 081 avatar/audit, açık slot/constraint trigger yarışları ve BR7 semantik taramayı iki izole PG17 cluster'ında kanıtlar. V5b ayrı kabulde gerçek role, function/trigger definition, privilege escalation, sütun bypass, restore seal, interrupted activation/old binary ve deny-by-default regresyonları çalışır. A2.2/B/UI ve aktivasyona ait NOT RUN vakaları V5a PASS kapsamına alınmaz. V5b'nin tam kimlik/manifest ve role provisioning tasarımı rev.4'te bağımsız kabul bekler; bu belge kod veya kesin DDL kararı değildir.

## 7. Karar günlüğü

Yeni kayıtlar sona eklenir. Eski kayıtlar silinmez. Bir karar değişirse, hangi kaynak anı ve hangi gerekçeyle değiştiği yeni bir satırda yazılır.

| Tarih | Kayıt | Kaynak / dayanak | Durum |
| --- | --- | --- | --- |
| 2026-12-03 | DATA-001: yönetilen demo verisi emekli, production'da temizleme yok | `DECISIONS.md` DATA-001 · #598 · #606 | Main'de (080) |
| 2026-12-06 | UI teslim sırası P-05 → P-01 → P-02 → P-03. P-14 korumalı. S3-B denetim aracı donduruldu. | `DECISIONS.md` UI-009 · [katalog §12](../2026-12-03-opnex-ui-pattern-catalog.md) | Geçerli |
| 2026-12-08 | PEOPLE-001 avatar kararları D1–D6 | `DECISIONS.md` PEOPLE-001 · #643 | Main'de (081). Production uygulaması HOLD. |
| 2026-12-08 | AK-01–10 önerileri ve D-01–12 değerlendirmesi fikir olarak kaydedildi. "Mevcut süreç bitmeden yeni işe başlanmaz." | Özel 8 Aralık incelemesi. Bu belgede §3 ve §5 olarak özetlendi. | K1–K3 ile güncellendi |
| 2026-12-09 | #596 platform hazırlığı merge edildi (`a4fa737`). V1–V4 sözleşmeleri var. Release build marker üretmez. | [#596](https://github.com/emrahozcelik/servora-med/pull/596) · [main CI](https://github.com/emrahozcelik/servora-med/actions/runs/48312154356) · #647 | Tamam |
| 2026-12-09 | K1–K5 kabul edildi. R1, birikmiş riski azaltan bir kapanış adımıdır. | Ürün sahibi kararı, bu belge §2 | Geçerli |
| 2026-12-09 | #648 bağımsız inceleme ve kapsam netleştirmesi: R1 exact-main push/paket ve mevcut host güvenlik kapıları; V5a/V5b ayrı şema/profil kimliği; R2 hazırlık ve korumalı writer aktivasyonu ayrı; pilot/ENG ölçümü ayrı. | [#648 ilk head 6eecdf98](https://github.com/emrahozcelik/servora-med/pull/648) · [Rev.3 §7](../2026-12-01-flow-001a-eng-a/ENG-A2.1-fiziksel-sema-ve-restore.md#71-kurulum-ve-restore-yetki-sözleşmesi) · §3/§6 | Docs-only; kod, merge, production ve aktivasyon ayrı GO |
| 2026-12-09 | Faz 1.1 canlı durum ölçümü (salt okunur): production `94e244b`, şema 001–075, bekleyen 076–081, 080 demo önkoşulu 0/0/0. | [R1 yayın kaydı](r1-release-record.md) | Tamam |
| 2026-12-09 | Faz 1.2: kurulu guard `abf4f3bf…` ile değiştirildi, profil yeniden mühürlendi. Kontrol sırasında 2026-11-23 Node yamasından kalan eski `nodeSha256` bulundu ve aynı geçişte mühürlendi. Host paket yamaları için runbook kuralı eklendi. | [#651](https://github.com/emrahozcelik/servora-med/pull/651) · [#654](https://github.com/emrahozcelik/servora-med/pull/654) · [R1 yayın kaydı](r1-release-record.md) | Tamam |
| 2026-12-10 | R1 yayınlandı: `a273411`, 076–081 (6 migration), smoke, postdeploy backup ve observation PASS. Ürün sahibi yedi sözleşme kararını onayladı; PEOPLE-001 / 081 production HOLD'u kaldırıldı. RESCUE-004/A için migration'lı aktivasyon gerekçesiyle normal deploy yolu kabul edildi. | [Deploy run 48407966683](https://github.com/emrahozcelik/servora-med/actions/runs/48407966683) · [R1 yayın kaydı](r1-release-record.md) | Yayında; Faz 1.4 başlangıç örneklemi açık |
| 2026-12-10 | B1 için 11–24 Aralık gözlem, 25 Aralık ilk değerlendirme planı. B1 kaynaklı genel production yayın yasağı kaldırıldı; normal yayın kapıları, ölçüm etkisi ve sürüm/flag kohort kaydı korunur. Ölçümü doğrudan etkileyen değişiklikler ayrı ürün sahibi onayı ister. ENG kendi kapılarıyla paralel ilerler; AK-01/08 ve ENG aktivasyon koşulları değişmez. Faz 1.4 ölçümünde sınırlı salt okunur rol tercih edilir (oluşturulması ayrı onay). | Ürün sahibi kararı (2026-12-10) · #659 · Faz 1 "B1 penceresi ve paralel ENG" | İçerik yönü onaylandı; merge ayrı onay |
| 2026-12-10 | ENG-A2.1 rev.4.1: §6 madde 4'ün yerine geçer. İç şema `servora_guard`, `SECURITY DEFINER` özniteliği (yalnız `RETURNS trigger`) ve sabit `search_path` V5a migration baytlarına alınır; guard sahipliği, rol/sütun ACL'i ve aktivasyon V5b'de kalır. V5a PR'ı platform aracını `servora_guard` için genişletir ve PUBLIC REVOKE'u seal/configure'da yeniden uygular (yedekler `--no-acl`). | Ürün sahibi yönü (2026-12-10) · bağımsız mimari inceleme · [ENG-A2.1 §7.3](../2026-12-01-flow-001a-eng-a/ENG-A2.1-fiziksel-sema-ve-restore.md#73-v5a-şema-kimliği-ve-v5b-aktivasyon-profili-k2) · #658 | Nihai tasarım kabulü bekliyor |
| 2026-12-10 | Ürün sahibi önceliği: yönetici kararı gecikmiş, fiilen gerçekleşmiş kabul edilmiş görüşmenin sonuç ve varsa mevcut SALE-002 bağlı satış kaydı engellenmemeli; dar geçmiş sonuçlandırma ve yönetici müdahale vakası ENG-A2.2/UI-A/B/ENG-ACCEPT'e dahil. Kanıt ve mevcut onay kapıları korunur. Haftalık rapor önerisi iptal, mevcut raporlar değişmez. | Ürün sahibi kararı (2026-12-10) · Faz 2 öncelikli saha vakası · #658 | Ürün yönü onaylandı; teknik sözleşme, kod ve yayın ayrı kabul |
| 2026-12-10 | Ürün sahibi kararı: geçmiş görüşme sonuçlandırma (PM dilimi) ENG-A2.1 kodundan önce ayrı, legacy uyumlu dilim olarak yapılır. `RECORD_PAST_MEETING` normal akışın alternatifi değil, kurtarma yoludur: planlanan bitişe göre gecikmiş (mevcut LATE_START kuralı), ilgili açık talep veya `MEETING_HELD` beyanı olan ACCEPTED SALES_MEETING'de, güncel atanmış personelle. Fiilî an `accepted_at ≤ meeting_at ≤ istek anı`, bütün düzenleme ve gönderim yollarında. LATE_SUBMISSION 1. dönemi bu yolda kurulmaz; iş "Geçmiş görüşme · Sonuç kaydı bekleniyor" ile görünür kalır. Sıra: #658 kabul/merge → PM kodu, test, inceleme, CI, merge → PM production yayını (ayrı onay) → ENG-A2.1 → A2.2 → B.1. Haftalık rapor değişikliği iptal. | Ürün sahibi kararı (2026-12-10) · [ENG-A2.1 §10](../2026-12-01-flow-001a-eng-a/ENG-A2.1-fiziksel-sema-ve-restore.md#10-bağımlılık-sınırları-ve-inceleme-kararları) · #658 | Yön onaylandı; PM kodu ve yayın ayrı GO |
| 2026-12-21 | MOD-012 · Tek abonelik ve işletme bazlı süreç seçimi. Modül başına ücret yok. İşletme, ürün ve işlem uygunluğu birlikte değerlendirilir. ENG ile paralel olarak önce bağımlılıkları ve kapatma kurallarını kesinleştir. Depo, Bakım ve Ön Muhasebe kodlaması bu iki adımdan sonra ele alınır. | [Ürün kararı](../../../DECISIONS.md#mod-012--installation-profiles-and-module-dependencies) · [Yol haritası ve ajan talimatları](../../features/mod-012-installation-profiles.md) | Ürün yönü kabul edildi. Uygulama ve yayın ayrı onaya bağlı. |
| 2026-12-21 | Genel Bakış kalıcı ana ekrandır. 14 satır korunur, 13 alan işletme tercihine bağlıdır. Mesajlaşma isteğe bağlı kalır. | [MOD-012 değişikliği](../../../DECISIONS.md#permanent-overview-amendment) · [Geçiş ve T08–T09](../../features/mod-012-installation-profiles.md#permanent-overview-transition) | Aşama 2 tasarımı. Operatör geçişi ve kodlama ayrı onay bekler. |
