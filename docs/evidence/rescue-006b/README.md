# RESCUE-006/B görsel ve etkileşim kabulü

Raporun test edilen kaynak commit'i `bdcdba79aa6382609860f0a2a535aa5cfb424ba1`, ağaç kimliği `46940f47437c938cb036fa8c75e1655547f9f165`.
Müdahale Merkezi karşılaştırma tabanı `bf62b835c6154182262f0cedec034133f6ab10df`, ağaç kimliği `6902d88be837d1345bae4450a0a368b2e625063f`.
İki çekimde de kaynak değişikliği yoktu. Kanıt ekleyen takip commit'i için
`git diff bdcdba79aa6382609860f0a2a535aa5cfb424ba1 HEAD -- web server .github ops` ile çalışma zamanı ve runner eşdeğerliği doğrulanır.

## AppShell görünümleri

| Ayar | CSS görünüm alanı | Müdahale Operasyon Analizi | Müdahale Merkezi | Karşılaştırma |
| --- | --- | --- | --- | --- |
| Küçük telefon | 320 × 800 | [Rapor](screenshots/report-small-mobile.png) | [Merkez](screenshots/center-small-mobile.png) | [Taban](baseline/center-small-mobile.png) |
| Standart telefon | 390 × 844 | [Rapor](screenshots/report-standard-phone.png) | [Merkez](screenshots/center-standard-phone.png) | [Taban](baseline/center-standard-phone.png) |
| Tablet | 768 × 1024 | [Rapor](screenshots/report-tablet.png) | [Merkez](screenshots/center-tablet.png) | [Taban](baseline/center-tablet.png) |
| Masaüstü | 1440 × 900 | [Rapor](screenshots/report-desktop.png) | [Merkez](screenshots/center-desktop.png) | [Taban](baseline/center-desktop.png) |
| %200 metin | 390 × 844 | [Rapor](screenshots/report-text-200.png) | [Merkez](screenshots/center-text-200.png) | [Taban](baseline/center-text-200.png) |
| %400 reflow eşdeğeri | 320 × 225, DPR 4 | [Rapor](screenshots/report-reflow-400-equivalent.png) | [Merkez](screenshots/center-reflow-400-equivalent.png) | [Taban](baseline/center-reflow-400-equivalent.png) |
| Azaltılmış hareket | 390 × 844 | [Rapor](screenshots/report-reduced-motion.png) | [Merkez](screenshots/center-reduced-motion.png) | [Taban](baseline/center-reduced-motion.png) |

Yedi ayarda iki ekranın belge genişliği görünüm alanını aşmadı. Ölçülen yeni
kontroller en az 44 × 44 CSS px. %200 metin koşusunda iki ekranın gövdesi
16 px yerine 32 px olarak ölçüldü. Mobil başlık ve seçili rapor bağlantısı
görüntü alanına sığdı. [Son ölçümler](measurements.json) ·
[Taban ölçümleri](baseline-measurements.json) · [PNG SHA-256](screenshots.sha256)

## Etkileşimler

- Canlı kuyruk ve seçili döneme ait olaylar ayrı bölümlerde. Aktif kuyruktaki
  doğrulanmış tekrar teklifleri farklı iş sayısı olarak gösterilir. Tarihsel
  ayrıntıda birim teklif ve dönem olay tarihine bağlıdır.
  [Masaüstü tam sayfa](screenshots/report-desktop-full.png) ·
  [Telefon tam sayfa](screenshots/report-standard-phone-full.png) ·
  [Canlı %200](screenshots/live-text-200.png) · [Tarihsel kısa görünüm](screenshots/history-reflow-400-equivalent.png)
- `BUSINESS`, `DEMO` ve varsayılan `ALL` ortak seçiciyi kullanır. Koşu
  DEMO kapsamını üç Merkez görünümüne, oradan aynı tarih aralığıyla rapora
  taşıdı. Aktif vaka filtresi kapsam değişiminde korundu. Demo kabul oranı
  doğrulanmış sonuç bulunmadığında **Hesaplanamadı** olarak göründü.
  [Geçmiş](screenshots/center-history-demo.png) · [Yanıt beklenenler](screenshots/center-tracking-demo.png) ·
  [Boş oran](screenshots/demo-null-rate.png)
- Tarih düğmesi klavyeyle çalıştı. Escape odağı açan düğmeye döndürdü.
  Ters aralık URL'yi değiştirmeden görünür hata verdi. Düzeltilen seçim yeni
  istekle uygulandı. Tekerlek başlığı ve iki işlem düğmesi %200 metin ile
  kısa görünümde erişilebilir kaldı. İki düğmenin etiketleri tek satırda ölçüldü.
  [Tarih hatası](screenshots/date-validation.png) · [Tekerlek %200](screenshots/wheel-text-200.png) ·
  [Tekerlek kısa görünüm](screenshots/wheel-footer-reflow-400-equivalent.png)
