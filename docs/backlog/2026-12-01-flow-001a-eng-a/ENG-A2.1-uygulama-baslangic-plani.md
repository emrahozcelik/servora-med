# ENG-A2.1 uygulama başlangıç planı

**15 Aralık 2026 · ENG-1 kodlama ve izole test GO.** [Güncel ENG yol haritası ve karar kaydı](ENG-yol-haritasi-ve-karar-kaydi.md), [rev.4.6 fiziksel model](ENG-A2.1-fiziksel-sema-ve-restore.md) §2–6/§7–11 korunur. Bu güncelleme 083/V6 ve 084/V7 ENG adaylarını geçersiz kılar; yeni ürün kararı değildir. Merge, production, gerçek V5b yetki aktivasyonu ve sonraki dilimler ayrı onay.

## 1. Güncel taban

| Konu | Değer |
| --- | --- |
| Main | fa96fed346730c41ac6939112733b8d502a67c26 (#701) |
| CI | [49375656014](https://github.com/emrahozcelik/servora-med/actions/runs/49375656014) 10/10 |
| Son doğrulanmış deploy | [49386191030](https://github.com/emrahozcelik/servora-med/actions/runs/49386191030), 14 Aralık 23:37 TSİ, aynı SHA, 3 migration, smoke/backup/observation PASS |
| Head / marker | 086_outcome_followup_withdrawal ↔ servora-platform-db-access-v9 |
| ENG-1 | 087 ↔ servora-platform-db-access-v10 aday; rezervasyon yok |
| Core | PM 082/V5, V3 083–086/V6–V9, MOD-011 #691 main'de |
| ENG-B | #692 docs-only draft, ENG-1 kapsamı değil |

[Migration kataloğu](../../../server/src/db/migrations), [platform-access.ts](../../../server/src/db/platform-access.ts), [outcome-access.ts](../../../server/src/db/outcome-access.ts). V5a/V5b tarihsel tasarım etiketi, marker değil. İş öncesi ve merge öncesi main/ledger/guard tekrar doğrula; daha yeni head varsa aday eşlemesini değiştir. Eski SQL değiştirme.

## 2. ENG-1 kapsamı

- Rev.4.6 §2–6 nullable detay sütunları, iki boş eklemeli history tablosu, FK/CHECK/UNIQUE/indeks, slot ve guard fonksiyon/constraint trigger. Legacy/split-role aynı SQL baytları. DML/backfill yok; 082–086 davranışını koru.
- V10 exact marker/head, V1–V9 + ENG nesne envanteri. Korunan V3 guard sahiplik/EXECUTE/PUBLIC/ACL ve katalog kontrolünü gevşetme. §7.3/2 iç şema, SECURITY DEFINER trigger, sabit güvenilir search_path. Role adı bağımlı grant değil, role bağımsız PUBLIC REVOKE. Platform aracı REASSIGN OWNED/restore sonrası gerekli REVOKE ve etkin ACL'yi doğrular. Gerçek guard role/ayrıntılı ACL ayrı V5b.
- BR7 legacy guard seal ve marked/unmarked exact restore, post-data semantik doğrulama, hatalı hedefte READY yok. V1–V9 ve 086/V9 korunur. Sahte marker, legacy runtime-owner için DB immutability iddiası, blanket grant yok.
- Writer kapalı; read/DTO/legacy davranışı değişmez. #692, genel form, PM/V3 switch, V5b aktivasyonu ve başka modüller kapsam dışı.
- V3'ten devralınan altyapı ve kapsam kararları §2.1'dedir; fiziksel modelle çeliştiği yerde §2.1 geçerlidir.

### 2.1 V3 altyapısı ve ENG-1 kapsam kararları (15 Aralık 2026)

**Kod tespiti (main fa96fed).**

- 083, `servora_guard` şemasını oluşturur ve PUBLIC erişimini kaldırır ([083](../../../server/src/db/migrations/083_outcome_review.sql)).
- `outcome_write_guard` ve `outcome_commit_guard` `SECURITY INVOKER` ve sabit `search_path` taşır.
- [`verifyOutcomeGuards`](../../../server/src/db/outcome-access.ts) şunları head başına kaynak hash'iyle doğrular:
  - şemada tam iki rutin;
  - veritabanındaki bütün kullanıcı trigger'larının birebir listesi;
  - sahip ve etkin ACL.
- `resealRestoredGuards` bağlı restore hedefinde üç adım uygular:
  - yükleyicinin süper kullanıcı, replication veya BYPASSRLS yetkisi taşımadığını doğrular;
  - PUBLIC REVOKE'larını yeniden uygular;
  - post-data kanıtını commit guard'ıyla yeniden denetler.
- [`platform-access.ts`](../../../server/src/db/platform-access.ts) içinde iki ilgili davranış var:
  - REASSIGN kapsamı yalnız bu iki rutini tanır.
  - `configurePlatformAccess`, V6–V9'da runtime'a V3 tarihçe tablolarında SELECT/INSERT verir, değişebilir iki tabloda ayrıca UPDATE verir. DELETE verilmez.

**Sonuç.** ENG-1 bu altyapıyı sıfırdan kurmaz, genişletir.

- 087 `CREATE SCHEMA` çalıştırmaz; ENG fonksiyonlarını mevcut `servora_guard` şemasına ekler.
- Başlangıç kontrolü 083 kalıbını izler. Ledger head tam olarak `086_outcome_followup_withdrawal` değilse veya V3 rutin/trigger kümesi beklenenden farklıysa migration durur. Kurulum `current_schema()` tabanlıdır, böylece izole test şemalarında da çalışır.
- V3 rutinleri, hash'leri ve trigger'ları değişmez. V3 doğrulaması 087 head'inde de aynen çalışır.
- ENG için ayrı ve head'e göre seçilen bir guard doğrulaması eklenir. Bu doğrulama rutini, `prosecdef`, `proconfig`, dili, kaynak hash'ini, sahibi, etkin ACL'yi ve trigger özelliklerini (olay, zamanlama, ertelenme) kapsar. Kullanıcı trigger'larının toplam envanteri iki kümenin birleşimidir.
- REASSIGN kapsamı, restore reseal ve head eşlemeleri 087'yi açıkça tanır. V1–V9 davranışı aynı kalır.
- [Fiziksel model §7.3/9](ENG-A2.1-fiziksel-sema-ve-restore.md#73-v5a-şema-kimliği-ve-v5b-aktivasyon-profili-k2)'daki production CREATE yetkisi ön ölçümü gerekmez. 087 yeni şema oluşturmaz ve 083 production'da çalıştı. Bu, GitHub yayın kanıtına dayanır; canlı katalog ölçümü yapılmadı.

**Kapsam kararları.** Ürün sahibi 15 Aralık'ta ENG-1 öncesi kod değerlendirmesinin önerileriyle bu planın güncellenmesini istedi. Üç karar fiziksel modelin ilgili satırlarının yerine geçer:

| Karar | İçerik | Yerine geçtiği metin |
| --- | --- | --- |
| K-ENG1-1 · Tarihçe yetkisi | Split-role `configure`, runtime'a iki ENG tarihçe tablosunda yalnız SELECT/INSERT verir; UPDATE ve DELETE vermez (V3 emsali). Detay tablosunda sütun ACL'si, guard rolü ve slot sütunlarının korunması V5b'de (ENG-3) kalır. Legacy modda değişmezlik garantisi yine yoktur. | §7.3/3'te split-role V5a için "V4 tipi S/I/U/D (hazırlık)" |
| K-ENG1-2 · Katalog doğrulaması | V10, mevcut tablo ve guard envanterine ek olarak yalnız ENG nesneleri için normalize edilmiş bir kısıt ve indeks özeti doğrular. ENG nesneleri iki tarihçe tablosu ile detay ve activity tablolarına eklenen sütunlardır. Özet `pg_get_constraintdef`/`pg_get_indexdef` biçimini, anahtar sırasını, predicate'i, ertelenebilirliği ve FK eylemlerini kapsar. Özet hem migrate edilmiş hem `pg_restore` sonrası katalogda eşleşmelidir (079 emsali). Diğer tabloların sütun düzeyi envanteri genişletilmez. | §7.3/2'de genel "exact delta" ifadesi |
| K-ENG1-3 · ENG-1/ENG-2 sınırı | **ENG-1:** Bütün ENG guard fonksiyonları ve trigger'ları bu dilime girer. Bunlar açık slotun açılması, ilerletilmesi ve kapanması; kapanış silmenin ertelenmiş denetimi; snapshot silme; §7.2'deki activity kanıt sütunları ile terminal intent ve makbuz write guard'larıdır. Gerekçe §7.3/7'dir: guard'a sonradan dokunan her migration yetkili sahiplik prosedürü gerektirir. Fonksiyon sayısı az tutulur; örneğin tabloya ve işleme göre dallanan bir satır guard'ı ile bir ertelenmiş guard. BR7 tarafında ENG-1, legacy guard seal'i, PUBLIC REVOKE'un yeniden uygulanmasını, ENG allowlist'ini ve katalog özetini, açık slot ile kapanışı olmayan snapshot arasındaki karşılıklı denetimi kapsar; hatalı hedefte READY verilmez. **ENG-2:** §5 zincir kümesi eşitliği, A/B/C'nin ve teyit hash'inin restore semantik denetimi ve sürümlü okur. ENG-1 raporunda bunlar NOT RUN olarak işaretlenir. | §2 ve §7.3/2'deki dilim ataması |

**Kabule eklenen riskler.**

- V3'ün ertelenmiş `outcome_commit` guard'ı detay ve activity tablolarındaki her yazımda çalışır; ENG'nin slot güncellemesi de onu tetikler. PG01 ve PG04 bu etkileşimi kanıtlar: V3 kontrolü bozulmamalı ve gereksiz ret üretmemelidir.
- Terminal kanıt guard'ları `processed_actions` ve `job_card_lifecycle_intents` tablolarındaki güncellemelerde çalışır. Bu nedenle tarihçe referans aramaları yalnız indeksli anahtarlarla yapılır.
- V5b'de INVOKER olan V3 guard'ının, DEFINER bağlamında yapılan bir yazımdan sonra hangi rolün yetkisiyle çalıştığı ENG-3 kabulüne eklenir. Bu konu ENG-1'i bekletmez.

## 3. Kabul

[PG01–PG14](ENG-A2.1-fiziksel-sema-ve-restore.md#11-postgresql-17-uygulama-kabulü) korunur; tarihsel 081/082/083/084 örneklerini güncel 086/V9 ve aday 087/V10 ile uzlaştır.

| Kabul | ENG-1 kanıtı |
| --- | --- |
| PG01 | Temiz kurulum, 086→087 ve önceki desteklenen 081→082→083→084→085→086→087 / 082 sonrası upgrade; exact ledger, slot NULL, iki boş history tablosu. 078, 079 kısmi indeks, 080 zero demo, 081 avatar/audit, 082 PM, 083–086 V3 regresyon. |
| PG02–03 | CHECK/NULL, composite scope FK, yanlış tenant/kart/kanıt ret. |
| PG04a–c | DB slot tekilliği, READ COMMITTED / REPEATABLE READ yarışları, kapanış silme ve şema rollback; komut yarışı A2.2. |
| PG12/14a | İki izole PG17 cluster, V1–V9 exact tarihsel fixture ve V10 katalog/marked/unmarked BR7, legacy seal, negatif allowlist/drift/yanlış hedef, PUBLIC REVOKE yeniden uygulama, post-data doğrulama. |
| PG11a/14b | Gerçek aktif V5b rol/ACL/profile ve privilege escalation, ENG-3; hazırlıkta NOT RUN. |
| PG05–10/13 ve sonraki dilimlere bağlı kısımlar | İlgili dilimlerde; gerçekten çalıştırılan regresyon ile NOT RUN ayrı. |

Exact-head required hosted PG CI ve normal CI; bağımsız inceleme. Fixture eksikliği, skip/todo ve geçmiş test yeni PASS değildir. Yeni kapsam icat etme.

İki küme gereksinimi: CI'daki `platform-postgres-acceptance` job'ı iki izole PG17 kümesini `PLATFORM_TEST_ADMIN_URL` ve `PLATFORM_TEST_PEER_ADMIN_URL` ile sağlar. Yerelde ikinci küme ya geçici bir `initdb` ile ya da `ops/local-ci/run.sh` ile kurulur. Worktree'nin test veritabanı [yerel test ortamı](../../operations/local-test-environment.md) prosedürüyle oluşturulur.

## 4. Sıra ve MOD sınırı

ENG-2 sürümlü okur/runtime/restore → ENG-3 gerçek V5b role/ACL profile → A2.2 komut/tarihçe → B.1 D03/#692 → UI → ENG-ACCEPT. Ayrı dilim kabul ve GO. PM retrospective_recorded_at ve V3 history/withdrawal/approval korunur. PM/V3 kalıcı Core JobCard; yalnız gerçek opsiyonel modüller operatör yönetiminde. Per-feature root/SSH/env/reseal/activation aracı yok. V5b DB güvenliğini kaldırma; §7.3/10 release/ledger rebind yöntemini MOD-007/008 ve OPS-DEPLOY-002 ile ENG-3'te uzlaştır, ENG-1'e gereksiz host geçişi ekleme.

## 5. Teslim

Bu liste ENG-1 uygulama PR’ı içindir. [Bağımlılık haritası](ENG-yol-haritasi-ve-karar-kaydi.md#bağımlılık-haritası) sonraki teslimleri ve paralel kararları gösterir.

- [ ] **Tabanı kaydet.** Başlangıçta ve birleştirmeden önce ana dalın tam SHA’sını, son migration’ı, platform sürümünü ve mevcut PM/V3 korumalarını §1 ile karşılaştır. Aday değişirse SQL, katalog, testler ve belgelerdeki eşlemeyi birlikte güncelle.
- [ ] **Şemayı ve kataloğu birlikte teslim et.** §2’deki eklemeleri aynı taslak PR’a al. Eski SQL dosyalarının ve okuma davranışının korunduğunu, tarihçe yazıcısının kapalı kaldığını göster.
- [ ] **İki izole PG17 kümesinde kanıtla.** §3’teki PG01–03, PG04a–c şema testleri, ilgili PG12 ve PG14a için kullanılan sürümleri, kurulum ve yükseltme yollarını, geri yükleme sonuçlarını kaydet. Hatalı katalog veya hedefin reddini ve geri yükleme sonrası PUBLIC yetkilerini ayrıca göster.
- [ ] **İncelemeye sun.** PR bağlantısını, taban ve aday SHA’larını, yerel sonuçları, aynı adayın zorunlu PG ve genel CI bağlantılarını ekle. PASS, FAIL ve NOT RUN sonuçlarını ayır. V5b’ye veya sonraki komutlara bağlı çalıştırılmamış testleri NOT RUN olarak işaretle. Bağımsız incelemeyi kaydet.
- [ ] **Ayrı birleştirme onayından sonra kapat.** Oluşan ana dal commit’i için CI ve yayın paketini doğrula. Sonucu [ENG çalışma sayfasına](https://chatgpt.com/space/page_4553d07873e4819190a4b33c4e656aa5) işle. ENG-2 için ayrı karar al.

Üretim sorgusu, canlı migration, dağıtım, V5b aktivasyonu, genel form ve tarihçe yazıcısının açılışı bu listenin dışındadır. [B1 gözlemi](ENG-yol-haritasi-ve-karar-kaydi.md#9-b1-ölçüm-ve-yayın) geliştirmeyle paralel sürer.
