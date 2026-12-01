# RESCUE-005/C — 06 Test ve kabul

**Durum:** Kabul kapısı (sahip kararları [10](10-owner-decisions-2026-12-01.md)). C4, [UI-007](https://github.com/emrahozcelik/servora-med/blob/8aec9c13d57c12f26bd920de7fa78683b4f39bb0/DECISIONS.md#ui-007-screen-principles-screen-types-and-decision-form-surface), DESIGN.md ve
[zorunlu UI/UX kapısını](https://github.com/emrahozcelik/servora-med/blob/8aec9c13d57c12f26bd920de7fa78683b4f39bb0/docs/features/connected-workflows-ui-acceptance.md) uygular. Her dilim [intervention-center.md](../../features/intervention-center.md)
§7 matrisini PASS / FAIL / DEFERRED / gerekçeli N/A olarak, exact head, gerçek
komut ve sonuçlarla raporlar. Mock testler PostgreSQL transaction kanıtının,
yeşil CI görsel kabulün yerine geçmez.

## 1. IC eşlemesi

| IC | PRE (R1/R2) | C2 | C3 | C4-a Geçmiş | C4-b Yanıt beklenenler |
| --- | --- | --- | --- | --- | --- |
| IC-01 kaynak eşliği | ✓ kanonik son teklif | ✓ anlık görüntü = kuyruk üyeliği | ✓ ortak aktif ifadesi | — | — |
| IC-02 benzersiz sayım | — | — | ✓ `totalJobs` | ✓ kayıt sayısı | ✓ sayaçlar toplanmaz |
| IC-03 risk sırası | regresyon | regresyon | N/A (risk kullanılmaz) + regresyon | N/A | N/A |
| IC-04 PG performans | — | yazma yolu ek okuma ölçümü | ✓ EXPLAIN | ✓ (C4-D02 kabul, K-07) | — |
| IC-05 sayfalama/bayat | — | — | ✓ | ✓ | ✓ |
| IC-06 zaman/yenileme | — | — | ✓ ms tavanı | ✓ yalnız etkin görünüm | ✓ tek otomatik okuma |
| IC-07 yetki/tenant | — | ✓ | ✓ | ✓ | ✓ |
| IC-08 modüller kapalı, uç nokta sırası, OVR | regresyon | ✓ uç nokta/OVR değişmez | ✓ | ✓ | ✓ |
| IC-09 aktif UX regresyonu | — | — | — | ✓ | ✓ |
| IC-10 detay/form/receipt | — | ✓ drawer akışları | — | ✓ | ✓ |
| IC-11 yedi mod görsel | — | — | — | ✓ | ✓ |
| IC-12 nedensellik, çift üyelik yok | — | ✓ | ✓ | — | ✓ |
| IC-13 geçmiş | ✓ C1 regresyonu | ✓ C1 regresyonu | — | ✓ | — |
| IC-14 regresyon, belge = kod | ✓ | ✓ + §5 maddesi | ✓ | ✓ | ✓ |

## 2. PRE — R1 ve R2

- R1: Kilit altında tek bir `acceptedAt = nextAssignmentOfferOpenedAt(requestTime, latest.openedAt)`
  hesaplanır. Bu değer hem yanıtlanan teklifin `proposal_accepted_at` alanına hem
  de yeni `PROPOSAL_ACCEPTED` teklifinin `opened_at`/`closed_at` alanlarına ve
  `acceptance_due_at` tabanına yazılır. Böylece C1'in halef bağlantı koşulu
  `s.opened_at = p.proposal_accepted_at` (`intervention-history-repository.ts:282`)
  korunur. Eşit saat ve geri kalan saat senaryolarında yeni teklif kanonik son
  olmalı ve C1 geçmişi doğrulanmış `successorOfferId` değerini null olmadan döndürmelidir.
  `acceptedAt` yalnız teklif sıralama zamanıdır. İşin iş anlamı taşıyan
  zamanları değişmez: `scheduled_at`/`scheduled_ends_at` önerilen aralığın
  aynısı, `job.accepted_at`, öneri süresi kontrolü, takvim revizyonu ve
  erken başlama iptali `requestTime` kullanır. Test, normal saatte
  `acceptedAt = requestTime` olduğunu, eşitlik/geri saatte farkın öncülün
  `opened_at + 1 ms` sınırını aşmadığını ve planlanan başlangıcın
  değişmediğini doğrular.
- R2: offboarding teklifi, ileri tarihli öncül varken kanonik son olur; sonraki
  PATCH/REOFFER 23505 vermez. Geri çekme yalnız doğrulanmış hedef OPEN teklife
  uygulanır. Aynı işte başka personele ait beklenmedik OPEN varsa transaction
  kontrollü biçimde durur; başka teklif çekilmez veya 23505 yayılmaz.
- Sahte saat ile deterministik; 005/A kuyruk ve C1 geçmiş testleri geçer.
- PRE-1 ve PRE-2 **iki ayrı küçük PR**'dır (K-05); her biri kendi kabulünü taşır.

## 3. C2 (PostgreSQL)

[03 §6](03-c2-transaction-contract.md) listesinin tamamı.

C2 testleri ayrıca CTX-1…CTX-5'in yazma tarafını ayrı ayrı sabitler:

Ortak sözleşme; sahibi [03 §3a](03-c2-transaction-contract.md#3a-bağlam-ve-zincir-sözleşmesi). Değişiklik yalnız orada yapılır ve bu kopyalar aynı PR'da eşitlenir.

| ID | Senaryo | Sonuç |
| --- | --- | --- |
| CTX-1 | Yalnız `CONTEXT` (açık talep, çözülmedi), geçerli önceki kanıt yok | `recovery` yazılmaz. Teklif, talep sonradan kapansa da Yanıt beklenenlere girmez. |
| CTX-2 | Yalnız `CONTEXT`, geçerli önceki zincir var | Zincir korunur: yeni teklif `continuesOfferId` ile öncülün `observedAt` ve `sources` değerini aynen taşır. Açık talep yeni kanıta eklenmez. |
| CTX-3 | Geçerli zincir var, açık talep devam ediyor | İş **Müdahale gerekenler**'de kalır (açık talep aktif üyeliktir); Yanıt beklenenlerde görünmez. |
| CTX-4 | Açık talep ayrı bir komutla kapanır (sonucu ne olursa olsun), iş terminal değil ve teklif hâlâ uygun | **Yanıt beklenenler**'e döner; kanıt değişmez. Talep iptal ile kapanıp iş iptal olursa uygun değildir. |
| CTX-5 | Yeni talep aynı işlemde (`RESCHEDULED`/`CORRECTED`) çözülür | Yeni nedensel kaynak oluşur: `role: RESOLVED`; zincir kurulmaz, yeni `observedAt` yazılır. |

## 4. C3 (PostgreSQL + rota)

- Üyelik: [04 §2](04-c3-tracking-architecture.md) yaşam döngüsü tablosunun her
  satırı ayrı test. Atanan uyuşmazlığı, deadline geçmişken canlı 049
  rezervasyonu, iki OPENED activity, bozuk veya bilinmeyen sürüm, eksik veya
  başka iş/kuruma ait referans ve uyuşmayan zincir takip ile tüm sayaçlardan
  dışlanır. Deadline öncesinde verilen bir rezervasyon, teklif henüz açık ve
  zamanındaysa tek başına takip üyeliğini değiştirmez.
- CTX-1…CTX-5'in okuma tarafı: her satır uçtan uca ayrı test (aynı fixture'da
  aktif kuyruk ve takip uç noktası birlikte okunur).
- `RESOLVED` satır eşleşmesi: metadata `RESCHEDULED` iken talep `REJECTED`,
  farklı `resolved_at`, açık talep veya (zincirsiz) farklı `resolved_by` →
  UNKNOWN. `CONTEXT`: talep sonradan herhangi bir sonuçla kapanınca geçerli
  kalır; karar anından önce kapanmış talep → UNKNOWN.
- Roller ve C3-S3: yalnız `CONTEXT` taşıyan kanıt üyelik üretmez; yalnız
  past-start kaynaklı, ileri zamana alınmış acil olmayan teklif girer;
  past-start alanları (`recovery.observedAt`, `jobVersion`, `previousScheduledAt`)
  sıralama ve tutarlılık kontrollerinden geçmezse UNKNOWN.
- Zincir: tek adım okuma; üç halkalı zincirde en eski halkanın sonradan
  bozulması gösterilen kaynakları değiştirmez (kabul edilen sınır, K-04).
- Aktif/geçmiş anlamı: deadline'ı geçmiş canlı 049 rezervasyonlu teklif aktif
  kuyrukta görünür, C1'de EXPIRED episode'u yoktur.
- Ayrışma: aynı fixture'da iki uç nokta; hiçbir iş ikisinde birden yok.
- Sayfalama: değişmeyen veride boşluk/çift yok; geçersiz, süresi dolmuş, başka
  tenant'a ait cursor reddi; mikrosaniye sıra anahtarı.
- `nextRefreshAt`: mikrosaniyeli son zamanda tavan; boş listede null; döngü yok.
- Yetki: ADMIN/MANAGER 200, STAFF 403, tenant izolasyonu, rota önceliği, `no-store`.
- Regresyon: `intervention-queue-postgres` (ortak ifade çıkarımı) değişmeden geçer.
- Performans: 1.200 / 12.000 iş; çok geçmiş müdahale + az bekleyen; ilk ve devam
  sayfası; `EXPLAIN (ANALYZE, BUFFERS)`. İndeks yalnız ölçümle.

## 5. C4 (web + görsel)

- Bileşen/hook: URL ↔ görünüm; yayında olmayan görünüm aktif görünüme düşer;
  yalnız etkin görünüm okur (gizli görünüm sorgu/zamanlayıcı üretmez); geri dönüş
  kaydı yalnız aynı görünümde uygulanır; Geçmiş hedefi `(sourceKind, sourceId)`;
  boş liste/ilk sayfada olmayan hedefte odak yedeği; görünüm değişince devam
  isteği iptal.
- Geçmiş: Uygula olmadan istek yok; hazır seçimler saat dilimi gelene kadar
  pasif; 31 gün ve ters aralık hataları; aktör türü ayrımı (§6); "Karar:"
  satırı yalnız PROPOSAL_ACCEPTED'da.
- C4-D02 (kabul, K-07): pasif kullanıcı/müşteri, arşiv, merge edilmiş veya
  erişim dışı kayıt, eksik aktör, başka tenant, sayım/cursor paritesi ve N+1
  kontrolü. Tarihsel aktör güncel sorumlu ile yer değiştirmez.
- Sekme seçici: 320 px / %200 metinde sarma; ok tuşu + Enter/Space ile görünüm değişimi.
- **Görsel kanıt** (kabul kapısı): yedi AppShell modu, gerçek uygulama girişi ve
  üretim stilleri; 005/B kabul ekranlarıyla aynı ayarlarda karşılaştırma ve Jobs
  paneli taban çizgisinin korunması; açık tarih tekerleği, tarih doğrulama hatası,
  boş, bayat, hata, devam sayfası ve erişim kaybı; 44 px ve yatay taşma ölçümü.
  Kaynak SHA, kaynak dosya hash'leri, commit edilmemiş fark, runner/komut,
  mock'lanan servisler, emülasyon sınırları ve ek ekran görüntülerinin arşiv
  durumu kaydedilir.
- **MF-01–14, R-A ve UI-F:** her uygulanabilir satır ayrı ayrı
  PASS/FAIL/DEFERRED/gerekçeli N/A (005/B kanıtı emsal).
- **Bağımsız inceleme:** UI dilimlerinde hem kaynak/sözleşme incelemesi **hem**
  bağımsız görsel inceleme.

## 6. Geçmiş sonuç etiketleri ve aktör türü

Her etiket metin + `SignalGlyph` ikonu + ton taşır. Gösterilen kişi her zaman
C1'in `closedByUserId` / `managerResolution` alanlarından gelir.

| `outcomeCode` (+ koşul) | Etiket | Aktör türü | Ton |
| --- | --- | --- | --- |
| OFFER_DECLINED | Teklif reddedildi | Personel yanıtı | Delay Amber |
| OFFER_RELEASED | İş geri bırakıldı | Personel yanıtı | Delay Amber |
| OFFER_EXPIRED | Yanıt süresi doldu | Sistem (kişi gösterilmez) | Delay Amber |
| OFFER_PLANNED_WINDOW_PASSED | Planlanan zaman geçti | Sistem; `closedByUserId` varsa "Açan: …" | Delay Amber |
| OFFER_WITHDRAWN_AFTER_DEADLINE / OFFER_URGENT_WITHDRAWN, `closeReason` REASSIGNED / RESCHEDULED | Süre dolduktan sonra / acil teklif geri çekildi | Yönetici kararı | Nötr |
| aynı, `closeReason` CANCELLED | … iş iptal edilince | İşlem sonucu (iptal) | Nötr-muted |
| aynı, `closeReason` INVALIDATED | … iş geçersiz kılınınca | İşlem sonucu (geçersiz kılma) | Nötr-muted |
| aynı, `closeReason` OFFBOARDING_TRANSFER | … personel devri sırasında | İşlem sonucu (personel devri) | Nötr-muted |
| REQUEST_CLOSED_BY_CANCELLATION | Talep, iş iptal edilince kapandı | İşlem sonucu (iptal; personel de olabilir) | Nötr-muted |
| REQUEST_CORRECTION_RECORDED | Düzeltme kaydedildi | Yönetici kararı | Nötr |
| REQUEST_RESCHEDULE_RECORDED | Yeni zaman kaydedildi | Yönetici kararı | Nötr |
| REQUEST_LINK_RECORDED | Bağlantılı iş kaydedildi | Yönetici kararı | Nötr |
| REQUEST_REJECTED | Talep reddedildi | Yönetici kararı | Nötr |
| REQUEST_SUPERSEDED | Talep geçersiz kaldı | İşlem sonucu (onay / geçersiz kılma) | Nötr-muted |
| REQUEST_ACKNOWLEDGED | Talep alındı (düzeltme yok) | Yönetici kararı | Nötr |

Yeşil "başarı" tonu geçmişte kullanılmaz; hiçbir satır başarılı kurtarma iddiası
taşımaz. Alan boşsa kişi "Kayıtlı değil". JOB-012 için ek satır:
"Karar: Önerilen zaman onaylandı · <kişi>".

## 7. Erteleme kuralı

C'nin herhangi bir parçası ertelenirse (ör. C4-a yayında, C2/C3/C4-b değil),
`intervention-center.md`'ye **DEFERRED** olarak ve eksik işlevle birlikte yazılır;
RESCUE-005 tamamlandı sayılmaz.
