# Weekly report history, reconciliation and integration plan

16 Aralık 2026 · OPNEX / SERVORA-MED · WEEKLY_REPORT

**İlk iş, raporda görünmeyen işleri açıklamak.** 12 Aralık’ta bildirilen vakada üretim verisi karşılaştırılamadı. Eksik iş sayısı ve kök neden bilinmiyor. Önce rapor gönderildiği anda hangi işlerin listeye girmesi gerektiğini sınayın. Ardından varsa düzeltmeyi ayrı teslim edin ve [#519](https://github.com/emrahozcelik/servora-med/pull/519)’u güncel kodla birleştirmeye hazırlayın.

Bu kayıt çalışma planıdır. Mevcut sözleşmeler geçerlidir. Tarih ölçütünü değiştirme, eski raporları yeniden hesaplama, üretime yazma, merge veya deploy işlemi bu belgeyle onaylanmaz.

## Uygulanacak kararlar

**Dönem ve teslim.** Kurumun saat diliminde yeni dönem pazartesi 00.00’da başlar, pazar 00.00’da biter. Cumartesi dahildir. Son gün izleyen pazartesi, gecikme başlangıcı salı 00.00’dır. Daha geç açılan talebin son günü talep günüdür. Sunucu tekli ve toplu isteklerde aynı hesabı yapar. Erken gönderim mümkündür. Yedi günlük eski kayıtlar kendi dönemlerini korur.

**Arşivdeki cuma farkı.** 20 Kasım özetinde önceki haftanın istenmesi anlatılıyor. 21 Kasım’da kabul edilen WR-WEEK D4 uyarınca cuma günü varsayılan seçim “Bu hafta”dır. Pazar günü henüz biten çalışma haftası, pazartesi yeni hafta seçilir. “Geçen hafta” ve “Başka hafta” ayrıca seçilebilir. Otomatik cuma talebi yoktur. Örneğin 4 Aralık Cuma varsayılan dönem 30 Kasım–5 Aralık, son gün 7 Aralık’tır. 4 Aralık’ta gönderilen kopyaya 5 Aralık’ta tamamlanan işler eklenmez.

**Form ve taslak.** “Bu hafta” ve “Gelecek hafta planı” zorunlu, “Sorunlar ve destek ihtiyacı” isteğe bağlıdır. Hazır yönetici soruları kaldırıldı, özel soru desteği kaldı. Eski altı alan ve kayıtlı eski metinler korunur. Taslak atomik kaydedilir. Tekli ve toplu isteklerde yeni ve mevcut kayıtlar ayrılır. Aynı isteğin tekrarı ikinci kayıt üretmemelidir.

**Sahiplik.** Haftalık raporun sahibi yeniden atama veya işten ayrılma yoluyla değiştirilemez. Ayrılmayı engelleyen raporlar gerekçeli sonuçlandırma bağlantılarıyla gösterilir. REPORT-002 kapsamında üretken iş tamamlandığı andaki atanana aittir. Ayşe adına yönetici gönderirse iş Ayşe’nindir. İş Mehmet’e devredildikten sonra tamamlanırsa Mehmet’indir. Gönderen denetim kaydında ayrıca izlenir. Haftalık sorgunun okuduğu assigned_to değerinin tarihsel atamayı temsil ettiğini olaylarla doğrulayın.

**Gönderim ve geçmiş.** SUBMIT_FOR_APPROVAL sırasında aynı kurum ve personelin, rapor dönemindeki staff_completed_at değerine sahip WAITING_APPROVAL veya COMPLETED işleri seçilir. WEEKLY_REPORT hariçtir. Sıralama tamamlanma zamanı ve iş kimliğidir. İş geçişi, etkinlik ve weekly_report_submissions kaydı aynı işlemde tamamlanır. Her gönderimin frozen_source_work kopyası korunur. Yeniden gönderimler ayrı değerlendirilir. Müşteri adı veya iş durumu sonradan değişse bile önceki PDF ve geçmiş değişmez.

**Kaldırma.** Yönetimin normal iptali veya tek başına geçersiz kılma haftayı açmaz. Aynı kurumun aktif ADMIN kullanıcısı gerekçeli kaldırma yapabilir. Kaldırma bilgisi personel ve hafta için yeni bağımsız rapora izin verir. Önceki iş kartı geçersiz kalır. Taslak, gönderimler, PDF, etkinlikler ve kaynak işler korunur.

**Performans ve gecikme.** Rapor yükümlülüğü ayrı izlenir. Üretken iş istatistiklerine katılmaz. WAITING_APPROVAL aşamasında personelin gecikme sayacı durur. APPROVAL_WAIT yönetici beklemesidir. Müşteri engellerini, düzeltmeleri ve yönetici beklemesini ayırmak, RESCUE riskini doğrudan ceza puanına dönüştürmemek tasarım ilkesidir.

**PM ve V3.** 10 Aralık’ta gecikmiş yönetici müdahalesini haftalık raporda çözme fikrinden vazgeçildi. Haftalık rapor devam ediyor. Uygun geçmiş görüşme RECORD_PAST_MEETING ile mevcut karttan ilerler. Bağlı satış ve ortak onay korunur. İkinci görüşme kartı açılmaz. Teslimatta gerçekleşen miktar ve zaman mevcut akışında kaydedilir. Haftalık rapora operasyon düzeltme komutu eklenmez.

## İş geçmişi

Tarihler arşivdeki görüşme dönemlerini ve doğrulanan PR’ları birlikte gösterir. Görüşme, merge ve üretime çıkış tarihleri farklı olabilir.

- **21–26 Eylül · V1.** [#329](https://github.com/emrahozcelik/servora-med/pull/329) sunucu temeli, [#330](https://github.com/emrahozcelik/servora-med/pull/330) tekli akış, [#331](https://github.com/emrahozcelik/servora-med/pull/331) toplu talep, [#332](https://github.com/emrahozcelik/servora-med/pull/332) profil geçmişi ve PDF, [#333](https://github.com/emrahozcelik/servora-med/pull/333) otomatik tekrar. 051 ve 052 ilk veri yapıları. Genel görev notundan ayrı bir iş kartı türüne geçildi.
- **26 Eylül–6 Ekim · Arayüz ve geçmiş.** [#336](https://github.com/emrahozcelik/servora-med/pull/336) soru ve eylem yerleşimi, [#337](https://github.com/emrahozcelik/servora-med/pull/337) ortak iş detayı düzeni, [#356](https://github.com/emrahozcelik/servora-med/pull/356) personel iş geçmişinin rapor satırlarını okuyabilmesi. Gecikme ve onay beklemesi ayrıldı.
- **16–24 Ekim · PDF ve tekrar.** [#378](https://github.com/emrahozcelik/servora-med/pull/378) uzun kimlikleri PDF sonunda küçük bir alana aldı. [#387](https://github.com/emrahozcelik/servora-med/pull/387) karakter genişliklerini düzeltti. [#386](https://github.com/emrahozcelik/servora-med/pull/386) otomatik tekrarı emekliye ayırdı. [#333](https://github.com/emrahozcelik/servora-med/pull/333) tarihsel kayıttır.
- **23–24 Ekim · Ayrılma.** [#384](https://github.com/emrahozcelik/servora-med/pull/384) sahipliğin korunması, [#385](https://github.com/emrahozcelik/servora-med/pull/385) atomik taslak ve yönetim iptali, [#388](https://github.com/emrahozcelik/servora-med/pull/388) ayrılma ekranından engelleyici raporların çözümü.
- **3–23 Kasım · Performans ve kaldırma.** [#413](https://github.com/emrahozcelik/servora-med/pull/413) iş yükü, [#417](https://github.com/emrahozcelik/servora-med/pull/417) yanlış hafta için gerekçeli kaldırma ve 061, [#487](https://github.com/emrahozcelik/servora-med/pull/487) üretken iş ayrımı, [#491](https://github.com/emrahozcelik/servora-med/pull/491) REPORT-002. Kasım’daki yanlış hafta vakaları ve 061 yayın kurtarma deneyimi tarihsel kayıttır. Elle veritabanı müdahalesini tekrarlamayın.
- **20–21 Kasım · WR-WEEK.** [#476](https://github.com/emrahozcelik/servora-med/pull/476) ve 068 ile altı günlük dönem, pazartesi teslimi, üç bölümlü form ve eski yedi günlük dönem uyumu geldi. Önceki pazartesi–cuma taslağı geçersizdir.
- **26–27 Kasım · Modülerleştirme.** [#519](https://github.com/emrahozcelik/servora-med/pull/519) açıldı. Arşivde atomik taslak paketi için 60 test ve 75,9 saniyelik yerel ölçüm var. Bu tarihsel ölçüm güncel performans eşiği değildir.
- **2–11 Aralık · Sahiplik ve UI-009.** REPORT-002 yeniden teyit edildi. [#635](https://github.com/emrahozcelik/servora-med/pull/635) F31 kaldırma önizlemesinde “Vazgeç → Devam et” sırasını ve mobil odağı düzeltti. Son kırmızı eylem “Raporu kaldır ve haftayı aç” olarak kaldı. [#614](https://github.com/emrahozcelik/servora-med/pull/614) kaldırma testinde gerçek sahip kilidini izledi. [#664](https://github.com/emrahozcelik/servora-med/pull/664) F32 düzenleyici eylemlerini AppShell’in ölçülen alanına uyarladı ve P-14’ü korudu.
- **10–14 Aralık · Gecikmiş operasyonlar.** 4 Aralık’taki erteleme talebinin gözden kaçması, 6 Aralık’taki görüşmenin 10 Aralık’ta açık kalması üzerine [#658](https://github.com/emrahozcelik/servora-med/pull/658), [#661](https://github.com/emrahozcelik/servora-med/pull/661) ve [#662](https://github.com/emrahozcelik/servora-med/pull/662) ile PM yolu ele alındı. PM/V3 vakaları dönem incelemesine dahil edilecek.
- **12–16 Aralık · Doğruluk ve taslak güvenliği.** 12 Aralık’ta salt okunur üretim erişimi sağlanamadı. [#711](https://github.com/emrahozcelik/servora-med/pull/711) ortak ayrılma korumasını ziyaret pilotuyla sundu. Haftalık form faz 4 kapsamında bekliyor. 16 Aralık’ta [#519](https://github.com/emrahozcelik/servora-med/pull/519) için üç dosyada çakışma doğrulandı.

## Açık sorular ve öneriler

**Hangi hafta esas alınmalı?** Mevcut sorgu staff_completed_at kullanıyor. Örneğin 5 Aralık’ta yapılan görüşme 8 Aralık’ta kaydedilir ve staff_completed_at 8 Aralık olursa iş 7–12 Aralık dönemine girer. 9 Aralık’taki yönetici onayı belirleyici değildir. Bu örnek bir test senaryosudur. Gerçek üretim hatası henüz kanıtlanmadı.

**Öneri.** Önce mevcut kuralın doğru uygulanıp uygulanmadığını ölçün. Fiilî tarih esas alınırsa kaç işin hafta değiştireceğini, hangi iş türlerinde güvenilir zaman bulunduğunu, pazar günlerinin ve geç bildirimin nasıl ele alınacağını ayrı hesaplayın. Gerekirse yöneticinin sonradan kaydedilen işleri ayrıca görebileceği bir görünüm önerin. Geçmiş PDF’leri sessizce değiştirmeyin.

**Karar gerektiren durumlar.** Pazar günü tamamlanan iş altı günlük dönemlerin dışında kalır. Erken gönderilen rapor daha sonraki işleri içermez. Fiilî zamanı olmayan kayıt, düzeltme sonrası tekrar gönderim ve sonradan değişen atama için kanıt olmadan dönem veya sahip tahmini yapmayın. Bu durumları ayrı sayın. Kural değişikliği gerekirse etki ve örneklerle ürün sahibine sunun.

## Tek ajan için çalışma sırası

Sırayla ilerleyin. Önce güncel main SHA’sını, açık PR’ları, AGENTS.md, DECISIONS.md, ilgili özellik sözleşmelerini ve arayüz işi için DESIGN.md dosyasını kontrol edin. Aynı işi yapan açık bir dal varsa çalışmayı orada sürdürün. Her adım sonunda aşağıdaki kayıt şablonuyla Space’i güncelleyin. Uygulama görevleri ilgili çalışma başladığında geçerlidir.

### WR01 · Reconcile production submissions

Yetkili salt okunur bağlantıyla tutarlı bir okuma anında tüm erişilebilir kurumları birbirinden yalıtın. Kurum, personel, dönem, rapor kimliği ve gönderim sırasını birlikte kullanın. Taslakları, kaldırılmış ve aynı haftaya yeniden açılmış raporları ayrı sınıflayın. Bağlantı yoksa engeli bildirin, sentetik testler ve sorgu hazırlığıyla ilerleyin. Üretim sonucu uydurmayın.

Her gönderim için S dondurulmuş iş kimlikleri, E gönderim anında uygun olduğu kanıtlanan işler, C günümüzde aynı filtreye uyan işler olsun. E’yi atama, durum, tamamlanma ve olay geçmişinden kurun. Eksiği E − S, fazlayı S − E olarak inceleyin. C − S yalnız araştırma adayıdır. Her iki yönde de geçmişi kanıtlanamayanları ayırın. Tekrarlanan satırları küme karşılaştırmasından önce sayın. Dondurulmuş veri, API, ekran ve PDF’yi aynı gönderim için karşılaştırın.

**Acceptance criteria** — Report coverage, counts by cause, duplicate rows, missing and extra IDs, unknown history and reproducible anonymized examples. No production writes, personal details, credentials or raw exports in shared artifacts.

### WR02 · Reproduce and classify differences

İş türüne göre planlanan, fiilî, sisteme girilen, personelin tamamladığı, yöneticinin onayladığı ve raporun gönderildiği anları kurum saatine çevirin. Gönderimden sonra eklenen iş, yanlış seçilen dönem, pazar boşluğu, farklı atama, geri dönen durum, tarih değişikliği ve yalnız gösterim sorunlarını ayrı sınıflayın. Karşılaştırma için personel ve hafta bazında tamamlanan, onaylanan, raporda bulunan ve açıklanamayan işleri sayın.

PostgreSQL 17 üzerinde iki kurum, yönetici adına gönderim, devir, pasif personel, cumartesi son anı, pazar ve pazartesi 00.00, eski yedi gün, erken gönderim, düzeltme ve yeniden gönderimi sınayın. PM/V3 için çoklu ret sonrası gerçek teslimat, ödeme yapılmış fakat teslim zamanı belirsiz iş ve yeniden planlanmış görüşmeyi ekleyin. Arşiv örneğiyle sentetik örneği ayrı etiketleyin.

**Acceptance criteria** — Reproduce each confirmed defect with a failing test. Separate expected differences, product choices and missing evidence. Identify the affected layer and quantify period shifts.

### WR03 · Resolve confirmed defects

Sözleşme ihlali doğrulanırsa en küçük düzeltmeyi ayrı PR’da yapın. Önce başarısız sonra başarılı testi kaydedin. Hata bulunmadıysa gerekçeyle bu adımı kapatın. Tarih ölçütünü, pazar kapsamını, atama anlamını veya gönderilmiş kayıtları değiştirecek öneriyi açık ürün kararı olmadan uygulamayın. Geçmişi yeniden yazmayın. Veri incelemesi bekliyorsa bağımsız teknik hazırlığı sürdürebilirsiniz.

**Acceptance criteria** — Link the decision or defect, before and after evidence, affected tests and any remaining uncertainty. Keep the behavior change separate from [#519](https://github.com/emrahozcelik/servora-med/pull/519).

### WR04 · Integrate existing PR #519

16 Aralık karşılaştırmasında main a730569, dal refactor/weekly-report-submission, son commit 1f141cc. Dal 9 commit ileride, 622 gerideydi. 34 dosya, 2110 ekleme ve 1467 silme vardı. [Eski CI](https://github.com/emrahozcelik/servora-med/actions/runs/46903563755) sekiz başarılı iş ve atlanan release-package içeriyor. Önceki inceleme f9e6ea0 içindi. PR açıklamasındaki 449 odaklı test ve yerel trust kaynaklı yanlış parola testi sorunu eski kanıttır.

Açık PR’ın güncel durumunu yeniden okuyun. Mevcut dalı ve başkalarının değişikliklerini koruyun. Güncel main’i dala alın. Toplu olarak tek tarafı seçmeyin. Çakışmaları yeniden hesaplayın ve aşağıdaki üç alanı özellikle denetleyin.

- **job-cards/handlers.ts** — InterventionOperationsReportService bağlantısını ve ortak aktör/yetki yardımcılarını birlikte koruyun. Kullanılmayan tipleri derlemeyle kontrol edin.
- **job-cards/repository.ts** — getSubmissionLifecycleInstants, kullanıcı kilidi ve saha doğrulama okuma/yazma yöntemlerini yeni haftalık rapor işlem arayüzleriyle birleştirin.
- **job-cards/routes.ts** — securedJobCardRoutes ile eski satış yetkisini, saha doğrulamayı, sonuç inceleme rotalarını ve x-job-outcome-review başlığını birlikte koruyun.

Oluşturma, toplu talep, taslak, hazırlık, kaynak liste, gönderim kopyası, detay, profil geçmişi, PDF ve kaldırma weekly-reports alanına taşınır. People geçmişi WeeklyReportHistoryReadPort kullanır. Yaşam döngüsü, geçersiz kılma, satır kilidi ve geçiş ile etkinliği gönderimle tek işlemde tutan sınır JobCard çekirdeğinde kalır. Dokuz rotanın /api/job-cards adresleri, yanıt yetenekleri, rol, kurum, parola değişikliği ve eski satış kontrolleri korunur.

**Acceptance criteria** — Verify both builds, PostgreSQL and HTTP suites, nine route contracts, rollback after snapshot insert, concurrent draft and removal, inactive staff history, legacy PDF access, lifecycle timestamps, field verification, outcomes and intervention reports. Check the reference clock in tests and document any remaining two-way imports. Attach exact-head CI and independent review before recommending merge.

### WR05 · Protect weekly forms and verify UI

[#711](https://github.com/emrahozcelik/servora-med/pull/711) sonrasındaki uygulamayı kontrol edin. Eksikse ortak korumayı ayrı PR’da haftalık oluşturma ve düzenleme akışlarına bağlayın. periodStart veya staffUserId değişimi, geri/ileri, çıkış ve kayıt değişimini sınayın. Kaydedilmemiş taslakta onay isteyin. Kayıt sürerken veya sonuç bilinmezken kayıpsız çıkış varsaymayın. Sistem yönlendirmeleri ve yetki kaybı sözleşmesini koruyun.

**Acceptance criteria** — Preserve F31 action order, F32 measured layout, one primary action and P-14. Verify seven AppShell modes, 320/390/1440 widths where applicable, keyboard focus, touch, nested dialogs and stale responses. Attach before and after evidence.

### WR06 · Verify and close

Yerel testler → PR → son commit için CI → bağımsız inceleme → yetkili merge → main CI → ayrı yayın kararı. Mevcut [#519](https://github.com/emrahozcelik/servora-med/pull/519) için aynı PR’ı güncelleyin. Test, belge ve üretim kanıtlarını ayrı bildirin. Yayın yapılırsa sonrasında aynı anonim karşılaştırmayı yineleyin.

**Acceptance criteria** — Record commit, PR, checks, skipped tests, unresolved differences, rollback approach and next owner. A merged PR alone does not establish production status.

## Ajan teslim kaydı

Her çalışmada tarih, adım, durum, main ve dal SHA’ları, kanıt bağlantıları, çalıştırılan komutlar ve sonuçlar, kapsam dışında kalanlar, açık ürün sorusu ve sıradaki tek işi yazın. Üretim karşılaştırmasında kurum ve personel adlarını paylaşmadan kapsamı, gönderim sayısını, beklenen farkları, doğrulanmış kusurları ve bilinmeyenleri bildirin. Eski kaydı silmeden en son durumu üstte özetleyin.

**16 Aralık başlangıç kaydı** — WR01 açık. 12 Aralık incelemesinde üretim verisi doğrulanamadı. [#519](https://github.com/emrahozcelik/servora-med/pull/519) açık ve yeniden entegrasyon bekliyor. İlk teslim, erişim kapsamı ve tekrarlanabilir karşılaştırma yöntemidir.

## Kaynak oturum dizini

Kullanıcının aktardığı 25 oturumluk arşiv özeti esas alındı. Sayılar bağlantılı PR’ları, tarihler konuşmaları gösterir. Arşiv başlıkları bir kararın tek başına uygulandığı anlamına gelmez.

- **Eylül 2026** — 21 UI UX İnceleme Raporu · 21 Regresyon 7 · 26 Geciken İşler Akışı · 29 Güvenlik incelemesi bulguları.
- **Ekim 2026** — 4 Regresyon 8 · 11 Regresyon 9 · 16 Regresyon 10 · 24 Regresyon 11.
- **1–16 Kasım** — 2 Regresyon 12 · 3 Personel Performans Sistemi ve Rapor · 9 Production Kurtarma Değerlendirmesi · 9 CI Sunucu Testi Hatası · 10 PR 420 Merge Durumu · 10 UI UX inceleme kontrolü · 11 Güvenlik Düzeltmesi Raporu · 13 Merge kontrolü ve sonucu · 16 Geolocation API Özeti · 16 Gecikme Çalışmaları Özeti.
- **20–27 Kasım** — 20 Rapor Çelişkisini Açıklama · 23 PRleri kontrol et · 23 Takvim geliştirme önerileri · 26 Bağlantılı İş Akışları Analizi · 27 Açık PR İncelemesi · 27 Prompt Taslağı Geliştirme · 27 PR aç Skip CI commit.
- **Aralık ekleri** — Ürün kararlarının gözden geçirilmesi, ENG-A2.1 fiziksel veri modeli, Haftalık rapor farklarını tespit et, Teslimat İncelemesi, UI UX standartlaştırma, Ziyaret hatasını kontrol et ve [#519](https://github.com/emrahozcelik/servora-med/pull/519) incelemesi.

## Başvuru belgeleri

[Kararlar](https://github.com/emrahozcelik/servora-med/blob/a730569662b5c0ee2582771c8f9a1472dec12dc5/DECISIONS.md) · [Dönem ve form](https://github.com/emrahozcelik/servora-med/blob/a730569662b5c0ee2582771c8f9a1472dec12dc5/docs/features/weekly-report-workweek.md) · [Kaldırma](https://github.com/emrahozcelik/servora-med/blob/a730569662b5c0ee2582771c8f9a1472dec12dc5/docs/features/weekly-report-removal.md) · [Ortak ayrılma koruması](https://github.com/emrahozcelik/servora-med/blob/a730569662b5c0ee2582771c8f9a1472dec12dc5/docs/features/ui-guard-001/README.md) · [Kaynak iş sorgusu](https://github.com/emrahozcelik/servora-med/blob/a730569662b5c0ee2582771c8f9a1472dec12dc5/server/src/modules/job-cards/repository.ts) · [Dal karşılaştırması](https://github.com/emrahozcelik/servora-med/compare/a730569662b5c0ee2582771c8f9a1472dec12dc5...1f141cc020580a0cd36c4beef9a47cda918394cc)
