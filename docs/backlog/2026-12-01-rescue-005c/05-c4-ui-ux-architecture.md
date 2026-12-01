# RESCUE-005/C — 05 C4 birleşik arayüz

**Durum:** Sahip kararları [10](10-owner-decisions-2026-12-01.md) K-06/K-07 ile işlendi. Uygulama HOLD. Okunan sözleşmeler: `DECISIONS.md` UI-001, UI-007,
`DESIGN.md`, `PRODUCT.md`, [UI/UX kabul kapısı](https://github.com/emrahozcelik/servora-med/blob/8aec9c13d57c12f26bd920de7fa78683b4f39bb0/docs/features/connected-workflows-ui-acceptance.md),
[intervention-center.md](../../features/intervention-center.md) §4. Temel: 005/B
`web/src/jobs/InterventionCenterPage.tsx` ve `useInterventionQueue.ts`.
Bağımsız eleştiri: [05b](05b-ui-critic-raw.md) bu sürüme işlendi.

## 1. Bilgi mimarisi (C4-D01)

Tek rota `/jobs/interventions`, tek rota kimliği (`route-identity.ts`
`interventions`). Yeni modül, uygulama veya menü öğesi yok.

| Görünüm | Kaynak | Soru |
| --- | --- | --- |
| **Müdahale gerekenler** (varsayılan) | 005/A `GET /interventions` | Şimdi hangi işe karar vermeliyim? |
| **Yanıt beklenenler** | C3 `GET /interventions/tracking` | Kararım hangi personelin yanıtını bekliyor? |
| **Geçmiş** | C1 `GET /interventions/history` | Seçili günlerde hangi kaynak olayları kapandı? |

- **Durum URL'dedir:** `?view=tracking|history`; Geçmiş için ayrıca `filter`,
  `fromDate`, `toDate` (raporlardaki `report-search.ts` deseni). Doğrudan bağlantı,
  yenileme ve geri dönüş aynı görünümü ve aralığı açar. DESIGN.md'ye göre sekmeler
  sayfa kompozisyonudur, rota metadata'sı değildir; emsal: Yedekleme sayfası
  `SettingsTabs` + `?section=` (`BackupRecoveryPage.tsx`).
- **Bilinmeyen veya henüz yayında olmayan görünüm** (`?view=tracking`, C4-b öncesi)
  aktif görünüme düşer; boş/yer tutucu sekme gösterilmez.
- **Seçici:** link tabanlı `SettingsTabs`. Uygulamada iki açık iş ölçülür ve
  kanıtlanır: (1) 320 px ve %200 metinde sekmeler taşma menüsüne düşmeden
  sarılır (`.servora-settings-tabs` CSS genişletmesi); (2) klavyede
  `role="tab"` üzerinde ok tuşu + Enter/Space gerçekten görünüm değiştirir
  (bugün iç `<a>` bağlantısına ayrıca Tab ile gelmek gerekiyor olabilir).
  005/B'den kalan kullanılmayan `.intervention-view-tabs` CSS'i kaldırılır.
- **Sekme adı:** "Yanıt beklenenler" (kabul, K-06). Gerekçe: DESIGN.md'de `Takip`
  rozeti **takip sürekliliğini** (başka bir kartın takibinden doğan iş) işaret
  eder ve uygulamada birçok ekranda görünür; "Takip edilenler" bununla karışır.
  Bu, `intervention-center.md` §4'ün açık değişikliğidir (bkz. 08 §4).
- Overview, Calendar ve Messaging kapalıyken üç görünüm de çalışır (IC-08).

### Özet ve yükleme (lazy)

- **Yalnız görünür görünüm okunur.** Açılışta, geri dönüşte, realtime
  uzlaştırmasında, 60 sn yedek okumada ve `nextRefreshAt` sınırında yalnız
  etkin görünümün hook'u çalışır. Görünmeyen görünümler arka planda sorgu,
  zamanlayıcı veya sınır okuması üretmez. Böylece 005/B'nin "tek otomatik okuma"
  kuralı (IC-06) ve C1 maliyeti korunur.
- Özet şeridi etkin görünümün kendi sayaçlarını gösterir (005/B'nin bugünkü
  yaklaşımı). Ziyaret edilmiş diğer görünümlerin son bilinen sayıları sekme
  etiketinde gösterilebilir; realtime olayından sonra "güncel değil" olarak
  işaretlenir ve o sekme açılınca yenilenir. Sayılar asla toplanmaz.
- §4 konseptindeki tek satırda üç sayaç bu nedenle **değiştirilir**; ayrıca
  "Sonuçlanan" yerine "Geçmiş: N kayıt · tarih aralığı" (kayıt = episode, iş
  değildir). Bu da §4 değişikliğidir (08 §4).

## 2. Müdahale gerekenler

005/B aynen korunur: filtreler, sayaçlar, risk ve öncelik ayrımı, kart düzeni,
`İşi incele`, bayat/yenile, geri dönüş. C4 bu görünümün verisini değiştirmez.
"Önceki müdahale" satırı JOB-016 DTO değişikliği gerektirdiği için C kapsamı
dışındadır (ertelenmiş, ayrı karar).

## 3. Yanıt beklenenler (C4-b)

Tek sütun liste kartı (005/B kart ailesi), sunucu sırasında (en yakın kabul süresi önce):

```
┌──────────────────────────────────────────────────────────┐
│ ◷ Yanıt bekleniyor                      Kayıtlı öncelik: Normal │
│ Ürün teslimatı — Örnek Diş Kliniği                          │
│ Implant seti teslimi                                        │
│ Personel: Personel A · Planlanan: 2 Ara 14.00–15.00          │
│ Yanıt için son zaman: 2 Ara 13.00 · 2 saat 10 dakika kaldı   │
│ Önceki durum: Teklif reddedildi → Yeni personel atandı       │
│ [İşi incele]                                                │
└──────────────────────────────────────────────────────────┘
```

- Durum: Information Blue + ikon + "Yanıt bekleniyor". Yeşil yok (sonuç yok).
- Kalan süre `formatDurationDeltaMs` (`web/src/ui/duration.ts`) ile, sunucunun
  `evaluatedAt` değerine göre bir kez; canlı geri sayım yok.
- **"Önceki durum" etiketleri** (`recovery.sources` + `offer.openedReason`):

| Kaynak | Etiket |
| --- | --- |
| OFFER `DECLINED` / `RELEASED` | Teklif reddedildi / İş geri bırakıldı |
| OFFER `EXPIRED` | Yanıt süresi doldu |
| OFFER `WITHDRAWN_PLANNED_WINDOW_PASSED` | Planlanan zaman geçmişti |
| OFFER `OPEN_URGENT` | Acil teklif yanıtlanmamıştı |
| CHANGE_REQUEST, `role: RESOLVED` | Personel talebi çözüldü (yeni zaman / düzeltme) |
| CHANGE_REQUEST, `role: CONTEXT` | Müdahale sırasında açık personel talebi vardı (bu kararla çözülmedi) |
| UNACCEPTED_PAST_START | Kabul edilmeden başlangıç geçmişti (önceki plan: `previousScheduledAt`) |

  `CONTEXT` öğesi ayrı, nötr ve ikincil satırda gösterilir; "→ karar" okuna
  bağlanmaz ve neden-sonuç cümlesi kurmaz.

  | `openedReason` | Karar |
  | --- | --- |
  | REOFFER | Teklif yeniden gönderildi |
  | REASSIGN | Yeni personel atandı |
  | RESCHEDULE | Yeni zaman verildi |

  Birden çok kaynak "·" ile ayrılır. Zincirde "· önceki müdahale yeniden
  düzenlendi" eklenir. Ret gerekçesi ve serbest metin yok.
- Kalıcı tek satır not: "Yalnız kaydı tutulan müdahaleler listelenir."
  Boş durum (`EmptyState`): "Yanıt bekleyen müdahale yok."
- Tek birincil eylem: `İşi incele`. Liste üzerinde karar veya yıkıcı eylem yok.

## 4. Geçmiş (C4-a)

C1 sözleşmesi temel alınır.

- **Tarih aralığı formu**, raporlardaki `report-shell.tsx` deseniyle:
  iki `WheelDateTimeField` (date modu, `max` = kuruluş saat diliminde bugün),
  `Bugün / 7 gün / 31 gün` hazır seçimleri + `Özel aralık`, ve açık **Uygula**
  düğmesi (ara düzenlemelerde istek gitmez). Hazır seçimler C1'in döndürdüğü
  `range.timeZone` gelene kadar pasiftir; saat dilimi etiketi görünür.
  Dar ekranda segment kontrolü `responsiveVertical` ile dikeyleşir.
- Filtre: `Tümü / Teklifler / Personel talepleri`.
- Liste: olay zamanına göre yeni → eski; her satır bir kayıt (episode).
  Zamanlar **tarih + saat** olarak, kuruluş saat diliminde gösterilir.

```
2 Ara 12.03 · ◆ Teklif reddedildi                   Personel yanıtı
Ürün teslimatı — Örnek Diş Kliniği
Kaynak: 2 Ara 11.40'ta açılan teklif
Karar: Önerilen zaman onaylandı · Yönetici B
[İşin güncel durumunu aç]

1 Ara 16.20 · ◆ Talep alındı (düzeltme yok)        Yönetici kararı
Satış görüşmesi — Örnek Klinik
Kaynak: 1 Ara 09.05 personel talebi (Program çakışması)
[İşin güncel durumunu aç]
```

- Her sonuç etiketi **metin + durum ikonu (`SignalGlyph`) + anlamlı ton** taşır.
  Etiket ve aktör türü tablosu: [06 §6](06-test-and-acceptance.md).
- "Karar:" satırı yalnız `managerResolution.kind = PROPOSAL_ACCEPTED` için
  gösterilir; talep satırlarında `outcomeCode` zaten kararı söyler, tekrar edilmez.
  `successorOfferId` gösterilmez (iş detayında görünür). `linkedJobCardId`
  doluysa ikincil bağlantı: "Bağlantılı işi aç" (yerine geçme iddiası yok).
- Zaman alanları ayrı ve etiketli: olay, kaynak vaka, fiziksel kapanış (farklıysa).
- Bilinmeyen aktör veya bağ: "Kayıtlı değil" (nötr). Sistem kapanışlarında
  (süre dolması) kişi satırı hiç gösterilmez.
- Satır bağlantısı ikincil düğme/link stilindedir; 25 satırlık okuma listesinde
  birincil mavi CTA çoğaltılmaz.

### İsim ve iş bağlamı (C4-D02)

C1 DTO'su isim, başlık ve müşteri içermez (bilerek; `intervention-history.md`).
`web/` içinde bunları güvenle çözen ortak bir istemci mekanizması yoktur.

| Seçenek | Değerlendirme |
| --- | --- |
| Satır başına iş detayı okumak | N+1; yasak. |
| İstemcide personel/müşteri listelerinden çözmek | Pasif personel, yetki ve sayfalama tutarsızlığı. |
| **C1 projeksiyonunu genişletmek** (kabul, K-07) | 005/A emsaliyle tenant ve okuma yetkisine bağlı minimal toplu projeksiyon, aynı sayfa snapshot'ı ve N+1 yok. İzinli alanlar aşağıda. C4-a PR'ı C1 sözleşmesini (`intervention-history.md`, API taslağı) günceller ve IC-04'ü ölçer. |

- `title`, müşteri `{id,name}`, teklifin kayıtlı atananı `{id,name,active}`
  ve olay/karar aktörü `{id,name,active}` için **güncel** yetkili kayıttan
  okuma önerilir. Aktör ve atanan kimliği tarihsel kaynaktan gelir. İşin yeni
  sorumlusu veya güncel kullanıcı rolü eski olaya atanmaz. Görünüm güncel
  iş bağlamını tarihsel olay ve karar olgularından ayırır.
- Okunabilen pasif kullanıcı adı “Pasif” bilgisiyle gösterilir. Okunabilen
  pasif müşteri adı mevcut durum etiketiyle gösterilir. Arşivde/merge olmuş,
  silinmiş veya erişilemeyen kayıtta ilgili zenginleştirme `null` kalır.
  Eski müşteri yerine başka kaydın adı tahmin edilmez. İlişkili alan yoksa
  gösterim atlanır veya “Kayıtlı değil” denir. İşin başlığı alınamıyorsa
  yetkili C1 olay satırı kalır ve iş türü gösterilir. Erişilemeyen hedefe
  detay bağlantısı verilmez. Doğrudan URL için mevcut 403/404 korunur.
- Join'ler sayfa sınırından sonra, aynı tenant ve görünürlük koşulunda çalışır.
  Episode üyeliği, sayım, sıralama ve cursor değişmez. Notlar, açıklamalar, ret
  metni, ham activity ve `clientActionId` projeksiyona girmez. Güncel isimler
  tarihsel olgu gibi sunulmaz: satırda "güncel kayıt" bağlamı tarihsel olay
  satırından görsel ve metin olarak ayrıdır; testler yeni alanların episode
  üyeliğini, `totalEpisodes` sayacını ve cursor sırasını değiştirmediğini sabitler.

## 5. Detaya geçiş ve geri dönüş (C4-D04)

- Tek eylem mevcut Job Detail'e gider; karar orada mevcut tek
  `ManagerRecoveryDrawer` ile verilir. İkinci form, picker veya liste içi karar yok.
- Geri dönüş kaydı (005/B `sessionStorage` deseni) şunları taşır: `view`,
  kaydırma ve hedef anahtar. **Hedef anahtar:** aktif ve yanıt beklenenler için
  `jobCardId`; Geçmiş için `(sourceKind, sourceId)` (bir işin birden çok kaydı olabilir).
- **URL önceliklidir:** kayıt yalnız `kayıt.view` = URL'deki görünüm ise uygulanır,
  aksi halde atılır.
- Dönüşte yalnız etkin görünümün ilk sayfası okunur. Hedef satır ilk sayfada
  yoksa veya liste boşsa kaydırma uygulanmaz; odak, durum/boş mesajını taşıyan
  bölgeye (ekran okuyucu duyurulu) veya liste başlığına gider, boş `<ol>`'a değil.
- Geçmişten açılan detay işin **bugünkü** durumunu gösterir; episode bağlamı
  detaya taşınmaz, yeni detay modu yok. Link metni bu ayrımı söyler.
- Erişim kaybı (403/404): mevcut 005/B ve iş detayı hata durumları.

## 6. Durumlar

Her görünüm 005/B ile aynı ayrımları taşır: yükleniyor, gerçek boş, hata
(tekrar dene), bayat (Listeyi yenile, sayfalama kapalı), devam sayfası hatası,
cursor süresi doldu, erişim kaybı. Geçmiş ayrıca tarih doğrulama hatasını
(31 gün, ters aralık) formda gösterir. Görünüm değişince bekleyen devam isteği
iptal edilir.

## 7. Erişilebilirlik ve kabul

UI-001 ve kabul kapısı: 44×44 hedefler, klavyeyle sekme/filtre/tarih/liste/yükle,
görünür focus, metin + ikon + anlamlı renk, %200 metin, %400 reflow, reduced
motion, 320 px'te yatay görev kaydırması yok. Yedi AppShell modu, gerçek
uygulama girişi, 005/B kabul ekranlarıyla aynı ayarlarda karşılaştırma ve
uygulanabilir MF-01–14 / R-A / UI-F satırları: [06 §5](06-test-and-acceptance.md).
