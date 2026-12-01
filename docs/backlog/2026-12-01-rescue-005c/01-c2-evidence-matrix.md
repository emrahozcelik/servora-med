# RESCUE-005/C — 01 C2 nedensel kanıt matrisi

**Kaynak:** `dab1ebe`; sunucu kaynakları inceleme tabanı `8aec9c1` ile aynı.
Satır kanıtları ve 24 yolun tamamı
[01a-producer-evidence-raw.md](01a-producer-evidence-raw.md) içindedir (P01–P24).
Bu belge, yönetici müdahalesi açısından anlamlı yolları özetler.

## Kanıt sözlüğü

- **AÇIK** — tek bir kalıcı alan hem kaynak vakayı hem sonucu adlandırır.
- **YAPISAL** — bağ yalnızca aynı transaction olgularından çıkarılabilir:
  kanonik sıralamada önceki teklif (iş kilidi altında okunur), aynı
  `created_at`/`recorded_at` (PostgreSQL `NOW()` = transaction başlangıcı),
  aynı `requestTime`. Hiçbir alan iki tarafı birlikte adlandırmaz.
- **YOK** — kalıcı kanıt yok.

## Matris

| Yol | Komut | Kaynak vaka | İstek kaynak taşıyor mu | İdempotency | Yeni sonuç | Activity / receipt | Nedensel kanıt | C3 etkisi |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P11 | Yeniden teklif `POST …/assignment-offers/reoffer` | Kanonik son teklif (DECLINED/RELEASED/EXPIRED/acil) | Hayır; sunucu kilit altında okur | Receipt (`JOB_ASSIGNMENT_REOFFER`), yeni `offerId` saklı | Aynı işte `REOFFER` teklifi | `OFFER_OPENED {offerId,…}`; kaynak OPEN-gecikmişse `OFFER_EXPIRED {offerId, supersededByReoffer}` | **YAPISAL** (önceki teklif) | Halef acil değilse takibe uygun **adayı** |
| P09 | PATCH yeniden atama | Kanonik son teklif | Hayır | **Yok** (receipt yok, `client_action_id` yok) | `REASSIGN` teklifi | `OFFER_WITHDRAWN` (yalnız OPEN), `OFFER_OPENED`, `JOB_ASSIGNED`; assignment_history `activity_id` | **YAPISAL** | Aday |
| P10 | PATCH yeni zaman (aynı personel) | Kanonik son teklif | Hayır | Yok | `RESCHEDULE` teklifi | `OFFER_*`, schedule revision | **YAPISAL** | Aday |
| P09/P10 + yeni zaman ve personel | PATCH, iki alan birlikte | Kanonik son teklif | Hayır | Yok | `REASSIGN` teklifi | Aynı | **YAPISAL** | Aday |
| P22 | PATCH + `changeRequestResolution` (RESCHEDULED / CORRECTED) | Açık değişiklik talebi (+ son teklif) | **Evet**, talep kimliği; kilit altında doğrulanır | Yok | Talep CLOSED; zaman/personel değiştiyse yeni teklif | `CHANGE_REQUEST_RESOLVED {requestId,…}` + `OFFER_OPENED {offerId}`, `client_action_id` NULL | **YAPISAL** (aynı transaction) | Talep kaynaklı tek takip yolu; karar gerekli |
| P12 | JOB-012 önerilen zamanı onayla | DECLINED/RELEASED teklif | **Evet**, `offerId`; kilit altında `latest.id` ile karşılaştırılır | Receipt | `PROPOSAL_ACCEPTED`, **zaten ACCEPTED** | `JOB_ACCEPTED {via, offerId, proposalOfferId}` | **AÇIK** | Uygun değil (cevap beklemez) |
| P21 | Talebi çöz (bağımsız): REJECTED, ACKNOWLEDGED_ONLY, LINKED_JOB_CREATED … | Açık talep | Evet, URL'de | Receipt | Teklif **açmaz** | `CHANGE_REQUEST_RESOLVED {requestId, resolution, linkedJobCardId}` | Talep → karar **AÇIK**; talep → teklif yok | Uygun değil |
| P18 | İptal | Son teklif + açık talep | Hayır | 049 intent + receipt | Teklif WITHDRAWN (CANCELLED), talep CANCELLED | `JOB_CANCELLED` + yan activity'ler | YAPISAL | Uygun değil; iş aktif değil |
| P08 | İptal + yerine yeni ziyaret (JOB-009) | Aynı | Hayır | 049 intent | **Başka işte** `CANCEL_REPLACEMENT` teklifi | `JOB_CREATED {replacesJobCardId}` | İş → yeni iş AÇIK; teklif → teklif YAPISAL | Karar gerekli (çapraz iş) |
| P19 | Geçersiz kılma | Son teklif + açık talep | Hayır | Receipt | WITHDRAWN (INVALIDATED), talep SUPERSEDED | `JOB_INVALIDATED` + yan activity'ler | YAPISAL | Uygun değil |
| P13 | Offboarding devri (ADMIN) | Personelin işleri | Hayır | Türetilmiş `client_action_id`, receipt yok | `OFFBOARDING_TRANSFER` teklifi | `OFFER_WITHDRAWN`, `OFFER_OPENED` | YAPISAL (sıralama korumasız, bkz. R2) | Karar gerekli; Merkez kararı değil |
| P03–P07 | Satış onayı teslimatı, takip ziyareti, onayla takip | Yok (yeni iş) | — | 049 intent / receipt | Yeni işte ilk teklif | `JOB_CREATED {sourceJobCardId}` vb. | Uygulanamaz | Uygun değil (rutin ilk teklif) |
| P01–P02 | Rutin oluşturma | Yok | — | Receipt | `CREATE` teklifi | `OFFER_OPENED` | Uygulanamaz | Uygun değil |
| — | UNACCEPTED_PAST_START'tan yeniden teklif veya aynı zamanla yeniden atama | Türetilmiş durum, kalıcı kaynak yok | — | — | `START_PASSED` acil teklif, zorunlu ack | Teklifte `ack_code/ack_text` | Kaynak kalıcı değil | Uygun değil: acil teklif işi aktif kuyrukta tutar |
| — | UNACCEPTED_PAST_START'tan PATCH ile **ileri bir zamana** taşıma (başlangıç ≥ açılış + 60 dk) | Türetilmiş durum | — | Yok | **Acil olmayan** OPEN teklif | `OFFER_OPENED` | **YOK** | İş aktif listeden çıkar. **Takip adayı** (C3-S3 kabul, [10](10-owner-decisions-2026-12-01.md) K-02): kilitli karar anı olgusu kanıta yazılır. |

