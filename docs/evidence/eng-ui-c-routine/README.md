# ENG-UI-C · Müşteri detayından bağımsız rutin başlangıcı
## 27 December 2026 · Staff prospect visibility

Web `eaa3a3b3af8bff182387d7bbcfd4eda3f105b334` and separate server
`e0ad4d00fd74d3581fea000edb19334112a42e0d`. The prospect regression
failed before the change. Active and prospect customers now share the
scoped staff panel. Inactive customers trigger no discovery. No new
role, action, field or confirmation. Six web suites passed 256 tests.
Build and bundle budget passed with 132 JavaScript chunks.

Run the customer plan script with ENG_UI_CUSTOMER_PLANS=1 and
ENG_UI_PROSPECT=1 using the paired builds. [Seven Chrome modes](prospect-plans.json)
matched the active baseline. Synthetic CRM and authentication, real
Fastify handlers via injection, isolated PG17, Calendar off. Staff moved
their own follow-up with no new root. A second staff account received
zero items and zero total for the same prospect. No physical device,
WebKit or assistive technology run. Local K-4 archive
`eng-prospect-eaa3a3b3.zip` SHA-256
`915bcee524c10b9d087b165dcdca801782a3dfe63b81b0ec273bcf6de2114297`.
## 27 December 2026 · Space follow-up and full platform run

Web `7ed6ce120e831a9d06d51e3465c6ce59168845da` with separate server
`e0ad4d00fd74d3581fea000edb19334112a42e0d`. Two regression tests
failed before the fix. Nonmovable verified plans now use the shared
next-step guidance. An explicit CUSTOMER_NOT_FOUND masks the review.
Generic NOT_FOUND and REQUEST_FAILED still allow authorized independent
planning. No new action, permission or confirmation was added.

Six web suites passed 253 tests. Build and bundle budget passed (132 chunks).
Seven Chrome customer-plan runs matched [the prior measurements](customer-plans.json).
One unfiltered 327.56 s run passed all 49 platform checks with no skips
(46 PostgreSQL 17.12 database tests and three catalog tests). Two isolated
clusters were stopped. Durable membership and replay after restore passed
in 82.961 s under the unchanged 120 s limit. Local evidence only.

K-4 archive `eng-pg17-7ed6ce12.zip` includes per-test results and browser
captures. SHA-256 `9ee685ba47a62793f3de3c4b04e1003348ace08ad2e81d253a330f2e5d7b738f`.
## 27 December 2026 · C2–C3 customer plans and ACTIVE_MEMBER

Local web `5b50fc824e6561d47f8661c5b381bc9220b2099b` includes `0a01f358`
and the subsequent ENG Space P2/P3 fixes. It ran with separate server
`e0ad4d00fd74d3581fea000edb19334112a42e0d` (acceptance changes only
over `33095312`). Calendar was off. No deployed switches changed.

- Customer detail keeps the P-03 header, summary, general details and contacts,
  P-09 visits before history, P-02 inline form, P-12 time picker, P-01 actions
  and P-08 feedback. Previously the customer panel could only link to a job.
  With a movable follow-up, select its action, enter one earlier time and
  submit once using the shared bring-forward form. A manager sees the
  acceptance consequence before submitting. No second confirmation.
  For a different purpose choose new visit, then supply the same three
  values as C1. No empty review step. Staff have no independent start.
- Discovery compares all pages with the authorized review. Missing, transient
  or inconsistent follow-up data disables moving and offers retry. Independent
  planning still requires V2. A primary access denial masks the plans.
  Tests reproduced 404, 503 and missing closed-history information before
  the fix. They also cover duplicate rows, stale card/cycle versions, 429,
  draft retention, primary 403 and history with no open visits. The C3 receipt
  keeps the original assignee identity or a fallback if unavailable.
- [Customer plans](customer-plans.json) and [independent start](results.json)
  passed seven Chrome modes each with synthetic CRM/auth, built AppShell,
  Fastify injection and isolated PG17. One to seven active follow-ups included
  a second page. Every move kept the card, cycle and count. Staff replay
  returned the same receipt at 390 px. A manager retained the time after 409
  at 320 px. Tablet and desktop exercised acceptance reset. Desktop also
  created exactly one separate root without altering earlier cards.
  Zero horizontal overflow. C1 measurements remained byte-identical.
