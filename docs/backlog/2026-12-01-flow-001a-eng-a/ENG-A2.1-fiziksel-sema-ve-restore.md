# ENG-A2.1 fiziksel şema ve restore tasarımı

> **15 Aralık 2026 — güncel eşleme:** [ENG yol haritası](ENG-yol-haritasi-ve-karar-kaydi.md) ve [başlangıç planı](ENG-A2.1-uygulama-baslangic-plani.md) geçerli. Main 086/V9; ENG adayı 087/V10 (rezervasyon yok), ENG-1 kodlama GO. Aşağıdaki tarihli eşlemeler ve HOLD ifadeleri tarihsel; §2–6 ve §7–11 invariantları korunur. MOD-007/011 Core ve R4 ayrımı geçerli; V5b gerçek DB yetki profili ürün switch'i değildir. Rebind yöntemi ENG-3'te uzlaştırılır; writer ve production ayrı onay. 083 `servora_guard` şemasını ve V3 guard'larını kurdu. Bu nedenle §7.3/2'deki şema oluşturma adımı ve §7.3/9'daki production ön ölçümü ENG için geçerli değildir. §7.3/3'teki split-role hazırlık tarihçe yetkisi, V5a katalog kapsamı ve ENG-1/ENG-2 sınırı için [başlangıç planı §2.1](ENG-A2.1-uygulama-baslangic-plani.md#21-v3-altyapısı-ve-eng-1-kapsam-kararları-15-aralık-2026)'deki K-ENG1-1–3 kararları geçerlidir.

> **12 Aralık 2026 · Koşullu sıra önerisi, yalnız tasarım.** [Sonuçlandırma İncelemesi v3](../2026-12-12-outcome-review-v3/rollout.md) önce uygulanırsa 082/v5 tabanından sonra inceleme için **083/v6**, ENG-A2.1 için **084/v7** adaydır. Aşağıdaki önceki yayın durumu ve 083/v6 ENG eşlemesi tarihsel tasarım tabanını gösterir. Sayılar ayrılmadı. Kod öncesi güncel main, şema, marker, birleşik guard envanteri ve PG01–PG14 restore koşulları birlikte doğrulanır. V5a/V5b ayrımı, ENG-A2.2 ve ENG-B.1 bağımlılıkları korunur. Main dondurması, uygulama ve production HOLD sürer.

**Bağımsız mimari inceleme taslağı · 10 Aralık 2026 · Revizyon 4 (docs-only).** Rev.4, rev.3'ün §7–11'ini production head 081'e, #596 platform hazırlığına (V1–V4) ve yol haritası K2'ye (V5a/V5b) göre günceller; kabul sınırı §1.1'dedir. Rev.4.1 (aynı gün) bağımsız mimari incelemenin bulgularını §7, §8, §9 ve §11'e işler: yedek/restore ACL kaybı, V5a platform aracı kapsamı, guard rol sözleşmesi, sonraki migration'lar ve profil seçimi. Rev.4.2 ürün sahibinin iki P2'sini kapatır: §7.3/4'te pending/active/eşleşmeyen/bozuk profil satırları ve §7.3/10'da release/ledger değişiminde kimliğin yeniden bağlanması; §7.3/5, §9, PG12/PG14a'da V5a taşıyan legacy restore'un gerçek kabul koşulu olması. Ayrıca §10'a öncelikli saha vakasının fiziksel yeterlilik kontrolünü ekler. Rev.4.3 bu kontrolü düzeltir: 006/072 `started_at` kısıtı nedeniyle `job_cards` üzerinde tek kolonlu dar bir değişiklik gerekir; erken legacy uyumlu teslim seçeneği değerlendirildi. Rev.4.5 ürün sahibinin son kararlarını işler: dar uygunluk (planlanan bitiş, ilgili talep/beyan), fiilî an doğrulaması bütün yollarda, görünürlük, 049/tarayıcı sözlükleri. Rev.4.4 ürün sahibi incelemesini işler: geçmiş görüşme kaydı kartı IN_PROGRESS'e taşıyan ayrı bir komutla açılır, böylece mevcut sonuç düzenleme ve SALE-002 bağlı satış yolu kullanılır; yönetici beyanı `ACKNOWLEDGED_ONLY`'den ayrılır; gecikme kaydı ve kolon anlamı kesinleşir; restore kapıları migration numarasına değil platform sözleşmesine bağlanır. Rev.4.6 (11 Aralık, §1.2) PM diliminin yayınlanmasından sonraki numara ve sözleşme eşlemesini, ürün sahibinin PM erken yayın istisnasını ve ayrı kabul kapılarını kaydeder; diğer tasarım kararları değişmez. Rev.3 (3 Aralık) metni: Güncel görüşme beyanı mevcut detay satırında tutulur. Başarılı gönderim ve onu kapatan karar iki eklemeli tabloda saklanır. Tekli ve çiftli yaşam döngüsü mevcut 049 rezervasyonunu, 044 kurum/kart güvenli activity anahtarını ve özgün makbuzunu kullanır. Bu belge fiziksel tasarım onayı içindir. **Kodlama, migration uygulaması, ENG-A2.2, ENG-B.1, genel aktivasyon ve production HOLD.**

## 1. Kaynak tabanı ve bağlayıcı sözleşmeler

- **Rev.4 tabanı:** GitHub `refs/heads/main` `788b8d82b015af5aa6eab0ce09bb6ecf354d985d` (#655). Sıralı migration kataloğunun başı [081_user_avatars.sql](../../../server/src/db/migrations/081_user_avatars.sql); production R1 ile `a273411` ve head 081'de çalışıyor ([R1 yayın kaydı](../2026-12-09-opnex-roadmap/r1-release-record.md)). Platform hazırlığı [#596](https://github.com/emrahozcelik/servora-med/pull/596) V1/078–V4/081 sözleşmelerini, [platform runbook'u](../../operations/platform-db-access.md) ve marker'sız legacy yolu getirdi. Rev.4.1 `590786a` üzerinde yeniden okundu; 788b8d8'den bu yana migration ve platform dosyaları değişmedi. Yol haritası: [K2 ve §6](../2026-12-09-opnex-roadmap/README.md#6-eng-a21-rev4-için-platform-notları).
- Rev.3 tabanı (tarihsel): inceleme çalışma kopyası `005f62d93b551b23150b74c6470100ca1a45f0e2` (#589). Sıralı Git migration kataloğunun başı [078_sale_delivery_attempt_foundation.sql](../../../server/src/db/migrations/078_sale_delivery_attempt_foundation.sql). Dosya SHA-256 değeri `595b6f3ce20c2172e60bdc2dbeafa4c88d52239b0b7eb7dc2652285915e8cac7`. #584 merge’ünden bu tabana migration ağacı değişmedi. Bu doğrulama Git kataloğuna aittir.
- Kabul edilen veri ve okuma [#578](https://github.com/emrahozcelik/servora-med/pull/578) · [ENG-A2.1](ENG-A2.1-veri-ve-okuma.md), komut ve transaction [#579](https://github.com/emrahozcelik/servora-med/pull/579) · [ENG-A2.2](ENG-A2.2-komut-sozlesmesi.md), döngü ve D03 [#580](https://github.com/emrahozcelik/servora-med/pull/580) · [ENG-B.1](ENG-B.1-dongu-ve-karar.md), uygulama sırası [#581](https://github.com/emrahozcelik/servora-med/pull/581) · [Birleşik handoff](ENG-UI-uygulama-handoff.md).
- Çalışan tabanın sınırları [#584 ENG-PRE replay](https://github.com/emrahozcelik/servora-med/pull/584), [#590 SALE-003.1A](https://github.com/emrahozcelik/servora-med/pull/590), [K1–K4](FLOW-001A-ENG-A.md) ve [DEMO-RETIRE ürün açıklaması](https://github.com/emrahozcelik/servora-med/pull/591). Domain sahipliği için [şema §4–5](../../../SERVORA_MED_SCHEMA_DRAFT.md#4-ownership-invariants) ve [SALE-002 / SALE-003A](../../../DECISIONS.md).

### 1.1 Rev.4 kapsamı ve rev.3 kabul sınırı

| Bölüm | Rev.4 durumu |
| --- | --- |
| §2–§6 (sütun sözlüğü, anahtar/CHECK/indeks, açık çevrim ve 049 replay, A/B/C ve offboarding, teyit imzası) | Rev.3 metni **değişmeden** geçerli. Değişmez snapshot, kapanış, zincir, teyit ve eşzamanlılık şartları korunur. Bu bölümlerdeki 078 atıfları rev.3 tabanını anlatır; 081 tabanındaki fark §1, §7–§11'de yazılıdır ve fiziksel kararı yeniden açmaz. |
| §7 roller ve saklama | **Yeniden inceleme.** #596'nın uygulanmış rol sözleşmesiyle uzlaştırma, DEMO-RETIRE sonrası yazıcı envanteri ve yeni §7.3 V5a/V5b iki boyutlu sözleşme. |
| §8 migration sırası | **Yeniden inceleme.** Aday numara 082, aynı PR'da V5a platform sözleşmesi, writer açılış kapısı V5b'ye bağlı. |
| §9 BR7 provası | **Yeniden inceleme.** Eski yedek production head 081; marked/unmarked restore ayrımı. |
| §10 bağımlılıklar | **Güncelleme.** DEMO-RETIRE kapandı; AK-03 kabul senaryoları eklendi. |
| §11 PG17 kabulü | **Güncelleme.** 081 tabanı, V5a ve V5b kabulleri ayrı satırlar. |

Rev.3'ün önceki kabulü (§2–§6 fiziksel tasarım) rev.4 incelemesinde yeniden tartışılmaz; rev.4 incelemesi yalnız yukarıda "yeniden inceleme" ve "güncelleme" denen bölümleri kapsar. Bu belge kod, migration veya aktivasyon yetkisi değildir.

### 1.2 Rev.4.6 — PM sonrası numara, sözleşme ve yayın sırası (11 Aralık 2026)

PM dilimi main'e girdi:

- [#661](https://github.com/emrahozcelik/servora-med/pull/661): migration `082_past_meeting_recovery` ve platform sözleşmesi `servora-platform-db-access-v5`;
- [#662](https://github.com/emrahozcelik/servora-med/pull/662): web.

§7.3 ve §8/1'in öngördüğü kayma böylece gerçekleşti. Bu bölüm yalnız eşlemeyi, yayın sırasını ve kabul kapılarını kaydeder. §2–§11'in diğer kararları değişmez.

**Numara ve sözleşme eşlemesi**

| Belgedeki ad | Rev.4.6 karşılığı | Not |
| --- | --- | --- |
| ENG şema migration'ı ("aday 082") | **Aday 083** | Uygulama PR'ında main yeniden okunarak kesinleşir; rezervasyon yoktur. 082 ve öncesine geriye dönük düzenleme yapılmaz. |
| "V5a" şema kimliği sözleşmesi | **`servora-platform-db-access-v6`** ↔ 083 | `platformContractMarker(head)` ↔ `platformContractHead(marker)` 1:1. İçerik §7.3/2 ile aynıdır: tarihçe tabloları, detay ve activity sütunları, FK/CHECK/UNIQUE/indeks, `servora_guard` allowlist'i ve platform aracı genişletmesi. |
| "V5b" aktivasyon profili | Ayrı sürümlü yetki profili | Marker değildir; v6'dan bağımsızdır ve ayrı onaylıdır (§7.3/3–4). |
| PM sözleşmesi | `servora-platform-db-access-v5` ↔ 082 | Guard rutini içermez. V1–V5 restore sözleşmeleri değişmeden korunur. |

"V5a" ve "V5b" yol haritası etiketleri olarak kalır; gerçek marker sürümleriyle karıştırılmaz. Bu belgede "082" geçen ENG kapıları "v6 taşıyan release" (head 083) olarak okunur. Restore, seal, ön koşul ve yayın kapıları numaraya değil sözleşmeye bağlıdır (§7.3).

**ENG-1 kapsamı (ilk uygulama dilimi)**

- Şema, fiziksel constraint ve indeksler (§8/2).
- Platform v6 kataloğu ve §7.3/2 platform aracı genişletmesi.
- BR7 legacy guard seal adımı (§7.3/5).
- Writer kapalı kalır. Okuma davranışı ve 082 kısıtları değişmez. V5b aktivasyonu bu dilimde yoktur.

**Kabul matrisi (eksiksiz korunur)**

- **PG01:** temiz kurulum, ayrıca sentetik **081→082→083** ve **082→083** upgrade yolları. Exact ledger, 078–082 davranışı korunur, iki tarihçe tablosu boş.
- **PG02–PG03:** §11'deki gibi.
- **PG14a:**
  - katalog testi v6;
  - exact V1/078–V5/082 restore;
  - 081 ve 082'den v6 head'ine upgrade;
  - allowlist dışı nesne retleri;
  - legacy ve split-role iki izole PG17 kümesi;
  - legacy guard seal ve §9 "V5a legacy yedeği" negatifleri.
- **PG04–PG13 ve PG14b:** kendi dilimlerinde, §11'deki gibi.

**Yayın sırası (ürün sahibi kararı, 11 Aralık 2026).** PM, mevcut production operasyon sorunları nedeniyle ENG-A2.1 kodlamasından önce yayınlanır. Bu karar, PM yayınının ENG tamamlandıktan sonra yapılması önerisinin yerine geçer.

- Production eski yedek tabanı PM yayınıyla 082 olur. §9'daki "eski 081 yedeği" provası ENG için iki tabanla yapılır: 081 (tarihsel R1) ve 082 (PM sonrası production).
- Migration 083 ve platform v6 hazırlığı devam edebilir.
- PM dışındaki production aktivasyonları, ENG kodlaması ve V5b aktivasyonu HOLD'dadır.

**Ayrı kabul kapıları.** Her kapı kendi kanıtını ve kendi onayını ister; biri diğerinin yerine geçmez.

| Kapı | Kapsam | Production işlemi mi? |
| --- | --- | --- |
| İzole kurulu release provası | Exact-main CI ve release paketi checksum'ı; sentetik veriyle izole Linux/PG17 üzerinde paket kurulumu, yedek, migration upgrade, platform sözleşmesi ve BR7 exact restore. | Hayır. Production deploy değildir. |
| Production deploy | Mevcut OPS-DEPLOY-002 güvenlik zinciri: exact-release, migration yetkisi, ön kontrol, deploy öncesi ve sonrası yedek, ürün sahibinin environment onayı. | Evet; ayrı onay. |
| Özellik bayrağı aktivasyonu | Örneğin `PAST_MEETING_RECOVERY_ENABLED`. Deploy'dan ayrı ve atomik env değişikliğiyle yapılır. Aktivasyon anı B1 kohort kaydına ayrı yazılır; öncesi ve sonrası ölçümleri karıştırılmaz. | Evet; ayrı onay. |
| ENG kodlama ve V5b aktivasyonu | ENG-1 ve sonraki dilimler, V5b profili. | Ayrı onay; HOLD. |

PM ve ENG için exact-release yayın güvenliği aynen korunur.

## 2. Fiziksel sütun sözlüğü

Aşağıda **Z** `NOT NULL`, **B** nullable anlamına gelir. Yazılı varsayılan dışında DB varsayılanı yoktur. Nullable yeni sütunlar eski satırlarda NULL kalır. Tarihçe sürümleri, zamanları ve iş değerleri sunucu tarafından açıkça yazılır. `uuid` kimlik, `timestamptz` olay anı, `date` kurum takvim günü, pozitif `integer` kart sürümüdür.

### 2.1 job_card_meeting_details

| Sütunlar | Tip · null · varsayılan | Sahip ve anlam |
| --- | --- | --- |
| `job_card_id`, `organization_id` | uuid · Z | Mevcut 007 kart ve kurum bağı. |
| `meeting_at`, `next_follow_up_at` | timestamptz · B | Gerçek zaman ve 007 legacy takip projeksiyonu. 027 önerisi kartta kalır. |
| `outcome`, `meeting_summary` | varchar(40), text · B | Mevcut legacy sonuç ve görüşmenin özeti. |
| `unsuccessful_reason_code`, `met_contact_id` | text, uuid · B | 042 projeksiyonu ve 056 fiilî kişi. Planlanan kişi `job_cards.contact_id` sahibindedir. |
| `created_at`, `updated_at` | timestamptz · Z · now() | Mevcut 007 satır zamanları. |
| `detail_format` | smallint · B | İlk bilinçli tipli PATCH’te 1. Alanlar temizlense de işaret kalır. |
| `occurrence`, `typed_outcome`, `not_held_reason`, `other_explanation` | text · B | Gerçekleşme HELD/NOT_HELD. Sonuç INTERESTED, DECISION_PENDING, NOT_INTERESTED, NONCOMMERCIAL_COMPLETED veya OTHER. Neden 042’nin beş kodudur. Açıklama tipli OTHER dalının beyanıdır. |
| `follow_up_intent`, `requested_channel`, `end_request_reason` | text · B | Fiziksel kodlar `NO_ADDITIONAL_FOLLOW_UP`, `REQUEST_FOLLOW_UP`, `CONFIRM_ROUTINE_PLAN`, `REQUEST_ROUTINE_END`. Kanal `ON_SITE` veya `PHONE`. T/X kapılarının sahibi K3’tür. NULL niyet yanıtsızdır. |
| `preferred_at`, `customer_confirmed_at` | timestamptz · B | Tercih ve müşterinin teyit ettiği saat ayrı beyanlardır. |
| `declaration_actor_id`, `declaration_customer_id`, `declaration_contact_id` | uuid · B | Son anlamlı tipli beyanın aktörü, müşteri bağlamı ve varsa o andaki planlı kişi. Güncel atama, fiilî kişi ve submit aktörü ayrı tutulur. |
| `declaration_engagement_kind`, `declaration_at` | varchar(40), timestamptz · B | Beyanın dayandığı görüşme amacı (015 `engagement_kind`) ve yazım anı. |
| `confirmed_effect_version`, `confirmed_effect_policy_version`, `confirmed_effect_signature` | integer, smallint, text · B | Sırasıyla önizleme kart sürümü, teyit normalleştirme/politika sürümü ve 64 küçük hex karakterli SHA-256. Üçü birlikte yazılır veya temizlenir. |
| `open_submission_id` | uuid · B | Yalnız DB yazım denetimlerinin yönettiği açık gönderim kimliği. Her kartın tek detay satırındaki koşullu güncelleme bu kartın açık çevrimini seri hale getirir. |
| `current_proposal_activity_id` | uuid · B | İleriye dönük işaretli bekleyen çevrimde 027 kanıt zincirinin ucu. Submit activity’sinde başlar, yetkili teklif değişikliğinde ilerler, çevrim kapanırken temizlenir. Karttaki 027 iş alanlarının sahibi değişmez. |

### 2.2 job_card_meeting_submissions

| Sütunlar | Tip · null · varsayılan | Sahip ve anlam |
| --- | --- | --- |
| `id` | uuid · Z · gen_random_uuid() | Değişmez gönderim kimliği. Finalization activity işareti için aynı UUID yazımdan önce ayrılabilir. |
| `organization_id`, `job_card_id`, `submitted_by`, `assigned_to_at_submit` | uuid · Z | Kurum, ziyaret, komut aktörü ve submit anındaki atanan. |
| `previous_version`, `submitted_version`, `submitted_at`, `submit_actor_role` | integer, integer, timestamptz, text · Z | Kart geçişi, sunucu olay anı ve o andaki domain rolü. |
| `submit_activity_id`, `submit_intent_id`, `submit_receipt_id` | uuid · Z | 044 kapsamlı submit activity’si, 049 ziyaret intent’i, özgün başarılı `processed_actions` satırı. |
| `snapshot_version`, `source`, `validation_policy_version`, `validation_branch` | smallint, text, smallint, text · Z | İçerik biçimi 1, `LEGACY`/`TYPED` kaynağı, uygulanan kural sürümü ve fiilen yürütülen dal. V1 dal sözlüğü `LEGACY_WITH_TIME`, `LEGACY_JOB010_2A`, `TYPED_HELD`, `TYPED_NOT_HELD`. |
| `customer_id`, `engagement_kind`, `planned_contact_id` | uuid · Z, varchar(40) · Z, uuid · B | Submit anındaki müşteri, 015 görüşme amacı ve planlı kişi. |
| `meeting_at`, `legacy_next_follow_up_at`, `legacy_outcome`, `legacy_unsuccessful_reason_code`, `meeting_summary` | timestamptz, timestamptz, varchar(40), text, text · B | Aynı submission’daki 007/042 değerleri. V1 doğrulama dalları §3’teki gerekli alanları zorunlu kılar. |
| `met_contact_id`, `met_contact_name`, `met_contact_title` | uuid, text, text · B | 056 fiilî kişi ve aynı tutarlı okumada dondurulan ad/unvan. Kimlik doluysa ad gerekir. Unvan eksik olabilir. |
| `occurrence`, `typed_outcome`, `not_held_reason`, `other_explanation`, `follow_up_intent`, `requested_channel`, `end_request_reason` | text · B | Tipli beyanın değişmez kopyası. Saf legacy’de bu alanlar boştur. |
| `preferred_at`, `customer_confirmed_at`, `declaration_at` | timestamptz · B | Personelin özgün zaman beyanları ve beyan yazım anı. |
| `declaration_actor_id`, `declaration_customer_id`, `declaration_contact_id`, `declaration_engagement_kind` | uuid, uuid, uuid, varchar(40) · B | Beyanın özgün bağlamı. Gönderim aktörü ve güncel 015/kart bağlamından bağımsızdır. |
| `confirmed_effect_version`, `confirmed_effect_policy_version`, `confirmed_effect_signature`, `confirmed_effect_canonical_input` | integer, smallint, text, text · B | Teyit kullanıldıysa önizleme sürümü, tarihsel normalleştirme/politika sürümü, 64 küçük hex SHA-256 ve imzaya giren özgün kanonik metin birlikte dondurulur. Varsayılan yok. [Dondurma kuralı](#62-teyit-girdisinin-dondurulması-ve-tarihsel-doğrulama) |
| `a_proposed_at`, `a_proposed_type`, `a_proposed_assignee_id`, `a_instructions`, `a_origin`, `a_proposed_by` | timestamptz, varchar(40), uuid, text, varchar(20), uuid · B | A. Başarılı submit’in kabul ettiği altı 027 alanı, tümü dolu veya tümü boş. |
| `sale_job_card_id`, `sale_previous_version`, `sale_submitted_version`, `sale_submit_intent_id` | uuid, integer, integer, uuid · B | Birlikte gönderimde eş satışın aynı finalization’daki kimliği, önceki/sonraki sürümü ve 049 katılımcısı. Zaten bekleyen satış için sürümler aynı olabilir. Tekli işlemde grup boştur. |

### 2.3 job_card_meeting_submission_resolutions

| Sütunlar | Tip · null · varsayılan | Sahip ve anlam |
| --- | --- | --- |
| `id` | uuid · Z · gen_random_uuid() | Değişmez kapanış kimliği. |
| `organization_id`, `job_card_id`, `submission_id`, `resolved_by` | uuid · Z | Aynı kurum/kart/gönderim ve kapanış aktörü. |
| `resolution_version`, `resolution_kind`, `resolved_at`, `resolver_role` | smallint, text, timestamptz, text · Z | İçerik biçimi 1. İşlem APPROVE, REQUEST_REVISION, WITHDRAW_FROM_APPROVAL, CANCEL veya INVALIDATE ve o andaki rol/zaman. |
| `previous_version`, `resolved_version` | integer · Z | Kapanış komutunun ziyaret öncesi/sonrası sürümü. Önceki sürüm offboarding nedeniyle submit sürümünden büyük olabilir. |
| `proposal_tip_activity_id` | uuid · Z | Her kapanış türünde açık çevrimin son kanıt activity’si. Ara değişiklik yoksa submit activity’si. B ve C’den bağımsızdır. |
| `resolution_activity_id`, `resolution_receipt_id`, `resolution_intent_id` | uuid · Z/Z/B | Komuta ait activity ve başarılı makbuz. 049 intent yalnız INVALIDATE’te boştur. |
| `reason`, `invalidation_reason_code`, `revision_correction_due_at` | text, text, timestamptz · B | Komutun kabul ettiği gerekçe, INVALIDATE neden kodu ve varsa revizyon düzeltme anı. Vade, mevcut `correctionDueAt` sözleşmesindeki ISO zamanı taşır. |
| `decision_kind` | text · B | Yalnız APPROVE’da açık karar. V1 `LEGACY_APPROVAL`, `ROUTINE_CONTINUE`, `ROUTINE_CONTINUE_RESCHEDULED`, `NON_ROUTINE_NO_FOLLOW_UP`, `ROUTINE_END_ACCEPTED`, `ROUTINE_END_REJECTED`. |
| `b_proposed_at`, `b_proposed_type`, `b_proposed_assignee_id`, `b_instructions`, `b_origin`, `b_proposed_by` | timestamptz, varchar(40), uuid, text, varchar(20), uuid · B | B. Onay finalization’ında gerçekten değerlendirilen 027 grubu. APPROVE ve boş grup, onayda öneri bulunmadığı anlamına gelir. |
| `proposal_change_evidence` | jsonb · B | APPROVE’da zorunlu sıralı kanıt dizisi, değişiklik yoksa `[]`. Öğe alanları §5’te. |
| `proposal_preserved`, `preapproval_operational_change`, `manager_adjusted`, `system_rescheduled` | boolean · B | APPROVE’da tümü açık true/false. B’nin C’de korunması ve üç ayrı değişiklik kaynağı. Kaynaklar aynı kararda birlikte bulunabilir. |
| `c_scheduled_at`, `c_scheduled_ends_at`, `c_type`, `c_assignee_id`, `c_instructions`, `c_priority`, `c_due_date`, `follow_up_job_card_id` | timestamptz, timestamptz, varchar(40), uuid, text, varchar(20), date, uuid · B | C. Nihai uygulanan başlangıç ve özgün planlanan bitiş, tür, atanan, talimat, öncelik, vade ve oluşan takip kartı. Başlangıç ve bitiş yeni çocuğun transaction içinde dönen satırından alınır. SALES_MEETING’de bitiş başlangıçtan sonra ve vade NULL. GENERAL_TASK için kanonik bitiş NULL, vade isteğe bağlı. |
| `sale_job_card_id`, `sale_previous_version`, `sale_resolved_version`, `sale_resolution_intent_id`, `sale_delivery_job_card_id` | uuid, integer, integer, uuid, uuid · B | Kapanışın özgün eş satış etkisi. Satış alanları bir grup. Teslimat yalnız yetkili çiftli APPROVE bu teslimatı gerçekten oluşturduysa yazılır. |

## 3. Anahtar, CHECK ve indeks matrisi

| Kapsam | DB kuralı | Transaction ve restore denetimi |
| --- | --- | --- |
| Detay kimliği ve mevcut indeks | Mevcut PK `(job_card_id)`, 007 kurum/kart FK, 056 kurum/fiilî kişi FK ve indeksleri korunur. Beyan aktörü, müşteri ve planlı kişi kendi kurum anahtarlarına FK. Kanıt ucu `(organization_id,job_card_id,current_proposal_activity_id)` ile 044’e, açık ID `(organization_id,job_card_id,open_submission_id)` ile gönderim anahtarına FK. Mevcut detay PK’sine gönderimden `job_card_id` FK eklenir. İki FK da RESTRICT. Kurum uyumu detay ve gönderimin mevcut kart FK’leriyle sabittir. | Kart türü SALES_MEETING, düzenleme yetkisi, aynı müşteri/kişi ve değişen fiilî kişinin aktifliği. Açık ID ve kanıt ucu runtime’ın doğrudan yazımına kapalıdır. Bakım dışında biri doluyken diğeri de doludur; bakımda ara durum aynı transaction ile sınırlıdır. |
| Detay biçimi | `detail_format IS NULL OR detail_format = 1`. NULL biçimde yeni beyan/teyit alanlarının tamamı NULL. Tipli biçimde beyan aktörü, müşteri, amaç ve zaman birlikte dolu, plan kişisi isteğe bağlı. Taslak semantik alanları eksik olabilir. | Alan atlama korur, izinli açık null temizler. Etki bağlamı değişince tipli yazıcı güncel teyidi yeniden değerlendirir. 027 ucu biçimden bağımsızdır ve işaretli legacy çevriminde de dolabilir. |
| Detay ve gönderim sözlükleri | 007/042/015, 027, mevcut domain rolü ve JobCard türü/önceliği değerleri referans alınır. NOT_HELD’de gerçek zaman, fiilî kişi, tipli sonuç ve legacy takip zamanı boş. HELD’de tipli NOT_HELD nedeni boş. Açıklama yalnız tipli sonuç veya neden OTHER ise kalabilir. Güncel detay teyit paketi tümü NULL veya üçü dolu, sürümler pozitif, imza 64 küçük hex. | K3, +15 dakika, yetki, aynı müşteri, izinli niyet ve 027 ile anlam uyumu DB satır CHECK’ine taşınmaz. |
| Gönderim kimliği | PK `(id)`, UNIQUE `(organization_id,job_card_id,id)` (kapanış FK hedefi), UNIQUE `(organization_id,job_card_id,submitted_version)` (azalan imleç ve çevrim taraması). UNIQUE `submit_activity_id`, `submit_intent_id`, `submit_receipt_id`. Katılımcı intent için NULL dışı UNIQUE. | 044 activity, 049 intent ve makbuz aynı komutu, sürümleri ve aktörü doğrular. Pozitif ziyaret sürümleri için V1 `submitted_version = previous_version + 1`. Satış grubu tümü NULL veya tümü dolu, satış sürüm farkı 0 veya 1 ve satış ID’si ziyaretten farklı. |
| Gönderim içeriği | V1 snapshot, kaynak ve doğrulama dalı karşılıklı CHECK. `TYPED_HELD` saat, dolu özet, HELD ve tek tipli sonuç ister. `TYPED_NOT_HELD` NOT_HELD, neden ve özet ister, gerçek zaman, fiilî kişi ve sonuç boş kalır. Her iki tipli OTHER dalında dolu açıklama, sonlandırma talebinde dolu gerekçe. `LEGACY_WITH_TIME` saat ve mevcut legacy submit alanlarını, `LEGACY_JOB010_2A` ise saat ve takip NULL, FOLLOW_UP_REQUIRED, geçerli 042 neden ve özet koşullarını taşır. Legacy readiness fiilî kişiyi bu dalda denetlemediğinden, mevcut başarılı legacy komutun ham fiilî kişi değeri korunur. Böyle bir çelişki K2 okumasında UNKNOWN_LEGACY olur. Legacy’de yeni beyan/teyit alanları NULL. 007 özet ve takip sırası korunur. A tam 027 grubu veya tümü NULL. Fiilî kişi yoksa ad/unvan boş. | Doğrulama dalı gerçekten yürütülen yoldan gelir. Başarılı submit’te K3 ve geçerli teyit/uyumluluk kontrolü tamamlanır. Legacy NOT_HELD okuması için aynı onaylanan sürümün 2a dal kanıtı ve fiilî kişinin boş olması gerekir. [Mevcut readiness](../../../server/src/modules/job-cards/submission-policy.ts#L116) |
| Gönderimde teyit kanıtı | `confirmed_effect_*` dörtlüsü tümü NULL veya tümü dolu. Dolu pakette sürümler pozitif, imza küçük hex ve `encode(sha256(convert_to(confirmed_effect_canonical_input, 'UTF8')), 'hex') = confirmed_effect_signature`. | Finalization, teyidin kullanıldığı durumda tam paketi dondurur. Restore sürümlü biçimi, hash’i ve snapshot bağını [§6.2](#62-teyit-girdisinin-dondurulması-ve-tarihsel-doğrulama) uyarınca denetler. [PostgreSQL 17 SHA-256 ve UTF-8](https://www.postgresql.org/docs/17/functions-binarystring.html) |
| Kapanış kimliği | PK `(id)`, UNIQUE `(submission_id)` ve bileşik FK `(organization_id,job_card_id,submission_id)` → gönderim üçlüsü. UNIQUE activity ve makbuz, intent ve satış katılımcı intent’inde NULL dışı UNIQUE. Pozitif kapanış sürümü `resolved_version = previous_version + 1`. Satış grubu doluysa sürümler pozitif ve mevcut izinli geçişe göre fark 0 veya 1; eş satış ziyaretten farklı. | Doğru güncel çevrim, `previous_version >= submitted_version`, geçerli durum/sürüm, satış ve erişim. |
| Kapanış şekli | APPROVE’da karar ve dört boolean dolu, B ve C kendi tamlık kurallarına bağlı, kanıt JSON’u array. Diğer işlemlerde karar, B, C, kaynak dizisi ve dört boolean boş. Yalnız REQUEST_REVISION’da düzeltme vadesi dolabilir. REQUEST_REVISION/CANCEL için gerekçe doludur. INVALIDATE’te mevcut neden kodu, varsa not (`OTHER` için zorunlu), ADMIN rolü, boş intent/satış grubu ve zorunlu activity/makbuz. INVALIDATE dışı neden kodu NULL. CANCEL’da eş satış grubu boş. | Karar ve kaynak/rol uyumu, JOB-009 etkileri, güncel kanıt ve semantik plan kontrolü. APPROVE dışındaki kapanışta izinli çiftli geçiş varsa satış grubu dört alanıyla dolu. Satış teslimatı yalnız çiftli APPROVE’da, kendi satışına bağlı. |
| B ve C | B tam altılı veya tümü NULL. C yoksa sekiz alan da NULL. Varsa başlangıç/tür/atanan/talimat/öncelik/çocuk dolu ve geçerli. SALES_MEETING’de bitiş zorunlu ve başlangıçtan ileri, vade NULL. GENERAL_TASK’ta bitiş NULL ve vade isteğe bağlı. Onay follow-up yolu PRODUCT_DELIVERY planı üretmez. Devam, farklı tarihle devam ve sonlandırma reddi tam C ister. Takipsiz tamamlanma ile sonlandırma kabulünde C boş. Legacy onayda mevcut işlem sonucu tam C veya tümü NULL. | Takip çocuğu kaynak ziyarete bağlı olmalı, satış teslimatıyla aynı ID olamaz. C, çocuğun oluştuğu andaki planı taşır. Geç onay ve manuel plan uygunluğu servis sahibindedir. Yeni çocuğun ilk planlanan bitişi C’den okunur. Sonraki yeniden planlama veya restore C’yi güncel çocuktan hesaplamaz. [Mevcut vade kuralı](../../../server/src/modules/job-cards/create-input.ts#L89) |
| Kapsamlı ilişkiler | Her iki tarihçe tablosunda kurum/kart FK. Müşteri, kişi ve kullanıcılar kendi `(organization_id,id)` anahtarlarına, eş satış/takip/teslimat kartları kartın kurum anahtarına bağlanır. Activity daima mevcut **044** `job_card_activity_logs_org_job_id_key (organization_id,job_card_id,id)` anahtarına bağlanır. Intent ve makbuz kendi UUID PK’lerine FK. Tarihçe sahip ve kaynak FK’leri `ON DELETE RESTRICT`. | Intent ve makbuzun kapsamı UUID FK ile tek başına kanıtlanmaz. §4’teki işlem eşleşmesi ve restore denetimi zorunludur. Kişinin müşterisi ve kartların domain kaynak referansı ayrıca doğrulanır. |
| 027 değişiklik kaynakları | Mevcut activity tablosuna nullable `meeting_proposal_submission_id`, `meeting_proposal_previous_activity_id`, `meeting_proposal_receipt_id` (uuid, varsayılan yok). Kanıtlı değişiklikte üçü dolu, diğer olaylarda üçü NULL. İlk ikisi kurum/kart/snapshot ve mevcut 044 üçlü anahtarına FK; makbuz UUID PK’ye FK. Kapanışın zorunlu `proposal_tip_activity_id` alanı da mevcut 044 anahtarına FK. Tümü RESTRICT. | Özgün offboarding makbuzu farklı kartların birden fazla activity’si tarafından paylaşılabilir. Makbuz kimliğinin bu activity’lerde tekil olması gerekmez. |
| Ek indeks yaklaşımı | PK/UNIQUE B-tree’leri tekrar oluşturulmaz. Kapanış lookup `submission_id`; history/restore anti-join `(organization_id,job_card_id,submitted_version)`. Activity’nin kanıt snapshot, önceki activity ve makbuz FK’leri için ayrı nullable B-tree’ler. İsteğe bağlı satış, takip çocuğu ve teslimat için kendi tablolarında `(organization_id,<kart ID>) WHERE <kart ID> IS NOT NULL`. | Referans kontrolleri, planlı silme ve uzun geçmişte sayfalama sentetik hacimle ölçülür. Kişi/aktör FK tarama maliyeti uygunsuzsa ek indeks amacı ve planı ayrı kaydedilir. |

027’nin mevcut `IN (...)` dallarında tip ve kaynak için açık `IS NOT NULL` yoktur. Diğer alanlar doluyken bu iki alandan birinin NULL olması `CHECK` sonucunu UNKNOWN yapabilir. Yeni A/B gruplarında tümü NULL veya **her sütun açıkça NOT NULL** ve geçerli sözlük şartı kullanılır. 078’in teslimat kanıtı grubu iyi bir yerel karşılaştırmadır. Zorunlu koşullu blokların tamamı `CHECK ((ifade) IS TRUE)` ya da iki değerli NULL kontrolleriyle yazılır. JSON için SQL NULL ve JSON `null` ayrılır. PostgreSQL `CHECK` UNKNOWN’a izin verir, UNIQUE varsayılanında NULL’lar ayrı sayılır, bileşik nullable FK `MATCH SIMPLE` altında boş isteğe bağlı ID’yi atlar. Bu yüzden grup şekli CHECK ile korunur. Başka tablo sorgulayan CHECK kullanılmaz. Kısmi indeksin koşulu aynı tablonun alanlarıyla sınırlıdır. [027](../../../server/src/db/migrations/027_follow_up_proposals.sql) · [044](../../../server/src/db/migrations/044_job_card_accountability_facts.sql) · [078](../../../server/src/db/migrations/078_sale_delivery_attempt_foundation.sql) · [PostgreSQL 17 constraints](https://www.postgresql.org/docs/17/ddl-constraints.html) · [PostgreSQL 17 partial indexes](https://www.postgresql.org/docs/17/indexes-partial.html)

## 4. Açık çevrim, kilitler ve 049 replay

### 4.1 Açık snapshot tekilliği

Açık gönderim, kapanış kaydı bulunmayan snapshot’tır. Önceki tasarımdaki ertelenebilir anti-join, REPEATABLE READ’in eski görünümünde bir başka işlemin yeni snapshot’ını kaçırabilir. Tekillik artık iki farklı history satırını okumaya değil, mevcut **tek detay satırını yazmaya** dayanır. Geçerli durumu okumak için açık ID kullanılır. BR7, ID ile anti-join sonucunu karşılıklı doğrular.

| DB yazımı | Atomik kontrol |
| --- | --- |
| Gönderim INSERT, AFTER ROW | Aynı kurum/kart detay satırında `open_submission_id IS NULL` koşuluyla açık ID’yi yeni snapshot’a ve kanıt ucunu submit activity’sine ayarla. Bir satır güncellenmezse tüm INSERT’i geri al. Gönderim FK’si nedeniyle detay satırı zorunludur. |
| İşaretli öneri activity INSERT, AFTER ROW | Aynı detay satırında `open_submission_id` ve önceki activity ucu beklenen kimliklerse kanıt ucunu yeni activity’ye ilerlet. Korunan 027 ve activity aynı transaction’dadır. |
| Kapanış INSERT, AFTER ROW | Aynı detay satırında açık ID hedef snapshot ve kanıt ucu kapanışın dondurduğu activity ise ikisini temizle. Bir satır güncellenmemesi kapanış INSERT’ini geri alır. Kapanışın UNIQUE anahtarı aynı snapshot’a ikinci çözümü ayrıca engeller. |
| Yetkili temizleme | Kapanış DELETE açık ID’ye dokunmaz. `DEFERRABLE INITIALLY DEFERRED` AFTER DELETE denetimi yalnız bu kapanışın kendi snapshot’ı aynı transaction’da silindiyse geçer. Bu koşul yeni yazılan başka snapshot’ı taramaz. Açık snapshot siliniyorsa bütün kanıt çevrimi §7.2’deki sırayla kaldırılır; snapshot BEFORE DELETE denetimi yalnız kendi ID’sine ait slotu temizler. Kapalı eski snapshot’ın silinmesi yeni açık ID’yi etkilemez. Bakım açık kanıt ucunu geçici olarak ayırdığında aynı snapshot’ın silindiği commit sonunda ayrıca doğrulanır. Bu kontrol, normal kapanışın iki slot alanını birlikte temizlemesinden ayrıdır. |

READ COMMITTED’de farklı sürümlerle doğrudan iki INSERT, tek detay satırının kilidinde yarışır. Kazanan commit edince ikinci UPDATE koşulu tekrar değerlendirir, dolu slotta sıfır satır ve iş hatası döner. Kazanan rollback olursa diğeri devam edebilir. REPEATABLE READ’de iki işlem boş slotu aynı eski görünümde görse bile kaybeden aynı satıra yazarken PostgreSQL `40001` ile transaction’ı iptal eder. Güncel görünümde slot doluysa doğrudan ret gelir. SERIALIZABLE’da da bir serialization hatası bütün transaction’ın yeniden değerlendirilmesini gerektirir. Bu hata yeni bir işlem kimliği uydurmaya yol açmaz. İzinli runtime INSERT, domain yetkisi ve 049 doğrulamasının yerine geçmez; bu DB kuralı doğrudan INSERT’in de iki açık kayıt üretememesini sağlar. Commit sonu snapshot yokluğu denetimi yalnız bakım yetkisinin tamamlayıcı kuralıdır. [PostgreSQL 17 izolasyon](https://www.postgresql.org/docs/17/transaction-iso.html) · [Constraint trigger](https://www.postgresql.org/docs/17/sql-createtrigger.html)

### 4.2 Ortak kilit ve replay protokolü

**049 transaction sırası.**

1. Sözdizimi ve yetki kapısından sonra özgün işlem anahtarı ile yetkili replay aranır. Üretimde kullanılacak akış #584’teki gibi, güncel eş satış veya sürüm koşulları kontrol edilmeden önce özgün tekli/çiftli makbuzu arar. Replay aynı makbuzu verir, yeni iş etkisi veya yayım üretmez.
2. Yeni rezervasyon kısa 049 transaction’ında ID sıralı kart kilitleri, makbuz tekrar kontrolü, iki namespace koruması ve önkoşullarla yapılır. Eş satış varsa ayrı katılımcı intent ve ortak rezervasyon anı/TTL kullanılır. Konum sağlayıcısı mevcut akışta kilit dışındadır.
3. Finalization mevcut makbuz kimliğini edinir. Kilit sırası kullanıcılar → müşteriler → kişiler → ürünler → UUID sıralı kartlar → ana/katılımcı intent’lerdir. Kart kilidinden sonra yeni bir referans kilidi alınmaz. Kapanışta kart sürümü, açık hedef ve varsa güncel eş satış sürümü yeniden doğrulanır. İzinli INVALIDATE mevcut critical-action yolunun yetki ve kilit protokolünü kullanır.
4. 027, yeni kart durumu, activity, tarihçe, bağlı iş/teslimat, tamamlanmış intent’ler ve başarılı makbuz mevcut finalization içinde atomiktir. 049, makbuzu önce `processing` olarak ekler. Aynı makbuzun UUID’si finalization içinde elde edilir ve tarihçenin FK’sine yazılır. Başarılı commit sonunda tarihçe asla `processing` makbuzuna bağlı kalmaz. Geçici satır durumu için salt FK yeterli değildir. Son durum doğrulaması, kuralın devreye girdiği uygulama ile aynı transaction sınırında ve restore’da yapılır. TTL işten önce ve sonra mevcut DB saatiyle denetlenir. Alt adım veya commit hatasında bütün iş etkileri geri alınır, gerekiyorsa 049 ayrı hata kaydı kalır. Belirsiz commit özgün makbuzdan çözülür. Yayım yalnız başarılı yeni commit sonrası gerçekleşir.

**Offboarding kilit sırası.** Bugünkü `readPlan(lock=true)` önce kartları ve daha sonra müşterileri `FOR UPDATE` ile alıyor. ENG finalization’da müşteri, karttan önce kilitleniyor. Aynı müşteri ve kart üzerinde iki transaction ters sırada bekleyebilir. Offboarding yazar kapısı açılmadan şu ortak sıra uygulanır.

1. Mevcut özgün makbuz claim’i ve kullanıcı kilitleri korunur. Aktör, hedef ve replacement kümesi rolüne uygun kilitle tek UUID sırasına alınır; kilit sonrası ADMIN/aktiflik, STAFF hedefi ve replacement uygunluğu yeniden okunur. Okuma amaçlı `readPlan` preview satır kilitlemez.
2. Execute, kullanıcı kilitleri altında etkilenen kartları ve müşteri adaylarını kilitsiz keşfeder. Müşteri kümesi devir kapsamındaki müşterileri ve review kapsamındaki kartların müşteri referanslarını içerir. Gerekli müşteri → kişi → ürün referanslarını kendi içinde UUID sırasıyla kilitler. Offboarding yalnız kullandığı referansları alır. Ardından kartları UUID sırasıyla, sonra detay/slotu ve gerekirse intent ve mevcut takvim/reminder/conversation kayıtlarını kendi sabit sırasıyla kilitler.
3. Kilitlerden sonra aynı işlem zamanı ile kart, atanan, 027 grubu, müşteri, açık hedef, kanıt ucu, terminal teklif ve mevcut weekly blocker kuralları tekrar okunur. Plan hash’i, sürümler, yetki ve aday ID kümeleri yeniden doğrulanır. Kilitlenmemiş yeni referans veya kart bulunduğunda daha erken sıradaki kilit karttan sonra edinilmez. Transaction, yazım ve başarılı makbuz bırakmadan mevcut `STALE_PLAN` yoluna döner. Kullanıcının sahiplik değişikliğiyle yarışan yazıcılar, var olan kullanıcı kilidi ve aktiflik kontrollerini sürdürür.
4. Approve, withdraw, submit ve offboarding yarışında kazananın commit ettiği durum ve kanıt ucu yeniden okunur. Offboarding önceyse onay yeni B ve kart sürümünü ister. Kapanış önceyse devir eski çevrime activity ekleyemez; önceki plan stale veya terminal inceleme olur. Submit önceyse geçerli değişiklik yeni açık snapshot’a aittir. Offboarding önceyse submit güncel sürüm, 027 ve teyitle yeniden değerlendirilir. [Offboarding readPlan](../../../server/src/modules/people/offboarding.ts#L1119) · [Offboarding execute](../../../server/src/modules/people/offboarding.ts#L350) · [049 finalization](../../../server/src/modules/job-cards/repository.ts#L5981)

**Bağ kanıtı.** Başarılı submit activity’sinin sürümlü metadata’sı snapshot UUID’si, yazar işareti ve ziyaret geçiş sürümlerini taşır. Kapanış activity’si çözüm ve hedef gönderim kimliklerini, işlem ve sürüm çiftini taşır. 044 bileşik FK her iki activity’yi ziyaret kapsamına sabitler. Servis ve restore, activity olayını/aktörünü, 049’un `COMPLETED` durumunu, komutunu, ana ve katılımcı kart/aktör/anahtarlarını, beklenen sürümleri, aynı rezervasyon ve tamamlama grubunu doğrular. Makbuz ile ana intent eşlemesi `(organization_id,user_id,client_action_id,operation_key)` ve mevcut `request_hash` üzerinden yapılır; null legacy hash’e mevcut kurallar uygulanır. Başarılı `completed` makbuz ve doğru HTTP sonucu gerekir. Katılımcı intent kendi bağımsız makbuzunu almaz. Tekli/çiftli kimlikler özgün namespace ve özgün katılımcıyla çözülür; yeni eş satışa göre tarihsel hash kurulmaz. Çiftli submit’te satış zaten WAITING_APPROVAL ise satış kartı için ayrılan katılımcı intent yine aynı `clientActionId`, hash, rezervasyon anı ve TTL ile alınır ve ziyaret ana intent’iyle aynı anda COMPLETED olur. Bu katılımcının `expected_version` değeri snapshot’taki eş satış önceki/sonraki eşit sürümlerini bağlar. Satışın durumu/sürümü değişmez ve satışa submit activity ya da ikinci makbuz yazılmaz. Ziyaret snapshot’ı satış ID’sini ve katılımcı intent’ini içerir; mevcut legacy makbuz projeksiyonu satış geçişi yokken `linkedSaleJobCardId` eklemez. Restore bunun için satış activity’si veya ayrı makbuz beklemez. Eş satış hareket ettiğinde eski SALE-002 etkileri geçerlidir. Özgün çiftli replay daha sonra satış durumu/ilişkisi değişse de aynı kimlikle çözülür. [Çiftli submit](../../../server/src/modules/job-cards/service.ts#L7442)

| Kapanış | Activity | Makbuz ve intent |
| --- | --- | --- |
| APPROVE | JOB_APPROVED | Özgün 049 ana intent ve makbuz, varsa kayıtlı satış katılımcısı. |
| REQUEST_REVISION | JOB_REVISION_REQUESTED | Özgün 049 işlemi. Gerekçe ve varsa vade komut sözleşmesinden gelir. |
| WITHDRAW_FROM_APPROVAL | JOB_APPROVAL_WITHDRAWN | Özgün 049 işlemi. İzinli çiftte katılımcı kanıtı korunur. |
| CANCEL | JOB_CANCELLED | 049 tekli. JOB-009 etkileri kendi komut kanıtına bağlıdır. |
| INVALIDATE | JOB_INVALIDATED | Mevcut `JOB_INVALIDATE:<jobCardId>` critical-action makbuzu ve ADMIN. Kapanış intent’i ve eş satış etkisi yoktur. ACTIVE güncel üye ENG-B.1 kapısında durur. |

Tarihçe öncesi saf legacy kapanış geçmiş üretmez. İşaretli legacy kapanış güncel snapshot’ı kilit altında çözer ve eski hash ile dış makbuz şeklini korur. Tipli istemci hedefi açık gönderir; snapshot ID ve komutun kabul ettiği yeni anlamlı girdiler hash’e girer. Yazar işareti, intent/makbuz ve snapshot birbirini doğrular. Zorunlu işaret veya bağ eksikse legacy yoluna düşülmez. İşaret ve kanıtın birlikte silinmesi durumunda bağımsız kaynak bulunmuyorsa bu ayrım her eski kayıt için yeniden kurulamaz. Bu sınırlama eklemeli izin, transaction ve BR7 kabulünün gerekçesidir. [049](../../../server/src/db/migrations/049_job_card_lifecycle_intents.sql) · [Makbuz/finalization](../../../server/src/modules/job-cards/repository.ts#L5809) · [ENG-PRE](https://github.com/emrahozcelik/servora-med/pull/584)

## 5. A/B/C ve çoklu offboarding kanıtı

A, aynı submit’te kabul edilen 027 grubu. B, onay kilidi altında okunan 027 grubu. C, onayla gerçekleşen plan ve özgün çocuk kimliği, başlangıcı ve bitişi. C’nin bitişi çocuğun yaratıldığı transaction’da dönen `scheduledEndsAt` değeridir. Bir plan revizyonundan veya güncel süreden yeniden hesaplanmaz. B/C için yöneticinin alan değişiklikleri ve sistemin zaman ayarı ayrı kaydedilir. [Mevcut çocuk yazıcısı](../../../server/src/modules/job-cards/service.ts#L3429) · [Kanonik bitiş](../../../server/src/modules/job-cards/job-card-duration.ts#L14)

Bugünkü `JOB_FIELDS_UPDATED` activity’si eski/yeni atananı, `STAFF_OFFBOARDED` nedenini, aktörü ve türetilmiş action ID’yi taşır. Yeni kanıtlı yazıcı §3’teki üç FK’yi, metadata’da kanıt biçimi 1’i, önceki/sonraki kart sürümünü ve 027’nin önceki/sonraki tam değerlerini aynı transaction’da ekler. Başarılı `USER_OFFBOARDING:<targetUserId>` makbuzu hâlihazırda birden fazla kartı içerebilir. Makbuzun kurum, aktör, işlem ve ilgili kart etkisi doğrulanır. Activity kimliği, aynı snapshot içinde bir kez kullanılabilir; makbuz UUID’si birden çok kartın activity’sinde tekrarlanır. 027’ye yazabilen her izinli bekleyen-çevrim yolu aynı zinciri korur. [Kart UPDATE’i](../../../server/src/modules/people/offboarding.ts#L580) · [Activity yazımı](../../../server/src/modules/people/offboarding.ts#L922)

**Her kapanışta** `proposal_tip_activity_id` kilit altında mevcut detay ucundan alınır. Ara değişiklik yoksa doğrudan aynı submit activity’sine bağlanır. Kapanıştan sonra detay ucu değişse veya boşalsa bile FK’lerle bağlı geçmiş uç, ara activity’ler ve özgün makbuzlar korunur. Zincir uçtan geriye doğru aynı kurum/kart/snapshot’a ait önceki activity FK’leriyle submit’e kadar izlenir. Her adımın önceki ve sonraki kart sürümleri, eski/yeni 027 değeri, yetkisi ve başarılı makbuzu doğrulanır. Canlı işlemde eksik kaynak bütünlük hatası, bilinen eski sürüm veya kapanmış hedef yeni komut için sürüm/çevrim çakışmasıdır. Kart sürümü boşluklarına izin verilir; zaman damgası yakınlığı veya UUID sırası kanıt değildir. Kopuk, döngüsel, yeniden kullanılan ya da başka kapsama ait kanıt yeni kapanışı ve restore hazır sonucunu durdurur.

**Restore’da zincirin tamlığı.** BR7 her gönderim için iki activity ID kümesini ayrı çıkarır. İlki `job_card_activity_logs` içindeki aynı `(organization_id, job_card_id, meeting_proposal_submission_id)` kapsamına bağlı bütün teklif değişiklikleridir. İkincisi açık gönderimde detayın kanıt ucundan, kapalı gönderimde ilgili kapanışın dondurulmuş ucundan, önceki activity FK’lerini izleyerek submit’e ulaşırken ziyaret edilen değişikliklerdir. Submit activity’si zincirin başlangıcıdır ve iki kümenin dışında tutulur. Her iki yöndeki küme farkı boş olmalıdır. Traversal tekrar veya döngü görürse, yanlış kurum/kart/snapshot’a girerse ya da tam o submit’te bitmezse hata verir. Yazar biçimiyle işaretlenmiş bir değişiklikte eksik veya çelişkili typed bağ da hatadır. Böylece uca bağlı zincir tek başına geçerli görünse veya 027 değeri tekrar A’ya dönse dahi zincir dışındaki, aynı snapshot’a bağlı bir değişiklik gözden kaçmaz. Önceki çevrimin veya başka kartın geçerli activity’si kendi snapshot’ında doğrulanır. Kapanış türü bu denetimi değiştirmez. [PostgreSQL 17 küme farkı](https://www.postgresql.org/docs/17/queries-union.html)

Yalnız APPROVE, B/C ve `proposal_change_evidence` alanlarını yazar. Dizi öğesi V1’de `activityId`, `previousActivityId`, `receiptId`, `actorId` (UUID), `previousJobVersion`, `resultingJobVersion` (pozitif integer), `source` (`STAFF_OFFBOARDING`) ve `before`/`after` (027’nin altı anahtarı) içerir. DB array biçimini, servis ve restore dizinin kanonik zincirle aynı olduğunu doğrular. Revizyon, geri çekme, iptal ve geçersizleştirme ise yalnız kanıt ucunu dondurur; karar, B/C ve onay dizisi NULL kalır.

Örneğin v12 submit Ece’yi kaydeder. v13 Can’a, v16 yeniden Ece’ye devir olur. Onayda B yine Ece iken iki farklı activity korunur; aynı makbuz başka bir kartın devrini de belgeleyebilir. Geri çekme kazanırsa aynı kanıt zinciri uçtan bulunur ve onay alanları boştur. Onay kazanır ve yönetici tarihi değiştirirse `preapproval_operational_change` ile `manager_adjusted` birlikte true olabilir. Onay çocuğu sonradan yeniden planlandığında C’deki ilk başlangıç, bitiş ve ID sabit kalır.

## 6. Teyit imzası ve karma sürümler

| Sürümlenen değer | Bağımsız sahibi |
| --- | --- |
| `detail_format` | Depodaki güncel beyan. NULL legacy, 1 ilk tipli biçim. |
| `snapshot_version`, `resolution_version` | Gönderim ve kapanışın birbirinden bağımsız içerik sözleşmeleri. |
| `meetingContractVersion` | API anlaşması. V2 gerçekten anlaşılmadan tipli istemci yazımı açılmaz. 056 capability’si ayrı kalır. |
| `validation_policy_version`, `validation_branch` | Submit’te gerçekten uygulanan kural ve dal. Bugünkü kuralla geçmiş değerlendirme üretilmez. |
| `confirmed_effect_policy_version`, `confirmed_effect_version` | Teyit imzasının algoritma/politikası ve önizleme kart sürümü. |
| Activity yazar/kanıt sürümü, JobCard `version` | Tarihçe nesli/kanıt biçimi ve mevcut eşzamanlılık, ayrı değerlerdir. |

### 6.1 Teyit imzası V1

V1 girdisi boşluksuz bir JSON dizisinin UTF-8 baytlarıdır. BOM, satır sonu ve Unicode kaçışına dönüştürme yoktur. Alanlar her zaman bu sırada bulunur. Zaman girdisi doğrulanmış bir an, milisaniye hassasiyetinde UTC `YYYY-MM-DDTHH:mm:ss.sssZ`; UUID küçük harfli kanonik metin; sayı taban 10 tamsayı; uygulanmayan değer JSON `null`. Sözlükler birebir enum, zaman dilimi kurumun doğrulanmış kanonik IANA adı. `FIXED` için sabit zaman dolu ve hedef gün sayısı NULL. `FLEXIBLE` için gün sayısı dolu ve sabit zaman NULL. Eksik veya çelişkili anlamlı giriş imzalanmaz. `confirmed_effect_signature`, SHA-256’nın 64 küçük hex karakteridir.

1. Sabit etiket `opnex.eng-a2.1.routine-effect`
2. Teyit normalleştirme/politika sürümü (V1 için `1`)
3. Gerçekleşme
4. Gerçek görüşme anı
5. Tipli sonuç
6. NOT_HELD neden kodu
7. Görüşme amacı
8. Müşteri UUID’si
9. Takip niyeti
10. İstenen kanal
11. Tercih edilen an
12. Müşteri tarafından kesinleştirilen an
13. Planın atanan UUID’si
14. Planın kart türü
15. Hedef biçimi (`FIXED` veya `FLEXIBLE`)
16. Takvim günü cinsinden esnek hedef
17. Sabit hedef anı
18. Planın kurum zaman dilimi
19. Kanonik plan süresi (tamsayı dakika, kanonik süresiz türde NULL)

Esnek hedefin geçici slotu, başlık, kozmetik metin, imzayı kaydeden PATCH’in sürüm artışı ve önizleme kart sürümü imza girdisi değildir. Uygulanabilirliği değiştiren atanan/tür/süre veya sabit müşteri sözü değişince imza değişir. Serbest metin kendi başına takip etkisi yaratmaz. GET/readiness, PATCH ve iki submit yolu aynı normalleştiriciyi kullanır; istemciden gelen hash yetki veya muvafakat kanıtı değildir. K3 ve D03 kapıları imzadan bağımsızdır. Bu vektörler normalleştiriciyi sınar; gösterilen kombinasyonların ürün aktivasyonunu açmaz. [ENG-A2.2 teyit sözleşmesi](ENG-A2.2-komut-sozlesmesi.md#rutin-etki-teyidi)

| Vektör | SHA-256 (küçük hex) | Beklenen karşılaştırma |
| --- | --- | --- |
| V1-A · Esnek yedi günlük hedef | `816cda9379cc24578a4667da8ea6b48953c61334d2f1faaa44a9aed2abed18e3` | Aynı görüşme anı `2026-12-03T10:30:00+03:00` ile verilirse veya geçici slot, başlık ya da önizleme sürümü değişirse aynı digest. |
| V1-B · Kesin teyit | `2bd1169601bfe46ebb80d52f39cdc866ccdb84edf0bb564867535234f15e69e6` | `2026-12-10T11:00:00+03:00` aynı andır ve aynı digest verir. |
| V1-C · Kesin saat 15 dakika ileride | `d3b49846f67a45d7697f728cdf652e6371d97b73dead509123a27e67cb264ca5` | V1-B’den farklı digest. Sunucu eski teyidi kabul etmez. |

Aşağıdaki her satır ayrı bir digest girdisidir. Son satır sonu girdiye dahil değildir.

```jsonl
["opnex.eng-a2.1.routine-effect",1,"HELD","2026-12-03T07:30:00.000Z","DECISION_PENDING",null,"FOLLOW_UP","11111111-1111-4111-8111-111111111111","CONFIRM_ROUTINE_PLAN","ON_SITE",null,null,"22222222-2222-4222-8222-222222222222","SALES_MEETING","FLEXIBLE",7,null,"Europe/Istanbul",60]
["opnex.eng-a2.1.routine-effect",1,"HELD","2026-12-03T07:30:00.000Z","DECISION_PENDING",null,"FOLLOW_UP","11111111-1111-4111-8111-111111111111","REQUEST_FOLLOW_UP","ON_SITE",null,"2026-12-10T08:00:00.000Z","22222222-2222-4222-8222-222222222222","SALES_MEETING","FIXED",null,"2026-12-10T08:00:00.000Z","Europe/Istanbul",60]
["opnex.eng-a2.1.routine-effect",1,"HELD","2026-12-03T07:30:00.000Z","DECISION_PENDING",null,"FOLLOW_UP","11111111-1111-4111-8111-111111111111","REQUEST_FOLLOW_UP","ON_SITE",null,"2026-12-10T08:15:00.000Z","22222222-2222-4222-8222-222222222222","SALES_MEETING","FIXED",null,"2026-12-10T08:15:00.000Z","Europe/Istanbul",60]
```

### 6.2 Teyit girdisinin dondurulması ve tarihsel doğrulama

**Yazım.** ENG-A2.2, tekli ve çiftli submit’in kilitli 049 finalization’ında canlı teyit denetiminin ürettiği kanonik diziyi kullanır. Güncel etkiden hesaplanan SHA-256, detayın kayıtlı teyit sürümü ve imzasıyla eşleşirse imzalanan **aynı metin** yeni gönderime yazılır. Önizleme sürümü, teyit politika sürümü ve imza aynı snapshot’ta bununla birlikte saklanır. Teyit politikası değişmişse yeni bir teyit gerekir. Teyit kullanılmayan geçerli gönderimde dörtlü boştur. Yeni submit activity’sinin mevcut sürümlü yazar işaretinde `effectConfirmationUsed` açık true/false taşınır ve snapshot dörtlüsünün varlığıyla aynı transaction’da eşleşir. Eski kayda kanıt doldurulmaz. Aktif teyit, mevcut sürüm, K3 ve takvim uygunluğu kontrolleri finalization’da yürür. [ENG-A2.2 submit akışı](ENG-A2.2-komut-sozlesmesi.md#3-tekli-ve-çiftli-gönderim)

| V1 girdi konumu | Finalization’da okunan kaynak | Restore’da değişmez kaynak |
| --- | --- | --- |
| 1–2 · Etiket ve politika sürümü | Teyit biçiminin sabit etiketi ve detayın doğrulanan `confirmed_effect_policy_version` değeri | Dondurulmuş dizinin ilk iki konumu. Sürüm snapshot’taki `confirmed_effect_policy_version` ile eşleşir. |
| 3–12 · Beyan ve müşteri | Kilitli ziyaret ve aynı transaction’daki tipli detay | Dondurulmuş konumlar ve aynı gönderimin gerçekleşme, saat, sonuç, neden, amaç, müşteri, niyet, kanal, tercih ve kesin saat sütunları. |
| 13–17 · Atanan, plan türü ve hedef | Canlı teyit denetiminin normalize ettiği plan atananı ve türü, politika kuralının seçtiği FIXED/FLEXIBLE biçimi, varsa takvim günü sayısı veya sabit hedef anı | Dondurulmuş konumlar. Esnek hedefin geçici slotu ve sonraki 027, B veya C bu değerlerin kaynağı değildir. |
| 18–19 · Kurum zaman dilimi ve süre | Canlı teyit denetiminde kullanılan kurumun kanonik IANA adı ve o teyit politikasıyla hesaplanan dakika cinsinden süre | Dondurulmuş konumlar. Güncel kurum ayarı ve güncel süre sözlüğü okunmaz. |

**Restore.** `confirmed_effect_canonical_input` kanonik JSON dizisini aynen taşıyan `text` sütunudur. SHA-256, saklanan metnin UTF-8 baytlarından üretilir. Restore tuttuğu tarihsel sürüm okuyucusuyla etiket, konum sayısı, türler, null/biçim kuralları ve aynı snapshot sütunlarıyla doğrudan eşleşen girdileri denetler. Ayrı bir iş kuralı çalıştırıp hedef gün sayısı, slot, zaman dilimi veya süre türetmez; digest için metni parse edip yeniden serileştirmez. Geçerli sürüm okuyucusu bulunmuyorsa, dörtlü kısmi ise, yeni submit işaretindeki teyit kullanımı dörtlünün varlığıyla uyuşmuyorsa veya biçim, snapshot bağı ya da digest çelişiyorsa `RESTORE_INTEGRITY_FAILED`. Teyit kullanılmadığı işaretlenen yeni gönderimde ve tarihçe öncesi teyitsiz kayıtlarda kanıt boş kalır. Bu sözleşme ENG-A2.1 fiziksel migration, ENG-A2.2 finalization ve BR7 kabulü için uygulama önkoşuludur. Yeni tablo ya da yeni API alanı gerekmez.

### 6.3 Karma istemci geçişi

V1 legacy JSON ve 056 varsayılan alan şekli korunur. V2 kanonik kart sürümünü, kaynak ve izinli yeteneği aynı tutarlı okumadan verir. Kayıpsız karşılığı olmayan tipli detay ve eski yazar için sözleşmedeki sürüm hatası kullanılır. Legacy istemci bilinçli tipli biçimi örtülü silemez; eski sunucunun V2 sorgusuna 200 dönmesi tek başına V2 kanıtı değildir. Geçmiş keyset okumada `submitted_version DESC` ve son sürümden küçük eşik kullanılır. Yeniden atanmış Staff veya başka kurum eski snapshot/receipt ya da imleç ile erişim kazanmaz. Bağlı satış/teslimat için kendi yetkisi, rapor için mevcut geçerli kohort ve tamamlanma anı atfı uygulanır.

## 7. DB rolleri, saklama ve silme

### 7.1 Kurulum ve restore yetki sözleşmesi

**Rev.4 — uygulanmış platform hazırlığı (#596).** Rol ayrışmasının temeli artık main'de: runtime login'i, migration login'i ve `NOLOGIN NOINHERIT` şema sahibi; migrator'ın sahibe tek üyelik kenarı `SET TRUE, INHERIT FALSE, ADMIN FALSE`. V1/078, V2/079, V3/080 ve V4/081 sözleşmeleri her marked release için sahipliği, etkin grant'leri ve onaylı pgcrypto rutinlerini doğrular. **V4 bugün şunları reddeder:** `public` dışı uygulama şeması, pgcrypto dışı rutin, kullanıcı trigger'ı, herhangi bir sütun ACL'si, runtime'ın tablo düzeyi SELECT/INSERT/UPDATE/DELETE'i olmayan uygulama tablosu ve migrator→owner dışında platform rollerine dokunan her üyelik kenarı. Release build marker üretmez; production marker'sız legacy düzende (tek `servora` rolü, tablo sahibi) çalışır. Aşağıdaki rev.3 tablosundaki tarihçe denetim fonksiyonu, guard rolü, sütun grant'leri ve trigger'lar V4 ile **uyumsuzdur**; bu nedenle §7.3'teki V5a/V5b ayrımı zorunludur. Rev.3 tablosu V5b'nin hedef yetki kümesi olarak kalır; §7.3 bir satırı daralttığında veya değiştirdiğinde §7.3 geçerlidir (ör. guard fonksiyonlarında EXECUTE yalnız sahipte, §7.3/3 ve §7.3/7). Ayrıntı: [platform runbook](../../operations/platform-db-access.md), [yol haritası §6](../2026-12-09-opnex-roadmap/README.md#6-eng-a21-rev4-için-platform-notları).

**Mevcut repo davranışı (rev.3 tespiti; legacy yol için hâlâ geçerli).** API havuzu runtime `DATABASE_URL` ile açılıyor. Örnekte giriş `servora`; bootstrap yeni veritabanını bu rolün sahipliğiyle oluşturuyor. Deploy release, migration CLI ve schema-check’i uygulama env’inden çağırıyor. Migration CLI yalnız `DATABASE_URL` okuyor ve tek bir oturum varsaymayan bir pool kullanıyor. Bu yol kendi oluşturduğu tabloların sahibini API kimliğinden ayırmaz. BR7 ise hedef bağlantısını `RESTORE_TARGET_DATABASE_URL` ile kuruyor, prova kontrol bağlantısı için `RESTORE_CONTROL_DATABASE_URL` kullanıyor; production URL hedef korumasına giriyor. Aynı hedef operatör bağlantısı DB’yi oluşturup `pg_restore --no-owner --no-acl` çalıştırdığı için geri yüklenen nesneler operatör sahipliğinde oluşuyor. Örnek env ve bootstrap, canlı production katalog tespiti sayılmaz. [Runtime](../../../server/src/index.ts#L100) · [Bootstrap](../../../server/scripts/bootstrap-app-role.mjs#L46) · [Migration CLI](../../../server/src/db/migrate.ts#L11) · [Pool](../../../server/src/db/index.ts#L20) · [Deploy](../../../ops/scripts/deploy-release.sh#L165) · [BR7 CLI](../../../server/src/cli/servora-backup.ts#L193) · [BR7 restore](../../../server/src/modules/backup/restore/postgres.ts#L215)

| Önerilen rol ve kapsam | Zorunlu yetki sözleşmesi |
| --- | --- |
| Şema sahibi (`NOLOGIN`) | Uygulama DB’sinin ve ilgili uygulama şeması, tablo, sequence ve DDL nesnelerinin sahibi. Uygulama login’i ve public/default ACL üzerindeki dolaylı sahiplik kaldırılır. Kurulum görevleri yalnız bu kapsama atanır. |
| Migration login’i | Ayrı korumalı kimlik. Sahip role üyelik yalnız `SET TRUE, INHERIT FALSE, ADMIN FALSE`. Migration CLI kendi child process’inde ayrı `DATABASE_URL` alır. Şema sahibi `SET ROLE` her migration bağlantısında, ledger initialize/read/apply ve advisory lock alan oturumlar dahil doğrulanır. Tek oturumda bir kez geçmek pool için yeterli değildir. API ve salt okunur schema-check işlevi runtime kimliğiyle mevcut uyumluluk denetimlerini sürdürür. |
| Runtime login’i | Mevcut iş akışlarının gerekiyorsa daraltılmış yetkileri ve yeni iki tarihçe tablosunda SELECT/INSERT. Detay INSERT/UPDATE için yalnız izinli sütunlar, açık slot ve kanıt ucu hariç. Tablo düzeyi INSERT/UPDATE üstten tekrar verilirse sütun koruması etkisizleşeceği için tablo grant’leri, default ACL ve üyelikler birlikte denetlenir. Yeni tarihçede UPDATE/DELETE/TRUNCATE/TRIGGER, schema CREATE, sahip/guard role geçişi, BYPASSRLS, süper kullanıcı ve `SET session_replication_role` yetkisi yok. API erişim ve tenant denetimi var olan sözleşmeyle sürer. |
| Tarihçe denetim fonksiyonu rolü (`NOLOGIN`) | Uygulama nesnelerinin sahibi değildir. Şema erişimi, gereken kaynak SELECT ve yalnız iki slot sütununa UPDATE. INSERT/DELETE denetim fonksiyonları `SECURITY DEFINER`, şema nitelikli nesne adları ve sabit güvenilir `search_path` (`pg_catalog`, korumalı iç şema, en sonda `pg_temp`). Fonksiyon şeması runtime’a CREATE vermez. PUBLIC ve runtime EXECUTE kaldırılır; trigger’ı oluşturan güvenilir özne gereken EXECUTE yetkisine sahiptir. Runtime trigger’ı değiştiremez, kapatamaz veya fonksiyonu doğrudan çağırarak slot yazamaz. |
| BR7 hedef operatörü ve ayrı kurulum yetkisi | Restore login’i izole hedefi kurar ve arşivi yükler; uygulama girişine dönüşmez. Restore bitince release’e bağlı güvenilir kurulum adımı yalnız hedef DB’de sahipliği/ACL’yi yeniden kurar; gerektiğinde hedefte yetkili platform rolü kullanılır. Rehearsal kontrol DB’sine ve production’a bu işlem uygulanmaz. Runtime bağlantısı, ACL ve bütünlük doğrulaması bitene kadar kapalıdır. |
| Yetkili veri yönetimi | Süreli, ayrı kimlik; aynı tenant/kart kapsamındaki onaylı plan için kısıtlı silme. Normal API login’ine kalıcı yetki veya sahibin rol üyeliği verilmez. |

Geçişte katalogdan mevcut sahipler, transitive grant/üyelik yolları ve default ACL görülür. Onaylı migration prosedürü DB ve ilgili nesneleri yeni sahibe devreder, eski runtime’ın artık doğrudan veya üyelik/SET ROLE ile sahip olmadığı kanıtlanır. Mevcut rutin işleri bozmayacak ayrıntılı runtime grant listesi ve mevcut bootstrap/deploy uyumu uygulama kabulüdür. Yeni yazar bu ayrışma olmadan açılmaz. Restore sonrası güvenilir release denetimi `pg_namespace`, `pg_class`, `pg_proc`, `pg_trigger`, `pg_auth_members`, varsayılan/etkin ACL ve parametre yetkilerini kontrol eder. Fiilî runtime kimliğiyle gerekli okuma/yazma ve yasak DDL/DML/SET ROLE ayrıca denenir. Eksik sahiplik, trigger, fonksiyon güvenlik tanımı veya ayrıcalık sapmasında `RESTORE_INTEGRITY_FAILED`. Eski release'e exact restore kendi rol sözleşmesiyle yapılır: marker'sız release legacy yolu, marked V1–V4 release kendi sözleşmesi. Yeni ayrışma yalnız ayrı upgrade ve §7.3'teki aktivasyon profiliyle uygulanır. [PostgreSQL 17 grant](https://www.postgresql.org/docs/17/sql-grant.html) · [SET ROLE](https://www.postgresql.org/docs/17/sql-set-role.html) · [SECURITY DEFINER](https://www.postgresql.org/docs/17/sql-createfunction.html)

### 7.2 Saklama, yazıcı envanteri ve yetkili temizleme

| Kaynak ve yazıcı | Fiziksel koruma ve uygulama kabulü |
| --- | --- |
| ~~DEMO purge ve tekil DEMO kart silme~~ | **Rev.4: kaldırıldı.** DEMO-RETIRE (DATA-001, #598/#606, 080) yönetilen demo verisini, purge yazıcısını ve demo sınıflandırmasını emekli etti; 080 production'da uygulandı (R1). Bu yazıcı artık yok. Yeni bir toplu silme yolu ancak ayrı kararla ve bu tablodaki korumalarla eklenebilir. |
| People hard-delete | Kullanıcıya ait makbuzları ve teknik kayıtları, ayrıca belirli realtime event’leri siler. Referanslı makbuzlar (ortak offboarding makbuzu dahil), intent, activity ve aktör kayıtları için ön inceleme güvenli ret verir; FK son savunmadır. Personel pasifleştirme normal yoldur. [People iş akışı](../../../server/src/modules/people/service.ts#L289) · [Makbuz silme](../../../server/src/modules/people/repository.ts#L512) |
| Activity ve replay kaynaklarının normal yazıcıları | JobCard ve offboarding activity ekler (DEMO seed yazıcısı 080 ile kalktı). 049 PENDING’i COMPLETE/FAILED yapar; `processed_actions` kritik işlem/People/backup yolları claim’i terminal duruma taşır. Yazar açıldıktan sonra history’ye bağlı kaynak activity kanıt alanları ve terminal intent/makbuz kimliği, durum ve içerik runtime değişikliğiyle yeniden yazılamaz. Durum geçişi PENDING/processing iken yapılabilir. Bağlı terminal kanıt için eski ve yeni değeri kontrol eden write guard gerekir. [049 finalization](../../../server/src/modules/job-cards/repository.ts#L6084) · [Kritik makbuz](../../../server/src/db/critical-action.ts#L196) |
| Türetilmiş realtime kayıtları | People temizliği `realtime_events` kaydını da silebilir. Activity → realtime bağı kaynak kanıt yerine kullanılmaz. Realtime temizliği snapshot/049/receipt kaynaklarını silmeye veya arşivciye devretmeye izin vermez. [People realtime temizliği](../../../server/src/modules/people/repository.ts#L539) |
| Backup retention, restore ve operasyonel DB bakım yolları | Paket pruning arşiv nesnesi yaşam döngüsüdür; tarihçe satırı TTL’i vermez. BR7 başarısızlık temizliği yalnız o çalışmada oluşturulmuş hedef DB’yi düşürür; restore rehearsal ve eski recovery araçları DB düzeyindeki temizleme yolları olarak ayrı envanterde tutulur. Yeni history hedefleri için eski sahiplik/ACL varsayımlarıyla restore hazır sonucu verilmez. [BR7 cleanup](../../../server/src/modules/backup/restore/postgres.ts#L323) · [Restore rehearsal](../../../ops/scripts/restore-rehearsal.sh#L146) · [Recovery restore](../../../ops/scripts/production-recovery.sh#L491) |

Açık çevrim ucu detaydan, kapalı çevrim ucu kapanıştan 044 FK ile korunur. Ara activity’nin önceki activity FK’si zinciri, receipt FK’si ortak makbuzu yerinde tutar. Bir kartın temizlenmesi paylaşılan makbuzu otomatik silmez. İzinli başka bir kartın referansı kaldığında ortak makbuz korunur; kalan kapsam planla uyuşmazsa bütün plan durur. FK kısıtları history kaynaklarını kapsar. Kaynak activity içerikleri ve bağlı terminal intent/makbuz çalışma rolünün bu amaçla doğrudan UPDATE yolundan da korunur.

Yetkili, izole sentetik temizleme provasında kart ve bağımlılıklar kilitlenip tekrar doğrulanır. Tek transaction’da hedef kapanışlar silinir, hedef açık çevrimin kanıt ucu bakım yetkisiyle ayrılır, zincirin 027 change activity’leri uçtan başlangıca kaldırılır, sonra snapshot silinir (açık slot hâlâ bu snapshot’a aitse denetim temizler). Ardından başka referansı kalmayan submit/kapanış activity’leri, intent’ler, makbuzlar ve mevcut sahipler bağımlılık sırasıyla işlenir. Kapanışın tek başına DELETE’i reddedilir. Başka kartların koruma zinciri ve ortak makbuz referansları silme planının dışında kalır. Runtime’a history TTL’i veya toplu temizleme grant’i verilmez. Saklama süresi ve kişisel veri silme/anonimleştirme politikası ilgili veri sahibinden ayrı karar bekler.

### 7.3 V5a şema kimliği ve V5b aktivasyon profili (K2)

**Numara ve sözleşme bağı (rev.4.4).** Bu belgede "082" ENG şema migration'ının (V5a) bugünkü aday numarasıdır. Öncelikli saha vakasının PM dilimi (§10) önce yayınlanırsa kendi numarasını ve guard rutini içermeyen kendi platform sözleşmesini alır; ENG migration'ı sonraki numaraya kayar. Restore, seal, ön koşul ve yayın kapıları migration numarasına bağlanmaz: release'in migration head'ine karşılık gelen platform sözleşmesine (`platformContractMarker(head)` eşlemesi; unmarked release'te de aynı katalog eşlemesi) bağlanır. Aşağıda "V5a taşıyan release", sözleşmesi `servora_guard` allowlist'ini içeren release demektir; "082" geçen her kapı bu tanımla okunur.

Rev.3'ün §7.1 rol tablosu iki ayrı sözleşmeye bölünür. Ayrım [yol haritası §6 ve §6.1](../2026-12-09-opnex-roadmap/README.md#61-şema-kimliği-ve-aktivasyon-profili-birbirinden-ayrı) ile bağlayıcıdır.

**İlkeler.**

1. **Aynı migration baytları.** ENG migration'ı (aday 082) legacy ve split-role ortamlarda bayt olarak aynıdır. Ortama özel rol adı, guard rolü oluşturma, rol adına bağlı ACL veya sahiplik devri migration'a gömülmez. Rol adından bağımsız `REVOKE … FROM PUBLIC` adımları migration'dadır (§7.3/1–2).
2. **V5a — şema kimliği.** Yeni head için tek bir reviewed platform sözleşmesi (`platformContractMarker(head)` ↔ `platformContractHead(marker)` 1:1 ilişkisi korunur). Sözleşme şu exact delta'yı tanır:
   - iki tarihçe tablosu, detay tablosuna eklenen sütunlar ve activity'ye eklenen üç kanıt sütunu;
   - FK, CHECK, UNIQUE ve indeksler (anahtar sırası ve predicate dahil);
   - ENG'nin denetim fonksiyonları ve trigger'ları exact allowlist ile: kimlik, tanım özeti, sahip, `SECURITY DEFINER` / `search_path` özniteliği, trigger event/timing/enabled, constraint ve deferrable durumu.
   
   Korumalı iç şema `servora_guard` adıyla allowlist'e girer. V4'ün diğer retleri gevşetilmez: beklenmeyen şema, rutin, trigger, sütun grant'i veya üyelik kenarı yine reddedilir.

   **V5a PR'ı platform aracını da genişletir** (rev.4.1). Yedekler ve BR7 `--no-owner --no-acl` kullandığı için ([yedek motoru](../../../server/src/modules/backup/engine.ts#L263), [yedek betiği](../../../ops/scripts/backup-postgres.sh#L230), [BR7 yükleme](../../../server/src/modules/backup/restore/postgres.ts#L251)) migration'daki REVOKE adımları arşive girmez. Restore edilen fonksiyonlar yükleyicinin sahipliğinde ve PostgreSQL varsayılan ACL'iyle (PUBLIC EXECUTE) oluşur. Bu nedenle aynı PR şunları ekler; aksi halde split-role seal/configure V5a head'inde `PLATFORM_ACCESS_REASSIGN_SCOPE_UNSAFE` ile durur ve PG14a geçemez:
   - `verifyOwnershipTransferScope` `servora_guard` şemasını ve allowlist'teki `pg_proc` nesnelerini (exact imza) tanır;
   - `configurePlatformAccess` `REASSIGN OWNED` sonrasında, aktif ve restore-fenced modda, `REVOKE ALL ON SCHEMA servora_guard FROM PUBLIC` ve `REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA servora_guard FROM PUBLIC` adımlarını yeniden uygular;
   - yardımcı envanter, `verifyPlatformAccess` ve `inspectPlatformAccess` fonksiyon sahip/ACL denetimini `public` ile sınırlı tutmaz, `servora_guard`'ı da kapsar;
   - ACL karşılaştırması etkin ACL üzerinden yapılır: `coalesce(acl, acldefault(...))`. Migrate edilmiş ve restore edilmiş kataloglarda ham `nspacl`/`proacl` farklıdır;
   - BR7 legacy yoluna §7.3/5'teki legacy guard seal adımı eklenir (rev.4.2).
3. **V5b — aktivasyon profili.** Aynı ledger/head üzerinde ayrı sürümlü bir yetki profili. Kapsadıkları:
   - guard rolü (`NOLOGIN`) ve guard fonksiyonlarının sahipliği;
   - PUBLIC ve runtime'dan EXECUTE'un kaldırılması;
   - tablo başına yetki profili: V4'ün tüm tablolarda zorunlu tuttuğu SELECT/INSERT/UPDATE/DELETE yerine tarihçe tablolarında yalnız SELECT/INSERT;
   - sütun ACL allowlist'i: detayda yalnız izinli sütunlar; iki slot sütununa yalnız guard yazar;
   - korumalı iç şemanın sahipliği ve ACL'si;
   - mevcut veritabanında aktivasyon (`configure`) ve BR7 seal adımında guard sahipliğinin kurulması. `REASSIGN OWNED` restore edilen fonksiyonları şema sahibine verir (kapsam kontrolü V5a'da genişler); V5b ardından sahipliği guard rolüne verir.
   
   Guard sahipliği ayrı yetkili platform yöneticisi tarafından verilir. PostgreSQL 17'de `ALTER FUNCTION … OWNER TO` çağıranın yeni sahibe `SET ROLE` yapabilmesini ve yeni sahibin şemada CREATE yetkisini ister; süper kullanıcı bu koşuldan muaftır. Guard'a üyelik kenarı ve `servora_guard` üzerinde CREATE verilmeyeceği için devir **SUPERUSER yetkili platform yöneticisi** tarafından, `REASSIGN OWNED` ile aynı `configure`/seal transaction'ında, `verifyPlatformAccess` ve COMMIT'ten önce yapılır. Yöneticinin `rolsuper` değeri kanıta yazılır. Yeni üyelik kenarı eklenmez; zorunlu çıkarsa yön, SET/INHERIT/ADMIN ve bütün transitive yollar ayrıca incelemeye sunulur. V1–V4'ün tarihsel rol grafiği değişmez.
4. **Kimlik bağı.**
   - Şema kimliği marker/head ile seçilir.
   - V5b profili ayrı bir kimlikle (profil adı + sürüm) marker/manifest'e bağlanır: release git SHA ve artefakt SHA-256, korumalı host profili, fiziksel küme kimliği + DB OID, exact ledger ve reviewed etkin ACL.
   - Profil hiçbir zaman environment flag'inden veya mevcut tablo listesinden türetilmez.
   - Aktivasyon state'i (pending/active) API denetimi dışında, kalıcı ve invocation/release kimliğine bağlıdır. Eksik, bilinmeyen veya çelişkili profilde fail-closed.

**Modlar** (yol haritası §6.1 ile aynı):

| Mod | Şema | Yetki ve yazıcı |
| --- | --- | --- |
| Legacy / unmarked V5a | Aynı eklemeli migration ve kısıtlar; nesneler legacy sahibinde | Legacy sahibine karşı değişmezlik garantisi yok. **Korumalı writer kapalı.** |
| Split-role V5a hazırlık/prova | Exact V5a şeması, açık hazırlık ACL'leri | Gerçek guard koruması tamamlanmış sayılmaz; yalnız izole test. Writer kapalı. |
| V5a + V5b aktif | Aynı ledger, ayrı reviewed profil, güvenilir release | Gerçek guard, rol ve sütun ACL doğrulaması. Writer ancak ayrı ENG aktivasyon onayıyla açılır. |
| Marked BR7 fenced | Exact kaynak release/profil ile restore ve post-data semantik/ACL/sahip taraması | Runtime ve migrator CONNECT kapalı; configure veya flag ile açılamaz. READY trafik yetkisi değildir. |
| Eksik/kısmi/uyumsuz aktivasyon | Aktif profil varsayılmaz | Fail-closed; yalnız yetkili, kimliğe bağlı resume/rollback. |

**Writer açılış kapısı.** Tipli tarihçe yazıcısı ve genel tipli form şu koşulların **hepsi** sağlanmadan açılmaz:

1. V5a migration'ı uygulanmış ve doğrulanmış.
2. V5b profili aktif ve gerçek runtime rolüyle doğrulanmış.
3. ENG-ACCEPT tamamlanmış.
4. Ayrı ürün sahibi ve operasyon aktivasyon onayı verilmiş.

Legacy modda writer hiç açılmaz. Flag tek başına yeterli değildir. R2 hazırlık yayını gerekiyorsa yalnız V5a şemasını ve uyumlu okuru taşır.

**Uygulama noktası (rev.4.1).** Sunucu tarihçe yazıcısını yalnız başlangıç denetimi geçerse açar: release marked, `verifyPlatformRuntime` başarılı, V5b profil kaydı `active` ve bu release/fiziksel DB ile eşleşiyor. Bugün marked/unmarked ayrımının tek noktası [`assertPreparationRelease`](../../../server/src/db/platform-access.ts#L64); writer denetimi bunun yanına eklenir. Marker'sız build'de writer kod yolu kapalıdır; flag ile açılamaz.

**V5 kararları (rev.4, ürün sahibi yönü 2026-12-10).** Aşağıdaki kararlar kodlamadan önce kesinleşir. Bağımsız mimari incelemenin bulguları rev.4.1'de işlendi; nihai tasarım kabulü ürün sahibinindir. İç şema, `SECURITY DEFINER` özniteliği ve sabit `search_path`'in V5a migration baytlarına alınması yol haritası §6 madde 4'teki V5b ataması yerine geçer; karar günlüğüne (§7) işlendi.

1. **`SECURITY DEFINER` yalnız trigger fonksiyonlarında.**
   - ENG'nin bütün `SECURITY DEFINER` rutinleri `RETURNS trigger` ve `LANGUAGE plpgsql` olur; dil allowlist'te sabittir. PL/pgSQL işleyicisi trigger fonksiyonunun doğrudan SQL ile çağrılmasını gövde çalışmadan reddeder (`trigger functions can only be called as triggers`; rev.4.1'de yerel PG17'de doğrulandı).
   - Yan etkili, doğrudan çağrılabilir bir definer rutini (yardımcı, RPC) yoktur.
   - Öznitelik ve sabit `search_path` migration baytlarındadır.
   - Migration ayrıca bütün yeni rutinlerden `EXECUTE`'u `PUBLIC`'ten geri alır. Bu rol adından bağımsızdır ve iki ortamda baytlar aynı kalır.
   - Legacy modda koruma uygulama flag'ine bırakılmaz. PG14a şunları kanıtlar:
     - runtime oturumundan trigger fonksiyonunu doğrudan çağırma reddedilir;
     - trigger'lar dışında hiçbir uygulama kod yolu slot sütunlarını yazmaz (kod yolu testi) ve trigger'lar slotları doğru açıp kapatır;
     - writer kapalıyken hiçbir uygulama yolu tarihçe satırı yazmaz.
   - Legacy'de runtime aynı zamanda sahiptir; split-role V5a hazırlıkta da runtime'ın tablo düzeyi UPDATE yetkisi vardır. Bu iki modda slot sütunlarına doğrudan UPDATE DB düzeyinde engellenmez; belgelenmiş bir garanti dışı durumdur. Bu, mod tablosundaki "değişmezlik garantisi yok" sınırıdır ve writer'ın V5b olmadan hiç açılmamasının nedenidir.
2. **İç şema: `servora_guard`.**
   - Migration `CREATE SCHEMA servora_guard` ile oluşturur ve `REVOKE ALL ON SCHEMA servora_guard FROM PUBLIC` uygular. Bu adım rol adından bağımsızdır.
   - Şemada yalnız ENG trigger fonksiyonları bulunur. Tablo, sequence veya view bulunmaz.
   - Fonksiyonlar `SET search_path = pg_catalog, pg_temp` taşır ve uygulama nesnelerine `public.` niteliğiyle başvurur. Şema yalnız trigger fonksiyonu tuttuğu ve fonksiyonlar birbirini çağırmadığı için `servora_guard` arama yoluna girmez (rev.4.1). Runtime'a şemada `CREATE` veya `USAGE` verilmez.
   - **Trigger ateşlemesi için `USAGE` gerekmez** (rev.4.1 kararı). PostgreSQL trigger fonksiyonunda EXECUTE yetkisini yalnız `CREATE TRIGGER` anında denetler; ateşlemede fonksiyon OID ile çağrılır, şema araması ve ACL denetimi yapılmaz, `SECURITY DEFINER` gövde sahibin yetkisiyle çalışır. PG14 bunu doğrular. Doğrulama başarısız olursa STOP ve yeniden inceleme; `USAGE` otomatik eklenmez.
   - Şema sahibi legacy'de migration'ı çalıştıran legacy login, split-role'de şema sahibidir. V5b'de değişmez; fonksiyon sahipliği guard rolüne geçer.
3. **Mod başına katalog beklentisi.** Aynı fonksiyonun beklentisi moda göre ayrı tanımlanır:

| Nesne | Legacy V5a | Split-role V5a (hazırlık) | V5a + V5b aktif |
| --- | --- | --- | --- |
| `servora_guard` şeması | Sahip: legacy login; PUBLIC erişimi yok | Sahip: şema sahibi; PUBLIC erişimi yok | Sahip: şema sahibi; PUBLIC erişimi yok; runtime ve guard'a USAGE/CREATE yok |
| Guard trigger fonksiyonları | Sahip: legacy login; `SECURITY DEFINER`, `LANGUAGE plpgsql`, sabit `search_path`; PUBLIC EXECUTE yok | Sahip: şema sahibi; aynı tanım; PUBLIC EXECUTE yok | Sahip: guard rolü; aynı tanım ve özet; EXECUTE yalnız sahip |
| Trigger'lar | Exact event/timing/enabled/deferrable | Aynı | Aynı |
| Tarihçe tabloları | Legacy login tablo sahibi | Runtime'da V4 tipi S/I/U/D (hazırlık) | Runtime'da yalnız SELECT/INSERT; UPDATE/DELETE/TRUNCATE yok |
| Detay tablosu (`job_card_meeting_details`) | Ayrı ACL yok | V4 tipi tablo düzeyi S/I/U/D | Runtime'da tablo düzeyi INSERT/UPDATE yok; INSERT/UPDATE yalnız izinli sütunlarda (sütun ACL'si), iki slot sütunu ve kanıt ucu hariç. Diğer tablo grant'leri uygulama kabulündeki ayrıntılı runtime listesiyle (§7.1) belirlenir |
| Activity kanıt sütunları ve terminal intent/makbuz | Ayrı ACL yok; §7.2 write guard trigger'ları V5a fonksiyonlarıdır | Aynı | Kanıt sütunları ve terminal kanıt runtime UPDATE'iyle değiştirilemez; mekanizma (sütun ACL'si veya write guard) bu tabloda exact yazılır ve doğrulanır |
| Guard rolünün kendi yetkileri | Rol yok | Rol yok | `public` şemasında USAGE, okuduğu kaynak tablolarda SELECT, yalnız iki slot sütununda UPDATE; başka grant yok |
| Rol sözleşmesi | Tek legacy rol | V4'ün üç rolü | Dört rol: V4'ün üçü + guard. Guard `NOLOGIN NOINHERIT`, özel öznitelik yok, iki yönde de `pg_auth_members` kenarı yok (`pg_*` önceden tanımlı roller dahil), `NOT pg_has_role(runtime, guard, 'USAGE')` ve `'SET'` |

   Tanım özeti, öznitelikler ve trigger özellikleri üç modda aynıdır. Yalnız sahip ve ACL modla değişir. Doğrulayıcı modu §7.3/4'teki seçim tablosundan alır, katalogdan tahmin etmez. V5b, V4'ün namespace (yalnız `public`), sütun ACL'si yok, üç satırlı rol özniteliği ve üç rollü üyelik denetimlerinin yerine bu tabloyu koyar. Bu V5b PR'ının kapsamıdır; V5a bunları gevşetmez.

   Tanım özeti sahip içeren metinden değil şu alanlardan hesaplanır: `prosrc`, `proconfig`, `prosecdef`, `prolang`, argüman ve dönüş tipleri, volatility. CHECK, predicate, trigger ve tanım karşılaştırmaları hem yeni migrate edilmiş hem pg_restore sonrası katalog biçimine karşı yazılır; V4'te 079 predicate'inin iki deparse biçimi emsaldir ([platform-access.ts](../../../server/src/db/platform-access.ts#L261)).
4. **Aktivasyon profili kimliği.**
   - **Release'teki profil tanımı.** Marker'ın yanında değişmez bir profil tanımı gelir: profil adı ve sürümü, reviewed beklenen etkin ACL özeti.
   - **Host'taki durum kaydı.** API denetimi dışında, marker gibi root sahipli kalıcı kayıt. Alanları:
     - profil adı ve sürümü;
     - release git SHA ve artefakt SHA-256;
     - fiziksel DB kimliği `system_identifier:db_oid` ([mevcut biçim](../../../server/src/db/platform-access.ts#L361));
     - sıralı migration ledger özeti ve head;
     - korumalı host profilinin özeti;
     - etkin ACL özeti: `aclexplode` satırları `acldefault` ile birleştirilir, OID yerine nesne kimliği ve rol adıyla sıralanır; veritabanı, şemalar, ilişkiler, sütunlar, fonksiyonlar ve default ACL'leri kapsar;
     - durum `pending|active`, invocation kimliği ve zamanlar.
   - **Mod seçim tablosu** (rev.4.2). Doğrulayıcı modu yalnız buradan alır. "Eşleşen" kayıt; profil adı/sürümü, release git SHA ve artefakt SHA-256, fiziksel DB kimliği, ledger özeti/head ve host profil özetinin tamamı çalışan release ve bağlanılan DB ile aynı demektir.

     | Release marker | Profil kaydı | Normal runtime (API, worker, schema-check) | Yetkili fenced seal / resume |
     | --- | --- | --- | --- |
     | Yok (unmarked) | Yok | Legacy V5a sütunu; platform doğrulayıcısı çalışmaz | §7.3/5 legacy guard seal |
     | Yok (unmarked) | Var (herhangi) | Fail-closed: V5b DB'ye unmarked release bağlanamaz | Yalnız yetkili rollback |
     | V5a | Yok | Split-role V5a (hazırlık) sütunu; writer kapalı | Split-role V5a sütunu |
     | V5a | `active` ve eşleşen | V5a + V5b aktif sütunu | Aktif sütun |
     | V5a | `active`, eşleşmeyen (eski release, farklı ledger veya DB) | Fail-closed | Yalnız §7.3/10 yeniden bağlama |
     | V5a | `pending` (eşleşsin ya da eşleşmesin) | **Fail-closed**: API/worker başlamaz, writer kapalı | Aktif sütun; yalnız kaydın invocation kimliğine bağlı seal/resume |
     | Herhangi | Okunamayan, bozuk, bilinmeyen sürüm veya çelişkili kayıt | Fail-closed | Fail-closed; yalnız yetkili inceleme |

   - Restore edilen hedef yeni bir fiziksel kimliktir; her zaman kendi kimliğine bağlı yeni bir `pending` kayıt alır, kaynağın `active` durumunu devralmaz. `active` duruma ancak fenced seal doğrulaması aktif sütunu geçtikten ve ayrı cutover onayından sonra geçer.
   - Alanlardan biri uyuşmazsa fail-closed. Profil flag'den, tablo listesinden ya da katalogdan türetilmez.
   - Kaydın fiziksel biçimi V5b PR'ının kapsamıdır; V5a PR'ını beklemez.
5. **BR7 iki yol.**
   - Marker'sız legacy restore ve marked split-role restore ayrı provalarda sınanır.
   - Split-role'de seal adımı `REASSIGN OWNED` sonrasında PUBLIC REVOKE adımlarını yeniden uygular (V5a). V5b profili olan kaynakta ayrıca guard fonksiyonlarının sahipliğini SUPERUSER platform yöneticisiyle guard rolüne verir (§7.3/3).
   - Seal sonrası katalog, §7.3/4 seçim tablosunun hedef için verdiği sütunla karşılaştırılır: V5a-only kaynakta split-role V5a, V5b kaynakta aktif sütun (hedef kaydı `pending` olsa da beklenen yetki kümesi aktif sütundur). Kanıt hedefin kaydını, kullanılan sütunu ve kaynak manifest kimliğini taşır.
   - **Legacy restore — legacy guard seal** (rev.4.2; V5a taşıyan unmarked release için gerçek kabul koşulu, NOT RUN değildir). Legacy restore guard rolü kurmaz ve writer kapalı kalır.
     - **Mevcut kanal.** BR7 legacy yolu hedef DB'yi kuran ve arşivi yükleyen ayrı restore operatörüyle (`RESTORE_TARGET_DATABASE_URL`) çalışır. Bugün bu yolda sahiplik/ACL adımı yoktur ([yalnız marked hedef seal edilir](../../../server/src/modules/backup/restore/postgres.ts#L415)); geri yüklenen nesneler yükleyicinin sahipliğinde oluşur. Production uygulama rolünün restore operatörü olduğu varsayılmaz.
     - **Adım.** Release'in platform sözleşmesi V5a veya sonrası olduğunda (migration numarasından bağımsız) BR7, yükleme ve domain doğrulamasından sonra, operatör sıfırlaması ve READY'den önce, aynı bağlı hedef oturumunda şu adımları çalıştırır:
       1. **Yükleyiciyi doğrular.** Hedef DB'nin, `servora_guard`'ın, guard fonksiyonlarının ve bütün uygulama nesnelerinin sahibi yükleyicidir. Yükleyici `rolsuper`, `rolbypassrls` veya `rolreplication` taşımaz, çünkü definer trigger'lar sahibin yetkisiyle çalışır. Aksi halde `RESTORE_INTEGRITY_FAILED`; ayrı yetkili, adanmış bir yükleyiciyle yeni hedefe yeniden denenir.
       2. **REVOKE'ları yeniden uygular.** Migration'daki, rol adından bağımsız iki REVOKE (`servora_guard` şeması ve fonksiyonları için PUBLIC) yeniden uygulanır.
       3. **Doğrular.**
          - Etkin ACL'de PUBLIC için USAGE veya EXECUTE yoktur.
          - Allowlist'in tanım özeti, `prosecdef`, `proconfig`, `prolang` ve trigger özellikleri exact eşleşir; allowlist dışında definer rutin yoktur.
          - Guard fonksiyonunun doğrudan çağrılması reddedilir.
          - Trigger'lar katalogda etkin (`tgenabled = 'O'`) ve allowlist'teki fonksiyona bağlıdır. Ateşleme davranışının kendisi PG14a provasında sınanır; restore hedefinde veri yazılmaz.
       4. **Kanıta yazar.** Yükleyici adı ve öznitelikleri, nesne sahibi, etkin ACL özeti ve release SHA.
     - **Sınır.** Adım yalnız V5a taşıyan release'te çalışır. V1–V4, 081 ve PM dilimi sözleşmesinin legacy restore davranışı değişmez. Cutover ayrı onaydır; cutover nesne sahipliğini değiştirirse guard fonksiyonları da dahil edilir ve 2–3. adımlar yeniden koşar.
     - **Yayın öncesi kanıt.** V5a taşıyan unmarked R2 veya production hazırlık release'i yayınlanmadan önce izole PG17'de, iki yedek üreticisinin arşiviyle, adanmış süper kullanıcı olmayan yükleyiciyle exact restore provası PASS olmalıdır (§9, PG12a, PG14a). V5b'ye özel guard kanıtları NOT RUN kalabilir; legacy guard seal ve PUBLIC REVOKE kanıtı NOT RUN olamaz. Sapma raporu READY veya PASS değildir.
   - Marked hedef fenced kalır.
6. **Kabul raporlaması.** V5b olmadan sınanamayan güvenlik senaryoları **NOT RUN** olarak raporlanır, PASS sayılmaz. Bunlar:
   - guard sahipliği;
   - runtime'ın slot ve tarihçe UPDATE/DELETE retleri;
   - sütun bypass;
   - seal sonrası sahiplik;
   - privilege escalation.

   V5a PASS yalnız şema kimliği, allowlist ve legacy/hazırlık davranışını kapsar.
7. **V5b'den sonraki migration'lar** (rev.4.1). V5b aktif bir veritabanında guard fonksiyonlarının sahibi guard rolüdür ve EXECUTE yalnız sahiptedir. Migrator (şema sahibi olarak) bu fonksiyonları `CREATE OR REPLACE` ile değiştiremez; PostgreSQL `CREATE TRIGGER` anında EXECUTE yetkisi istediği için bunlara yeni trigger da bağlayamaz. Aynı migration baytları legacy/V5a'da çalışıp V5b'de kırılmasın diye guard fonksiyonuna veya trigger'ına dokunan bir migration şu yetkili prosedürle uygulanır:
   1. profil kaydı `pending` durumuna alınır ve writer kapanır;
   2. SUPERUSER platform yöneticisi guard fonksiyonlarının sahipliğini şema sahibine geri verir;
   3. migration çalışır;
   4. yönetici sahipliği guard'a yeniden verir, doğrulayıcı aktif sütunu karşılaştırır ve kayıt `active` olur.

   Tek bir fonksiyon seti korunur; yeni fonksiyon adlarıyla allowlist büyütülmez. Guard nesnelerine dokunmayan migration'lar sahiplik devrini gerektirmez, ama kimlik yeniden bağlamadan (§7.3/10) muaf değildir. Bu prosedür §7.3/10'un guard'a dokunan özel halidir; aynı `pending` → doğrulama → `active` sırasını izler.
8. **Tarihçe satır kilidi.** PostgreSQL `FOR UPDATE`, `FOR NO KEY UPDATE`, `FOR SHARE` ve `FOR KEY SHARE` için tabloda en az bir sütunda UPDATE yetkisi ister. V5b'de runtime tarihçe tablolarında yalnız SELECT/INSERT taşıdığından ENG-A2.2 tarihçe satırlarını doğrudan kilitlemez; serileştirme kart veya detay satırı kilidiyle yapılır (detay izinli sütunlarda UPDATE taşır). PG14b, runtime'ın tarihçe tablolarında `SELECT … FOR UPDATE` denemesinin reddedildiğini ve hiçbir servis yolunun bunu kullanmadığını kanıtlar. FK denetimleri tablo sahibi yetkisiyle çalışır ve bundan etkilenmez.
9. **Production legacy ön koşulu.** V5a migration'ı katalogdaki ilk `CREATE SCHEMA` ve ilk kullanıcı fonksiyonu/trigger'ıdır. Production `servora` login'inin veritabanında CREATE yetkisi ve DB sahibi ölçülmedi (§7.1'deki bootstrap tespiti canlı katalog sayılmaz). V5a taşıyan herhangi bir release'ten önce ayrı onaylı, salt okunur bir ölçüm yapılır: `has_database_privilege(current_user, current_database(), 'CREATE')` ve veritabanı sahibi. Sonuç olumsuzsa STOP; sorun deploy sırasında migration hatası olarak ortaya çıkmaz. Ölçüm V5a migration'ını uygulamaz; gerçek uygulama bağlantısıyla READ ONLY transaction içinde yapılır.
10. **Release ve ledger değişiminde profil kimliğinin yeniden bağlanması** (rev.4.2). V5b kaydı bir release SHA'sına, artefakta ve ledger'a bağlı olduğu için **her** release değişimi ve her ledger değişimi yeniden bağlama gerektirir. Buna guard'a dokunmayan migration'lar ve migration içermeyen release'ler de dahildir. Sıra mevcut deploy sırasına oturur: yedek → servis durdurma → migration → schema-check → servis başlatma ([deploy-release.sh](../../../ops/scripts/deploy-release.sh#L157)).
    1. **Durdur.** Servis durdurulur. Yeniden bağlama aracı, hedef DB'de runtime ve worker login'lerine ait açık oturum kalmadığını `pg_stat_activity` üzerinden doğrular; yalnız aracın kendi oturumu ve migrator kalabilir. Çalışan eski süreç varsa STOP.
    2. **`pending` yaz.** Kayıt atomik olarak (geçici dosya + `fsync` + `rename`) `pending` durumuna geçer ve yeni release SHA, artefakt SHA-256 ve beklenen ledger head ile yeni bir invocation kimliğini taşır. Bu andan sonra §7.3/4 tablosuna göre hiçbir normal runtime başlayamaz; eski release'in süreci de yeni kayıtla eşleşmediği için başlayamaz.
    3. **Migrate.** Migration çalışır. Guard nesnelerine dokunan bir migration varsa §7.3/7'deki sahiplik adımları burada yapılır.
    4. **Doğrula.** Doğrulayıcı aktif sütunu yeni ledger ve etkin ACL özetiyle karşılaştırır. Fiziksel DB kimliği ve host profil özeti yeniden ölçülür.
    5. **`active` yaz.** Kayıt aynı invocation kimliğine bağlı olarak atomik şekilde `active` olur. Yalnız bundan sonra servis başlar. Başlangıç denetimi (writer uygulama noktası) kaydı kendi release SHA'sı ve DB kimliğiyle yeniden karşılaştırır.

    **Kesinti ve hata.** Herhangi bir adımda kesinti, başarısız migration veya başarısız doğrulama kaydı `pending`'de bırakır. Bu durumda servis fail-closed kalır ve otomatik olarak tekrar `active` yapılmaz. Çıkış yalnız iki yoldan biridir:
    - **Resume:** aynı invocation kimliğiyle yetkili yeniden deneme; adımlar idempotent olarak tekrar koşar.
    - **Rollback:** önceki release'e yetkili geri dönüş. Ledger ilerlediyse mevcut R4 ileri kurtarma kuralı geçerlidir.

    Eski kaydın `active` haline sessizce dönülmez. Mevcut `MANUAL_REQUIRED_MIGRATIONS_APPLIED` davranışı korunur. Yeniden bağlama aracı her geçişi kalıcı kanıta yazar: önceki ve yeni kimlikler, invocation, zamanlar, sonuç.

**Rev.4.1'de kapanan açık noktalar.**
- **Guard rolü.** Ad ortama özeldir ve `DB_GUARD_ROLE` ile verilir; önerilen ad `servora_history_guard` (şema adından farklı). `platformIdentifier` ile doğrulanır ve diğer üç rolden farklı olmalıdır. Öznitelikler ve üyelik §7.3/3'teki rol sözleşmesi satırıdır. Rol, diğer platform rolleri gibi ayrı yetkili DB yönetim kanalıyla oluşturulur ([platform runbook](../../operations/platform-db-access.md)); migrator rol oluşturamaz. V5b, `PLATFORM_APPROVED_ROLE_SCOPE` değerini `database:owner:migrator:runtime:guard` olarak genişletir.
- **Profil kaydı ve BR7 kanıt alanları.** §7.3/4 ve §7.3/5.
- **Trigger ateşlemesi için `USAGE`.** Gerekmez (§7.3/2); PG14 doğrular.

## 8. Migration sırası ve geri dönüş

1. Fiziksel migration yazılmadan önce §6.2’nin snapshot teyit dörtlüsü ve §5’in BR7 zincir eşitliği uygulama sözleşmesinde yer alır. Rev.4 tabanında (head 081) sonraki aday **082**; PM dilimi önce yayınlanırsa ENG bir sonraki numarayı alır (§7.3 numara ve sözleşme bağı). Uygulama PR'ında numara main tekrar okunarak seçilir; paralel çalışmalar için rezervasyon yoktur. 007/027/042/044/049/056 ve 078–081'e geriye dönük düzenleme yapılmaz. Aynı PR, [platform runbook](../../operations/platform-db-access.md) "Adding a numbered migration" kuralına göre yeni head'in V5a sözleşmesini (`server/src/db/platform-access.ts`), §7.3/2'deki platform aracı genişletmesini ve platform kabul paketini ekler; katalog testi aksi halde hızlı başarısız olur. Aynı PR'ın eşlik eden güncellemeleri: [katalog testindeki](../../../server/tests/platform-access-catalog.test.ts) sabit marker listesi, [BR7 CLI belgesi](../../operations/backup-recovery/br7-restore-cli.md) ve [platform runbook'unun](../../operations/platform-db-access.md) başlığı ve metni. V5a taşıyan release'ten önce §7.3/9'daki production ön koşulu ölçülür.
2. Eklemeli şema önce nullable detay sütunları ve iki boş tarihçe tablosu, ardından FK, CHECK, indeks ve V5a'nın tanıdığı fonksiyon/trigger'lar. §7.1 rol ayrışması ve guard yetkileri migration'da değil, V5b aktivasyon profilinde uygulanır (§7.3). Bu sırada açık çevrim denetimleri ve 044 activity’ye eklenen kaynak FK’leri devreye alınır. Eski veri sınıflandırması ve snapshot backfill’i yok. DDL'nin kilit bütçesi, temiz kurulum ve production'daki 081 verisinden upgrade ayrı ölçülür. Mevcut 027 taramasında kısmi grup gözlenirse kaynağıyla raporlanır. Dolgu varsayarak yeni A/B üretilmez.
3. Önce uyumlu okur, runtime/restore kapıları, kaynak yazma koruması ve offboarding kilit sırası, sonra tarihçe yazarı ve korumalı tipli yazım. Tüm sunucu örnekleri, offboarding dahil 027 yazıcıları ve yetkili veri yönetimi yeni kanıtı korumadan, ayrıca §7.3 writer açılış kapısı sağlanmadan yazar açılmaz. İşaretli legacy ve tipli okur bir arada sınanır. K3’te T/X olan hücreler ve ENG-B/FLOW-C bağımlı kararlar kendi kabul kapılarına bağlıdır.
4. İlk yeni tarihçe öncesinde boş şema üzerinde yazar kapatma ve eski sürümle okuma izole provada sınanır. İlk yazımdan sonra geri dönüş yeni tipli yazıyı durdurur ve uyumlu okur/komut kapılarını tutar. Açık işaretli çevrimler özgün snapshot ile sonuçlandırılır veya incelemeye alınır. Eski binary, otomatik down migration, yeni kanıtı atmak ve sessiz tekrar bu evrede güvenli geri dönüş değildir. Eski yedeğe dönmek yeni iş verisini kaybettireceğinden ayrı veri kaybı ve kesinti kararı ister.

## 9. BR7 restore ve eski yedek upgrade provası

| Prova | Kabul kapısı |
| --- | --- |
| Kaynak ve hedef | Sadece sentetik fixture, izole PostgreSQL 17, yeni DB adı ve mevcut BR7 güvenilir release kataloğu. Manifest, paket/component checksum, dump ledger ve sıralı migration sürüm/hash geçmişi tam eşleşir. `READY_FOR_CUTOVER` yalnız izole hedefin doğrulama sonucudur. |
| Eski 081 yedeği | Production head'i 081 (R1). Önce üretildiği doğrulanmış 081 release ile BR7 restore (marker'sız legacy yol ve marked V4 yolu ayrı ayrı). Ayrı, yeni hedefte ileri upgrade ve schema check. Eski satır sayıları, null’lar, K2 sınıfları, prewriter WAITING_APPROVAL ve özgün receipt aynı; ek iki tarihçe tablosu boş. 081 ledger yeni release'e doğrudan restore edilirse BR7 reddeder. |
| V5a legacy yedeği (rev.4.2) | V5a taşıyan unmarked release'in iki yedek üreticisiyle alınmış arşivleri, izole PG17'de, adanmış ve süper kullanıcı olmayan yükleyiciyle exact restore. §7.3/5 legacy guard seal PASS: PUBLIC USAGE/EXECUTE yok, sahip = yükleyici = tablo sahibi, allowlist exact, doğrudan çağırma reddi, trigger'lar etkin. Negatifler: süper kullanıcı yükleyici, allowlist dışı definer rutin, değiştirilmiş fonksiyon tanımı ve seal adımı atlanmış hedef `RESTORE_INTEGRITY_FAILED` verir, READY yok. V1–V4 ve 081 restore fixture'ları değişmeden geçer. Bu prova V5a taşıyan ilk unmarked release'in yayın kapısıdır. |
| Yeni yedek | Onaylı yeni release’le exact restore. Kurum/kart ve kaynak sınıfı, sıralı snapshot UUID/sürümleri, kapanış ve çocuk ID’leri, A/B/C ve özgün bitiş, dondurulmuş teyit metni/sürümü/hash’i, her kapanışın kanıt ucu ve §5’teki zincir kümesi eşitliği, paylaşılan offboarding makbuzları, açık slot ve 044/049/receipt ve ayrı SALE katılımcı/teslimat bağları karşılaştırılır. Yetkili replay aynı sonuç ve sıfır yeni satır/yan etki verir. |
| Negatif şema | Başka kuruma/karta activity veya snapshot bağlama, çift kapanış, kısmi A/B/C, geçersiz sözlük/NULL dalı, yetkisiz UPDATE/DELETE/TRUNCATE ve slot/kapanış uyuşmazlığı ve çift açık kayıt bozulmaları. FK, UNIQUE, CHECK, rol veya commit denetimi işlemi reddeder. Rol/ACL'ye dayanan retler (yetkisiz UPDATE/DELETE/TRUNCATE) yalnız V5b'de sınanır; legacy ve V5a hazırlıkta **NOT RUN**. |
| Negatif semantik | Uygun UUID ama yanlış intent kapsamı/komutu, FAILED/PENDING intent, hareket etmeyen satış katılımcısı için sahte activity/makbuz, eksik eş intent veya makbuz çelişkisi, işaretli eksik snapshot / işaretsiz yeni snapshot, güncel çevrimi önceden kapanmış gösterme, yanlış çocuk kaynağı veya güncel çocuktan yeniden türetilmiş C bitişi, yanlış kapanış ucu, uca bağlı zincir geçerliyken ona bağlı olmayan aynı snapshot activity’si, bozuk veya eksik teyit metni/sürümü/hash'i ve hatalı rol grant'i ya da V5a/V5b allowlist dışı rutin, trigger veya sütun ACL'si. BR7 denetimi `RESTORE_INTEGRITY_FAILED` vermeli ve hazır sonuç çıkmamalı. Hatalı rol grant'i ve sütun ACL'si vakaları yalnız V5b'de sınanır; legacy ve V5a hazırlıkta **NOT RUN**. Allowlist dışı rutin, trigger ve şema vakaları V5a'da da sınanır. |

BR7 normalde yeni hedefe `--exit-on-error --single-transaction --no-owner --no-acl` ile yükler ve migration uygulamaz. Yedek üreticileri de `--no-owner --no-acl` kullanır; arşiv sahiplik ve ACL taşımaz. Restore sonrası her sahiplik/ACL beklentisi seal veya legacy prosedürüyle yeniden kurulur (§7.3/5); arşivden gelmesi beklenmez. Mevcut doğrulayıcının temel ilişki/öksüz denetimine bu belge kapsamında tasarlanan semantik kontroller eklenmelidir. Post-data restore sırasında yükleme esnasında çalışmayan denetimler ayrıca taranır. Kalıcı kanıt exact release/migration, senaryo, satır ve ihlal sayısı taşır; gerçek ad, özet, müşteri sözü, teyidin kanonik girdisi, makbuz gövdesi ve kimlik bilgileri loga yazılmaz. [BR7 CLI](../../operations/backup-recovery/br7-restore-cli.md) · [Mevcut doğrulayıcı](../../../server/src/modules/backup/restore/postgres.ts#L464) · [PostgreSQL 17 pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html)

## 10. Bağımlılık sınırları ve inceleme kararları

- **ENG-A2.2.** Kontrollü PATCH, readiness, yazar işareti, replay ve finalization komutları kendi uygulama diliminde. Teyit girdisini tekli/çiftli submit sırasında dondurma ve işaretlenen kaynakların zincir bütünlüğü bu kabulün parçasıdır. Kayıt biçimi ve okuyucu kabulü önce gelir.
- **ENG-B.1.** Döngü kimliği ve üyeliği, tek güncel üye, D03, JOB-008/009 uyumluluğu ve ACTIVE invalidation kapısı kendi şema/komut PR’ına aittir. ENG-A2.1 tablosu henüz döngü FK’si veya üyeliği gerektirmez.
- **SALE-003.1.** 078’in teslimat kanıtı, predecessor ve kök tekilliği korunur. Görüşme outcome’ı satış veya teslimat üretmez. Çift onayın teslimat referansı yalnız kendi SALE etkisine bağlanır. B/C dilimindeki retry ve yeni yazıcı ayrı. [SALE-003.1 mimarisi](../2026-12-02-flow-c-sale-003/SALE-003.1-uygulama-mimarisi.md)
- **DEMO-RETIRE (rev.4: kapandı).** 080 production'da R1 ile uygulandı (sıfır demo önkoşulu 0/0/0). Aşağıdaki rev.3 notu tarihseldir. Ürün sahibi production’da gerçek veri ve geçmiş demo kaynaklı takip bulunmadığını belirtti. #591’deki seçilen yol ayrı yetkiyle salt okunur sıfır doğrulaması ve ardından emeklilik; sapmada STOP. Bu bildirim live DB ölçümü değildir. Production purge, yeniden sınıflandırma ve BUSINESS değişikliği bu kapsamda yok. PRODUCT_DEMO görüşme amacı ve izole sentetik fixture’lar korunur. [Ürün sahibi kararı ve açık kanıtlar](https://github.com/emrahozcelik/servora-med/pull/591)
- **AK-03 (rev.4).** Öneri uygunluğu senaryoları ilgili dilim kabulüne eklenir; yeni öneri motoru yetkisi değildir. ENG-A2.2 kabulü: rutin sürerken "ek takip önermiyorum" seçildiğinde beklenen kararın görünmesi ve gönderimin kaybolmaması. ENG-B.1 kabulü: aynı müşteride aynı kanıtlı amaç için açık plan varken yeni ihtiyacın ayrı mı tutulacağı; farklı amaçlar birleştirilmez. Bu senaryolar ölçülebilir öneri değerlendirmesi de sağlar: takip önerisinin reddi bugün ayrı olay olarak saklanmıyor ([Faz 1.4 başlangıç SQL'i](../../operations/sql/faz-1-4-baseline-v1.sql) yalnız proxy sayar). Gerçek ölçüm A/B/C tarihçesinden gelir.

- **Öncelikli saha vakası — geçmiş görüşmenin sonuçlandırılması (rev.4.4).** Yol haritası Faz 2 vakası (ürün sahibi kararı 2026-12-10) kod GO'sundan önce mevcut `job_cards`, SALE-002 ve RESCUE kurallarıyla karşılaştırıldı. Ürün sahibi bu yolu ENG'den önce, legacy uyumlu ayrı bir dilim olarak önerdi (aşağıda "PM dilimi"). Rev.4.3'teki "ACCEPTED'dan doğrudan onaya gönderim" tasarımı geri çekildi; bağlı satış oluşturmayı engelliyordu.

  **Kod bulguları.**
  - 006/072 `job_cards_started_status_timestamp_check`, başlangıç sonrası durumlarda (IN_PROGRESS, WAITING_APPROVAL, REVISION_REQUESTED, COMPLETED) `started_at` ister; muafiyet yalnız SALE ([072](../../../server/src/db/migrations/072_sale_submit_without_start.sql)). `started_at` yalnız START yazar ([repository.ts](../../../server/src/modules/job-cards/repository.ts#L3689)).
  - Bağlı satışın kaynağı yalnız IN_PROGRESS veya COMPLETED bir SALES_MEETING olabilir ([sale-policy.ts](../../../server/src/modules/job-cards/sale-policy.ts#L13)). Çiftli gönderim görüşmenin IN_PROGRESS olmasını bekler ([service.ts](../../../server/src/modules/job-cards/service.ts#L7142)). Sonuç düzenleme (`EDIT_MEETING_RESULT`) yalnız IN_PROGRESS/REVISION_REQUESTED'ta açıktır ([policy.ts](../../../server/src/modules/job-cards/policy.ts#L227)).
  - Açık talep yalnız yeni bir talebi engeller ([policy.ts](../../../server/src/modules/job-cards/policy.ts#L201)); APPROVE açık talebi aynı transaction'da `SUPERSEDED` kapatır ([service.ts](../../../server/src/modules/job-cards/service.ts#L7628)).
  - START, açık LATE_START gecikme kaydını (1. dönem) kendi istek anında ve aktörüyle `recovered_at` olarak kapatır ([service.ts](../../../server/src/modules/job-cards/service.ts#L8943)); LATE_SUBMISSION 1. dönemi `started_at` ile kurulur ([overdue-breach-producer.ts](../../../server/src/modules/job-cards/overdue-breach-producer.ts#L165)).
  - Activity olay türleri ve talep sonuçları DB CHECK sözlükleriyle korunur (son tanımlar 071 ve 077).

  **Akış.** Kabul edildi → **Geçmiş görüşmeyi kaydet** (yeni komut, sahte START yok) → IN_PROGRESS → mevcut sonuç düzenleme ve SALE-002 bağlı satış (taslak kaydedilebilir) → mevcut tekli/çiftli gönderim → mevcut birleşik yönetici onayı. İlk adım dışında her adım bugünkü kod yoludur.

  | Konu | Karar (PM dilimi) |
  | --- | --- |
  | **Komut** `RECORD_PAST_MEETING` | ACCEPTED → IN_PROGRESS, START olmadan. Normal görüşme akışının alternatifi değil; gecikmiş ve müdahale gerektiren görüşme için kurtarma yoludur. `clientActionId` ile idempotent, beklenen sürüm (stale) denetimli. Girdi: personelin bildirdiği fiilî görüşme anı; aynı transaction'da detay `meeting_at` alanına yazılır. Görüşme henüz yapılmadıysa normal START kullanılır. |
  | **Uygunluk (rev.4.5, ürün sahibi kararı)** | Sunucu her istekte kilitli satırdan hesaplar; hepsi gerekir: (1) SALES_MEETING ve ACCEPTED; (2) `started_at` ve `retrospective_recorded_at` NULL; (3) mevcut LATE_START kuralına göre gecikmiş: istek anı ≥ `lateStartBreachAt(scheduled_ends_at, accepted_at, yöneten revizyon)` ([overdue-breach-producer.ts](../../../server/src/modules/job-cards/overdue-breach-producer.ts#L195)); planlanan başlangıç değil bitiş esas alınır, tarayıcının gecikme satırı üretmiş olması beklenmez; (4) aynı kartta kart ACCEPTED iken açılmış OPEN bir talep (her gerekçe kodu) ya da `MEETING_HELD` ile kapanmış bir talep var; (5) aktör kartın güncel atanmış STAFF'ı ve START'ın teklif kuralı sağlanıyor (açık teklif yok ya da son teklif bu kabul). Koşullardan biri yoksa komut ret alır ve eylem listesinde görünmez. |
  | **Fiilî an doğrulaması** | `accepted_at ≤ meeting_at ≤ istek anı` (ürün sahibi GO). Yalnız kayıt komutunda değil, `retrospective_recorded_at` dolu kartta sonraki her detay düzenlemesinde (`EDIT_MEETING_RESULT`, genel PATCH yolu dahil) ve her gönderim readiness denetiminde aynı kural uygulanır; hiçbir yol kısıtı aşamaz. Normal kartların bugünkü `meeting_at ≤ şimdi + 15 dk` kuralı değişmez. |
  | **Fiziksel alan** `job_cards.retrospective_recorded_at timestamptz NULL` | Anlamı: geçmiş görüşme kaydının açıldığı sunucu anı, yani `RECORD_PAST_MEETING` istek anı. Sonuç düzenleme, satış taslağı, gönderim, revizyon veya geri çekme bu değeri değiştirmez; yalnız bu komut ve yalnız bir kez yazar (ilk yazan kazanır, `started_at` gibi). CHECK'ler: (1) started kısıtına `OR retrospective_recorded_at IS NOT NULL`; (2) `retrospective_recorded_at IS NULL OR (type = 'SALES_MEETING' AND started_at IS NULL)`. Backfill yok. Yerel PG17'de geçici tabloyla CHECK çifti sınandı. |
  | **Olay kaydı ve sözlükler** | Yeni activity olayı `JOB_PAST_MEETING_RECORDED` (aktör, bildirilen fiilî an, istek anı); olay türü CHECK'i aynı migration'da genişler. `RECORD_PAST_MEETING` 049 yaşam döngüsü niyet sözlüğüne (son tanım [065](../../../server/src/db/migrations/065_job_card_assignment_offers.sql)) ve tarayıcının LATE_START'ı kapatan komut listesine ([`DISCHARGING_COMMANDS_BY_DELAY_TYPE`](../../../server/src/modules/job-cards/overdue-incidents.ts#L317)) eklenir; tarayıcı ile personel komutu kart kilidi altında yarışmaz ve aynı gecikmeyi iki kez kuramaz. 044'te STARTED kaydı üretilmez; SUBMITTED kaydı STARTED gerektirmez (SALE emsali). Konum yazılmaz; güncel konum geçmiş görüşmenin kanıtı sayılmaz. |
  | **Yönetici beyanı** | `ACKNOWLEDGED_ONLY` kullanılmaz. Açık talebe yeni yapılandırılmış sonuç: `MEETING_HELD` ("Görüşme gerçekleşti, sonuç kaydı bekleniyor"). Talep tablosuna `reported_meeting_at timestamptz NULL`; CHECK: `MEETING_HELD` ⇔ `reported_meeting_at` dolu ve `reported_meeting_at ≤ resolved_at`. Aktör `resolved_by`, sunucu anı `resolved_at`, not isteğe bağlı. Yalnız ACCEPTED SALES_MEETING üzerindeki açık talepte kullanılır. Kartı, teklifi, gecikme kaydını değiştirmez; APPROVE veya COMPLETED değildir; personelin kaydını ön koşul yapmaz. Personelin bildirdiği an ile yöneticinin bildirdiği an ayrı gerçeklerdir; fark onay ekranında gösterilir, sistem birini diğerinden türetmez. RESCUE-006 ve müdahale geçmişi eşlemesine yeni sonuç eklenir. |
  | **Açık erteleme talebi** | Yönetici önce karar verirse `MEETING_HELD` ile kapanır. Vermezse talep açık kalır, personel kaydı ve gönderim engellenmez; APPROVE bugünkü gibi `SUPERSEDED` kapatır. |
  | **Gecikme kayıtları** | `RECORD_PAST_MEETING`, açık LATE_START 1. dönem kaydını START gibi kendi istek anında ve personel aktörüyle kapatır. Gecikme geçmişi silinmez veya yeniden yazılmaz; gecikme süresi kayıt anına kadar sayılır ve `retrospective_recorded_at` ile "geç kayıt" olarak ayrılır. LATE_SUBMISSION 1. dönemi bu yolda kurulmaz (canlı çalışma aralığı yok; ürün sahibi GO); revizyon ve geri çekmeden sonraki dönemler bugünkü gibi kurulur. APPROVAL_WAIT değişmez. Komut, tarayıcı henüz yazmadıysa LATE_START kaydını START gibi önce aynı transaction'da kurar, sonra kapatır. İş tamamlandığında açık gecikme müdahalesi kalmaz. |
  | **Görünürlük** | Yeni otomatik gecikme politikası yok. `retrospective_recorded_at` dolu ve gönderilmemiş (IN_PROGRESS/REVISION_REQUESTED) kart, mevcut personel ve yönetici iş görünümlerinde "Geçmiş görüşme · Sonuç kaydı bekleniyor" bilgisiyle görünür; bilgi sunucu DTO'sundan türetilir. Haftalık ve diğer raporlar değişmez. |
  | **Bağlı satış ve onay** | SALE-002 değişmez: tek aktif bağlı satış, kurum/müşteri/atama yetkisi, satış zamanı kuralı, 049 çiftli gönderim, birlikte onay, revizyon ve geri çekme. Mükerrer görüşme veya satış kartı üretilmez. |

  **Uygulama kabul senaryoları (PM dilimi; henüz kanıt değil).**
  1. Yönetici erteleme talebini görmeden personel gerçekleşen görüşmeyi kaydeder; planlanan bitiş geçmeden, ilgili talep/beyan yokken veya başka aktörle komut ret alır ve görünmez.
  2. Personel görüşme sonucuyla birlikte bağlı satış oluşturur, taslağı kaydeder, ikisini birlikte gönderir.
  3. Yönetici önce `MEETING_HELD` beyan ederse personel kayda devam eder; iki fiilî an ayrı saklanır.
  4. Satışlı ve satışsız görüşmeler mevcut onay kurallarıyla tamamlanır.
  5. Açık erteleme talebi `MEETING_HELD` veya `SUPERSEDED` ile, LATE_START kaydı kayıt anında doğru sonuçlanır; açık müdahale kalmaz.
  6. Sahte START, `started_at`, konum, geçmiş onay veya mükerrer satış üretilmez.
  7. Revizyon, geri çekme, eşzamanlı komutlar (kayıt/START, kayıt/yönetici beyanı, kayıt/yeniden planlama), replay ve stale istekler güvenli; rollback'te hiçbir etki kalmaz.
  8. Normal canlı görüşme akışı ve mevcut rapor davranışı değişmez; haftalık rapor değişikliği yok.
  9. Legacy ve split-role PostgreSQL 17'de temiz kurulum, 081'den upgrade ve BR7 exact restore geçer.
  10. Tarayıcı ve `RECORD_PAST_MEETING` eşzamanlı çalıştığında tek LATE_START kaydı oluşur ve doğru kapanır; 049 niyet kaydı replay'de aynı sonucu verir.
  11. Fiilî an kuralı kayıt, sonraki düzenleme (genel PATCH dahil) ve gönderimde aynı; sınır dışı değer her yolda ret alır.
  12. Kayıt açılıp gönderilmeyen kart "Geçmiş görüşme · Sonuç kaydı bekleniyor" bilgisiyle görünür kalır.

  **Yayın sınırı.** PM dilimi legacy detay, 049 ve mevcut onay komutlarını kullanır; ENG tarihçe tablolarını, snapshot'ı ve V5b writer kapısını gerektirmez. Kendi migration numarasını ve kendi platform sözleşmesini (V4 + bu sütunlar/CHECK'ler; guard rutini yok) alır. ENG migration'ı ve V5a sözleşmesi sonraki head'e kayar. Rev.4.6: PM 082/v5 olarak main'e girdi ve ENG'den önce yayınlanır; ENG aday 083/v6 (§1.2). Exact-SHA CI, BR7 restore (legacy ve marked), normal deploy güvenlik zinciri, yönetici son onayı ve idempotency aynen geçerli. Production yayını ayrı onaydır. ENG-A2.2 aynı yolu sonra tarihçe writer'ıyla birleştirir; geçmiş kayıt anı tarihçede de ayrı gerçek olarak kalır.

| Bağımsız incelemede kapanacak konu | Beklenen karar veya kanıt |
| --- | --- |
| Açık çevrim ve history indeksi | Tek detay satırı yazımının READ COMMITTED/REPEATABLE READ yarış ve bakım DELETE kanıtı ile yüksek revizyon hacmine ilişkin history indeks ölçümü. |
| Kanıt kaynakları ve saklama | Kapanış kanıt zinciri, ortak makbuz, 044/049 kaynak yazıcıları ve yetkili temizleme kanıtı. Saklama ve yasal silme politikası ilgili veri sahibinde. |
| Uygulama ve restore rolleri | §7.3 V5a/V5b sözleşmesinin kuruluma ve BR7'ye exact release üzerinde uygulanabildiği, fiilî runtime hesabının sahip veya guard rolüne erişemediği kanıtı. V5 kararları rev.4.1'de kapandı (§7.3/1–9); kanıtı PG14'tür. |
| İmza ve sözlükler | Fiziksel V1 kodlarının K3 ve 015/042 ile uyumu, kanonik imza vektörleri, karar aktivasyon sınırları. |
| Yayın provası | Gerçek numara güncel main’den seçilir. Eski ve yeni izole restore, 081'den upgrade ve karma sunucu/istemci kabulü kaydedilir. |

## 11. PostgreSQL 17 uygulama kabulü

Aşağıdaki testler uygulama dilimi için kabul kriterleridir. Docs-only incelemede Git kaynak tabanı, migration dosyaları ve PostgreSQL 17 davranışı kaynak üzerinden karşılaştırıldı.

| Test | Sorumlu uygulama dilimi | Geçme koşulu |
| --- | --- | --- |
| PG01 · Temiz kurulum ve 081 upgrade | ENG-A2.1 şema ve release/migration | Yeni kurulum ve sentetik 081 upgrade exact ledger verir. Eski detay, 027/044/049/056, 078–081 davranışı (079 index, 080 sıfır demo, 081 avatar/audit) korunur. Slotlar NULL, iki tarihçe tablosu boş. |
| PG02 · CHECK/NULL sınırları | ENG-A2.1 fiziksel şema | Boş veya tam grup kabul edilir. A/B’de her alan ayrı ayrı boşken, 027 sözlükleri NULL iken, kısmi teyit dörtlüsü, metin/hash uyuşmazlığı, bozuk JSON ve kısmi C ret. SALES_MEETING’de NULL/geçersiz bitiş ret, NULL vade kabul. GENERAL_TASK’ın NULL bitişi korunur. |
| PG03 · FK kapsamı | ENG-A2.1 fiziksel şema | Aynı kurumda yanlış karta ait 044 activity, başka kurum kişi/kullanıcı/kart, yanlış gönderim veya kapanış ucu üçlüsü reddedilir. Geçerli nullable eşler, pasif kişi geçmişi ve aynı makbuzun iki ayrı kartın activity’sinde kullanımı kabul edilir. |
| PG04 · Tek açık çevrim | ENG-A2.1 DB denetimleri. ENG-A2.2 komut yarışları. | **04a:** İki doğrudan INSERT aynı ve farklı `submitted_version` değerlerinde tek açık snapshot bırakır. READ COMMITTED’de bekleyen işlem geçerli slotu yeniden görür. Kazanan rollback ederse ikincisi devam edebilir. **04b:** İki REPEATABLE READ işlemi boş slotu önceden okur; biri commit, diğerinin slot yazımı 40001. **04c:** Kapanışın tek başına silinmesi commit’te ret. Aynı işlemde kapanış+snapshot temizleme ve başka bir çevrimin açılması eski kaydı yeniden açmaz, yeni slotu temizlemez. Kapanış silme ile eşzamanlı submit/replay ve bakım rollback’i aynı invariantı korur. **04d:** İki submit, iki approve, approve/withdraw ve approve/revision yarışlarında komut başına tek iş etkisi. |
| PG05 · Tekli/çiftli replay | ENG-A2.2 yaşam döngüsü. SALE-002 sahip testi. | **05a:** #584’ün iki rezervasyon yönü, özgün makbuz, değişen çift ilişkisi, hash farkında 409, geolocation ve güncel erişim. **05b:** v12 ziyaret + bekleyen v4 satış submit’inde yalnız ziyaret ilerler. Satış katılımcısı kendi özgün intent’inde COMPLETED ve sürümü v4→v4; anchor makbuzu tek, sahte satış activity’si veya yeni legacy yanıt alanı yok. Replay ve BR7 aynı kanıtı bulur. Satışın gerçekten hareket ettiği karşı örneğe de bakılır. |
| PG06 · Atomik rollback | ENG-A2.2 finalization | Activity, C çocuğu, satış teslimatı, snapshot/kapanış, slot ve makbuz hatası enjeksiyonunda hiçbir başarılı etki commit olmaz. TTL ve belirsiz commit özgün makbuzla çözülür. |
| PG07 · Offboarding, tüm kapanışlar ve C | People offboarding + ENG-A2.2 | **07a:** İki karta ait tek başarılı offboarding makbuzu, A→B→A, eş timestamp, sürüm boşluğu, bozuk önceki uç ve eksik kaynak. Her kapanışta tarihsel uç korunur, APPROVE dışı B/C NULL. **07b:** Aynı müşteri ve kart üzerinde offboarding/approve, offboarding/withdraw ve offboarding/submit iki yönlü bariyerlerle denenir. Ortak kilit sıra terslenmesi yok; stale plan/komut doğru reddedilir, kanıt doğru çevrime aittir. **07c:** Yönetici ve otomatik değişiklik birlikte kaydedilir. Çocuğun sonraki başlangıç/bitişi değiştirilip ilk C başlangıç, bitiş ve ID değerleri okuma, replay ve restore’da aynen doğrulanır. **07d:** Açık ve APPROVE dışı kapanmış sentetik çevrimlerin her birine geçerli FK’leri olan, uca bağlı olmayan bir değişiklik ekle. A→B→A nedeniyle son 027 değeri aynı kalsa da BR7 ret. Eksik, döngüsel, yanlış snapshot’a bağlı ve doğru tam zincir örneklerini de ayır. |
| PG08 · Teyit | ENG-A2.2 normalleştirme/readiness | **08a:** §6.1’deki üç sabit SHA-256 eşleşir. **08b:** Aynı UTC anı ve esnek geçici slot/başlık/önizleme sürümü farkı digest’i değiştirmez. Müşteri/amaç/kanal/atanan/kesin saat veya politika değişikliği yeni teyit ister. GET, PATCH ve iki submit yolu aynı değerlendiriciyi kullanır. **08c:** Teyitli tekli ve çiftli gönderim hash’e giren metni birebir dondurur. Teyit kullanılmayan geçerli gönderim dörtlüyü boş bırakır. Digest’i tutan fakat yanlış sürüm, biçim veya aynı snapshot beyanıyla çelişen girdiyi BR7 reddeder. Teyit kullanımı işaretliyken dörtlünün bütünüyle eksik olması da ret. |
| PG09 · Sürümlü okur ve yazar | ENG-A2.1 okuma + ENG-A2.2 karma istemci | V1 hash/şekil, 056 ve atlama/null korunur. V2 geri uyum, K2 2a pozitif kanıt ve UNKNOWN_LEGACY, sayfa imleci, yetki kaybı ve desteklenmeyen sürüm sınanır. |
| PG10 · Tarihçe kanıtı | ENG-A2.2 kapanış. ENG-B.1 ACTIVE üye koruması. | Prewriter legacy, işaretli legacy ve tipli çevrim. Eksik/zıt işaret, yanlış intent/receipt/kanıt ucu ve kapanmış hedef yeni etki yaratmaz. İzinli INVALIDATE kendi makbuzuyla tarihçeyi kapatır; ACTIVE güncel üye kendi kabul kapısında ret alır. |
| PG11 · Rol ve veri yaşam döngüsü | ENG-A2.1 + platform kurulum/ACL + People ve DEMO | **11a:** Gerçek runtime rolünün olumlu SELECT/INSERT ve gerekli detay yazımı; slot sütununa doğrudan INSERT/UPDATE, SET ROLE, inherited owner, DDL, trigger kapatma ya da fonksiyonu doğrudan çağırma ve yetkisiz UPDATE/DELETE/TRUNCATE ret. Migration bütün pool oturumlarında sahibi, runtime schema-check salt okunuru görür. **11b:** İzinli sentetik temizleme, korunan activity/intent/makbuz değiştirme-silme retleri, ortak makbuz, People hard-delete ön incelemesi ve rollback. 11a yalnız V5b aktif profilde PASS sayılır; V5a hazırlıkta NOT RUN olarak raporlanır. |
| PG12 · BR7 iki nesil | BR7 + platform kurulum/ACL + ENG-A2.1/2.2 | **12a:** Exact restore ve ayrı 081 upgrade (marker'sız legacy ve marked V4 kaynaklarından), açık ID ve çevrim anti-join, kanıt ucu, ortak makbuz, bitiş, eş satış etkisi ve güvenilir release sahiplik/ACL sözleşmesi, §7.3/4 seçim tablosunun hedef için verdiği mod sütununa göre doğrulanır. V5a taşıyan unmarked kaynakta bu sözleşme §7.3/5 legacy guard seal'dir. **12b:** Teyitli snapshot’tan sonra kurum zaman dilimi, aktif politika ve hesaplanan slot/süre değişir. Uyumlu release’e exact restore’da dondurulmuş metinden özgün hash doğrulanır. Canlı ayarlar bu denetimde kullanılmaz. **12c:** Her snapshot için bağlı 027 değişiklik ID’leri ile tarihsel uçtan erişilen küme eşit. PG07d ve PG08c’deki bozuk kanıtlarda `RESTORE_INTEGRITY_FAILED`, hazır sonucu yok. |
| PG13 · Sınır regresyonu | ENG-B.1, SALE-002/003.1 ve rapor sahipleri | K3 T/X kapıları, D03 ve ENG-B döngü bağımsızlığı, SALE-002 çiftli izinler, 078 ve satış teslimat kuralları, erişim ve rapor atfı korunur. |
| PG14 · Platform sözleşmesi (V5a / V5b) | ENG-A2.1 migration PR (V5a) + ayrı V5b kabulü | **14a (V5a):** Katalog testi yeni head'de V5a sözleşmesini ister. Exact V1/078–V4/081 restore, 079→080→081 ve 081'den V5a head'ine upgrade (PM dilimi önce yayınlanırsa onun head'inden de), allowlist dışı rutin/trigger/şema/sütun ACL'si ret, iki izole PG17 kümesinde legacy ve split-role. İki yedek üreticisinin arşivi (runtime hesabıyla alınan dump dahil) `servora_guard`, fonksiyonları ve trigger'ları içerir ve restore bunları yeniden kurar. Split-role seal V5a head'inde kapsam hatası vermez ve PUBLIC REVOKE'u yeniden uygular. Legacy restore'da §7.3/5 legacy guard seal PASS olur ve §9'daki "V5a legacy yedeği" negatifleri reddedilir; sapma raporu PASS sayılmaz. V1–V4 ve 081 restore davranışının değişmediği mevcut fixture'larla kanıtlanır. Tanım özeti ve predicate karşılaştırmaları migrate ve restore biçimlerinde eşleşir. **14b (V5b):** Gerçek guard rolü ve dört rollü sözleşme, SUPERUSER yöneticiyle guard sahipliği (`configure` ve BR7 seal), fonksiyon/trigger tanımı, trigger'ın runtime oturumunda USAGE olmadan ateşlenmesi, runtime'ın tarihçede `SELECT … FOR UPDATE` reddi (§7.3/8), §7.3/7 sonraki migration prosedürü, privilege escalation, sütun bypass, kesilmiş aktivasyon/eski binary ve deny-by-default regresyonu. **14b profil negatifleri (§7.3/4, §7.3/10):** `pending` kayıtla API ve worker başlamaz; eşleşmeyen `active` kayıt (eski release SHA, farklı artefakt, ledger veya DB kimliği) reddedilir; unmarked release V5b kaydı olan DB'ye bağlanamaz; bozuk, okunamayan veya bilinmeyen sürüm kayıt fail-closed olur; guard'a dokunmayan migration ve migration'sız release sonrası yeniden bağlama yapılmadan servis başlamaz; `pending` yazımı ile `active` yazımı arasında her adımdaki kesinti `pending`'de kalır ve yalnız aynı invocation kimliğiyle resume tamamlanır; başarısız doğrulama `active` yazmaz; durdurulmamış eski süreç varken yeniden bağlama STOP eder. 14a ayrıca §7.3/1'in legacy kanıtlarını (doğrudan çağırma reddi, trigger dışında hiçbir kod yolunun slot yazmaması, writer kapalıyken tarihçe yazımı olmaması) ve §7.3/3'ün mod başına katalog beklentisini sınar. A2.2/B/UI ve aktivasyona ait NOT RUN vakaları V5a PASS kapsamına alınmaz (§7.3/6). |

Başlangıç fixture’ları [056 kişi/replay](../../../server/tests/meeting-met-contact-postgres.test.ts), [NOT_HELD](../../../server/tests/meeting-not-held-postgres.test.ts), [SALE-002 çiftli idempotency](../../../server/tests/sale-002-s2-pair-idempotency-postgres.test.ts), [078 migration](../../../server/tests/sale-003-1a-migration-078-postgres.test.ts), [080 demo emekliliği](../../../server/tests/demo-data-retirement-migration-080-postgres.test.ts), [081 avatar](../../../server/tests/user-avatar-migration-postgres.test.ts), [platform erişimi](../../../server/tests/platform-db-access-postgres.test.ts) ve [BR7 DR](../../../server/tests/backup-restore-dr-postgres.test.ts). Uygulama sonuçları bağımsız inceleme ve ayrı uygulama yetkisiyle kayda alınır.