## Bulgular

1. **Takibe aday olan yollar (P09, P10, P11, P22) yalnızca YAPISAL kanıt bırakır;**
   geçmiş başlangıçlı işin ileri zamana taşınması hiç kanıt bırakmaz.
   AÇIK kanıt yalnız P12'de vardır ve P12 takibe girmez.
2. **Teklif kaynaklı müdahalede** kaynak, yeni teklifin kanonik sıradaki öncülüdür.
   `openAssignmentOffer` öncülü iş kilidi altında okur ve yeni `opened_at`
   değerini ondan büyük yazar (`service.ts:1361`). Commit anında öncül tam olarak
   okunan tekliftir. **Ancak sonradan değişebilir:** `openAssignmentOffer`
   kullanmayan iki yazıcı (JOB-012 ve offboarding, bkz. R1/R2) araya daha eski
   `opened_at` ile teklif ekleyebilir. Sıralamadan sonradan çıkarım bu yüzden
   güvenilir değildir.
3. **Talep kaynaklı müdahalede** talep ile yeni teklif arasında yalnız aynı
   transaction bağı vardır (P22). Activity'lerin `created_at` değeri aynıdır,
   `resolved_at = requestTime`; ama bunu doğrulayan ortak bir kimlik yoktur.
   Bu yol ACCEPTED işte de çalışır: yönetici zamanı veya personeli değiştirince
   iş NEW'e döner (`service.ts:4279`), talep çözülür ve yeni teklif açılır.
   Öncül teklif ACCEPTED olduğu için aktif kaynak değildir; kaynak taleptir.
4. **Açık talep kapanmadan yeni teklif açılabilir:** yeniden teklif (P11) talebe
   hiç dokunmaz; PATCH de `changeRequestResolution` gönderilmezse dokunmaz. Açık
   talep işi aktif kuyrukta tutar. Talep daha sonra ayrı bir kararla
   (reddet, "alındı") kapanırsa iş, OPEN teklifle aktif kuyruktan çıkar. Bu
   teklif o zaman takibe girmelidir; kanıtı teklif açılırken yazılmış olmalıdır.
5. **Acil halef takibe girmez.** `assignmentOfferNeedsActionSql`
   (`repository.ts:5436`) acil OPEN teklifi aktif sayar. **Ama past-start
   müdahalelerinin hepsi acil değildir:** iş PATCH ile ileri bir zamana
   taşınırsa (başlangıç ≥ açılış + 60 dk) yeni teklif acil değildir
   (`assignment-offer-policy.ts:72`), iş hem aktif kuyruktan hem past-start
   listesinden çıkar. Kanıt yazılmazsa takipte de görünmez.
