# RESCUE-005/C — 02 C2 kanıt verisi (seçenek B)

**Durum:** Seçenek B ürün sahibi tarafından kabul edildi (2026-12-01). Bu belge
B'nin veri sözleşmesini önerir. Uygulama HOLD.

## 1. Nerede saklanır

Yeni tablo, sütun veya migration yoktur. Kanıt, teklifi açan transaction'ın
yazdığı mevcut `JOB_ASSIGNMENT_OFFER_OPENED` activity satırının `metadata`
JSONB alanına eklenen **`recovery`** anahtarıdır:

```json
{
  "offerId": "<yeni teklif>",
  "openedReason": "REASSIGN",
  "acceptanceDueAt": "2026-12-02T09:00:00.000Z",
  "urgentReason": null,
  "recovery": {
    "v": 1,
    "sources": [
      { "kind": "OFFER", "id": "<öncül teklif>", "state": "DECLINED" },
      { "kind": "CHANGE_REQUEST", "id": "<talep>", "resolution": "RESCHEDULED" }
    ]
  }
}
```

Zincir halinde (takipteki teklif yanıtlanmadan yeniden düzenlendi):

```json
"recovery": {
  "v": 1,
  "continuesOfferId": "<takipteki önceki teklif>",
  "sources": [ { "kind": "OFFER", "id": "<ilk kaynak teklif>", "state": "DECLINED" } ]
}
```

## 2. Alan sözleşmesi

| Alan | Kural |
| --- | --- |
| `v` | Sabit `1`. Bilinmeyen sürüm UNKNOWN okunur. |
| `sources` | 1–3 öğe; her `kind` en fazla bir kez. Boş dizi yazılmaz; kaynak yoksa `recovery` hiç yazılmaz. |
| `OFFER` | `id` = karar anındaki kanonik son teklif. `state` = o anki **etkin** durum: `DECLINED`, `RELEASED`, `EXPIRED` (kalıcı veya effective), `WITHDRAWN_PLANNED_WINDOW_PASSED`, `OPEN_URGENT`. Öncelik `effectiveAssignmentOfferState` ile aynıdır: `acceptance_due_at <= requestTime` olan OPEN teklif, acil olsa da `EXPIRED` yazılır. |
| `CHANGE_REQUEST` | `id` = karar anındaki açık talep. `resolution` = bu transaction'da kapandıysa `RESCHEDULED` veya `CORRECTED` (PATCH'in kabul ettiği iki çözüm), açık kaldıysa `null`. Açık kalan talep işi aktif kuyrukta tutar; talep sonradan kapanınca iş bu kanıtla takibe girer. |
| `UNACCEPTED_PAST_START` | Kimlik yok. İşin karar anında past-start listesinde olduğu olgusu. |
| `continuesOfferId` | Yalnız zincirde: öncül, `recovery` taşıyan ve hâlâ cevaplanabilir OPEN teklif. `sources` öncülün `sources` değerinin aynısıdır. |

Yazılmayanlar: serbest metin, not, ret gerekçesi, isim, `clientActionId`,
istemciden gelen herhangi bir değer. Talep kimliği istemciden gelir ama yalnız
kilit altında doğrulandıktan sonra yazılır.

## 3. Hangi üretici yazar

| Üretici | `recovery` |
| --- | --- |
| PATCH → `REASSIGN` / `RESCHEDULE` | Kurala göre ([07](07-decisions-and-risks.md) "B'nin kesin yazma kuralı") |
| `REOFFER` | Kurala göre. `CHANGE_REQUEST` kaynağı olamaz (talebe dokunmaz). |
| `CREATE`, `FOLLOW_UP_CREATE`, `APPROVE_FOLLOW_UP`, `SALE_APPROVAL`, `CANCEL_REPLACEMENT` | Asla (yeni iş, rutin ilk teklif) |
| `OFFBOARDING_TRANSFER` | Asla (C3-S1: Merkez kararı değil) |
| `PROPOSAL_ACCEPTED` | Uygulanamaz (OPENED activity yazmaz; JOB-012 zaten açık bağ taşır) |

## 4. Okuma ve yorum

- **Kanıtlı müdahale:** teklifin OPENED activity'si geçerli bir `recovery`
  (v=1, şemaya uygun) taşıyor. Activity `(organization_id, job_card_id)`
  teklifle aynı olmalı ve `metadata.offerId` teklifin kimliğine eşit olmalı.
- **Tekillik:** DB, bir teklif için tek OPENED activity garanti etmez. Okuma,
  eşleşen satırları sayar (C1'in JOB-012 bağındaki `count(...) = 1` deseni);
  sayı 1 değilse UNKNOWN. Düz join kullanılmaz (satır çoğaltır, sayaç ve
  sayfalamayı bozar).
- **Şema doğrulaması SQL'de yapılır** (sayaç, LIMIT ve yenileme zamanı SQL'de
  hesaplandığı için): `v = 1`; `sources` 1–3 öğe, tekil `kind`; geçerli enum;
  `OFFER`/`CHANGE_REQUEST` için UUID metni; `continuesOfferId` UUID ve teklifin
  kendi kimliğinden farklı. C1'in `UUID_TEXT` ve enum kontrolleri emsaldir.
- **UNKNOWN:** `recovery` yok, şema bozuk, bilinmeyen sürüm veya aynı teklif
  için birden çok OPENED activity var. UNKNOWN asla takibe alınmaz.
- Okuma tarafı `sources[].id` değerlerinin aynı organizasyon ve işe ait
  olduğunu yeniden doğrulamaz; yazma tarafı bunu kilit altında garanti eder.
  Bozuk referans yalnızca gösterimde "bilinmeyen kaynak" olarak işaretlenir.

## 5. Neden activity metadata

- Sonuçla aynı transaction'da yazılır; transaction geri alınırsa kanıt da yok olur.
- Activity log append-only'dir; satır güncellenmez. Kanıt değişmezdir.
- Presenter `JOB_ASSIGNMENT_OFFER_OPENED` için `NONE` döner
  (`activity-presenter.ts:400`); realtime yalnız gövdesiz invalidation yollar.
  Yeni anahtar kullanıcıya sızmaz.
- `activity_job_time_idx (job_card_id, created_at, id)` iş bazlı okumayı karşılar.

## 6. Sınırlar ve yükseltme yolu

- DB seviyesinde CHECK/FK yoktur; bütünlük sunucu kodu ve testlerle korunur.
- RESCUE-006 kurum çapında "kaynak → sonuç" sorgusu isterse, teklif tablosuna
  tipli sütun (seçenek C) ayrı bir migration kararıyla eklenir; o zaman
  geriye dönük doldurma bu metadata'dan yapılabilir.
- Sözleşme değişikliği: `intervention-center.md` §5 ve IC-14'e, `recovery`
  anahtarının "yeni correlation store" sayılmadığı açıkça yazılır.
