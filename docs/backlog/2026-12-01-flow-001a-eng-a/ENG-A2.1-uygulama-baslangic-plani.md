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
