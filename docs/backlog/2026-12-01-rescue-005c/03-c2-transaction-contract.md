# RESCUE-005/C — 03 C2 işlem sözleşmesi

**Durum:** Seçenek B (V1, sahip kararı [10](10-owner-decisions-2026-12-01.md) K-01). Uygulama HOLD. Veri: [02](02-c2-storage-architecture.md).
Bağımsız eleştiri: [03b](03b-design-critic-raw.md) bu sürüme işlendi.

## 1. Akış

```
istek ──► (mevcut) assignee kilidi ──► (mevcut) iş FOR UPDATE + expectedVersion
      ──► (mevcut) doğrulamalar, Phase B scheduleChanged / assigneeChanged
      ──► [YENİ] kurtarma anlık görüntüsü (ilk değişiklikten ÖNCE, requestTime anında)
      ──► (mevcut) alan güncelleme / talep çözümü / teklif geri çekme / EXPIRED kapatma
      ──► (mevcut) openAssignmentOffer  ◄── [YENİ] hesaplanmış recovery parametresi
      ──► OPENED activity metadata'sı recovery ile yazılır ──► commit
```

Yeni kilit, yeni sorgu sırası veya yeni yazma yoktur; yalnız bir okuma ve mevcut
activity'ye ek bir anahtar.

## 2. Kurtarma anlık görüntüsü

Tek bir repository okuması, komutun kendi `requestTime` değeriyle, iş kilidi
altında ve ilk değişiklikten önce çalışır. Aktif kuyruğun yüklemlerini **yeniden
kullanır, kopyalamaz** (`assignmentOfferNeedsActionSql`, `unacceptedPastStartSql`,
`openChangeRequestStateSql`, `latestAssignmentOfferLateralSql`). Tek iş için
değerlendirme emsali: `matchesUnacceptedPastStart` (`repository.ts:4888`).

| Olgu | Kaynak |
| --- | --- |
| `latestOffer` (id, state, close_reason, urgent_reason, acceptance_due_at) | kanonik son teklif (açık `columns` listesiyle) |
| `offerCase` | `COALESCE(assignmentOfferNeedsActionSql, FALSE)` @ requestTime |
| `offerEffectiveState` | `effectiveAssignmentOfferState` ile aynı öncelik: süresi dolan OPEN → `EXPIRED`, sonra acil OPEN → `OPEN_URGENT`. Bu sorguda, `offerCase` ile aynı SQL karşılaştırmasıyla hesaplanır; JS yeniden hesaplamaz ([11 §2](11-hardening-a.md)). REOFFER'ın zamanında OPEN reddi de aynı olguyu kullanır. |
| `pastStartCase` | `unacceptedPastStartSql` @ requestTime |
| `jobVersion`, `previousScheduledAt` | kilit altında okunan, değişiklikten önceki `job.version` ve `job.scheduled_at` (past-start kanıtı için) |
| `openRequestId` | açık talep |
| `predecessorRecovery` | `latestOffer` OPEN, `urgent_reason IS NULL` ve `acceptance_due_at > requestTime` ise, onun tekil OPENED activity'sindeki `recovery`; okuma tarafıyla **aynı tam doğrulamadan** (şema, rol, referans, tekillik ve tek adım öncül) geçmesi gerekir ([02 §4](02-c2-storage-architecture.md)). Geçmezse null. |

`offerCase` ve `pastStartCase` aynı anda doğru olamaz (`unacceptedPastStartSql`
ikincisini birincinin olumsuzu ile tanımlar). Bu okuma, 005/A kuyruğunun aynı
anda göreceği üyeliğin aynısıdır.

## 3. Yazılacak kanıtın hesabı

Yazılacak kanıt, kilit altında alınan ön değişiklik olguları ve varsa bu
transaction'da doğrulanan talep çözümüyle `openAssignmentOffer` çağrılmadan
hesaplanır. Çağrı gerçekten yeni bir teklif ve OPENED activity oluşturursa
kanıt aynı yazıma girer.