- `409 CURSOR_RESTART_REQUIRED` sonrası eski özet, zaman ve satırlar
  kaldırıldı. İstek aynı kapsam, dönem ve metrikle imleç taşımadan yinelendi.
  Yeni ilk sayfa ve sunucu değerlendirme zamanı birlikte göründü.
  [Eski sonuç](screenshots/repeat-detail-before.png) ·
  [Yeniden yüklenirken](screenshots/cursor-restart-pending.png) · [Yeni ilk sayfa](screenshots/cursor-restart-settled.png)
- Ayrıntı bağlantısı mevcut iş kartını açtı. AppShell dönüşü aynı kapsam,
  tarih ve ayrıntı seçimine döndü. Sentetik ADMIN ve MANAGER raporu görebildi.
  Sentetik STAFF doğrudan adreste rapor isteği göndermeden erişim ekranına düştü.
  [İş kartı](screenshots/linked-job.png) · [ADMIN](screenshots/role-admin.png) · [STAFF](screenshots/role-staff.png)

## Yöntem ve sınırlar

`web/` dizininde Node 22 ile `VITE_SERVORA_BUILD_SHA=$(git rev-parse HEAD) npm run build`
ve `RESCUE_006B_EVIDENCE_DIR=/absolute/path node scripts/rescue-006b-operations-acceptance.mjs`.
Karşılaştırma için `RESCUE_006B_BASELINE_DIR` ayrı derlenmiş taban checkout'unun
`web/` dizinine ayarlandı. Playwright, gerçek React girişini, AppShell'i ve üretim
CSS'ini Vite preview üzerinden çalıştırdı. Saat 2 Aralık 2026 12:00 (İstanbul)
olarak sabitlendi. Kurulum yönergesi her iki ağaçta kendi kapatma düğmesiyle
kapatıldı. Oturum, bildirim, Web Push durumu, EventSource, Merkez, rapor ve iş
detayı yanıtları sentetik. Olağan koşuda beklenmedik istek veya uygulama hatası
yoktu.

%200 metin, kök font boyutuyla simüle edildi. %400 eşdeğerinde 320 × 225 CSS px
ve DPR 4 kullanıldı. Fiziksel cihaz, ekran okuyucu ve gerçek tarayıcı zoom'u
bu kanıta dahil değil. %200 metinde AppShell'in mevcut alt menü etiketleri iki
satıra kırılıyor. Aynı durum [tabanda](baseline/center-text-200.png) da gözlendi.
Rapor salt okunur olduğu için yönetici karar formu, mutation bekleme ve işlem
makbuzu senaryoları bu değişiklikte uygulanabilir değil.

## Bağımsız görsel inceleme

İlk bağımsız inceleme büyütmede başlık ve etkin rapor bağlantısının kesildiğini
ve takvim açıldığında başlığın daraldığını buldu. Bu bulgular görünüm alanı ve
düğme ölçümlerine eklendi. Hydrogen High on sentetik görüntüyü inceleyip
%200 metinde takvim işlem etiketlerinin kelime ortasından bölündüğünü
doğruladı. Etiketler düzeltildi ve son çekimde tek satır şartı doğrulandı.
409 bildirimi yeni değerlendirme zamanı ile görünür bir durum alanı aldı.
Ekran görüntüsü dışındaki etkileşimler Playwright ile doğrulandı.

Hydrogen'ın tekrar incelemesinde düzeltilen iki takvim eylemi, görünür tarih
hatası ve 409 sonrası yeni ilk satır ile 12:05 değerlendirme zamanı geçti.

## Mevcut Müdahale Merkezi kabulü

RESCUE-005/B etkin kuyruk runner'ında yeni üst kontrollerin ilk iş düğmesini
mobil alt menünün arkasına ittiği doğrulandı. Kapsam ve analiz bağlantısı
standart telefonda aynı satıra alındı. Düzeltmeden sonra 390 × 844 görünümünde
ilk **İşi incele** düğmesinin alt kenarı 775.14 CSS px,
alt menünün üstü 782.3 CSS px ölçüldü.
Aynı runner'ın etkin kuyruk, Geçmiş ve Yanıt Beklenenler koşuları geçti.
[Son ilk aksiyon](screenshots/center-first-action-390.png) ·
[Tabandaki ilk aksiyon](baseline/center-first-action-390.png) · [Regresyon ölçümü](center-regression.json)
