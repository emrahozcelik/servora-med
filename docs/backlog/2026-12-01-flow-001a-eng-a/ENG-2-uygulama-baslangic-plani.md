# ENG-2 uygulama başlangıç planı

**16 Aralık 2026 · ENG-2a sözleşme taslağı.** [ENG yol haritası](ENG-yol-haritasi-ve-karar-kaydi.md) §8'deki 2. dilim, [veri ve okuma](ENG-A2.1-veri-ve-okuma.md) §2–5 ve [rev.4.6 fiziksel model](ENG-A2.1-fiziksel-sema-ve-restore.md) §5–6/§9/§11 korunur. 16 Aralık incelemesi K-ENG2-1–4'ü aşağıdaki düzeltmelerle kabul etti. Bu belge ENG-2'nin uygulama sözleşmesidir; merge, production, V5b ve tarihçe yazıcısının açılması ayrı onaydır.

## 1. Taban

| Konu | Değer |
| --- | --- |
| Main | 1a07eaa3bb8d6ad3cbd5f9f83cf72c9655a1415f (#706), head `087_eng_meeting_history` ↔ `servora-platform-db-access-v10` |
| Main CI | [49819747360](https://github.com/emrahozcelik/servora-med/actions/runs/49819747360) 12/12, platform PG ve release-package dahil |
| ENG-1 | [#706](https://github.com/emrahozcelik/servora-med/pull/706) ffe3792 üzerinden merge edildi; PR head CI 11 PASS, 1 SKIPPED (release-package PR'da çalışmaz) |
| Yol haritası | [#703](https://github.com/emrahozcelik/servora-med/pull/703) 8c6c754 ile merge edildi |
| ENG-2 başlangıcı | ENG-2a dalı bu main commit'inden açıldı. Merge, deploy değildir; production'da 087 uygulanmadı. |

ENG-2 yeni migration açmaz: head 087/V10 kalır, V11 yoktur. Guard fonksiyonları, trigger'lar ve katalog özeti değişmez (K-ENG1-3). UI yoktur, tarihçe yazıcısı kapalı kalır. Tipli taslak ve tarihçe verisi testlerde sahip rolüyle doğrudan SQL fixture'ı olarak kurulur.

## 2. Kararlar

| Karar | İçerik |
| --- | --- |
| K-ENG2-1 · API yüzeyi | Mevcut `GET /job-cards/:id/meeting-details` V1 olarak aynen kalır; `meetingContractVersion=2` V2 okumasıdır. Geçmiş için `GET /job-cards/:id/meeting-submissions` ve `GET /job-cards/:id/meeting-submissions/:submissionId`. **İnceleme şartları:** V1 409 kararı K3 anlam kuralına dayanır (§4.1.1); geçmiş `submitted_version` sırasıyla okunur; her istek güncel kurum/kart/rol/görüşme yetkisini yeniden denetler; başka personele atanmış kartın geçmişi eski Staff'a kapalıdır; kanıtı eksik eski veri (`UNKNOWN_LEGACY`) ile bütünlüğü bozulmuş yeni veri (`MEETING_HISTORY_INTEGRITY_VIOLATION`) ayrı sonuçlardır; PM, V3, rapor ve satış davranışı değişmez. Sözleşme ENG-2a PR'ında [API taslağına](../../../SERVORA_MED_API_DRAFT.md) işlenir. |
| K-ENG2-2 · Tarihçe kanıt biçimi | Gönderim, ara teklif değişikliği ve kapanış activity'lerinin `metadata.engHistory` biçimi §3'te V1 olarak sabitlenir. **İnceleme genişletmesi:** işaret yalnız gönderim kimliği ve teyit kullanımını değil, fiziksel modelde zaten tanımlı önceki/sonraki kart sürümlerini de taşır; üç kanıt türü şimdiden belgelenir. ENG-2'nin okuyucu/restore denetimleri ile ENG-A2.2 yazıcısı aynı TypeScript tipini ve ayrıştırıcıyı kullanır. |
| K-ENG2-3 · Sınır ve restore teyit denetimi | Migration yok, V10 korunur, UI yok, yazıcı kapalı. **İnceleme düzeltmesi:** restore teyit denetimi yalnız saklanan metinden hash hesaplamaz. Fiziksel model §6.2 uyarınca ayrıca biçim ve sürüm okuyucusunu, teyit dörtlüsünün bütünlüğünü, kanonik girdinin konumlarının aynı snapshot sütunlarıyla eşleşmesini ve gönderim işaretindeki `effectConfirmationUsed` ile dörtlünün tutarlılığını doğrular. Hash'i doğru olsa bile anlamsal olarak yanlış kayıt reddedilir. Güncel iş kuralları, takvim, slot, süre ve zaman dilimi restore'da yeniden hesaplanmaz. |
| K-ENG2-4 · İki PR | **ENG-2a:** sürümlü okuyucu, V1 uyumluluğu, V2 API, geçmiş ve yetki (PG09). **ENG-2b:** BR7 restore anlamsal bütünlük denetimleri (§5). Her biri ayrı exact-head CI, bağımsız inceleme ve ayrı merge onayı alır. |

## 3. Tarihçe kanıt biçimi V1 (K-ENG2-2)

Kanıt `job_card_activity_logs.metadata` içindeki `engHistory` nesnesidir. Fiziksel kimlik bağları 087'nin sütunları ve FK'leridir; metadata bu bağları tekrar etmez, onlarla çapraz denetlenir. Bilinmeyen `evidenceVersion`, eksik zorunlu alan, fazla alan veya fiziksel bağla çelişki okuyucuda `MEETING_HISTORY_INTEGRITY_VIOLATION`, restore'da `RESTORE_INTEGRITY_FAILED` olur. `engHistory` taşımayan activity'ler tarihçe öncesi legacy kayıttır ve yalnız tarihçe bağı da yoksa öyle sayılır.

| Tür | Activity | `engHistory` alanları | Fiziksel bağ ve çapraz denetim |
| --- | --- | --- | --- |
| `SUBMIT` | Ziyaretin `JOB_SUBMITTED_FOR_APPROVAL` activity'si | `evidenceVersion: 1`, `kind`, `submissionId`, `previousJobVersion`, `resultingJobVersion`, `effectConfirmationUsed` (boolean) | Activity'nin `meeting_proposal_*` sütunları boştur; zincirin başlangıcıdır. `submissions.submit_activity_id` bu activity'dir; sürümler `previous_version`/`submitted_version` ile, `effectConfirmationUsed` teyit dörtlüsünün varlığıyla eşleşir. Gönderimin intent'i COMPLETED, makbuzu başarılıdır. |
| `PROPOSAL_CHANGE` | Açık çevrimdeki yetkili 027 değişikliği (V1'de yalnız `JOB_FIELDS_UPDATED`, kaynak `STAFF_OFFBOARDING`) | `evidenceVersion: 1`, `kind`, `source`, `previousJobVersion`, `resultingJobVersion`, `before`, `after` | Üç `meeting_proposal_*` sütunu dolu: gönderim, önceki activity ve başarılı makbuz. `before`/`after` 027'nin altı anahtarını (`proposedAt`, `proposedType`, `proposedAssigneeId`, `instructions`, `origin`, `proposedBy`) birebir taşır. Önceki halkanın `after` değeri bu halkanın `before` değerine eşittir. |
| `RESOLUTION` | Kapanış komutunun activity'si (`resolutions.resolution_activity_id`) | `evidenceVersion: 1`, `kind`, `submissionId`, `resolutionId`, `resolutionKind`, `previousJobVersion`, `resultingJobVersion` | Kapanış satırının gönderimi, türü ve `previous_version`/`resolved_version` değerleriyle eşleşir. |

APPROVE kapanışındaki `proposal_change_evidence` dizisinin her öğesi bir `PROPOSAL_CHANGE` activity'sinin projeksiyonudur: `activityId` satır kimliği, `previousActivityId` ve `receiptId` fiziksel sütunlar, `actorId` activity aktörü, kalan alanlar metadata'dır. Dizi, kapanışın `proposal_tip_activity_id` ucundan submit'e uzanan zincirin submit'ten uca sırasıdır; değişiklik yoksa `[]`.

Tip ve ayrıştırıcı `server/src/modules/job-cards/meeting-history-evidence.ts` içinde tutulur; okuyucu, BR7 doğrulayıcısı ve ENG-A2.2 yazıcısı yalnız buradan kullanır.

## 4. ENG-2a sözleşmesi

### 4.1 Güncel detay

| İstek | Sonuç |
| --- | --- |
| `meetingContractVersion` yok veya `1` | V1: bugünkü alanlar, null anlamları ve 056 `includeMetContactCapability` şekli aynen. |
| `meetingContractVersion=2` | V2 yanıtı (aşağıda). 056 bayrağı V2'de yok sayılır; fiilî kişi her zaman taşınır. |
| Başka değer | 400 `MEETING_CONTRACT_VERSION_UNSUPPORTED`. Yetki denetiminden sonra döner. |
| V1 isteği, `detail_format = 1` kart | §4.1.1 K3 anlam kuralı: kayıpsız ise 200 ve V1 şekli, değilse yetki denetiminden sonra 409 `MEETING_CONTRACT_UPGRADE_REQUIRED`. |

#### 4.1.1 V1 kayıpsızlık kuralı (K-ENG2-1A, 16 Aralık düzeltmesi)

Karar bir sütunun dolu olmasına değil, beyanın anlamının V1'de kayıpsız temsil edilip edilemediğine dayanır. Okuyucu legacy değeri yeniden türetmez; saklanan legacy projeksiyonu K3 ile karşılaştırır.

| Durum | V1 yanıtı |
| --- | --- |
| Saf legacy kayıt (`detail_format` NULL) | Bugünkü yanıt aynen. |
| `detail_format = 1`, anlamlı tipli beyan alanlarının hepsi NULL | 200, V1 şekli (temizlenmiş tipli taslak). |
| Tam K3 satırı, saklanan legacy sonuç/neden satırın izinli legacy değerine eşit, takip niyeti NULL veya K3 hücresi G0 olan `NO_ADDITIONAL_FOLLOW_UP` | 200, V1 şekli. |
| K3 satırı "Eşdeğer sonuç yok" (`NONCOMMERCIAL_COMPLETED`, HELD/`OTHER`), saklanan legacy değeri boş olan `INTERESTED`, eksik tipli satır (ör. nedensiz NOT_HELD) | 409. |
| V1'in temsil edemediği beyan: `REQUEST_FOLLOW_UP`, `CONFIRM_ROUTINE_PLAN`, `REQUEST_ROUTINE_END`, G0 olmayan hücrede `NO_ADDITIONAL_FOLLOW_UP`, dolu `requested_channel`, `preferred_at`, `customer_confirmed_at`, `end_request_reason` veya `other_explanation` | 409. |
| Yalnız dahili teknik metadata: `declaration_actor_id`, `declaration_customer_id`, `declaration_contact_id`, `declaration_engagement_kind`, `declaration_at`, teyit üçlüsü, `open_submission_id`, `current_proposal_activity_id` | Metadata tek başına 409 vermez. |
| Saklanan legacy sonuç/neden K3 satırının izinli değeriyle çelişiyor | 500 `MEETING_HISTORY_INTEGRITY_VIOLATION`. |
| Yetkisiz erişim | Mevcut yetki hatası (404 / 403), sürüm kontrolünden önce. |

K3 grubu `declaration_engagement_kind`, yoksa kartın `engagement_kind` değeriyle seçilir: R = `CUSTOMER_VISIT`, `FOLLOW_UP`; E = `PRODUCT_DEMO`, `TRAINING`; N = `SALES_MEETING`, `OTHER`. İzinli legacy eşlemesi: HELD/`INTERESTED` → `POSITIVE`; HELD/`DECISION_PENDING` → `NO_DECISION`; HELD/`NOT_INTERESTED` → `NOT_INTERESTED`; NOT_HELD + beş nedenden biri → `FOLLOW_UP_REQUIRED` + aynı neden. G0 hücresi yalnız E ve N gruplarında `INTERESTED`, `DECISION_PENDING`, `NOT_INTERESTED` ve NOT_HELD satırlarıdır; R grubunda `NO_ADDITIONAL_FOLLOW_UP` yönetici değerlendirmesine gider ve V1'de temsil edilmez.

V2 yanıtının kart sürümü, detay ve açık gönderim kısmı tek SQL ifadesiyle okunur; böylece aynı anı gösterir. Alanlar: `contractVersion: 2`, `jobCardId`, `jobCardVersion`, `detailFormat` (`null` | `1`), `legacy` (V1 alanları ve fiilî kişi), `declaration` (tipli beyan alanları veya `null`), `effectConfirmation` (`version`, `policyVersion`, `signature` veya `null`), `classification` (§4.3) ve `history` (`openSubmissionId`, `writerCoverage`: `NONE` | `PARTIAL`). Gönderime uygunluk V2'de yer almaz: mevcut legacy readiness Job Detail'deki `submissionReadiness` ile sürer; tipli readiness ve K3 gönderim kapıları ENG-A2.2'nindir.

### 4.2 Geçmiş

- **Liste:** `GET /job-cards/:id/meeting-submissions?limit=&beforeVersion=`. `submitted_version DESC`; `beforeVersion` verilirse yalnız daha küçük sürümler. `limit` 1–50, varsayılan 20. Yanıt `items`, `nextBeforeVersion` (son sayfada `null`) ve `writerCoverage`. Geçersiz `limit`/`beforeVersion` (tamsayı değil, aralık dışı, tekrarlı ya da bilinmeyen parametre) 400 `VALIDATION_ERROR`. Sıra 087'deki benzersiz (kurum, kart, `submitted_version`) anahtarına dayanır. Sayfalar arasında gelen yeni gönderim önceki satırları tekrarlatmaz. Güncel taslak geçmişe yansıtılmaz.
- **Tek gönderim:** `GET /job-cards/:id/meeting-submissions/:submissionId`. Snapshot'ın tamamı, varsa kapanışı (A/B/C, `proposal_change_evidence`, değişiklik kaynakları) ve snapshot'ın kendi `snapshot_version`/`resolution_version` değerleri. Kurum ve kart kapsamı dışındaki kimlik 404.
- **Yetki:** Her istekte detay okumasıyla aynı denetim (Staff yalnız güncel atanan, `assertCanViewMeetingResult`). Eski imleç veya snapshot kimliği yeniden atanmış Staff'a 404 verir. Eş satış ve teslimat kimlikleri yalnız istemci `includeSaleCapability=true` gönderdiğinde ve okuyucu o kartı okuyabildiğinde (Yönetici/Admin kurum içinde, Personel yalnız kendisine atanmışsa) yanıta girer; aksi halde alanlar yoktur. 049 intent ve makbuz kimlikleri yanıta hiç girmez. Tarihçe öncesi kartta liste boştur ve `writerCoverage: NONE` döner; geçmiş uydurulmaz.

### 4.3 K2 sınıflandırması

[Veri ve okuma §3](ENG-A2.1-veri-ve-okuma.md#3-k2-için-deterministik-okuma-sırası) sırası saf bir politika fonksiyonudur; hem güncel kayda hem her snapshot'a kendi sürümüyle uygulanır. Sınıflar `TYPED`, `NOT_ENTERED`, `LEGACY_HELD`, `LEGACY_NOT_HELD_2A`, `UNKNOWN_LEGACY`. Kanıt yalnız istenen kaydın kendi sürümünden gelir; önceki revizyondan ödünç alınmaz. Çelişki olumlu sınıfı düşürür.

| Kayıt | Sınıf |
| --- | --- |
| Güncel detay, `detail_format = 1` | `TYPED`; eksik tipli alanlar "henüz girilmedi" olarak `null` döner. |
| Güncel detay, `detail_format` NULL, kartta hiç `JOB_SUBMITTED_FOR_APPROVAL` activity'si yok | `NOT_ENTERED`; varsa ham legacy alanları `legacy` içinde taslak olarak gösterilir. |
| Güncel detay, `detail_format` NULL, son submit activity'sinden sonra `JOB_APPROVED` var, `meeting_at` dolu ve `meeting_at ≤ son submit activity zamanı + 15 dk` | `LEGACY_HELD`. Saklanan legacy sonuç kendi etiketiyle kalır. |
| Güncel detay, diğer bütün legacy durumlar (bekleyen veya revizyondaki gönderim, saatsiz onay, +15 dk ile çelişen saat, yalnız neden/özet/kişi) | `UNKNOWN_LEGACY`. Güncel legacy kayıtta değişmez 2a kanıtı olmadığından `LEGACY_NOT_HELD_2A` üretilmez. |
| Snapshot, `source = TYPED` | `TYPED`. |
| Snapshot, `validation_branch = LEGACY_WITH_TIME` | `LEGACY_HELD`; `meeting_at > submitted_at + 15 dk` ise bütünlük hatası. |
| Snapshot, `validation_branch = LEGACY_JOB010_2A` | Donmuş kayıtta gerçek saat, fiilî kişi ve legacy takip zamanı boş, sonuç `FOLLOW_UP_REQUIRED`, geçerli neden ve dolu özet birlikteyse `LEGACY_NOT_HELD_2A`; aksi hâlde (ör. saat boş, kişi dolu) çelişkili kanıt olarak `UNKNOWN_LEGACY`. Liste ve detay aynı kuralı kullanır. |

`UNKNOWN_LEGACY` hata değildir; eski kayıt hakkında yeterli kanıt olmadığını söyleyen geçerli bir sınıftır. Aynı sürüme ait yapısal olarak bozuk yeni snapshot ise `MEETING_HISTORY_INTEGRITY_VIOLATION`'dır.

### 4.4 Bütünlük hataları

Okumada iki açık gönderim adayı, güncel WAITING_APPROVAL çevriminin kapanmış görünmesi, §3 kanıt biçimi ihlali ve K3 ile çelişen saklanan legacy değer 500 `MEETING_HISTORY_INTEGRITY_VIOLATION` verir. Hata sabit bir kod ve genel bir mesaj taşır; ad, özet, müşteri sözü veya makbuz gövdesi hataya yazılmaz. Okuyucu, kayıtlı geçmiş kanıtını (§3) fiziksel satırlarla karşılaştırır: gönderim işareti yoksa, türü, gönderim kimliği, sürümleri veya teyit kullanımı uymuyorsa, kapanış işareti kapanış satırıyla uyuşmuyorsa hata verir. Güncel son submit activity'sinde işaret yokken bu activity bir snapshot'a bağlıysa ya da detay slotu dolu ise legacy muafiyeti uygulanmaz ve bütünlük hatası döner; yalnız hiçbir tarihçe satırına bağlı olmayan yazıcı öncesi submit legacy kabul edilir. Kapanıştaki `proposalChangeEvidence` API'ye açık alan listesiyle çıkar (`activityId`, `previousActivityId`, `actorId`, sürüm çifti, `source`, altı alanlı `before`/`after`); saklanan `receiptId` restore kanıtıdır ve yanıta eklenmez. Her eleman önce ortak kanıt ayrıştırıcısıyla tam anahtar, tip ve sözlük denetiminden geçer (UUID, pozitif sürüm, `source`, gerçek takvim anı, 027 sözlükleri, boş olmayan metin); biçimi bozuk dizi veya iç içe geçersiz değer bütünlük hatasıdır.

## 5. ENG-2b sözleşmesi

ENG-2b, 087 head'indeki bağlı BR7 restore doğrulamasına (`validateRestoredDatabase`, ENG-1 slot denetimiyle aynı işlem) anlamsal denetimler ekler. Her ihlal `RESTORE_INTEGRITY_FAILED` verir ve hedef READY olmaz. Hata yalnız ihlal kategorisini taşır; ad, özet, müşteri sözü, kanonik teyit metni veya makbuz gövdesi yazılmaz. pg_restore veriyi trigger'lar kurulmadan yüklediği için 087 guard'larının yazım anında yaptığı denetimlere güvenilmez; ilgili invariantlar yeniden okunur. Migration, guard veya katalog değişmez. Denetim gönderim bazında sayfalı okunur.

| Kategori | Kural |
| --- | --- |
| `SUBMIT_EVIDENCE` | Her gönderimin submit activity'si `JOB_SUBMITTED_FOR_APPROVAL`, aynı kurum/kart, aktörü `submitted_by`, §3 `SUBMIT` kanıtı; gönderim kimliği, önceki/sonraki sürüm ve `effectConfirmationUsed` ⇔ teyit dörtlüsünün varlığı eşleşir. Submit işlemi aşağıdaki **049 işlem kimliği** kuralına uyar (komut `SUBMIT_FOR_APPROVAL`, kullanıcı `submitted_by`, beklenen sürüm `previous_version`). |
| `ORPHAN_MARKER` | `SUBMIT` işaretli her activity'nin, `submit_activity_id` olarak kendisini gösteren ve işaretteki kimliği taşıyan bir gönderimi vardır. `RESOLUTION` işaretli her activity'nin eşleşen kapanış satırı vardır. `PROPOSAL_CHANGE` işareti ile üç fiziksel `meeting_proposal_*` sütunu birlikte bulunur. |
| `RESOLUTION_EVIDENCE` | Kapanış activity'si §3 `RESOLUTION` kanıtıyla kapanış satırının gönderimini, kimliğini, türünü ve sürümlerini taşır; olay türü fiziksel model §4.2 tablosundaki türdür (APPROVE→`JOB_APPROVED`, REQUEST_REVISION→`JOB_REVISION_REQUESTED`, WITHDRAW_FROM_APPROVAL→`JOB_APPROVAL_WITHDRAWN`, CANCEL→`JOB_CANCELLED`, INVALIDATE→`JOB_INVALIDATED`) ve aktörü `resolved_by`. INVALIDATE dışında işlem 049 işlem kimliği kuralına uyar (komut kapanış türü, kullanıcı `resolved_by`, beklenen sürüm kapanışın `previous_version`). INVALIDATE'te intent yoktur; makbuz `resolved_by` kullanıcısının başarılı `JOB_INVALIDATE:<kart>` critical-action makbuzudur ve kapanış activity'sinin `client_action_id` değeri bu makbuzunkiyle aynıdır. |
| `CHAIN_SET` | Her gönderimde aynı (kurum, kart, gönderim) kapsamına bağlı bütün `PROPOSAL_CHANGE` activity'leri ile uçtan (açık gönderimde detayın `current_proposal_activity_id`, kapalıda `proposal_tip_activity_id`) submit'e yürüyüşte ziyaret edilenler iki yönlü eşittir. Yürüyüş tekrar görürse, başka kapsama girerse ya da submit activity'sinde bitmezse ihlaldir. Halkada `before` önceki halkanın `after` değerine (ilk halkada A grubuna), `previousJobVersion` önceki halkanın `resultingJobVersion` değerinden küçük olmayan bir değere eşittir. Her halkanın makbuzu activity aktörünün başarılı `USER_OFFBOARDING:<before.proposedAssigneeId>` makbuzudur ve activity'nin `client_action_id` değeri `<makbuzun client_action_id>:follow-up:<kart>` biçimindedir; aynı makbuz birden çok kartın değişikliğinde bulunabilir, aynı hedefe ait başka bir offboarding makbuzu kabul edilmez. |
| `ABC` | APPROVE'da `proposal_change_evidence` submit'ten uca kanonik zincirin projeksiyonuyla birebir aynıdır ve B, uçtaki 027 durumudur (son halkanın `after` değeri, değişiklik yoksa A). Çocuk varsa aynı kurumda ve `source_job_card_id` ziyaret kartıdır. C değerleri yeniden hesaplanmaz. |
| `CONFIRMATION` | Teyit dörtlüsü ya tamamen boş ya tamamen dolu. Doluysa: metin boşluksuz JSON dizisi ve kendi ayrıştırılmış halinin kompakt yazımıyla aynı, 19 konum, etiket `opnex.eng-a2.1.routine-effect`, konum 2 = `confirmed_effect_policy_version` = 1 (desteklenen tek sürüm okuyucusu). Konum 3–12 aynı snapshot'ın gerçekleşme, görüşme anı, tipli sonuç, neden, görüşme amacı (`engagement_kind`), müşteri (`customer_id`), niyet, kanal, tercih ve müşteri teyidi sütunlarına eşit. Konum 13–19 tür ve biçim kurallarına uyar (FIXED ⇒ sabit an dolu ve gün boş; FLEXIBLE ⇒ tersi). Bütün anlar gerçek takvim anıdır (metin `Date` üzerinden aynen geri döner; 30 Şubat ret). Konum 18 bilinen bir IANA bölgesidir. Konum 19, kanonik süresi olan plan türlerinde (bugün SALES_MEETING, PRODUCT_DELIVERY) pozitif tamsayı, diğerlerinde `null`; dondurulmuş dakika bugünkü kanonik süreyle karşılaştırılmaz. İmza, saklanan metnin UTF-8 baytlarının SHA-256'sı; metin yeniden serileştirilip hash'lenmez. |
| `CURRENT_CYCLE` | WAITING_APPROVAL kartta son submit activity'si `SUBMIT` işaretliyse açık slot o gönderimi gösterir ve gönderim kapanmamıştır. |
| `SALE_LINKS` | Snapshot ve kapanıştaki eş satış katılımcı intent'i eş satış kartında, `COMPLETED`, ana intent'le aynı kullanıcı, komut, `client_action_id`, `request_hash`, `reserved_at` ve `expires_at` değerlerinde; anahtarı `<ana anahtar>:participant`, beklenen sürümü `sale_previous_version`. Satışın değişmediği (önceki = sonraki) katılımcı geçerlidir; ayrı satış activity'si veya makbuzu beklenmez. |
| `VERSION_ORDER` | Kapanışın `previous_version` değeri gönderimin `submitted_version` değerinden ve varsa zincirin son `resultingJobVersion` değerinden küçük değildir. Aynı kartta en yeni gönderim dışındaki her gönderim kapanmıştır ve bir sonraki gönderimin `previous_version` değeri önceki kapanışın `resolved_version` değerinden küçük değildir. Sürüm boşluklarına izin verilir. |

**049 işlem kimliği** ([fiziksel model §4.2](ENG-A2.1-fiziksel-sema-ve-restore.md#42-ortak-kilit-ve-replay-protokolü)): ana intent aynı kurum ve ziyaret kartında, beklenen kullanıcı, komut ve sürümle `COMPLETED`'dir. Anahtarı eş satış yoksa tekli `JOB_<KOMUT>:<kart>`, varsa çiftli `<PAIR_OPERATION_KEYS[komut]>:<kart>` namespace'idir. Makbuz aynı `(kurum, kullanıcı, client_action_id, operation_key)` kimliğini ve aynı `request_hash` değerini taşır, `completed` ve 2xx'tir. Aynı komutun yazdığı submit/kapanış activity'sinin `client_action_id` değeri de bu kimlikle aynıdır. Satış katılımcısı ana intent'le aynı `completed_at` anında tamamlanır; makbuzun tamamlanma anına eşitlik aranmaz. Ana kimlik ihlali kendi kategorisine (`SUBMIT_EVIDENCE` / `RESOLUTION_EVIDENCE`), katılımcı ihlali `SALE_LINKS`'e düşer.

Tarihsel kural, takvim, slot, süre, zaman dilimi ve teyit normalleştiricisi restore'da çalıştırılmaz. Yalnız `confirmed_effect_policy_version = 1` okuyucusu vardır; başka sürüm ihlaldir.

## 6. Kabul ve NOT RUN

| Kabul | Dilim | Kanıt |
| --- | --- | --- |
| PG09 | ENG-2a | V1 yanıt şekli, makbuz projeksiyonu ve istek hash'i birebir; 056 bayrağı; V2 geri uyum; K2 2a pozitif ve `UNKNOWN_LEGACY` karşı örnekleri; sayfa imleci ve eşzamanlı yeni gönderim; yeniden atama sonrası yetki kaybı; başka kurum; desteklenmeyen sürüm; tipli kartta 409. |
| PG12c, PG07d ve PG08c'nin restore kısmı, §9 negatif semantik | ENG-2b | Exact restore'da pozitif zincir/A/B/C/teyit fixture'ı; her bozulma türü için ayrı `RESTORE_INTEGRITY_FAILED`. |
| Regresyon | İkisi | PM/V3, rapor, SALE-002/003 ve mevcut BR7 fixture'ları değişmeden geçer; hedefli suite + exact-head hosted CI. |
| PG04d, PG05–08 yazım tarafı, PG10 | ENG-A2.2 | NOT RUN. |
| PG11a, PG14b | ENG-3 (V5b) | NOT RUN. |

## 7. Teslim

- [ ] #703 ve #706 merge edildikten sonra ENG-2a dalını güncel main'den yeniden kur; tabanı §1'de güncelle.
- [ ] §3 tip/ayrıştırıcı ve §4 okuyucuyu testleriyle aynı PR'da teslim et; API taslağını güncelle.
- [ ] Hedefli PG17 testleri, server/web build ve exact-head hosted CI; PASS/FAIL/NOT RUN ayrı.
- [ ] Bağımsız inceleme ve ayrı merge onayı; ardından ENG-2b.