1. **Karar anında iş aktif kuyruktaydıysa** (`offerCase ∨ pastStartCase ∨ openRequestId`),
   o andaki bütün kaynaklar rolleriyle yazılır (K-03):
   - `offerCase` → `{ kind: OFFER, role: INTERVENED, id, state: offerEffectiveState }`
   - `pastStartCase` → `{ kind: UNACCEPTED_PAST_START, role: INTERVENED, jobVersion, previousScheduledAt }` (C3-S3 kapsamda, K-02)
   - `openRequestId` → bu transaction'da `RESCHEDULED`/`CORRECTED` ile
     kapandıysa `{ kind: CHANGE_REQUEST, role: RESOLVED, id, resolution }`,
     açık kaldıysa `{ kind: CHANGE_REQUEST, role: CONTEXT, id, resolution: null }`.
     REOFFER talebi hiç kapatmaz; açık talep her zaman `CONTEXT` olur.

   En az bir `INTERVENED` veya `RESOLVED` öğe yoksa (yalnız `CONTEXT`)
   `recovery` **yazılmaz**: açık talebin varlığı müdahalenin o talep için
   yapıldığını kanıtlamaz; kural 2 denenir. `recovery = { v: 1, observedAt: requestTime, sources }` karar anının
   değişmez kaydıdır. Talep açık kaldıysa iş aktif kuyrukta kalır; daha sonra
   ayrı bir komutla, tarafsız kapatma dahil, kapanırsa teklif yalnız
   `INTERVENED`/`RESOLVED` kaynağı sayesinde takibe girebilir. `CONTEXT`
   öğesi arayüzde "Müdahale sırasında açık talep vardı" olarak gösterilir;
   çözüm veya düzeltme iddiası taşımaz.
2. **Kural 1 kanıt üretmediyse** (iş aktif değildi veya yalnız `CONTEXT` vardı)
   **ve doğrulanmış `predecessorRecovery` varsa** (takipteki teklif yeniden
   düzenlendi): `recovery = { v: 1, continuesOfferId: latestOffer.id, observedAt: predecessorRecovery.observedAt, sources: predecessorRecovery.sources }`.
   Öncül kaydı tam doğrulamadan geçmezse zincir kurulmaz ve yeni teklif kanıtsız kalır (K-04).
3. Aksi halde `recovery` yazılmaz (rutin düzenleme).

### 3a. Bağlam ve zincir sözleşmesi

Bu tablo `CONTEXT` ve zincir davranışının **tek sahibidir**; 01, 04, 06 ve 07
aynı tabloyu kopya olarak taşır.

| ID | Senaryo | Sonuç |
| --- | --- | --- |
| CTX-1 | Yalnız `CONTEXT` (açık talep, çözülmedi), geçerli önceki kanıt yok | `recovery` yazılmaz. Teklif, talep sonradan kapansa da Yanıt beklenenlere girmez. |
| CTX-2 | Yalnız `CONTEXT`, geçerli önceki zincir var | Zincir korunur: yeni teklif `continuesOfferId` ile öncülün `observedAt` ve `sources` değerini aynen taşır. Açık talep yeni kanıta eklenmez. |
| CTX-3 | Geçerli zincir var, açık talep devam ediyor | İş **Müdahale gerekenler**'de kalır (açık talep aktif üyeliktir); Yanıt beklenenlerde görünmez. |
| CTX-4 | Açık talep ayrı bir komutla kapanır (sonucu ne olursa olsun), iş terminal değil ve teklif hâlâ uygun | **Yanıt beklenenler**'e döner; kanıt değişmez. Talep iptal ile kapanıp iş iptal olursa uygun değildir. |
| CTX-5 | Yeni talep aynı işlemde (`RESCHEDULED`/`CORRECTED`) çözülür | Yeni nedensel kaynak oluşur: `role: RESOLVED`; zincir kurulmaz, yeni `observedAt` yazılır. |

## 4. Komut bazında yerleşim

| Komut | Anlık görüntü yeri | Not |
| --- | --- | --- |
| PATCH (`service.ts:3852`) | Phase B (`scheduleChanged` kesinleşir, `:4162`) ve doğrulamalardan (`:4306`) **sonra**, `updateFieldsWithVersion` (`:4340`) **önce**. `:3952–4340` arasında teklif, talep veya past-start olgusunu değiştiren yazma yoktur. | Yalnız `assignmentWindowEnabled() ∧ yönetim rolü ∧ teklif türü ∧ (assigneeChanged ∨ scheduleChanged)` iken okunur. Reddedilen isteklerde boşa sorgu yok. |
| REOFFER (`service.ts:5636`) | `getJobForUpdate` ve version kontrolünden sonra, EXPIRED kapatmadan (`:5725`) **önce** | Zamanında OPEN teklifte 409 (`:5697`), dolayısıyla REOFFER hiçbir zaman zincir kurmaz. `requestTime` kilitten önce alınıyor (`:5654`); korunur, anlık görüntü aynı zamanı kullanır. |
| `openAssignmentOffer` (`:1334`) | — | Yeni opsiyonel `recovery` parametresi; yalnız `JOB_ASSIGNMENT_OFFER_OPENED` metadata'sına eklenir. Diğer üreticiler geçmez. |

