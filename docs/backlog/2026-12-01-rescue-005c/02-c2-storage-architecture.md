# RESCUE-005/C — 02 C2 kanıt verisi (seçenek B)

**Durum:** Seçenek B, V1 için ürün sahibi tarafından seçildi
([10](10-owner-decisions-2026-12-01.md) K-01). Uygulama HOLD.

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
    "observedAt": "2026-12-02T08:00:00.000Z",
    "sources": [
      { "kind": "OFFER", "role": "INTERVENED", "id": "<öncül teklif>", "state": "DECLINED" },
      { "kind": "CHANGE_REQUEST", "role": "RESOLVED", "id": "<talep>", "resolution": "RESCHEDULED" }
    ]
  }
}
```

Zincir halinde (takipteki teklif yanıtlanmadan yeniden düzenlendi):

```json
"recovery": {
  "v": 1,
  "continuesOfferId": "<takipteki önceki teklif>",
  "observedAt": "<ilk kararın observedAt değeri>",
  "sources": [ { "kind": "OFFER", "role": "INTERVENED", "id": "<ilk kaynak teklif>", "state": "DECLINED" } ]
}
```

Yalnız geçmiş başlangıç kaynaklı müdahale (C3-S3, kapsamda):

```json
"recovery": {
  "v": 1,
  "observedAt": "2026-12-01T09:05:00.000Z",
  "sources": [ {
    "kind": "UNACCEPTED_PAST_START", "role": "INTERVENED",
    "jobVersion": 7,
    "previousScheduledAt": "2026-12-01T08:30:00.000Z"
  } ]
}
```

## 2. Alan sözleşmesi

| Alan | Kural |
| --- | --- |
| `v` | Sabit `1`. Bilinmeyen sürüm UNKNOWN okunur. |
| `observedAt` | Zorunlu. Kaynakların kilit altında gözlendiği karar anı = komutun `requestTime` değeri (PATCH'in talep kapanışına yazdığı `resolved_at` ile aynı). Zincirde öncülden aynen kopyalanır; kanıt ilk kararı anlatır. |
| `sources` | 1–2 öğe; her `kind` en fazla bir kez. `OFFER` ve `UNACCEPTED_PAST_START` aynı anlık görüntüde birbirini dışlar. Boş dizi yazılmaz. En az bir öğenin rolü `INTERVENED` veya `RESOLVED` olmalı; yalnız `CONTEXT` taşıyan kanıt yazılmaz ve okunursa UNKNOWN'dır. |
| `role` | Her öğede zorunlu, sunucu türetir (K-03): `INTERVENED` = komutun gerçekten ele aldığı vaka (yeni teklifin yerini aldığı aktif teklif vakası veya past-start vakası); `RESOLVED` = aynı transaction'da açıkça sonuçlandırılan talep; `CONTEXT` = müdahale sırasında açık olan ama bu komutla çözülmeyen talep. `OFFER` ve `UNACCEPTED_PAST_START` her zaman `INTERVENED`; `CHANGE_REQUEST` çözümlüyse `RESOLVED`, `resolution: null` ise `CONTEXT`. |
| `OFFER` | `id` = karar anındaki kanonik son teklif. `state` = o anki **etkin** durum: `DECLINED`, `RELEASED`, `EXPIRED` (kalıcı veya effective), `WITHDRAWN_PLANNED_WINDOW_PASSED`, `OPEN_URGENT`. Öncelik `effectiveAssignmentOfferState` ile aynıdır: `acceptance_due_at <= requestTime` olan OPEN teklif, acil olsa da `EXPIRED` yazılır. |
| `CHANGE_REQUEST` | `id` = karar anındaki açık talep. `resolution` = bu transaction'da kapandıysa `RESCHEDULED` veya `CORRECTED` (PATCH'in kabul ettiği iki çözüm), açık kaldıysa `null`. `resolution: null` yalnız bağlamdır; düzeltme veya nedensel çözüm kanıtı değildir. Talebin sonraki sonucu kaydı değiştirmez. |
| `UNACCEPTED_PAST_START` | Kalıcı kimlik yok; kilit altında doğrulanan karar anı olgusu (an: `recovery.observedAt`). `jobVersion` = kilit altında okunan, değişiklikten önceki iş sürümü; `previousScheduledAt` = değişiklikten önceki planlanan başlangıç. C1'e episode eklenmez, sahte teklif veya talep oluşmaz. |
| `continuesOfferId` | Yalnız zincirde: öncül, yazma anında tam doğrulamadan geçen `recovery` taşıyan ve hâlâ cevaplanabilir OPEN teklif. `sources` öncülün `sources` değerinin aynısıdır. |

Yazılmayanlar: serbest metin, not, ret gerekçesi, isim, `clientActionId`,
istemciden gelen herhangi bir değer. Talep kimliği istemciden gelir ama yalnız
kilit altında doğrulandıktan sonra yazılır.

## 3. Hangi üretici yazar

| Üretici | `recovery` |
| --- | --- |
| PATCH → `REASSIGN` / `RESCHEDULE` | Kurala göre ([07](07-decisions-and-risks.md) "B'nin kesin yazma kuralı") |
| `REOFFER` | Kurala göre. Açık talep varsa `CHANGE_REQUEST` kaynağı `resolution: null` ile yazılır. Bu komut talebi çözmez. |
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
- **Şema doğrulaması SQL'de yapılır**: `v = 1`; `sources` 1–2 öğe, tekil
  `kind`, geçerli enum ve izinli alanlar. `CHANGE_REQUEST.resolution` açıkça
  JSON `null` veya geçerli bir çözüm olmalı. `OFFER`/`CHANGE_REQUEST` için
  UUID metni, zincirde farklı bir teklif UUID'si gerekir. JSON türü ve UUID
  doğrulanmadan dizi işlemi veya cast yapılmaz. Teklifin üretici nedeni
  `REASSIGN`, `RESCHEDULE` veya `REOFFER` olmalı. `role` türden ve
  `resolution`'dan türeyen değerle birebir eşleşmeli; en az bir `INTERVENED`
  veya `RESOLVED` öğe gerekir.
- **Past-start doğrulaması:** `observedAt`, `previousScheduledAt` geçerli
  zaman damgaları; `previousScheduledAt ≤ observedAt ≤ teklifin opened_at`
  (`observedAt ≤ opened_at` her kanıt için geçerlidir);
  `jobVersion` pozitif tamsayı ve işin güncel sürümünden küçük.
- **UNKNOWN:** `recovery` yok, şema bozuk, bilinmeyen sürüm veya aynı teklif
  için birden çok OPENED activity var. UNKNOWN asla takibe alınmaz.
- **Referans doğrulaması da SQL'de yapılır** (#562 P1-1). `OFFER` kaynağı aynı
  kurum ve işteki, kendisinden farklı ve `opened_at` değeri yeni teklifinkinden
  küçük bir teklif olmalı; ayrıca kanonik öncül ve gerçek satırla durum uyumu
  denetlenir ([11 §1](11-hardening-a.md), Hardening A). `CHANGE_REQUEST` kaynağı aynı kurum ve işte,
  `requested_at ≤ observedAt` olan bir talep olmalı. Ek olarak role göre gerçek
  talep satırı denetlenir (#562 P2; migration 064 alanları, yeni migration yok):
  - **`RESOLVED`:** talep `state = 'CLOSED'`; `resolution` metadata'daki
    değere eşit (`RESCHEDULED` veya `CORRECTED`); `resolved_at = observedAt`;
    zincirsiz kayıtta ayrıca `resolved_by = teklifin opened_by`. Zincirli
    kayıtta bu eşitlik ilk halka yazılırken denetlenmiştir; okuma
    özyinelemeli gezinmez (K-04), çözüm, zaman ve satır eşleşmesini yine
    doğrudan denetler. Biri uymazsa UNKNOWN.
    Örnek: metadata `RESCHEDULED` derken satır `REJECTED` ise UNKNOWN.
  - **`CONTEXT`:** talep karar anında açıktı: `state = 'OPEN'` ya da
    `state = 'CLOSED'` ve `resolved_at ≥ observedAt`. Talebin sonradan hangi
    sonuçla kapandığı bağlamı geçersiz kılmaz; `resolved_at < observedAt`
    (karar anında zaten kapalı) UNKNOWN üretir.
  `continuesOfferId` aynı kurum ve işte, daha önce açılmış ve PATCH ile geri
  çekilmiş (`WITHDRAWN`, `REASSIGNED`/`RESCHEDULED`) ve yeni teklifin doğrudan
  kanonik öncülü olan bir teklif olmalı. Öncülün
  aday depodaki tekil v1 kaydının `observedAt` ve `sources` değerleri de birebir aynı olmalı.
  Zamanın her adımda geriye gitmesi çevrimi engeller.
- **Zincir bütünlüğü (K-04):** iki ayrı garanti tanımlanır.
  - *Yazma anı:* zincir yalnız öncülün kaydı, kilit altında, okuma
    tarafıyla aynı tam doğrulamadan (şema, rol, referans, tekillik ve kendi
    doğrudan öncülü) geçerse kurulur; geçmezse yeni teklif kanıtsız kalır
    (UNKNOWN), zincir kurulmaz. Böylece her halka yazıldığı anda tüm
    zinciri tümevarımla geçerli kabul eder.
  - *Okuma anı:* her sorguda yalnız kendi kaydı, kopyalanan `sources`
    öğelerinin doğrudan referansları ve **tek adım** öncül denetlenir.
    Özyinelemeli gezinme yoktur. Daha eski bir halkadaki sonradan bozulma
    (ör. elle veri düzeltmesi, sonradan çift OPENED kaydı) okumada
    yakalanmaz; ancak gösterilen her kaynak kendi satırına karşı doğrudan
    doğrulandığı için yanlış kaynak gösterilemez. Bu sınır kabul edilmiş
    risktir ve testle sabitlenir.
- Bu kontrollerden herhangi biri geçmezse kanıt **UNKNOWN** olur. UNKNOWN iş
  takip listesine, `totalJobs` sayacına ve `nextRefreshAt` hesabına girmez.
  Doğrulama, sayaç, LIMIT ve yenileme zamanından önceki CTE'de uygulanır
  (ölçüm: [09](09-c2-storage-comparison.md)).

## 5. Neden activity metadata

- Sonuçla aynı transaction'da yazılır; transaction geri alınırsa kanıt da yok olur.
- Activity log append-only'dir; satır güncellenmez. Kanıt değişmezdir.
- Presenter `JOB_ASSIGNMENT_OFFER_OPENED` için `NONE` döner
  (`activity-presenter.ts:400`); realtime yalnız gövdesiz invalidation yollar.
  Yeni anahtar kullanıcıya sızmaz.
- `activity_job_time_idx (job_card_id, created_at, id)` iş bazlı okumayı karşılar.

## 6. Sınırlar ve yükseltme yolu

- DB seviyesinde CHECK/FK yoktur; bütünlük sunucu kodu ve testlerle korunur.
- B, C2'nin sınırlı nedensel kanıtı içindir; Connected Workflows için genel
  amaçlı bir ilişki deposu **değildir** (K-01). RESCUE-006 veya başka bir
  modül daha geniş ilişki sorgusu isterse ayrı mimari karar alınır (ör.
  tipli sütunlar veya ayrı tablo); geriye dönük doldurma bu metadata'dan
  yapılabilir.
- Sözleşme değişikliği: `intervention-center.md` §5 ve IC-14'e, `recovery`
  anahtarının "yeni correlation store" sayılmadığı açıkça yazılır.
