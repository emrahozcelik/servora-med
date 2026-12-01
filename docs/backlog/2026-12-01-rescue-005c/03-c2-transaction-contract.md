# RESCUE-005/C — 03 C2 işlem sözleşmesi

**Durum:** Öneri, seçenek B üzerine. Uygulama HOLD. Veri: [02](02-c2-storage-architecture.md).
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
| `offerEffectiveState` | `effectiveAssignmentOfferState` ile aynı öncelik: süresi dolan OPEN → `EXPIRED`, sonra acil OPEN → `OPEN_URGENT` |
| `pastStartCase` | `unacceptedPastStartSql` @ requestTime |
| `openRequestId` | açık talep |
| `predecessorRecovery` | `latestOffer` OPEN, `urgent_reason IS NULL` ve `acceptance_due_at > requestTime` ise, onun tekil OPENED activity'sindeki geçerli `recovery` ([02 §4](02-c2-storage-architecture.md)) |

`offerCase` ve `pastStartCase` aynı anda doğru olamaz (`unacceptedPastStartSql`
ikincisini birincinin olumsuzu ile tanımlar). Bu okuma, 005/A kuyruğunun aynı
anda göreceği üyeliğin aynısıdır.

## 3. Karar sonrası hesap

Yeni teklif gerçekten açıldıktan sonra (`openAssignmentOffer` null dönmediyse):

1. **Karar anında iş aktif kuyruktaydıysa** (`offerCase ∨ pastStartCase ∨ openRequestId`),
   o andaki bütün aktif kaynaklar yazılır:
   - `offerCase` → `{ kind: OFFER, id, state: offerEffectiveState }`
   - `openRequestId` → `{ kind: CHANGE_REQUEST, id, resolution: <bu transaction'da kapandıysa çözüm, değilse null> }`
   - `pastStartCase` → `{ kind: UNACCEPTED_PAST_START }`

   `recovery = { v: 1, sources }`. Talep açık kaldıysa iş aktif kuyrukta kalır;
   talep sonradan kapanınca iş bu kanıtla takibe girer.
2. **Aktif değildi ama `predecessorRecovery` varsa** (takipteki teklif yeniden
   düzenlendi): `recovery = { v: 1, continuesOfferId: latestOffer.id, sources: predecessorRecovery.sources }`.
3. Aksi halde `recovery` yazılmaz (rutin düzenleme).

Takipteki teklifte yeni bir açık talep varsa iş zaten aktiftir; kural 1 uygulanır
ve kaynak yeni taleptir, zincir kurulmaz. Talep doğrudan neden olduğu için bu
doğru kabul edilir.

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
| R1/R2 ile araya giren teklif | Kanıt yazma anında alındığı için değişmez; R1/R2 yine C3'ten önce düzeltilir (07 C2-PRE). |

## 6. Kabul testleri (PostgreSQL)

- Pozitif: DECLINED, RELEASED, kalıcı EXPIRED, effective expiry (worker kapalı),
  süresi dolmuş acil OPEN (`EXPIRED` yazılır), zamanında acil OPEN,
  PLANNED_WINDOW_PASSED; ACCEPTED iş + talep (çözülen ve açık kalan);
  past-start → ileri zaman ve teklifsiz past-start; talep + teklif birlikte.
- Negatif: rutin düzenleme, yeni iş, offboarding, JOB-012; reddedilen PATCH
  anlık görüntü okumaz.
- Zincir: takipteki teklifin PATCH ile değişmesi; takipteki teklife talep gelince zincir yerine talep kaynağı.
- Sıra: değişiklik sonrası okuma bu testleri düşürmelidir.
- Tekillik: aynı teklif için iki OPENED activity → öncül recovery UNKNOWN.
- Rollback, tekrar oynatma, `ACTION_IN_PROGRESS`, eşzamanlı yönetici ve personel.
- Presenter: `recovery` zaman çizelgesi DTO'sunda görünmez.
- Regresyon: 005/A, C1, JOB-010/012/014/015, SCH-001.
