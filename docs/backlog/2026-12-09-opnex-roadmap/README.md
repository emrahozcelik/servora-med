# OPNEX yol haritası ve karar günlüğü · 9 Aralık 2026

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
| **K1** | **R1 ara yayını.** Güncel main, 080 ve 081 ile production'a çıkar. Bu, ENG'den sonra açılacak yeni bir iş değildir. Birikmiş riski azaltan bir kapanış adımıdır. Önceki "ENG bitmeden production deploy yok" ifadesinin yerini alır. Her özelliğin açık mı kapalı mı gideceği yayın öncesi tek tek yazılır. | ENG altı dilim ve BR5 provası demek. Bu sürede migration ve özellikler birikir. Tek büyük deploy, geri dönüşü ve teşhisi zorlaştırır. Saha başlangıç ölçümü eski sürümde kalırsa ENG'nin etkisi ayrıştırılamaz. |
| **K2** | **V5 ikiye ayrılır.** **V5a**, ENG-A2.1 migration'ıyla aynı PR'da gelir. Kapsamı: tablolar, CHECK, FK ve UNIQUE kısıtları, açık slot kuralı ve gerekiyorsa schema owner'a ait constraint trigger'lar. Legacy ve split-role ortamda aynı migration çalışır. **V5b**, platform aktivasyonuyla gelir. Kapsamı: guard rolü, sütun ACL'i, SECURITY DEFINER sahipliği ve BR7 seal sırasında sahiplik kurulumu. | Rol adları ortama özeldir. Migrator rol oluşturamaz ve legacy production'da guard rolü yoktur. Bu yüzden rol ve ACL'i migration'a koymak mümkün değil. Legacy tek-owner ortamında DB düzeyinde değişmezlik zaten iddia edilmiyor. Ayrım ENG-A2.1'i küçültür. |
| **K3** | **AK-01 ve AK-08 dar pilotu,** R1 ve başlangıç ölçümünden sonra ENG'ye paralel yürür. AK-01: bekleyen işte doğru yardım. AK-08: bildirimin güncel anlamı. | ENG'ye bağımlı değiller. Mevcut Core, RESCUE ve bildirim altyapısını kullanıyorlar. Saha yükünü doğrudan hedefliyorlar. |
| **K4** | **ENG-UI-A, P-02'den sonra başlar.** P-03'ü beklemez. | ENG formları P-02 form anatomisini kullanır. Önce ENG-UI yapılırsa iş iki kez yapılır. |
| **K5** | **Kanonik karar günlüğü bu belgedir (§7).** ChatGPT Space sayfası kopya olarak kalır. | Ajanlar ve dış incelemeciler Space'i okuyamıyor. Taşınabilir özet ve repo dayanağı gerekir. |

## 3. Fazlar ve çıkış koşulları

### Faz 0 · Açık işlerin kapanışı

