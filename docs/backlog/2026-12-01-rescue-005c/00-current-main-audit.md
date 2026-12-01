# RESCUE-005/C — 00 Güncel main denetimi

**Durum:** Tasarım çalışması. Uygulama, migration, merge ve production **HOLD**.
**Kaynak:** `origin/main` `8aec9c13d57c12f26bd920de7fa78683b4f39bb0` (inceleme tabanı).
Sunucu kodu #556 merge commit’i `dab1ebe` ile aynı. UI-007 ve güncellenen
UI/UX kabul sözleşmesi bu inceleme tabanından okunur.
Main CI [46618645101](https://github.com/emrahozcelik/servora-med/actions/runs/46618645101)
release-package dahil 9/9 başarılı.

Bu belge yalnızca gözlem kaydeder. Öneriler `07-decisions-and-risks.md` içinde
ayrıca işaretlenir.

## 1. Bağlayıcı sözleşmeler

| Sahip | Bu çalışmaya etkisi |
| --- | --- |
| [intervention-center.md](../../features/intervention-center.md) §4–§5, §7 | C'nin kapsamı, tracking kanıt kapısı, IC-12/13/14. §1 ve §5: yeni tablo, migration, correlation store ve spekülatif backfill **planlanmamış/yasak**; kanıt yetersizse üst karar. |
| [intervention-history.md](../../features/intervention-history.md) | C1 kohortu ve API'si kabul edildi; değiştirilmeyecek. |
| [agent-execution-plan.md](../2026-11-30-rescue-005/agent-execution-plan.md) §3 | Önce salt okunur kanıt denetimi, pozitif/negatif fixture; yetersizse UNKNOWN ve sahip kararı. |
| `DECISIONS.md` JOB-010, JOB-012, JOB-013, JOB-014, JOB-015, JOB-016, SCH-001, OVR-2/6/7, REPORT-002 | Teklif penceresi, öneri onayı, tipli öneri, nötr "alındı" ve birleşik form, risk, aktif kuyruk, işgal, gecikme sahipliği, rapor atfı. |
| Migration 049 `job_card_lifecycle_intents` | Kabul/ret komutlarının kalıcı rezervasyonu; C1 effective expiry bunu kullanır. (Handoff'taki "JOB-049" diye bir karar yoktur.) |
| [connected-workflows-ui-acceptance.md](https://github.com/emrahozcelik/servora-med/blob/8aec9c13d57c12f26bd920de7fa78683b4f39bb0/docs/features/connected-workflows-ui-acceptance.md), [UI-007](https://github.com/emrahozcelik/servora-med/blob/8aec9c13d57c12f26bd920de7fa78683b4f39bb0/DECISIONS.md#ui-007-screen-principles-screen-types-and-decision-form-surface) | C4 için ekran ilkeleri, yedi AppShell modu ve UI kabul şartları. |

## 2. Gözlenen mevcut mimari

### 2.1 Aktif kuyruk üyeliği (005/A)

Teklif kaynağı `assignmentOfferNeedsActionSql` ile belirlenir
(`server/src/modules/job-cards/repository.ts:5436`). Kanonik son teklif
`opened_at DESC, id DESC` (`repository.ts:5459`). İş `NEW` iken son teklif:

- `DECLINED`, `RELEASED`, `EXPIRED`;
- `WITHDRAWN` + `PLANNED_WINDOW_PASSED`;
- `OPEN` ve `urgent_reason IS NOT NULL` veya `acceptance_due_at <= now`

ise iş aktif kuyruktadır. Sonuç: **acil (SHORT_NOTICE / START_PASSED) bir yeni
teklif, iş zamanında olsa bile işi aktif kuyrukta tutar.** Takip listesine
yalnızca acil olmayan, süresi dolmamış OPEN halef girebilir.

### 2.2 Teklif açan tek yardımcı

`openAssignmentOffer` (`service.ts:1334`) kanonik son teklifi iş kilidi altında
okur ve yeni teklifin `opened_at` değerini `max(requestTime, latest + 1 ms)`
yapar (RESCUE-004/A). Yazdığı tek kalıcı kanıt:

- teklif satırı: `opened_reason`, `opened_by`, `assignment_history_id = NULL`;
- `JOB_ASSIGNMENT_OFFER_OPENED` activity, metadata
  `{ offerId, openedReason, acceptanceDueAt, urgentReason }`.

**Kaynak teklif veya değişiklik talebi kimliği yazılmaz.**

### 2.3 Yönetici müdahale komutları (ilk gözlem)

| Komut | Kaynağa referans | İdempotency |
| --- | --- | --- |
| PATCH reassign/reschedule (`service.ts:3852`, teklif `:4586–4600`) | Yok. Yalnız OPEN teklifi `WITHDRAWN` kapatır; DECLINED kaynağa dokunmaz. | Receipt yok; `expectedVersion`. |
| PATCH + `changeRequestResolution` (`service.ts:4510`) | Talep kimliği istemciden gelir, kilit altında doğrulanır; aynı transaction'da talep kapanır ve teklif açılır. İki ayrı activity yazılır; aralarında alan bağı yok. | Receipt yok. |
| Reoffer (`service.ts:5636`) | İstek gövdesinde kaynak yok; sunucu kanonik sonu kilit altında okur. Kaynak OPEN-gecikmişse `JOB_ASSIGNMENT_OFFER_EXPIRED { offerId, supersededByReoffer: true }` yazar. | `executeCriticalAction`, `JOB_ASSIGNMENT_REOFFER:<job>`; receipt yeni `offerId` saklar. |
| JOB-012 öneri onayı (`service.ts:5817`) | **Açık bağ:** `JOB_ACCEPTED { via: TIME_PROPOSAL, offerId, proposalOfferId, proposerId }` (`:6007`). Halef `PROPOSAL_ACCEPTED` ve zaten ACCEPTED; cevap beklemez. | `executeCriticalAction`. |
| Değişiklik talebi çözümü (`service.ts:5510`, `:1255`) | `JOB_CHANGE_REQUEST_RESOLVED { requestId, resolution, linkedJobCardId }`; yeni teklif açmaz. | `executeCriticalAction`. |

Kapsamlı yol listesi ve satır kanıtları `01-c2-evidence-matrix.md` içindedir.

### 2.4 Kalıcı yardımcı veriler

- `job_card_activity_logs.created_at DEFAULT NOW()` — PostgreSQL'de
  transaction başlangıç zamanıdır; aynı transaction'daki satırlarda eşittir.
  `client_action_id` sütunu vardır, yalnız bazı yollar doldurur.
- `processed_actions.response_body` — kritik komutların cevabını saklar.
- `job_card_assignment_offers.assignment_history_id` — FK değil, opsiyonel.

### 2.5 UNACCEPTED_PAST_START

Okuma anında türetilir (`unacceptedPastStartSql`, `repository.ts:5481`); kalıcı
kaynak satırı yoktur, C1'de episode üretmez. Geçmiş başlangıçtan sonra açılan
doğrudan teklif `urgent_reason = START_PASSED` ve zorunlu `ack_code/ack_text`
taşır; bu halef aktif kuyrukta kalır. İş PATCH ile başlangıcı açılıştan en az
60 dk sonraya taşınırsa halef acil olmaz ve iş iki listeden de çıkar
(`assignment-offer-policy.ts:72`; bkz. 01, bulgu 5).

## 3. Değişmez kurallar (bu çalışma için)

1. C1 sözleşmesi, A/B kuyruğu ve JOB-015 sıralaması değişmez.
2. Üyelik ve nedensellik sunucuda hesaplanır; istemci yalnız doğrulanacak girdi gönderebilir.
3. Zaman yakınlığı, aynı iş veya `opened_reason` tek başına nedensellik değildir.
4. Kanıtsız eski kayıt UNKNOWN kalır; backfill yok.
5. Yeni kalıcı yapı, IC-14 ve §5'in açık değişikliği ile sahip kararı gerektirir.