- Separate loopback HTTP and PG17 checks rejected the wrong cycle without
  effects, verified ACCEPTED to NEW with one version increment and preserved
  membership, evidence and previous work. Replaying the command before and
  after restore added no effects. Five platform cases passed including
  prerequisites, 44 filtered. Four web suites passed 176 tests. Build and
  bundle checks passed with 132 JavaScript chunks. The UI-009 pattern run
  passed 118 checks across 40 synthetic surfaces.
- Local K-4 archive `eng-ui-c23-7f15573a.zip` contains C1 baseline and final
  captures, measurements, versions and verified hashes. SHA-256
  `c5f992270b9ad7aed9164b7855dd8307a5ede62e1d0cfc71e887aad1bd130f4e`.
  Images stay local. Hosted CI, physical devices, WebKit, assistive technology
  and full ENG-ACCEPT were not run for this pair. The Space review of
  `0a01f358` predates the follow-up fixes.

## 27 December 2026 · CRM roster recovery and C1

Local evidence for web `81770b1f2053f8b5a7ed6bf87060213ea59d316b` (including
CRM `435bdbcc`) paired with the separate server prerequisite
`3309531218648f8b909910d106b18b0cfde66f97` on main `c7b57909`.
The [owner amendment](https://github.com/emrahozcelik/servora-med/pull/849#issuecomment-8126986020)
and [#850 v3](https://github.com/emrahozcelik/servora-med/commit/2471659e3e027afe1e41e2a9b37b9b82ec6fc609)
supersede the two legacy requirements. Main 2471659e changed documentation
only. The historical run below covers the old UI.
Use the V2-capable server build alongside the new web build for the browser script.
The server option is enabled only in the disposable acceptance fixture.

- Customer detail uses P-03 header, identity and summary, general details and
  contacts, P-09 visit section, then history. The existing P-02 inline edit and
  planning forms use P-12 WheelDateTimeField, P-01 actions and P-08 feedback.
  The handoff's drawer wording remains an open documentation difference.
- Before the CRM fix, a same-version customer refresh with roster 503 or 403
  changed B to an empty value. Both regression cases now preserve B and phone,
  block native submit until verified, retain B if absent from a successful
  refresh, and allow one PATCH after recovery. A customer 403 removes the view.
  Desktop 403 and phone 503 were also exercised in Chrome with synthetic CRM
  responses, keyboard retry and a captured PATCH.
- For the same manager, two open visits and one new root, required controls
  dropped from five to three. One text entry and one checkbox action were
  removed. Opening and submitting still take one action each. Date picker
  gestures vary by device. An empty review opens directly into the form.
  Missing or unsupported V2 capability leaves plan discovery read-only.
- Seven Chrome modes passed using the built client and the controlled Fastify
  route with isolated PostgreSQL 17. The [measurements](results.json) are
  byte-identical to the previous run. Each mode kept the original plans and
  added one root. The 390 px replay returned the original receipt. At 320 px
  a stale review preserved the draft and required a fresh planning action.
  Tablet reassignment refreshed eligibility without a new attestation.
  Minimum submit height was 47.75 CSS px. Document overflow was zero.
  The separate C2 run passed 118 checks across 40 synthetic surfaces using
  Node 22 and the system Chrome executable. The two roster captures used a
  local synthetic fixture. Browser runs do not prove production availability.
- Web build and bundle budget passed (131 JavaScript chunks). The CRM client,
  customer detail and independent routine suites passed 121 tests together.
  Server build and seven targeted suites passed 189 tests. Real loopback HTTP
  and PG17 covered both versions, cross-version key reuse, concurrent creation,
  original receipts, replay with the V2 writer paused, and restore validation.
  The broad platform run timed out on the existing 120 s durable membership
  case. A separate run passed it in 94.057 s without changing the timeout.
  All 49 distinct platform checks passed across runs after including their
  prerequisite fixtures. Treat isolated passes as
  separate evidence, not a successful uninterrupted platform run.
- K-4 local archive `eng-ui-c-8e75ab43.zip` includes before/after images,
  versions and measurements. SHA-256
  `11f05a1e46d4b7ffabe8b286b807304a81b902c9129fb18dda0f5c59c0597d31`.
  No images are tracked. This is local evidence, not hosted CI or independent
  acceptance. A live ACTIVE_MEMBER browser fixture and bring-forward integration
  remain outside this C1 check. Physical devices, AT and WebKit were not run.

## Historical V1 evidence · #849 v4

[Yol haritası 6c](../../backlog/2026-12-01-flow-001a-eng-a/ENG-yol-haritasi-ve-karar-kaydi.md)
ve [D03-5](../../backlog/2026-12-01-flow-001a-eng-a/ENG-B.1-dongu-ve-karar.md)
için [kontrollü başlangıç sözleşmesini](../../../SERVORA_MED_API_DRAFT.md#eng-b1-controlled-independent-routine-start)
kullanan müşteri detayı. Sunucunun varsayılan ayarı değişmedi.

## Ekran ve sınırlar

- Müşteri detayında mevcut sayfa başlığı (P-03), kimlik, özet ve iletişim bilgilerinin ardından
  iş geçmişinden önce bağımsız rutin bölümü gelir (P-09). Etkin yönetici veya sistem yöneticisi
  için kayıtlı rotayı kontrol eder. İlk 404 yanıtında bölüm görünmez. Personel sorgu göndermez.
- “Planları incele” güncel listeyi yeniden okur. Tek seferlik görüşme ve belirsiz geçmiş ayrı
  gösterilir. Kimlik ve sürüm bilgileri yerel açılır ayrıntıdadır. Yetkili açık görüşmelerin
  tamamı gösterilir. Geçmişte kapanmış tüm döngüler bu okuyucunun kapsamı dışındadır.
- Müşteri detayındaki mevcut sayfa içi form düzeni kullanılır (P-02). Tek işlem için amaç,
  gerekçe, aktif personel, WheelDateTimeField (P-12) ve devralmama teyidi alınır.
  Formdaki tek eylem satırında (P-01) ayrı vazgeçme ve gönderme düğmeleri bulunur.
  Başarılı yanıt ilk planlanan zamanı ve oluşan iş kartının bağlantısını gösterir.
- İnceleme değiştiğinde eski teyit kaldırılır. Kullanıcı güncel listeyi görüp tekrar teyit eder.
  Yanıt kaybolduğunda aynı müşteri ve yetkili oturumda form kapatılıp açılabilir.
  “Oluşturma sonucunu incele” yalnızca özgün isteğin tekrarına izin verir.
- Personel ataması reddedildiğinde önce ilgili müşterinin planlarını okuma yetkisi,
  ardından güncel personel listesi doğrulanır. Amaç, gerekçe ve zaman korunur.
  Yeni personel seçimi ve teyit gerekir. Müşteri erişimi kesin olarak reddedilirse
  önceki plan, taslak, makbuz, bağlantı ve tekrar eylemi kaldırılır.
  Geçici okuma hataları ve personel listesi hatası başarılı makbuzu silmez.

## Doğrulama

[Kaynak commit](https://github.com/emrahozcelik/servora-med/commit/9ec4940d63d949506c3b36397c9fec32f09b74db),
[ölçümler](results.json) ve [tarayıcı senaryosu](../../../web/scripts/eng-ui-routine.mjs).
27 Aralık 2026, Google Chrome 159.0.8154.112, Node 22.24, tr-TR, Europe/Istanbul.
Tarayıcı saati senaryo başına 10–16 Şubat 2099 saat 10.00 olarak sabitlendi.
Üretim derlemesi, AppShell ve gerçek Fastify rutin rotası geçici PostgreSQL 17 üzerinde
bekleyen ENG-B.1 şemasıyla kullanıldı. Oturum, personel ve müşteri verisi, özet
ve çevre servisleri sentetiktir. İş geçmişi testteki planlardan türetildi.
Calendar ve canlı akış kapalıydı. Bağımsız başlangıç sadece test sunucusunda etkinleştirildi.

- Yedi mod geçti. 390 × 844, 320 × 800, 768 × 1024, 1440 × 900, 1280 × 900
  yüzde 200 kök yazı boyutu, 320 × 225 yeniden akış ve azaltılmış hareket.
  Yatay belge taşması sıfır, gönderme hedefi en az 44 piksel. Tablet sistem yöneticisi,
  diğer modlar yönetici rolüyle çalıştı.
- 390 pikselde ilk başarılı yanıt kesildi. Form kapatılıp açıldığında kendiliğinden yazım
  yapılmadı. Kullanıcının tekrarı aynı komutla aynı makbuzu döndürdü.
  768 pikselde teyit sonrası seçilen personel veritabanında pasifleştirildi. İlk yazım
  403 döndürdü. Form yeni seçim ve teyitten sonra yeni komut kimliğiyle 200 aldı.
  320 pikselde eşzamanlı başlık ve sürüm değişikliği 409 üretti. Amaç ve saat korundu,
  teyit kaldırıldı, yeni inceleme ve komut kimliğiyle tek kayıt açıldı.
- Masaüstünde klavyeyle açılış ve teyit eksikliğinde alan odağı sınandı.
  Her koşuda mevcut iki plan korundu, bağımsız ve kaynaksız tek kart eklendi.
  Kontrol edilen müşteride henüz döngü kaydı oluşmadı.
- Bileşen testleri eski sunucu, yetki ve müşteri değişimi, geç yanıt, yanlış makbuz,
  çakışma ve hata durumlarını kapsar. Müşteri ekranı testleri ayrıca çakışma sonrası
  yeniden yükleme, eşzamanlı erişim reddi, geç gelen başarı, personel hatasının iki
  yanıt sırası ve erişim geri geldiğinde yeni okuma davranışını doğrular.
  Müşteri kaydı sürerken pencere odağı ek bir müşteri sorgusu başlatmaz.
  Bu sırada rutin oluşturulursa erişim ayrıca denetlenir. Geç kalan müşteri kaydı
  kesin ret sonrasında makbuzu geri getirmez.
  Eski sunucunun gerçek ikili dosyası, fiziksel cihaz,
  WebKit, ekran okuyucu, gerçek tarayıcı yakınlaştırması, tam kontrast taraması ve
  bağımsız görsel kabul çalıştırılmadı. ENG-ACCEPT ve üretim açılışı ayrıdır.

C2 görsel kabul koşusunda (`cd web && npm run smoke:c2`) 40 ekranda 118 kontrol geçti.
Yönetici müşteri detayında isteğe bağlı rota 404 verdiğinde bölümün gizli kaldığı
390 ve 1440 pikselde sınandı. C2 kendi sentetik API yanıtlarını kullanır.

## Yeniden çalıştırma

JCID_POSTGRES_BIN PostgreSQL 17 araç dizinini, JCID_BROWSER_EXECUTABLE Chrome yolunu belirtir.

```sh
set -eu
(cd server && npm run build)
out=$(mktemp -d)
(cd web && npm run build && npm run bundle:check &&
  ENG_UI_ROUTINE=1 ENG_UI_OUTPUT="$out" node scripts/eng-ui-a.mjs)
cmp "$out/results.json" docs/evidence/eng-ui-c-routine/results.json
git rev-parse HEAD:web HEAD:server/src
```

```text
web ab554fe7c2f77c02eed8f06fc299b99c423d6c93
server/src b152f95b2ccfbaf06817aebfb7ffc81323f94be7
```

## K-4 yerel kanıtı

25 sentetik ekran görüntüsü yalnızca yerel arşivdedir. ZIP bütünlüğü,
28 benzersiz giriş ve 27 dosya özeti doğrulandı.

```sh
set -eu
: "${archive:?eng-ui-c-routine-ab554fe7.zip yolunu belirtin}"
printf '%s  %s\n' 'c01be43c362004a7023d67bf2317740447e168caa831797bdabfe8c695338855' "$archive" | sha256sum --check -
check=$(mktemp -d)
unzip -q "$archive" -d "$check"
(cd "$check" && sha256sum --check SHA256SUMS)
cmp "$check/results.json" docs/evidence/eng-ui-c-routine/results.json
```