5a. **Takip edilen teklif yeniden düzenlenebilir.** Takipteki OPEN teklif henüz
   yanıtlanmadan PATCH ile değiştirilirse eski teklif WITHDRAWN olur, yeni bir
   OPEN teklif açılır. Öncül artık aktif kaynak değildir; zincir korunmazsa iş
   takipten düşer.
6. **PATCH müdahaleleri idempotent değildir** ve `client_action_id` taşımaz
   (`service.ts:3901`). Yeni bir kalıcı bağ yazılacaksa bu, tekrar oynatmada
   ikinci bağ yazılmaması için yine de `expectedVersion` ile korunur. Ayrıca
   receipt gerekmez.

## Önceden var olan riskler (bu çalışmanın konusu değil, kayda geçer)

- **R1 — JOB-012 eşit zaman.** `PROPOSAL_ACCEPTED` teklif `opened_at = requestTime`
  ile yazılır. `requestTime` kilitten önce alınır ve `nextAssignmentOfferOpenedAt`
  uygulanmaz (`service.ts:5835`, `:5987`). Öncülle aynı milisaniye olursa sıra
  `id DESC` ile, yani rastgele UUID ile belirlenir; yeni ACCEPTED teklif eski
  DECLINED teklifin altında kalabilir. 005/A kuyruğunu da etkiler.
- **R2 — Offboarding monotonluk.** `opened_at = this.now()` doğrudan yazılır;
  son teklif okunmaz (`offboarding.ts:785`). Daha ileri bir `opened_at` taşıyan
  teklif varsa yeni teklif kanonik son olmaz. Ayrıca WITHDRAWN güncellemesi
  `state = 'OPEN'` ile sınırlıdır, atanan kişiyle değil (`:807`). Sonuç:
  personel yeni teklifi kabul edemez, iş yanlış durumda kuyrukta kalır ve
  sonraki PATCH/yeniden teklif `job_card_assignment_offers_open_key` benzersizlik
  ihlaliyle (HTTP 500) düşebilir. Tetiklenmesi saat kayması veya aynı
  milisaniye gerektirir; tek süreçli kurulumda olasılık düşüktür ama sıfır değildir.

İkisi de 005/A kuyruğunun ve C3'ün "kanonik son teklif" varsayımını bozar.
**C3'ün ön koşulu** olarak, C2'den önce ayrı küçük düzeltmeler önerilir (bkz. 07).

Bağımsız eleştiri: salt okunur Hydrogen run'ı `20261201-150934-hydrogen-a9d1`.
Geçmiş başlangıçlı işin ileri zamana taşınması, PATCH'te değişiklikten önce
okuma sırası, ACCEPTED + talep durumu ve R2'nin bağımsız olmaması itirazları
lead tarafından kodda doğrulandı ve bu belgeye işlendi.

## Bağlam ve zincir sözleşmesi (CTX)

Ortak sözleşme; sahibi [03 §3a](03-c2-transaction-contract.md#3a-bağlam-ve-zincir-sözleşmesi). Değişiklik yalnız orada yapılır ve bu kopyalar aynı PR'da eşitlenir.

| ID | Senaryo | Sonuç |
| --- | --- | --- |
| CTX-1 | Yalnız `CONTEXT` (açık talep, çözülmedi), geçerli önceki kanıt yok | `recovery` yazılmaz. Teklif, talep sonradan kapansa da Yanıt beklenenlere girmez. |
| CTX-2 | Yalnız `CONTEXT`, geçerli önceki zincir var | Zincir korunur: yeni teklif `continuesOfferId` ile öncülün `observedAt` ve `sources` değerini aynen taşır. Açık talep yeni kanıta eklenmez. |
| CTX-3 | Geçerli zincir var, açık talep devam ediyor | İş **Müdahale gerekenler**'de kalır (açık talep aktif üyeliktir); Yanıt beklenenlerde görünmez. |
| CTX-4 | Açık talep ayrı bir komutla kapanır (sonucu ne olursa olsun), iş terminal değil ve teklif hâlâ uygun | **Yanıt beklenenler**'e döner; kanıt değişmez. Talep iptal ile kapanıp iş iptal olursa uygun değildir. |
| CTX-5 | Yeni talep aynı işlemde (`RESCHEDULED`/`CORRECTED`) çözülür | Yeni nedensel kaynak oluşur: `role: RESOLVED`; zincir kurulmaz, yeni `observedAt` yazılır. |
