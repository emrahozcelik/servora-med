# RESCUE-005/C — 04 C3 takip edilenler

**Durum:** C2 seçenek B üzerine; kapsam ve sıralama kararları [10](10-owner-decisions-2026-12-01.md) içinde. Uygulama HOLD.
Bağımsız eleştiri: [03b](03b-design-critic-raw.md) bu sürüme işlendi.

## 1. Tanım

**Takip edilen iş:** yönetici kararı verildi, kararın açtığı teklif personelin
yanıtını bekliyor ve iş başka bir yönetici kararı gerektirmiyor. Yeni yaşam
döngüsü durumu yoktur; mevcut kayıtlardan türetilen salt okunur bir listedir.

## 2. Üyelik (C3-D01)

Bir iş, aşağıdakilerin **hepsi** aynı snapshot'ta doğruysa takiptedir:

1. `job.status = 'NEW'`, `job.type IN ('PRODUCT_DELIVERY', 'SALES_MEETING')`,
   iş organizasyona ait (005/A ve C1 gibi iş/demo ayrımı yapılmaz).
2. Kanonik son teklif `OPEN`, `urgent_reason IS NULL`,
   `isfinite(acceptance_due_at)` ve `acceptance_due_at > evaluatedAt`.
3. **Teklif, işin şu anki atananına ait:** `latest.assignee_user_id = job.assigned_to`.
   Uyuşmazlık (yalnız atama penceresi bayrağı kapalıyken yapılan yeniden atamada
   oluşabilir) takibe alınmaz; aksi halde yanıt yanlış kişiden bekleniyor görünür.
4. O teklifin **tekil** `JOB_ASSIGNMENT_OFFER_OPENED` activity'si SQL'de doğrulanmış
   geçerli bir `recovery` taşıyor ve en az bir kaynağın rolü `INTERVENED` veya
   `RESOLVED`. Yalnız `CONTEXT` taşıyan kanıt üyelik üretmez. Kaynaklar ve
   varsa zincir doğrulanır; UNKNOWN listeye, sayaca veya yenileme sınırına
   girmez ([02 §4](02-c2-storage-architecture.md)).
5. İş aktif kuyrukta **değil**: 005/A'nın üyelik ifadesi
   (`offer_case OR past_start_case OR open request`) yanlış.

Madde 5, aktif kuyruğun SQL'inden **ortak bir parça** olarak alınır; kopyalanmaz.
Bu, bir işin aynı anda iki listede ana kayıt olmasını sunucuda imkânsız kılar
(madde 2 zaten `offer_case`'i dışlar; madde 5 açık talebi ve past-start'ı dışlar).
Kabul süresi dolmuş ama canlı 049 rezervasyonu olan teklif, 005/A kuyruğu bu
koruyucuyu kullanmadığı için aktifte kalır; takip de onu dışlar. Ayrışma korunur.
Aktif kuyrukta görünmek kesinleşmiş bir süre dolması olayı anlamına gelmez; C1
geçmişi yalnız kalıcı kapanışı gösterir. Bu anlam farkı korunur ve testle sabitlenir.

### Yaşam döngüsü

| Olay | Takip |
| --- | --- |
| Kanıtlı müdahale, acil olmayan zamanında teklif | Girer |
| Rutin ilk teklif / recovery'siz teklif (UNKNOWN) | Girmez |
| Acil halef | Girmez; aktif kalır |
| Personel kabul eder | Çıkar (teklif ACCEPTED) |
| Personel reddeder / bırakır | Çıkar → aktif (yeni vaka) |
| Kabul süresi dolar (worker çalışmasa da) | Çıkar → aktif (madde 2, `evaluatedAt` ile) |
| Yeni açık talep | Çıkar → aktif (madde 5); talep kapanınca, teklif hâlâ uygunsa geri girer |
| Takipteki teklif PATCH ile değişir | Zincir (`continuesOfferId`) ile kalır |
| İş iptal / geçersiz kılma | Çıkar (teklif WITHDRAWN, iş terminal) |
| JOB-012 onayı | Girmez (teklif ACCEPTED doğar) |
| Offboarding devri | Girmez (C3-S1, K-06) |
| Yalnız geçmiş başlangıç kaynaklı müdahale, ileri zamana alınıp acil olmayan teklif açıldı | Girer (C3-S3 kapsamda, K-02) |
| Açık talep varken talep çözülmeden yeni teklif (yalnız `CONTEXT`) | Girmez; zincirdeyse öncül kaynaklarıyla kalır |