| İş | Çıkış koşulu |
| --- | --- |
| [#647](https://github.com/emrahozcelik/servora-med/pull/647) BR5 roadmap kaydı | Merge. Docs-only ve `[skip ci]`. Önceki main CI bittikten sonra merge edilir. |
| P-01 kapanışı: [#637](https://github.com/emrahozcelik/servora-med/pull/637), [#645](https://github.com/emrahozcelik/servora-med/pull/645), Final D | Kabul edilmiş P-01 kapanış ölçütleri. Ardından P-02 için GO kararı. |
| [#605](https://github.com/emrahozcelik/servora-med/pull/605) RESCUE kapanışı | Merge veya güncel main'e göre yeniden doğrulama. |
| [#599](https://github.com/emrahozcelik/servora-med/pull/599), [#527](https://github.com/emrahozcelik/servora-med/pull/527) küçük UI düzeltmeleri | Merge ya da kapatma kararı. |
| **OLD 079 kalıcı saklama** ([#631](https://github.com/emrahozcelik/servora-med/issues/631)) | Artefakt `15771363848`, run `47198906020`, kaynak `97ddf88`. GitHub saklama süresi **18 Aralık 2026 00:04:52 TRT**'de dolar. Kaynakta karar hedefi 14 Aralık 17:00 TRT. Doğrulanmış yerel kopya var. Açık olan kalıcı ve değişmez saklama güvencesidir. |
| Bayat draft'lar: CI-PERF #533–#537, [#410](https://github.com/emrahozcelik/servora-med/pull/410), [#416](https://github.com/emrahozcelik/servora-med/pull/416), [#490](https://github.com/emrahozcelik/servora-med/pull/490), [#522](https://github.com/emrahozcelik/servora-med/pull/522) | Her biri için "kapat" ya da "tarihsel kaynak olarak tut" kararı. Kapatma ayrı onayla yapılır. |

### Faz 1 · Yayın ve ölçüm temeli

1. **Canlı durum ölçümü.** Production'daki SHA, migration head ve flag değerleri salt okunur ölçülür. Onay gerekir.
2. **Yayın önkoşulu.** Host'a kurulu `deployment-db-guard.mjs` değiştirilir ve host profili yeniden mühürlenir. Ayrıntı: [DEMO-RETIRE kapanışı](../2026-12-03-demo-retire/closeout.md) ve [production yayın sözleşmesi](../../operations/production-deployment.md).
3. **R1 yayın sözleşmesi.** Canlı başlangıç, aday SHA'nın CI ve paket kanıtı, host ve şema önkoşulları yazılır. Her özelliğin aktivasyon kararı ayrıca yazılır. SALE-003 kendi [aktivasyon koşullarına](../2026-12-02-flow-c-sale-003/SALE-003.1-uygulama-mimarisi.md#7-dilimler-yayın-sırası-ve-geri-alma) bağlıdır. CRM4A ayrı değerlendirilir. Deploy, mevcut tek tıklık akışla ve ayrı onayla yapılır.
4. **Ölçüm sözleşmesi.**
   - Atama reddi, işi bırakma, değişiklik talebi ve yönetici revizyonu ayrı olaylar olarak sayılır.
   - Takip önerisi, açılan takip işi ve rutin döngüsü ayrı paydalardır.
   - Tipli neden ile serbest metin kaynak koddan doğrulanır.
   - Oranlar aynı sürüm ve flag grubunda hesaplanır.
   - R1'den sonra onaylı, salt okunur bir başlangıç örneklemi alınır. Yalnız sayım ve neden sınıfı tutulur, kişisel veri alınmaz.
5. **CI güvenilirliği.** [#628](https://github.com/emrahozcelik/servora-med/issues/628), [#633](https://github.com/emrahozcelik/servora-med/issues/633) ve [#602](https://github.com/emrahozcelik/servora-med/issues/602) için tek bir dar dilim açılır. Her dilim exact-SHA yeşil CI ister. Bu yüzden ilk denemedeki timeout'lar teslim hızını doğrudan düşürüyor. Aynı belirti aynı kök neden sayılmaz. Timeout gevşetilmez.

**Çıkış:** R1 production'da çalışıyor. Başlangıç örneklemi kayıtlı.

### Faz 2 · ENG çekirdeği

Her dilim aynı akışı izler: ayrı GO → küçük draft PR → yerel RED/GREEN → exact-head CI → bağımsız inceleme → açık merge yetkisi → main'de exact SHA CI ve release paketi.

| Sıra | Dilim | Kapsam ve eklenenler |
| --- | --- | --- |
| 2.1 | **ENG-A2.1 rev.4 (docs-only)** | [Rev.3](../2026-12-01-flow-001a-eng-a/ENG-A2.1-fiziksel-sema-ve-restore.md) bölüm 7–11 081'e göre güncellenir. V5a ve V5b ayrımı yazılır (K2). Rev.3'ün kabul durumu açıkça kaydedilir. AK-03'ün öneri uygunluğu senaryoları kabul matrisine eklenir. Rev.3'ün değişmez snapshot, kapanış, zincir, teyit ve eşzamanlılık şartları korunur. |
| 2.2 | **ENG-A2.1 kod** | Sonraki migration (bugünkü katalogda aday `082`, rezervasyon yok), V5a sözleşmesi, sürümlü okuma ve BR7 tarama. History writer kapalı. Katalog guard testi ve platform PG17 kabulü bu PR'da. |
| 2.3 | **ENG-A2.2** | PATCH, readiness, etki teyidi, 049 tekli/çiftli submit, A/B/C, replay ve atomik kapanış. AK-06 karar özetinin verisi burada hazırlanır. |
| 2.4 | **ENG-B.1** | D03, döngü kimliği, üyelik ve INVALIDATE. AK-03'ün "aynı amaçta açık plan" kontrolü bu dilimin kabulüne girer. Farklı amaçlar birleştirilmez. |

**Paralel hatlar:**

- **UI:** P-02, ardından P-03. Kabul edilmiş katalog sırası korunur.
- **AK-01 ve AK-08 pilotu (K3).** Önce bir sayfalık sözleşme yazılır: tetik, gösterilen bilgi ve kaynağı, yapılmayacaklar, ölçüm ve geri alma. Yapılmayacaklar: otomatik iptal, otomatik onay, yeni bildirim ailesi. Sonra küçük bir PR. Gönderildi, okundu ve kabul edildi ayrı kanıtlardır.

### Faz 3 · ENG arayüzü ve ENG yayını

| Dilim | Kapsam |
| --- | --- |
| **ENG-UI-A** (P-02'den sonra, K4) | Personel drawer'ı. AK-05 eklenir: revizyonda değişen alan öne çıkar, mevcut bağlam tekrar sorulmaz. |
| **ENG-UI-B** | Yönetici kararı. AK-06 eklenir: özgün beyan, güncel öneri ve kesin etki farkı. Otomatik onay yok. |
| **ENG-UI-C** | Müşteri döngüsü ve iş görünümü. Tek seferlik ve belirsiz geçmiş ACTIVE sayılmaz. |
| **ENG-ACCEPT** | Bütünleşik PostgreSQL, legacy ve rapor kabulü, yedi AppShell modu ve bağımsız inceleme. Bu belgenin §5'inde özetlenen aday senaryolar ve kullanıcı yükü karşı kontrolleri dahildir. |
| **R2 yayını** | ENG writer'ları flag ile açılır. Sonuç R1 başlangıç ölçümüyle aynı sürüm ve flag kuralıyla karşılaştırılır. |

### Faz 4 · Platform ve BR5

1. Resmî main release üzerinde BR5 entegre operasyon kabulü: deploy, hotfix, restore, abort, forward recovery, rollback, reboot ve reseal.
2. Platform aktivasyonu ve V5b. [Platform runbook](../../operations/platform-db-access.md) ve [BR5 roadmap](../../operations/backup-recovery/br5-recovery-roadmap.md) geçerlidir.
3. BR5-R2 ve R3-B/C.

### Sonraya kalanlar

| Kimlik | Yer |
| --- | --- |
| AK-04 günlük hazırlık | Genel Bakış içinde dar bir "bugün" bölümü. Yeni ekran değil. Gerçek bileşen bağımlılığı gösterilir. |
| AK-07 eksik sonraki adım | ENG-B.1'den sonra. Satışta teslim isteğe bağlıdır. Onay bekleyen işte çocuk olmaması hata değildir. |
| AK-02 RESCUE kullanımı | Mevcut çözümün erişim iyileştirmesi. Yeni karar motoru yok. |
| AK-09 düzeltme kalıpları | JOB-018 kanıtıyla rapor. Personel puanı ve sıralaması yok. |
| AK-10 önceden yetkili rutin | Zorunlu yönetici onayını değiştirir. Uygulama ancak açık bir `DECISIONS.md` kaydıyla gündeme gelir. Seçenek analizi bundan ayrıdır. |
| Depo, Bakım, Ön Muhasebe, Müşteri 2.0 | ENG kabulünden sonra ayrı ürün hatları. ENG koduna entegrasyon, şema, dependency veya flag eklenmez. |

## 4. Korunan sınırlar

- Zorunlu yönetici onayı, rol, tenant ve iptal/devretme yetkileri değişmez. Öneri komut değildir. Önizleme makbuz değildir.
- Rutin sessizce bitmez. Geçmiş sonradan yeniden yazılmaz. Bilinmeyen tarihçe için kanıt uydurulmaz.
- Production'da yalnız gerçek veri bulunur. Testler izole sentetik fixture ve ayrı cluster kullanır.
- Platform aktivasyonu, host kurulumu, R4 cutover, BR5-R2 ve production değişiklikleri ayrı onay ister.

## 5. ENG çalışma belgesinden alınanlar

9 Aralık tarihli ENG çalışma belgesi bir ChatGPT Space sayfasıdır. Bu bölüm, repo dışında okunamayan o belgenin taşınabilir özetidir.

- **Alınanlar.** Bölüm 1'deki ürün ilkeleri, bölüm 4'teki dilim sırası ve dilim akışı, bölüm 5.1'deki V5 gereksinim tablosu ve bölüm 7'deki ajan ve UI kuralları. V5 tablosu V5a ve V5b olarak bölünür (K2). UI kurallarına yedi görsel mod dahildir: 320×800, 390×844, 768×1024, 1440×900, %200 metin, kalibre %400 reflow ve reduced motion.
- **Değişenler.** "ENG bitmeden deploy yok" ifadesinin yerine K1 geçer. V5 tek parça olmaktan çıkar (K2). AK pilotu ENG'ye paralel yürür (K3). Kanonik kayıt bu belgedir (K5).
- **Aday kabul senaryoları (ENG belgesi bölüm 9).** Aynı müşteride aynı kanıtlı amaç için açık plan varken yeni ihtiyaç ayrı mı? Rutin sürerken "ek takip önermiyorum" seçildiğinde hangi karar bekleniyor? Revizyonda değişen alan öne çıkıyor mu? Yönetici A/B/C farkı ve kararın etkisi görünüyor mu? Bekleyen atama ve eski bildirimde güncel durum ne? Günlük hazırlıkta teyit edilmemiş zaman kesin randevu gibi gösteriliyor mu? Bağlı satış ve teslimde gerçekten eksik olan ne?

## 6. ENG-A2.1 rev.4 için platform notları

Rev.4 yazılırken, birleşmiş V4 doğrulayıcısının şu anda reddettiği yapılar açıkça ele alınır:

1. Rol adları ve ACL migration'da kurulamaz. Migration'ın iki ortamda bayt bayt aynı olması gerekir. Bu nedenle guard rolü, sahiplik ve sütun grant'leri `configure` ve BR7 seal adımına ait olur (V5b).
2. V4, runtime'ın her uygulama tablosunda tablo düzeyinde SELECT, INSERT, UPDATE ve DELETE yetkisini zorunlu tutar. Sütun ACL'si içeren tabloları da reddeder. V5b'de tablo başına yetki profili ve sütun ACL allowlist'i gerekir.
3. Guard rolüne fonksiyon sahipliği vermek, bugünkü tek üyelik kenarı kuralıyla çelişir. İkinci bir kenar açıkça izinli yapılmalı ya da sahipliği platform yöneticisi vermelidir.
4. V4, `public` dışındaki uygulama şemalarını reddeder. Korumalı iç şemanın adı, sahibi ve ACL'si tanımlanmalıdır.
5. BR7 seal adımındaki `REASSIGN OWNED`, restore edilen fonksiyonları schema owner'a verir. Sahiplik devri kontrolü de `pg_proc` nesnelerini kapsam dışı sayar. V5b'de guard sahipliği seal adımında yeniden kurulmalı, kapsam kontrolü allowlist'teki fonksiyonları tanımalıdır.

V5a ve V5b dahil her yeni sözleşme, katalog guard testindeki sürüm listesine eklenir. Testin dosyası: `server/tests/platform-access-catalog.test.ts`.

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
