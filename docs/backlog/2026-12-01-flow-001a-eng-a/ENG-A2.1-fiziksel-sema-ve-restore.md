# ENG-A2.1 fiziksel şema ve restore tasarımı

**Bağımsız mimari inceleme taslağı · 3 Aralık 2026.** Güncel görüşme beyanı mevcut detay satırında tutulur. Başarılı gönderim ve onu kapatan karar iki eklemeli tabloda saklanır. Tekli ve çiftli yaşam döngüsü mevcut 049 rezervasyonunu, 044 kurum/kart güvenli activity anahtarını ve özgün makbuzunu kullanır. Bu belge fiziksel tasarım onayı içindir. **Kodlama, migration uygulaması, ENG-A2.2, ENG-B.1, genel aktivasyon ve production HOLD.**

## 1. Kaynak tabanı ve bağlayıcı sözleşmeler

- GitHub `refs/heads/main` ve inceleme çalışma kopyası `005f62d93b551b23150b74c6470100ca1a45f0e2` (#589). Sıralı Git migration kataloğunun başı [078_sale_delivery_attempt_foundation.sql](../../../server/src/db/migrations/078_sale_delivery_attempt_foundation.sql). Dosya SHA-256 değeri `595b6f3ce20c2172e60bdc2dbeafa4c88d52239b0b7eb7dc2652285915e8cac7`. #584 merge’ünden bu tabana migration ağacı değişmedi. Bu doğrulama Git kataloğuna aittir.
- Kabul edilen veri ve okuma [#578](https://github.com/emrahozcelik/servora-med/pull/578) · [ENG-A2.1](ENG-A2.1-veri-ve-okuma.md), komut ve transaction [#579](https://github.com/emrahozcelik/servora-med/pull/579) · [ENG-A2.2](ENG-A2.2-komut-sozlesmesi.md), döngü ve D03 [#580](https://github.com/emrahozcelik/servora-med/pull/580) · [ENG-B.1](ENG-B.1-dongu-ve-karar.md), uygulama sırası [#581](https://github.com/emrahozcelik/servora-med/pull/581) · [Birleşik handoff](ENG-UI-uygulama-handoff.md).
- Çalışan tabanın sınırları [#584 ENG-PRE replay](https://github.com/emrahozcelik/servora-med/pull/584), [#590 SALE-003.1A](https://github.com/emrahozcelik/servora-med/pull/590), [K1–K4](FLOW-001A-ENG-A.md) ve [DEMO-RETIRE ürün açıklaması](https://github.com/emrahozcelik/servora-med/pull/591). Domain sahipliği için [şema §4–5](../../../SERVORA_MED_SCHEMA_DRAFT.md#4-ownership-invariants) ve [SALE-002 / SALE-003A](../../../DECISIONS.md).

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
| `confirmed_effect_version`, `confirmed_effect_policy_version`, `confirmed_effect_signature` | integer, smallint, text · B | Geçerli teyidin kanıtı varsa dondurulur. |
| `a_proposed_at`, `a_proposed_type`, `a_proposed_assignee_id`, `a_instructions`, `a_origin`, `a_proposed_by` | timestamptz, varchar(40), uuid, text, varchar(20), uuid · B | A. Başarılı submit’in kabul ettiği altı 027 alanı, tümü dolu veya tümü boş. |
| `sale_job_card_id`, `sale_previous_version`, `sale_submitted_version`, `sale_submit_intent_id` | uuid, integer, integer, uuid · B | Birlikte gönderimde eş satışın aynı finalization’daki kimliği, önceki/sonraki sürümü ve 049 katılımcısı. Zaten bekleyen satış için sürümler aynı olabilir. Tekli işlemde grup boştur. |

### 2.3 job_card_meeting_submission_resolutions

| Sütunlar | Tip · null · varsayılan | Sahip ve anlam |
| --- | --- | --- |
| `id` | uuid · Z · gen_random_uuid() | Değişmez kapanış kimliği. |
| `organization_id`, `job_card_id`, `submission_id`, `resolved_by` | uuid · Z | Aynı kurum/kart/gönderim ve kapanış aktörü. |
| `resolution_version`, `resolution_kind`, `resolved_at`, `resolver_role` | smallint, text, timestamptz, text · Z | İçerik biçimi 1. İşlem APPROVE, REQUEST_REVISION, WITHDRAW_FROM_APPROVAL, CANCEL veya INVALIDATE ve o andaki rol/zaman. |
| `previous_version`, `resolved_version` | integer · Z | Kapanış komutunun ziyaret öncesi/sonrası sürümü. Önceki sürüm offboarding nedeniyle submit sürümünden büyük olabilir. |
| `resolution_activity_id`, `resolution_receipt_id`, `resolution_intent_id` | uuid · Z/Z/B | Komuta ait activity ve başarılı makbuz. 049 intent yalnız INVALIDATE’te boştur. |
| `reason`, `invalidation_reason_code`, `revision_correction_due_at` | text, text, timestamptz · B | Komutun kabul ettiği gerekçe, INVALIDATE neden kodu ve varsa revizyon düzeltme anı. Vade, mevcut `correctionDueAt` sözleşmesindeki ISO zamanı taşır. |
| `decision_kind` | text · B | Yalnız APPROVE’da açık karar. V1 `LEGACY_APPROVAL`, `ROUTINE_CONTINUE`, `ROUTINE_CONTINUE_RESCHEDULED`, `NON_ROUTINE_NO_FOLLOW_UP`, `ROUTINE_END_ACCEPTED`, `ROUTINE_END_REJECTED`. |
| `b_proposed_at`, `b_proposed_type`, `b_proposed_assignee_id`, `b_instructions`, `b_origin`, `b_proposed_by` | timestamptz, varchar(40), uuid, text, varchar(20), uuid · B | B. Onay finalization’ında gerçekten değerlendirilen 027 grubu. APPROVE ve boş grup, onayda öneri bulunmadığı anlamına gelir. |
| `proposal_change_evidence` | jsonb · B | APPROVE’da zorunlu sıralı kanıt dizisi, değişiklik yoksa `[]`. Öğe alanları §5’te. |
| `proposal_preserved`, `preapproval_operational_change`, `manager_adjusted`, `system_rescheduled` | boolean · B | APPROVE’da tümü açık true/false. B’nin C’de korunması ve üç ayrı değişiklik kaynağı. Kaynaklar aynı kararda birlikte bulunabilir. |
| `c_scheduled_at`, `c_type`, `c_assignee_id`, `c_instructions`, `c_priority`, `c_due_date`, `follow_up_job_card_id` | timestamptz, varchar(40), uuid, text, varchar(20), date, uuid · B | C. Nihai uygulanan tarih, tür, atanan, talimat, öncelik, vade ve oluşan takip kartı. Vade mevcut sözleşmeye göre isteğe bağlı, SALES_MEETING çocuğunda NULL. |
| `sale_job_card_id`, `sale_previous_version`, `sale_resolved_version`, `sale_resolution_intent_id`, `sale_delivery_job_card_id` | uuid, integer, integer, uuid, uuid · B | Kapanışın özgün eş satış etkisi. Satış alanları bir grup. Teslimat yalnız yetkili çiftli APPROVE bu teslimatı gerçekten oluşturduysa yazılır. |

## 3. Anahtar, CHECK ve indeks matrisi

| Kapsam | DB kuralı | Transaction ve restore denetimi |
| --- | --- | --- |
| Detay kimliği ve mevcut indeks | Mevcut PK `(job_card_id)`, 007 kurum/kart FK, 056 kurum/fiilî kişi FK ve indeksleri korunur. Beyan aktörü, müşteri ve planlı kişi kendi kurum anahtarlarına FK. Kanıt ucu `(organization_id, job_card_id, current_proposal_activity_id)` ile 044’e FK. | Kart türü SALES_MEETING, düzenleme yetkisi, aynı müşteri/kişi ve değişen fiilî kişinin aktifliği. Kanıt ucu işaretli güncel çevrimi izler. |
| Detay biçimi | `detail_format IS NULL OR detail_format = 1`. NULL biçimde yeni beyan/teyit alanlarının tamamı NULL. Tipli biçimde beyan aktörü, müşteri, amaç ve zaman birlikte dolu, plan kişisi isteğe bağlı. Taslak semantik alanları eksik olabilir. | Alan atlama korur, izinli açık null temizler. Etki bağlamı değişince tipli yazıcı güncel teyidi yeniden değerlendirir. 027 ucu biçimden bağımsızdır ve işaretli legacy çevriminde de dolabilir. |
| Detay ve gönderim sözlükleri | 007/042/015, 027, mevcut domain rolü ve JobCard türü/önceliği değerleri referans alınır. NOT_HELD’de gerçek zaman, fiilî kişi, tipli sonuç ve legacy takip zamanı boş. HELD’de tipli NOT_HELD nedeni boş. Açıklama yalnız tipli sonuç veya neden OTHER ise kalabilir. Teyit paketi tümü NULL veya üçü dolu, sürümler pozitif, imza 64 küçük hex. | K3, +15 dakika, yetki, aynı müşteri, izinli niyet ve 027 ile anlam uyumu DB satır CHECK’ine taşınmaz. |
| Gönderim kimliği | PK `(id)`, UNIQUE `(organization_id,job_card_id,id)` (kapanış FK hedefi), UNIQUE `(organization_id,job_card_id,submitted_version)` (azalan imleç ve çevrim taraması). UNIQUE `submit_activity_id`, `submit_intent_id`, `submit_receipt_id`. Katılımcı intent için NULL dışı UNIQUE. | 044 activity, 049 intent ve makbuz aynı komutu, sürümleri ve aktörü doğrular. Pozitif ziyaret sürümleri için V1 `submitted_version = previous_version + 1`. Satış grubu tümü NULL veya tümü dolu, satış sürüm farkı 0 veya 1 ve satış ID’si ziyaretten farklı. |
| Gönderim içeriği | V1 snapshot, kaynak ve doğrulama dalı karşılıklı CHECK. `TYPED_HELD` saat, dolu özet, HELD ve tek tipli sonuç ister. `TYPED_NOT_HELD` NOT_HELD, neden ve özet ister, gerçek zaman, fiilî kişi ve sonuç boş kalır. Her iki tipli OTHER dalında dolu açıklama, sonlandırma talebinde dolu gerekçe. `LEGACY_WITH_TIME` saat ve mevcut legacy submit alanlarını, `LEGACY_JOB010_2A` ise saat ve takip NULL, FOLLOW_UP_REQUIRED, geçerli 042 neden ve özet koşullarını taşır. Legacy readiness fiilî kişiyi bu dalda denetlemediğinden, mevcut başarılı legacy komutun ham fiilî kişi değeri korunur. Böyle bir çelişki K2 okumasında UNKNOWN_LEGACY olur. Legacy’de yeni beyan/teyit alanları NULL. 007 özet ve takip sırası korunur. A tam 027 grubu veya tümü NULL. Fiilî kişi yoksa ad/unvan boş. | Doğrulama dalı gerçekten yürütülen yoldan gelir. Başarılı submit’te K3 ve geçerli teyit/uyumluluk kontrolü tamamlanır. Legacy NOT_HELD okuması için aynı onaylanan sürümün 2a dal kanıtı ve fiilî kişinin boş olması gerekir. [Mevcut readiness](../../../server/src/modules/job-cards/submission-policy.ts#L116) |
| Kapanış kimliği | PK `(id)`, UNIQUE `(submission_id)` ve bileşik FK `(organization_id,job_card_id,submission_id)` → gönderim üçlüsü. UNIQUE activity ve makbuz, intent ve satış katılımcı intent’inde NULL dışı UNIQUE. Pozitif kapanış sürümü `resolved_version = previous_version + 1`. Satış grubu doluysa sürümler pozitif ve mevcut izinli geçişe göre fark 0 veya 1; eş satış ziyaretten farklı. | Doğru güncel çevrim, `previous_version >= submitted_version`, geçerli durum/sürüm, satış ve erişim. |
| Kapanış şekli | APPROVE’da karar ve dört boolean dolu, B ve C kendi tamlık kurallarına bağlı, kanıt JSON’u array. Diğer işlemlerde karar, B, C, kaynak dizisi ve dört boolean boş. Yalnız REQUEST_REVISION’da düzeltme vadesi dolabilir. REQUEST_REVISION/CANCEL için gerekçe doludur. INVALIDATE’te mevcut neden kodu, varsa not (`OTHER` için zorunlu), ADMIN rolü, boş intent/satış grubu ve zorunlu activity/makbuz. INVALIDATE dışı neden kodu NULL. CANCEL’da eş satış grubu boş. | Karar ve kaynak/rol uyumu, JOB-009 etkileri, güncel kanıt ve semantik plan kontrolü. APPROVE dışındaki kapanışta izinli çiftli geçiş varsa satış grubu dört alanıyla dolu. Satış teslimatı yalnız çiftli APPROVE’da, kendi satışına bağlı. |
| B ve C | B tam altılı veya tümü NULL. C yoksa yedi alan da NULL. Varsa tarih/tür/atanan/talimat/öncelik/çocuk dolu ve geçerli, vade mevcut tür kuralına bağlı (SALES_MEETING’de NULL). Devam, farklı tarihle devam ve sonlandırma reddi tam C ister. Takipsiz tamamlanma ile sonlandırma kabulünde C boş. Legacy onayda mevcut işlem sonucu tam C veya tümü NULL. | Takip çocuğu kaynak ziyarete bağlı olmalı, satış teslimatıyla aynı ID olamaz. C, çocuğun oluştuğu andaki planı taşır. Geç onay ve manuel plan uygunluğu servis sahibindedir. [Mevcut vade kuralı](../../../server/src/modules/job-cards/create-input.ts#L89) |
| Kapsamlı ilişkiler | Her iki tarihçe tablosunda kurum/kart FK. Müşteri, kişi ve kullanıcılar kendi `(organization_id,id)` anahtarlarına, eş satış/takip/teslimat kartları kartın kurum anahtarına bağlanır. Activity daima mevcut **044** `job_card_activity_logs_org_job_id_key (organization_id,job_card_id,id)` anahtarına bağlanır. Intent ve makbuz kendi UUID PK’lerine FK. Tarihçe sahip ve kaynak FK’leri `ON DELETE RESTRICT`. | Intent ve makbuzun kapsamı UUID FK ile tek başına kanıtlanmaz. §4’teki işlem eşleşmesi ve restore denetimi zorunludur. Kişinin müşterisi ve kartların domain kaynak referansı ayrıca doğrulanır. |
| Ek indeks yaklaşımı | PK/UNIQUE B-tree’leri tekrar oluşturulmaz. Kapanış lookup `submission_id`; history/aday anti-join `(organization_id,job_card_id,submitted_version)`. İnceleme önerisi olarak isteğe bağlı satış, takip çocuğu ve teslimat için kendi tablolarında `(organization_id,<kart ID>) WHERE <kart ID> IS NOT NULL`. | Referans kontrolleri, planlı silme ve uzun geçmişte sayfalama sentetik hacimle ölçülür. Kişi/aktör FK tarama maliyeti uygunsuzsa ek indeks amacı ve planı ayrı kaydedilir. |

027’nin mevcut `IN (...)` dallarında tip ve kaynak için açık `IS NOT NULL` yoktur. Diğer alanlar doluyken bu iki alandan birinin NULL olması `CHECK` sonucunu UNKNOWN yapabilir. Yeni A/B gruplarında tümü NULL veya **her sütun açıkça NOT NULL** ve geçerli sözlük şartı kullanılır. 078’in teslimat kanıtı grubu iyi bir yerel karşılaştırmadır. Zorunlu koşullu blokların tamamı `CHECK ((ifade) IS TRUE)` ya da iki değerli NULL kontrolleriyle yazılır. JSON için SQL NULL ve JSON `null` ayrılır. PostgreSQL `CHECK` UNKNOWN’a izin verir, UNIQUE varsayılanında NULL’lar ayrı sayılır, bileşik nullable FK `MATCH SIMPLE` altında boş isteğe bağlı ID’yi atlar. Bu yüzden grup şekli CHECK ile korunur. Başka tablo sorgulayan CHECK kullanılmaz. Kısmi indeksin koşulu aynı tablonun alanlarıyla sınırlıdır. [027](../../../server/src/db/migrations/027_follow_up_proposals.sql) · [044](../../../server/src/db/migrations/044_job_card_accountability_facts.sql) · [078](../../../server/src/db/migrations/078_sale_delivery_attempt_foundation.sql) · [PostgreSQL 17 constraints](https://www.postgresql.org/docs/17/ddl-constraints.html) · [PostgreSQL 17 partial indexes](https://www.postgresql.org/docs/17/indexes-partial.html)

## 4. Açık çevrim, kilitler ve 049 replay

**Açıklık tanımı.** Bir gönderim kapanış kaydı yoksa açıktır. İki tablonun anti-join’iyle, aynı kurum ve kart için açık gönderimler aranır. Kapanışın UNIQUE anahtarı bir gönderimi iki kez kapatmayı engeller. Her yazıcı aynı JobCard satırını kilitleyip açık adayları ayrı bir READ COMMITTED sorgusuyla yeniden okur. İki submit, ilki commit edince ikincinin gözlemlediği açık snapshot veya yeni sürümle ayrışır. İki kapanışta, ilk kazanandan sonra ikincisi yeni çalıştırmada stale sürüm veya kapanmış hedef görür. Açık aday yoksa veya birden çoksa ve çevrim tarihçe işaretliyse işlem bütünlük hatasıyla durur. Önceki revizyonun kapalı snapshot’ı güncel aday değildir.

DB’de ikinci savunma, gönderim INSERT’inde ve ayrı veri yönetimi yolunda kapanış DELETE’inde çalışan ertelenebilir AFTER ROW constraint trigger’ıdır. Commit sonunda ilgili JobCard satırı kilitliyken aynı anti-join en çok bir açık kayıt olduğunu doğrular. Yazarlar kart kilidini baştan tutar. Veri yönetimi yolunda aynı kurum/kart kilidi ve son durum doğrulaması zorunludur. Restore yükleme sırasına veya trigger çalışmasına güvenmeden aynı sorguyu ayrıca çalıştırır. `WAITING_APPROVAL` ile güncel submit activity/işaret/intent/makbuz uyumu yeni komutta ve restore’da ayrıca denetlenir. Eski bekleyen kart, işaretsiz saf legacy kanıtıyla kendi akışında kalır. [PostgreSQL 17 constraint trigger](https://www.postgresql.org/docs/17/sql-createtrigger.html) · [Satır kilitleri](https://www.postgresql.org/docs/17/explicit-locking.html)

**Transaction sırası.**

1. Sözdizimi ve yetki kapısından sonra özgün işlem anahtarı ile yetkili replay aranır. Üretimde kullanılacak akış #584’teki gibi, güncel eş satış veya sürüm koşulları kontrol edilmeden önce özgün tekli/çiftli makbuzu arar. Replay aynı makbuzu verir, yeni iş etkisi veya yayım üretmez.
2. Yeni rezervasyon kısa 049 transaction’ında ID sıralı kart kilitleri, makbuz tekrar kontrolü, iki namespace koruması ve önkoşullarla yapılır. Eş satış varsa ayrı katılımcı intent ve ortak rezervasyon anı/TTL kullanılır. Konum sağlayıcısı mevcut akışta kilit dışındadır.
3. Finalization mevcut makbuz kimliğini edinir. Kilit sırası kullanıcılar → müşteriler → kişiler → ürünler → UUID sıralı kartlar → ana/katılımcı intent’lerdir. Kart kilidinden sonra yeni bir referans kilidi alınmaz. Kapanışta kart sürümü, açık hedef ve varsa güncel eş satış sürümü yeniden doğrulanır. İzinli INVALIDATE mevcut critical-action yolunun yetki ve kilit protokolünü kullanır.
4. 027, yeni kart durumu, activity, tarihçe, bağlı iş/teslimat, tamamlanmış intent’ler ve başarılı makbuz mevcut finalization içinde atomiktir. 049, makbuzu önce `processing` olarak ekler. Aynı makbuzun UUID’si finalization içinde elde edilir ve tarihçenin FK’sine yazılır. Başarılı commit sonunda tarihçe asla `processing` makbuzuna bağlı kalmaz. Geçici satır durumu için salt FK yeterli değildir. Son durum doğrulaması, kuralın devreye girdiği uygulama ile aynı transaction sınırında ve restore’da yapılır. TTL işten önce ve sonra mevcut DB saatiyle denetlenir. Alt adım veya commit hatasında bütün iş etkileri geri alınır, gerekiyorsa 049 ayrı hata kaydı kalır. Belirsiz commit özgün makbuzdan çözülür. Yayım yalnız başarılı yeni commit sonrası gerçekleşir.

**Bağ kanıtı.** Başarılı submit activity’sinin sürümlü metadata’sı snapshot UUID’si, yazar işareti ve ziyaret geçiş sürümlerini taşır. Kapanış activity’si çözüm ve hedef gönderim kimliklerini, işlem ve sürüm çiftini taşır. 044 bileşik FK her iki activity’yi ziyaret kapsamına sabitler. Servis ve restore, activity olayını/aktörünü, 049’un `COMPLETED` durumunu, komutunu, ana ve katılımcı kart/aktör/anahtarlarını, beklenen sürümleri, aynı rezervasyon ve tamamlama grubunu doğrular. Makbuz ile ana intent eşlemesi `(organization_id,user_id,client_action_id,operation_key)` ve mevcut `request_hash` üzerinden yapılır; null legacy hash’e mevcut kurallar uygulanır. Başarılı `completed` makbuz ve doğru HTTP sonucu gerekir. Katılımcı intent kendi bağımsız makbuzunu almaz. Tekli/çiftli kimlikler özgün namespace ve özgün katılımcıyla çözülür; yeni eş satışa göre tarihsel hash kurulmaz. Çiftli submit’te zaten bekleyen satışın sürümü ve activity sayısı değişmez.

| Kapanış | Activity | Makbuz ve intent |
| --- | --- | --- |
| APPROVE | JOB_APPROVED | Özgün 049 ana intent ve makbuz, varsa kayıtlı satış katılımcısı. |
| REQUEST_REVISION | JOB_REVISION_REQUESTED | Özgün 049 işlemi. Gerekçe ve varsa vade komut sözleşmesinden gelir. |
| WITHDRAW_FROM_APPROVAL | JOB_APPROVAL_WITHDRAWN | Özgün 049 işlemi. İzinli çiftte katılımcı kanıtı korunur. |
| CANCEL | JOB_CANCELLED | 049 tekli. JOB-009 etkileri kendi komut kanıtına bağlıdır. |
| INVALIDATE | JOB_INVALIDATED | Mevcut `JOB_INVALIDATE:<jobCardId>` critical-action makbuzu ve ADMIN. Kapanış intent’i ve eş satış etkisi yoktur. ACTIVE güncel üye ENG-B.1 kapısında durur. |

Tarihçe öncesi saf legacy kapanış geçmiş üretmez. İşaretli legacy kapanış güncel snapshot’ı kilit altında çözer ve eski hash ile dış makbuz şeklini korur. Tipli istemci hedefi açık gönderir; snapshot ID ve komutun kabul ettiği yeni anlamlı girdiler hash’e girer. Yazar işareti, intent/makbuz ve snapshot birbirini doğrular. Zorunlu işaret veya bağ eksikse legacy yoluna düşülmez. İşaret ve kanıtın birlikte silinmesi durumunda bağımsız kaynak bulunmuyorsa bu ayrım her eski kayıt için yeniden kurulamaz. Bu sınırlama eklemeli izin, transaction ve BR7 kabulünün gerekçesidir. [049](../../../server/src/db/migrations/049_job_card_lifecycle_intents.sql) · [Makbuz/finalization](../../../server/src/modules/job-cards/repository.ts#L5809) · [ENG-PRE](https://github.com/emrahozcelik/servora-med/pull/584)

## 5. A/B/C ve çoklu offboarding kanıtı

A, aynı submit’te kabul edilen 027 grubu. B, onay kilidi altında okunan 027 grubu. C, kararın gerçekten yazdığı plan ve çocuğun kimliği. Kararın kaynağı yalnız A/C farkından çıkarılmaz. B/C için yönetici alan değişiklikleri, sistemin zaman ayarı ve hangi planın uygulandığı kaydedilir. Bir önceki B, başka snapshot’tan alınmaz. Çocuk sonradan değiştirildiğinde C değişmez.

Mevcut offboarding, 027 atananını aynı kart UPDATE’inde değiştirir ve kart sürümünü artırır. `JOB_FIELDS_UPDATED` activity’si `STAFF_OFFBOARDED`, aktör, eski/yeni atanan ve türetilmiş action ID taşır; kartın önceki/sonraki sürümünü ve önceki teklif olayını kaydetmez. Yazarı açmadan önce bu activity’ye eklemeli `proposalEvidenceVersion`, `submissionId`, `previousProposalActivityId`, `previousJobVersion`, `resultingJobVersion` ve özgün offboarding makbuz kimliği eklenir. Kanıt ucu aynı kilit ve transaction içinde güncellenir. 027’ye yazabilen her izinli bekleyen-çevrim yolu aynı protokolü kullanır. Saf legacy ve yazar öncesi satırlar eski kanıtlarıyla kalır. [Offboarding kart UPDATE’i](../../../server/src/modules/people/offboarding.ts#L580) · [Activity yazımı](../../../server/src/modules/people/offboarding.ts#L922)

`proposal_change_evidence` öğesinin V1 biçimi `activityId`, `previousActivityId`, `receiptId`, `actorId` (UUID), `previousJobVersion`, `resultingJobVersion` (pozitif integer), `source` (ilk uygulanan operasyonel kaynak `STAFF_OFFBOARDING`) ve `before`/`after` (B ile aynı altı anahtar ve tipte teklif değerleri). DB dizinin şeklini denetler; öğeler, activity kapsamı ve özgün `USER_OFFBOARDING:<targetUserId>` başarılı makbuzu servis ve restore’da doğrulanır. Kimlik tekrar kullanılamaz, her adım önceki kanıta ve aynı snapshot’a bağlanır, adım içi sürüm artışı kanıtlanır. Adımlar arasında 027’yi değiştirmeyen kart sürümleri olabilir. A’dan başlayan zincirin son değeri B ile birebir eşleşir. A ve B aynı olsa bile kanıt ucu submit’ten farklıysa tüm devirler saklanır. A→B→A sırası timestamp veya UUID sıralamasından türetilmez.

Örnek olarak v12 submit A’yı Ece’ye atar. v13 devir Can’a, v16 devir Ece’ye döner. B yine Ece’dir, fakat iki activity ve iki yetkili işlem bulunur. Yönetici B’nin tarihini değiştirirse C yeni tarihtir ve hem `preapproval_operational_change` hem `manager_adjusted` true olur. Sistem ayrıca farklı bir slot hesapladıysa bu ayrı kanıttır. Kopuk, yinelenen, yanlış kapsamlı veya yetkisiz zincir yeni onayı ve BR7 hazır sonucunu engeller. Aynı snapshot açıkken eski yönetici kart sürümü yeni karara izin vermez.

## 6. Teyit imzası ve karma sürümler

| Sürümlenen değer | Bağımsız sahibi |
| --- | --- |
| `detail_format` | Depodaki güncel beyan. NULL legacy, 1 ilk tipli biçim. |
| `snapshot_version`, `resolution_version` | Gönderim ve kapanışın birbirinden bağımsız içerik sözleşmeleri. |
| `meetingContractVersion` | API anlaşması. V2 gerçekten anlaşılmadan tipli istemci yazımı açılmaz. 056 capability’si ayrı kalır. |
| `validation_policy_version`, `validation_branch` | Submit’te gerçekten uygulanan kural ve dal. Bugünkü kuralla geçmiş değerlendirme üretilmez. |
| `confirmed_effect_policy_version`, `confirmed_effect_version` | Teyit imzasının algoritma/politikası ve önizleme kart sürümü. |
| Activity yazar/kanıt sürümü, JobCard `version` | Tarihçe nesli/kanıt biçimi ve mevcut eşzamanlılık, ayrı değerlerdir. |

SHA-256 girdisi sunucunun sürümlü, sabit alan sıralı JSON dizisinin UTF-8 baytlarıdır. UUID’ler kanonik küçük harf, mutlak zaman UTC milisaniye, takvim günü ISO tarih, eksik normalize alan açık null olur. Girdi şeması gerçekleşme, gerçek saat, tipli sonuç/neden, görüşme amacı, müşteri, takip niyeti, kanal, tercih/kesin müşteri saati, etkileyen atanan/plan türü, sabit/esnek hedef ve kural sürümünü kapsar. Esnek JOB-008 hedefi ve hesaplanan geçici slot ayrıdır. Başlık, tek başına kart sürümü artışı, salt kozmetik metin ve esnek hedefin geçici slotu imzayı değiştirmez. Başka bir özgün niyet veya kesin müşteri sözüyle çelişen etki yeni teyit ister. Serbest metin ancak desteklenen planın anlamlı girdisine dönüşürse imza kapsamına girer. GET/readiness, PATCH ve iki submit yolu aynı normalleştiriciyi kullanır. Teyit server’da yeniden hesaplanır, istemciden gelen hash yetki kanıtı sayılmaz. Atlanan/null girdilerin komut request hash farkı ayrıca korunur. [ENG-A2.2 teyit sözleşmesi](ENG-A2.2-komut-sozlesmesi.md#rutin-etki-teyidi)

V1 legacy JSON ve 056 varsayılan alan şekli korunur. V2 kanonik kart sürümünü, kaynak ve izinli yeteneği aynı tutarlı okumadan verir. Kayıpsız karşılığı olmayan tipli detay ve eski yazar için sözleşmedeki sürüm hatası kullanılır. Legacy istemci bilinçli tipli biçimi örtülü silemez; eski sunucunun V2 sorgusuna 200 dönmesi tek başına V2 kanıtı değildir. Geçmiş keyset okumada `submitted_version DESC` ve son sürümden küçük eşik kullanılır. Yeniden atanmış Staff veya başka kurum eski snapshot/receipt ya da imleç ile erişim kazanmaz. Bağlı satış/teslimat için kendi yetkisi, rapor için mevcut geçerli kohort ve tamamlanma anı atfı uygulanır.

## 7. DB rolleri, saklama ve silme

| Rol | Yetki ve kabul |
| --- | --- |
| Şema sahibi ve migration rolü | Mevcut kurulum modelinde fiilî roller belirlenir. Tarihçe nesneleri uygulama girişinin sahibi olamaz; sahip rolü ve rol devralma/SET ROLE yolları ayrılır. DDL ve grant uygulaması yalnız yetkili migration yolu. |
| Uygulama yazarı | İki tarihçe tablosunda SELECT/INSERT. UPDATE, DELETE, TRUNCATE, DDL, trigger kapatma ve sahip role geçiş yok. Detay, 049 ve makbuzun mevcut izinli yazımları korunur. Her okumada servis kurum/kart/rol denetimi yapar. |
| BR7 restore ve doğrulama | İzole hedefi hazırlayan operatör hesabı ile runtime hesabı ayrılır. `pg_restore --no-owner --no-acl` sonrası güvenilir kurulum adımı sahiplik ve grant’leri kurar. Hazır sonucu öncesinde fiilî runtime rolü ve devralınan yetkiler sınanır. |
| Veri yönetimi | Ayrı, olay bazlı ve denetlenebilir yetki. Olağan API için tarihçe UPDATE/DELETE/TRUNCATE açılmaz. Yetkili silme sözleşmesi için kurum/kart kapsamı, bağımlılık planı ve audit kanıtı gerekir. |

Dondurulmuş kişi adı/unvanı, özet ve gerekçeler ticari kayıtla birlikte korunur. Pasifleştirme tarihçeyi yeniden yazmaz. Saklama süresi ve kişisel veri silme/anonimleştirme politikası ürün/veri sahibinin açık kararıdır. Otomatik TTL ve geçmiş temizliği bu dilimden çıkmaz. Makbuz ve intent FK’leri nedeniyle Staff hard-delete ve var olan purge akışı, ilişkili history/evidence bulunursa planı bağımlılıklarla genişletmeli veya güvenli ret vermelidir. Mevcut kullanıcı silme yolu bazı `processed_actions` satırlarını siler; bu davranış için uygulama öncesi özel kabul gerekir. Yetkili DEMO provasında aynı veri kümesi doğrulanır, kilitli tekrar incelemeden sonra kapsamlı kapanış → gönderim → mevcut intent/activity/makbuz ve sahip sırası çalışır. Detayda açık kanıt ucu varsa önce aynı yetkili işlemde temizlenir. Başka bir BUSINESS kaydı veya belirsiz sahiplik işlemi durdurur. 034 veri sınıfı karttan gelir, history’ye ayrı düzenlenebilir sınıf eklenmez. [PostgreSQL 17 yetkiler](https://www.postgresql.org/docs/17/ddl-priv.html) · [People silme yolu](../../../server/src/modules/people/repository.ts#L471) · [DEMO purge](../../../server/src/modules/demo-data/repository.ts#L405)

## 8. Migration sırası ve geri dönüş

1. Güncel main üzerinden sonraki aday **079**. Uygulama PR’ında numara main tekrar okunarak seçilir; paralel çalışmalar için rezervasyon yoktur. 007/027/042/044/049/056 ve 078’e geriye dönük düzenleme yapılmaz.
2. Eklemeli şema önce nullable detay sütunları ve iki boş tarihçe tablosu, ardından FK, CHECK, indeks ve rol sözleşmesi. Eski veri sınıflandırması ve snapshot backfill’i yok. DDL’nin kilit bütçesi, temiz kurulum ve 078’li mevcut veri upgrade’ı ayrı ölçülür. Mevcut 027 taramasında kısmi grup gözlenirse kaynağıyla raporlanır. Dolgu varsayarak yeni A/B üretilmez.
3. Önce uyumlu okur ve runtime/restore kapıları, sonra tarihçe yazarı ve korumalı tipli yazım. Tüm sunucu örnekleri, offboarding dahil 027 yazıcıları ve yetkili veri yönetimi yeni kanıtı korumadan yazar açılmaz. İşaretli legacy ve tipli okur bir arada sınanır. K3’te T/X olan hücreler ve ENG-B/FLOW-C bağımlı kararlar kendi kabul kapılarına bağlıdır.
4. İlk yeni tarihçe öncesinde boş şema üzerinde yazar kapatma ve eski sürümle okuma izole provada sınanır. İlk yazımdan sonra geri dönüş yeni tipli yazıyı durdurur ve uyumlu okur/komut kapılarını tutar. Açık işaretli çevrimler özgün snapshot ile sonuçlandırılır veya incelemeye alınır. Eski binary, otomatik down migration, yeni kanıtı atmak ve sessiz tekrar bu evrede güvenli geri dönüş değildir. Eski yedeğe dönmek yeni iş verisini kaybettireceğinden ayrı veri kaybı ve kesinti kararı ister.

## 9. BR7 restore ve eski yedek upgrade provası

| Prova | Kabul kapısı |
| --- | --- |
| Kaynak ve hedef | Sadece sentetik fixture, izole PostgreSQL 17, yeni DB adı ve mevcut BR7 güvenilir release kataloğu. Manifest, paket/component checksum, dump ledger ve sıralı migration sürüm/hash geçmişi tam eşleşir. `READY_FOR_CUTOVER` yalnız izole hedefin doğrulama sonucudur. |
| Eski 078 yedeği | Önce üretildiği doğrulanmış 078 release ile BR7 restore. Ayrı, yeni hedefte ileri upgrade ve schema check. Eski satır sayıları, null’lar, K2 sınıfları, prewriter WAITING_APPROVAL ve özgün receipt aynı; ek iki tarihçe tablosu boş. 078 ledger yeni release’e doğrudan restore edilirse BR7 reddeder. |
| Yeni yedek | Onaylı yeni release’le exact restore. Kurum/kart ve kaynak sınıfı, sıralı snapshot UUID/sürümleri, kapanış ve çocuk ID’leri, A/B/C, eski/yeni offboarding, 044/049/receipt ve ayrı SALE katılımcı/teslimat bağları karşılaştırılır. Yetkili replay aynı sonuç ve sıfır yeni satır/yan etki verir. |
| Negatif şema | Başka kuruma/karta activity veya snapshot bağlama, çift kapanış, kısmi A/B/C, geçersiz sözlük/NULL dalı, yetkisiz UPDATE/DELETE/TRUNCATE ve çift açık kayıt bozulmaları. FK, UNIQUE, CHECK, rol veya commit denetimi işlemi reddeder. |
| Negatif semantik | Uygun UUID ama yanlış intent kapsamı/komutu, FAILED/PENDING intent, eş katılımcı veya makbuz çelişkisi, işaretli eksik snapshot / işaretsiz yeni snapshot, güncel çevrimi önceden kapanmış gösterme, yanlış çocuk kaynağı, kopuk ya da net sıfır değişimle gizlenen devir, BUSINESS–DEMO bağı ve hatalı rol grant’i. BR7 denetimi `RESTORE_INTEGRITY_FAILED` vermeli ve hazır sonuç çıkmamalı. |

BR7 normalde yeni hedefe `--exit-on-error --single-transaction --no-owner --no-acl` ile yükler ve migration uygulamaz. Mevcut doğrulayıcının temel ilişki/öksüz denetimine bu belge kapsamında tasarlanan semantik kontroller eklenmelidir. Post-data restore sırasında yükleme esnasında çalışmayan denetimler ayrıca taranır. Kalıcı kanıt exact release/migration, senaryo, satır ve ihlal sayısı taşır; gerçek ad, özet, müşteri sözü, makbuz gövdesi ve kimlik bilgileri loga yazılmaz. [BR7 CLI](../../operations/backup-recovery/br7-restore-cli.md) · [Mevcut doğrulayıcı](../../../server/src/modules/backup/restore/postgres.ts#L280) · [PostgreSQL 17 pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html)

## 10. Bağımlılık sınırları ve inceleme kararları

- **ENG-A2.2.** Kontrollü PATCH, readiness, yazar işareti, replay ve finalization komutları kendi uygulama diliminde. Kayıt biçimi ve okuyucu kabulü önce gelir.
- **ENG-B.1.** Döngü kimliği ve üyeliği, tek güncel üye, D03, JOB-008/009 uyumluluğu ve ACTIVE invalidation kapısı kendi şema/komut PR’ına aittir. ENG-A2.1 tablosu henüz döngü FK’si veya üyeliği gerektirmez.
- **SALE-003.1.** 078’in teslimat kanıtı, predecessor ve kök tekilliği korunur. Görüşme outcome’ı satış veya teslimat üretmez. Çift onayın teslimat referansı yalnız kendi SALE etkisine bağlanır. B/C dilimindeki retry ve yeni yazıcı ayrı. [SALE-003.1 mimarisi](../2026-12-02-flow-c-sale-003/SALE-003.1-uygulama-mimarisi.md)
- **DEMO-RETIRE.** Ürün sahibi production’da gerçek veri ve geçmiş demo kaynaklı takip bulunmadığını belirtti. #591’deki seçilen yol ayrı yetkiyle salt okunur sıfır doğrulaması ve ardından emeklilik; sapmada STOP. Bu bildirim live DB ölçümü değildir. Production purge, yeniden sınıflandırma ve BUSINESS değişikliği bu kapsamda yok. PRODUCT_DEMO görüşme amacı ve izole sentetik fixture’lar korunur. [Ürün sahibi kararı ve açık kanıtlar](https://github.com/emrahozcelik/servora-med/pull/591)

| Bağımsız incelemede kapanacak konu | Beklenen karar veya kanıt |
| --- | --- |
| Açık çevrim DB gardı ve index maliyeti | Kilitli anti-join ve ertelenebilir trigger’ın PostgreSQL 17 yarış/commit ve yüksek revizyon hacmi kanıtı. |
| Kanıt yazıcıları ve retain/purge | 027 bekleyen-çevrim yazıcı envanteri, 044 kaynak/049/receipt ömrü, offboarding zinciri, hard-delete davranışı, saklama ve yetkili silme sahibi. |
| Uygulama ve restore rolleri | Mevcut kurulum ve restore sahiplik/ACL eşlemesi, uygulama hesabının sahip rolüne erişemediği kanıtı. |
| İmza ve sözlükler | Fiziksel V1 kodlarının K3 ve 015/042 ile uyumu, kanonik imza vektörleri, karar aktivasyon sınırları. |
| Yayın provası | Gerçek numara güncel main’den seçilir. Eski ve yeni izole restore, 078’den upgrade ve karma sunucu/istemci kabulü kaydedilir. |

## 11. PostgreSQL 17 uygulama kabulü

Aşağıdaki testler uygulama dilimi için kabul kriterleridir. Docs-only incelemede Git kaynak tabanı, migration dosyaları ve PostgreSQL 17 davranışı kaynak üzerinden karşılaştırıldı.

| Test | Geçme koşulu |
| --- | --- |
| PG01 · Temiz kurulum ve 078 upgrade | Yeni kurulum ve sentetik 078 upgrade exact ledger verir; iki tarihçe tablosu boş, legacy satırlar, 027/044/049/056 ve 078 davranışı korunur. |
| PG02 · CHECK/NULL sınırları | Boş grup ve tam grup kabul edilir; A/B’de her alan tek tek boşken, her iki 027 sözlüğü NULL iken, bozuk teyit/JSON veya kısmi C iken ret. Geçerli SALES_MEETING çocuğunun boş vadesi kabul edilir. |
| PG03 · FK kapsamı | Aynı kurumda yanlış kart activity’si, başka kurum kişi/kullanıcı/kart, yanlış gönderim üçlüsü reddedilir; nullable isteğe bağlı eşler ve pasif kişi geçmişi geçer. |
| PG04 · Tek açık çevrim | Eşzamanlı iki submit, iki approve, approve/withdraw ve approve/revision yarışlarında tek commit. Farklı sürümlü ikinci açık snapshot’in doğrudan INSERT’i commit’te reddedilir. Revizyon sonrası yeni çevrim tek açık kayıttır. |
| PG05 · Tekli/çiftli replay | #584’ün iki rezervasyon yarış yönü, özgün makbuz, değişen pair ilişkisi, hash farkında 409, geolocation ve güncel erişim. Satış zaten bekliyorsa ikinci geçiş yok. |
| PG06 · Atomik rollback | Activity, C çocuğu, satış teslimatı, snapshot/kapanış veya makbuz hatası enjeksiyonunda hiçbir başarılı iş etkisi commit olmaz. TTL ve belirsiz commit makbuzdan çözülür. |
| PG07 · Offboarding ve A/B/C | A→B, A→B→A, eş timestamp, kart sürümü boşluğu, yönetici+otomatik değişiklik ve güncellenmiş çocuk. Zincir bozuksa ret, eski yönetici sürümü 409. |
| PG08 · Teyit | Sabit normalleştirme vektörleri GET/PATCH/tekli/çiftli submit’te aynı. Başlık ve teyit PATCH’inin kendi sürümü imzayı bozmaz. Değişen müşteri/amaç/kanal/etki/kesin saat/politika yeni teyit ister. |
| PG09 · Sürümlü okur ve yazar | V1 hash/şekil, 056 ve alan atlama/null korunur. V2 geri uyum, K2 2a pozitif kanıt ve UNKNOWN_LEGACY, sayfa imleci, yetki kaybı ve desteklenmeyen sürüm denenir. |
| PG10 · Tarihçe kanıtı | Prewriter legacy, işaretli legacy ve tipli çevrim için aynı hedef ve doğru kapanış. Eksik/zıt işaret, intent/makbuz, kapanmış hedef yeni etki yaratmaz. İzinli INVALIDATE kendi makbuzuyla; ACTIVE güncel üye ret. |
| PG11 · Rol ve veri yaşam döngüsü | Runtime yalnız SELECT/INSERT, sahiplik kaçışı yok. Fiilî rol ile UPDATE/DELETE/TRUNCATE ret. İzinli sentetik DEMO bağımlılıkları ve BUSINESS engeli, People hard-delete güvenli ret/yetkili plan. |
| PG12 · BR7 iki nesil | §9’daki eski/yeni restore, ayrı upgrade ve olumsuz restore örnekleri. Sonuçlar izole PostgreSQL 17 ve yedek/release SHA’sıyla kayıtlı. |
| PG13 · Sınır regresyonu | K3 T/X kapıları, ENG-B döngü bağımsızlığı, SALE-002 çiftli izinler, satış teslimat 078 kuralları ve rapor atfı korunur. |

Başlangıç fixture’ları [056 kişi/replay](../../../server/tests/meeting-met-contact-postgres.test.ts), [NOT_HELD](../../../server/tests/meeting-not-held-postgres.test.ts), [SALE-002 çiftli idempotency](../../../server/tests/sale-002-s2-pair-idempotency-postgres.test.ts), [078 migration](../../../server/tests/sale-003-1a-migration-078-postgres.test.ts), [DEMO purge](../../../server/tests/demo-data-purge-acceptance-postgres.test.ts) ve [BR7 DR](../../../server/tests/backup-restore-dr-postgres.test.ts). Uygulama sonuçları bağımsız inceleme ve ayrı uygulama yetkisiyle kayda alınır.