## 5. Eşzamanlılık ve hata senaryoları

| Senaryo | Sonuç |
| --- | --- |
| Aynı REOFFER iki kez | Tamamlandıysa saklı receipt; ilk istek sürerken `ACTION_IN_PROGRESS` (409). İkinci yazım yok. |
| Aynı PATCH iki kez | İkincisi `VERSION_CONFLICT`. |
| İki yönetici aynı anda | Aynı `expectedVersion` ile ikincisi her zaman `VERSION_CONFLICT` (PATCH ve REOFFER sürümü artırır). |
| Personel kabul/ret/bırakma | `runLifecycle` → `transitionWithVersion` sürümü artırır (NEW→NEW ret dahil); bayat yönetici isteği `VERSION_CONFLICT` alır. Tersi: personelin 049 rezervasyonu ile finalize arasına yönetici girerse finalize `VERSION_CONFLICT` alır. |
| Expiry worker | Assignee → iş kilidi sırası aynı; worker sürüm artırmaz. Anlık görüntü worker sonucunu ya tamamen görür ya hiç görmez. |
| Yeni teklif açılamadı | Komut hata ile geri alınır; recovery dahil hiçbir şey kalmaz. |
| Commit oldu, cevap kayboldu | REOFFER: aynı `clientActionId` ile receipt. PATCH: istemci detayı okur. |
| Eski ekrandan müdahale | Kaynak istemciden gelmez; talep kimliği açık değilse `CHANGE_REQUEST_NOT_OPEN`. |
| R1/R2 ile araya giren teklif | Kanıt yazma anında alındığı için değişmez. Önerilen sırada R1/R2, C2 yazımından önce düzeltilir (07 C2-PRE). |

## 6. Kabul testleri (PostgreSQL)

- Pozitif: DECLINED, RELEASED, kalıcı EXPIRED, effective expiry (worker kapalı),
  süresi dolmuş acil OPEN (`EXPIRED` yazılır), zamanında acil OPEN,
  PLANNED_WINDOW_PASSED; ACCEPTED iş + talep (çözülen ve açık kalan);
  talep + teklif birlikte; REOFFER ile açık talep `resolution: null`,
  sonra tarafsız kapatma ve değişmeyen kanıt.
- Past-start (C3-S3): yalnız past-start → ileri zaman (teklifli ve teklifsiz)
  kanıt yazar; `observedAt`, `jobVersion`, `previousScheduledAt` kilit altındaki
  değerlerdir; aynı zamanda kalan yeniden atama acil teklif üretir ve aktif kalır.
- Roller: REOFFER + açık talep → `CONTEXT`; PATCH talebi çözerse `RESOLVED`;
  yalnız `CONTEXT` olacak karar (zamanında OPEN teklif + açık talep, talep
  çözülmeden yeniden atama) `recovery` yazmaz.
- Negatif: rutin düzenleme, yeni iş, offboarding, JOB-012; reddedilen PATCH
  anlık görüntü okumaz.
- Zincir: takipteki teklifin PATCH ile değişmesi; takipteki teklife talep gelince
  zincir yerine talep kaynağı; öncül kaydı bozuk/çift/yabancı referanslıysa
  zincir kurulmaz; üç halkalı zincirde okuma yalnız tek adım denetler (eski
  halkanın sonradan bozulması gösterilen kaynakları değiştirmez).
- Sıra: değişiklik sonrası okuma bu testleri düşürmelidir.
- Tekillik ve referanslar: aynı teklif için iki OPENED activity, eksik veya
  farklı kuruma/işe ait kaynak, geçmişe gitmeyen öncül, değişen zincir kaynakları
  ve bozuk payload → UNKNOWN.
- Rollback, tekrar oynatma, `ACTION_IN_PROGRESS`, eşzamanlı yönetici ve personel.
- Presenter: `recovery` zaman çizelgesi DTO'sunda görünmez.
- Regresyon: 005/A, C1, JOB-010/012/014/015, SCH-001.