### Bağlam ve zincir (CTX)

Ortak sözleşme; sahibi [03 §3a](03-c2-transaction-contract.md#3a-bağlam-ve-zincir-sözleşmesi). Değişiklik yalnız orada yapılır ve bu kopyalar aynı PR'da eşitlenir.

| ID | Senaryo | Sonuç |
| --- | --- | --- |
| CTX-1 | Yalnız `CONTEXT` (açık talep, çözülmedi), geçerli önceki kanıt yok | `recovery` yazılmaz. Teklif, talep sonradan kapansa da Yanıt beklenenlere girmez. |
| CTX-2 | Yalnız `CONTEXT`, geçerli önceki zincir var | Zincir korunur: yeni teklif `continuesOfferId` ile öncülün `observedAt` ve `sources` değerini aynen taşır. Açık talep yeni kanıta eklenmez. |
| CTX-3 | Geçerli zincir var, açık talep devam ediyor | İş **Müdahale gerekenler**'de kalır (açık talep aktif üyeliktir); Yanıt beklenenlerde görünmez. |
| CTX-4 | Açık talep ayrı bir komutla kapanır (sonucu ne olursa olsun), iş terminal değil ve teklif hâlâ uygun | **Yanıt beklenenler**'e döner; kanıt değişmez. Talep iptal ile kapanıp iş iptal olursa uygun değildir. |
| CTX-5 | Yeni talep aynı işlemde (`RESCHEDULED`/`CORRECTED`) çözülür | Yeni nedensel kaynak oluşur: `role: RESOLVED`; zincir kurulmaz, yeni `observedAt` yazılır. |

Geçen zaman bir işi takibe **sokmaz**; yalnız yazma işlemleri sokar. Zaman
yalnızca çıkarır (kabul süresinin dolması).

## 3. API (aday)

`GET /api/job-cards/interventions/tracking` — statik rota, job detayından önce.

- ADMIN/MANAGER; STAFF 403. Organizasyon kapsamı her istekte.
- Sorgu: `limit` 1–100 (varsayılan 25), `cursor`. Filtre yok (tek görünüm).
- Yanıt: `evaluatedAt`, `totalJobs`, `items`, `nextCursor`, `nextRefreshAt`.
- Öğe:

```json
{
  "jobCardId": "…", "jobType": "PRODUCT_DELIVERY", "title": "…", "priority": "normal",
  "customer": { "id": "…", "name": "…" },
  "assignee": { "id": "…", "name": "…", "active": true },
  "scheduledAt": "…", "scheduledEndsAt": null,
  "offer": { "id": "…", "openedAt": "…", "openedReason": "REASSIGN",
             "openedByUserId": "…", "acceptanceDueAt": "…" },
  "recovery": {
    "sources": [ { "kind": "OFFER", "role": "INTERVENED", "id": "…", "state": "DECLINED" } ],
    "continuesOfferId": null
  }
}
```

  İsim alanları 005/A kuyruğuyla aynı emsali izler. Müşteri ve planlanan
  bitiş alanları nullable'dır. Ret gerekçesi, notlar ve
  serbest metin dahil edilmez; ayrıntı iş detayındadır.
- `Cache-Control: private, no-store`.

## 4. Sıralama (C3-D02)

| Seçenek | Uygunluk |
| --- | --- |
| **En yakın kabul süresi önce** (öneri) | Takibin amacı "hangi yanıt yakında gecikir". Acil olmayan teklifte süre ≤ başlangıç − 60 dk olduğundan risk sırası büyük ölçüde bununla aynıdır. |
| En eski bekleyen müdahale önce | Yaşlanmayı gösterir ama yaklaşan son zamanı gizler. |
| JOB-015 risk sırası | Takipteki işlerde risk neredeyse hep NORMAL/WATCH; ayırt edici değil. |

Tam sıra anahtarı: `acceptance_due_at ASC, offer.opened_at ASC, job.id ASC`
(hiçbiri NULL olamaz). Aktif kuyruğun JOB-015 sıralaması değişmez.

## 5. Cursor ve yenileme (C3-D04)

- A/B ve C1 deseni aynen: imzalı, 15 dk ömürlü, tenant + sıralama sürümü +
  `evaluatedAt` + tam sıra anahtarı bağlı; ayrı HMAC alanı
  (`job-intervention-tracking`). Yeni altyapı yok.
- Cursor zaman damgaları `to_char(... AT TIME ZONE 'UTC', '…HH24:MI:SS.US"Z"')`
  ile mikrosaniye hassasiyetinde imzalanır (005/A, C1 emsali); JS `Date`
  üzerinden kırpılmaz.
- `nextRefreshAt` = takipteki tekliflerin `isfinite` ve kesin gelecekteki en
  erken `acceptance_due_at` değeri, **005/A'nın milisaniye tavanıyla**
  (`date_trunc('milliseconds', at) + 1 ms`, tam milisaniye değilse). Tavan
  olmazsa mikrosaniyeli bir son zaman sonsuz yenileme döngüsü üretir. Zamanla
  giren üye olmadığından ek sınır gerekmez.
- İstemci 005/B davranışını aynen izler: ilgili realtime olayı (teklif
  kabul/ret/bırakma/süre, talep açılış/çözüm, iş güncelleme/iptal) listeyi
  bayat işaretler, devam isteklerini geçersiz kılar ve **Listeyi yenile**
  gösterir. Otomatik ilk sayfa okuması yalnız yeniden bağlanma, görünür olma
  ve bilinen sınırda yapılır; cursor süresi dolunca ilk sayfa istenir.

## 6. Sayaçlar ve snapshot'lar (C3-D03)

Aktif, takip ve geçmiş üç ayrı istek ve üç ayrı snapshot'tır. Her yanıt kendi
içinde tutarlıdır. Karar (K-06): **ortak snapshot kurma**; her sayaç kendi listesinin
`evaluatedAt` değerini taşır ve toplanmaz. Bir olay sonrası listeler kısa süre
farklı anları gösterebilir; bayat işareti ve ilk sayfa okuması bunu kapatır.
Alternatif (aktif yanıtına `awaitingAcceptanceJobs` sayacı eklemek) JOB-016
API'sini değiştirir; gerekmedikçe önerilmez.

## 7. Sorgu planı

```
candidates = job_cards (org, status = 'NEW', type ∈ teklif türleri)
  ⋈ kanonik son teklif (LATERAL, mevcut yardımcı, açık columns listesi:
     id, assignee_user_id, state, urgent_reason, acceptance_due_at,
     opened_at, opened_reason, opened_by)
  WHERE latest OPEN ∧ urgent IS NULL ∧ isfinite(due) ∧ due > evaluatedAt
  ∧ latest.assignee_user_id = j.assigned_to
  ∧ NOT aktif-üyelik(ortak ifade)
  ⋈ LATERAL (SELECT count(*), (array_agg(a.metadata->'recovery'))[1]
             FROM job_card_activity_logs a
             WHERE a.organization_id = j.organization_id ∧ a.job_card_id = j.id
               ∧ a.event_type = 'JOB_ASSIGNMENT_OFFER_OPENED'
               ∧ a.metadata->>'offerId' = latest.id::text)  -- activity_job_time_idx
  WHERE count = 1 ∧ recovery SQL tür, referans ve zincir doğrulamasından geçer
```

Aday küme yalnız zamanında OPEN teklifi olan NEW işleri içerir. Karşılaştırmalı
prototip planları [09](09-c2-storage-comparison.md) içindedir. Uygulamanın gerçek
projeksiyonu ve sorgusu IC-04 kapsamında yeniden ölçülür. Gerekirse indeks ayrı
migration ve sahip kararıdır.

C3 uygulamasının [PostgreSQL kabul kaydı ve IC-04 ölçümü](../../evidence/rescue-005c3-tracking/README.md).

## 8. Ön koşullar

- C2 (yazma tarafı) yayında olmalı; öncesi tüm teklifler UNKNOWN'dır.
- R1/R2 düzeltmeleri (07 C2-PRE): takip, kanonik son teklifin doğru olmasına dayanır.
- Geçiş: C2 yayınından sonra, yayın öncesi açılmış tekliflerin hepsi kapanana
  kadar liste eksiktir. C4 bunu açıkça belirtir veya C3 o tarihten sonra açılır.
