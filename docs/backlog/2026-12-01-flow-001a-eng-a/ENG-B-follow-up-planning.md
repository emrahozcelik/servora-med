# ENG-B · Mevcut takibi öne alma ve personelin zaman tercihi

**13 Aralık 2026 · Ürün sahibi talebinin tasarım eki; uygulama sözleşmesi inceleme taslağı.** Bu ek, [ENG-B.1](ENG-B.1-dongu-ve-karar.md), [D03-6](ENG-B-D03-karar-paketi.md) ve yol haritasındaki [AK-03 / Faz 2.4](../2026-12-09-opnex-roadmap/README.md) kapsamına girer. İnceleme tabanı `5a4b015ba81f668a31569a70f16c685a4cb9d97f`. İstenen ürün davranışı aşağıda kayıtlıdır; yetki ayrıntıları, tür uyumluluğu ve komut tasarımı öneridir. Bu belge çalışma zamanı uygulaması veya test kabulü değildir.

## 1. İstenen ürün davranışı

- Yönetici veya personel müşteri için iş oluştururken, müşterinin takvime konmuş açık takipleri değerlendirilir.
- Uygun takip varsa kullanıcıya tarihiyle gösterilir ve bu takibi öne almak isteyip istemediği sorulur.
- Kullanıcı öne almayı seçerse iş türünü seçer; tanıdığı iş oluşturma formunun akışıyla devam eder.
- Yeni takip önerisi hazırlanırken personelin zaman tercihi alınır. Sistemin önerdiği tarih/saat başlangıç değeri olur.
- Personel öneriden farklı bir zaman seçerse yapılandırılmış neden seçer. Yönetici öneriyi ve nedenini görür, gerektiğinde sonradan değiştirir.
- PM/V3 karar yüzeylerindeki açık bağlam, seçime bağlı alanlar ve anlaşılır işlem sonucu kullanılır.

Örnek: 20 gün sonrasına konmuş takip için personel 15. günde aynı müşteriye gitmek ister. Aynı ihtiyacı karşılayan takip öne alınabiliyorsa eski tarihte ikinci bir açık takip bırakılmamalıdır. Başka ürün veya başka amaç için yapılan iş, ilk takibi kendiliğinden karşılamış sayılmaz.

### 21 Aralık 2026 · Tek güncel plan

25 Aralık takibi 20 Aralık’a başarıyla taşındığında kullanıcı yalnız 20 Aralık işini görür.
25 Aralık bilgisi değişiklik geçmişinde kalır. O güne ait açık kart, doluluk, hatırlatma,
gecikme veya performans eksiği kalmaz. Daha önce kuyruğa alınan bildirim gönderilmeden
hemen önce güncel planı kontrol et. Önceden gerçekleşmiş olay ve denetim geçmişini koru.

Öne almak görüşmeyi başlatmaz veya tamamlamaz. Personel 20 Aralık görüşmesinin
sonucunu kaydeder. Takip gerekiyorsa öneri bu görüşmenin sonucuna ve geçerli
zamanlama kuralına dayanır. Personel öneriyi değiştirirse gerekçe seçer. Yönetici
onayında örneğin 30 Aralık için aynı döngüde tam bir yeni takip oluşur. Eski plan
kendiliğinden geri gelmez. Geçerli sonlandırma kararında yeni takip oluşmaz.
Görüşme gerçekleşmezse mevcut kartın gerçek sonucunu çöz. Eski planı canlandırma.

Vazgeçme veya başarısız kayıt ilk planı değiştirmez. Yanıt belirsizse makbuzu ve
sunucudaki son durumu doğrula. Başka amaçlı ya da başka ürüne ait bağımsız bir
takip, yalnız müşteri aynı diye taşınamaz veya kapatılamaz.

## 2. Mevcut kararlara etkisi

| Sözleşme | Bu ekin anlamı |
| --- | --- |
| ENG-B.1 sabit kimlik, üyelik ve tek güncel üye | Öne alma, mevcut planlanmış işi hedefler; yeni bağımsız kök veya ikinci rutin halef üretmez. Döngü ve kaynak geçmişi korunur. |
| AK-03 aynı amaçta açık plan | Aynı müşteri aday bulmaya yeterlidir; hangi takibin karşılandığına karar vermeye yetmez. Sunucuya ait kanıtlı kapsam ve açık kullanıcı seçimi gerekir. |
| ENG-B.1 genel PATCH ve manuel devir sınırı | Zaten oluşturulmuş bağımsız bir yan işi döngüye almak bu ekin kapsamı değildir. İş oluşturma girişindeki açık seçimle mevcut takip üzerinde çalışan ayrı bir komut tasarlanır. Genel PATCH ile amaç/üyelik değiştirme yasağı sürer. |
| JOB-010 personel plan yetkisi | Kendi henüz başlamamış takibini öne almak için dar bir personel yetkisi önerilir. Bu, mevcut yönetim atamalı işlerin planını personelin değiştirememesi kuralına gelecekteki açık bir istisnadır; bugün uygulanmış veya genel PATCH yetkisi verilmiş sayılmaz. |
| D03-6 zaman sözü | Sistem önerisi ve personelin değişiklik nedeni de saklanır; personel tercihi, gönderim önerisi, yönetici kararı ve oluşan iş birbirinin üzerine yazılmaz. |
| JOB-008 / D03 takip oluşturma | Personelden zaman, sonuç/takip niyeti hazırlanırken alınır. Yeni takip işi mevcut yönetici onayı aşamasında oluşur. Önceden oluşmuş takibi yeniden planlamak ayrı bir işlemdir. |

Uygulama PR'ı, değişen JOB-008/010 kurallarını ve izin verilen tür dönüşümlerini testleriyle birlikte canonical kararlara işler. Bu tasarım eki genel personel iptal yetkisi, otomatik onay, yeni modül anahtarı veya ENG için genel R4 bekleme şartı oluşturmaz.

## 3. İş oluştururken mevcut takibi bulma

### 3.1 Adayların okunması

Müşteri seçildiğinde sunucu açık takip adaylarını ve yapılabilecek eylemleri döndürür. Oluşturma girişi müşteri, işler veya takvimden açılmış olabilir; müşteri bağlamı yeniden sorulmaz. Aday araması yalnız aynı güne veya keyfî bir 7 günlük pencereye sıkıştırılmaz: 20 gün sonraki takip de bulunmalıdır.

**Keşif ve işlem yetkisi ayrıdır.** Sunucu kullanıcının okuyabildiği açık takipleri ve her biri için izin verilen eylemleri ayrı bildirir. Öne alınabilen adaylar seçilebilir; okunabilen fakat öne alınamayan takipler bilgi ve uygun yönetici/çözüm yoluyla gösterilir. Okunamayan işlerin ayrıntıları ve sayıları açıklanmaz. “Öne alınabilir takip yok” ile “açık takip yok” aynı sonuç değildir.

- Öne alma adayı henüz başlamamış, gelecekte planlanmış ve aktörün işlem yapabildiği bir takip olmalıdır. Kanıtlı modern döngüde yalnız güncel üye hedeflenebilir.
- Başlamış, incelemeye sunulmuş veya terminal kart yeniden yeni işe çevrilmez. Gecikmiş açık takip varsa uygun mevcut çözüm yolu gösterilir; gelecekteymiş gibi “öne alma” önerilmez.
- Birden çok adayda tarih, amaç/kapsam ve okunmasına izin verilen sorumlu bilgisiyle seçim yapılır. En yakın tarih otomatik seçilmez; müşteri başına tek rutin varsayılmaz.
- Detay ve sayılar mevcut erişim sınırında kalır. Personelin başka personele ait işi okuma veya devralma yetkisi bu aramayla genişlemez. Sunucu, açıklayamadığı aynı kapsam çakışmasını ayrıntı sızdırmadan bildirir; yetkili yönetim yolu kullanılır.
- Yükleme hatası “takip yok” sayılmaz. Okuma yeniden denenebilir; son yazım aynı kapsam denetimini yine sunucuda yapar.
- Calendar kapalıyken de Core JobCard planları ve personel doluluk kuralları geçerlidir. Takip bulma yalnız görsel takvimdeki öğeleri tarayan istemci koduna bağlanmaz.

Tek aday örneği:

> **28 Aralık saat 10.00'da planlanmış bir takip var. Öne almak ister misiniz?**
>
> İmplant takibi · Planlanan sorumlu: Ece

Karar seçenekleri **“Bu takibi öne al”** ve **“Ayrı iş oluştur”** şeklinde eylemi açık söyler. Seçim henüz kayıt değiştirmez. Aynı amacı tekrarlayan ayrı iş, yalnız “Ayrı iş oluştur” seçildiği için AK-03'ten muaf olmaz; farklı gerçek ihtiyaç bağımsız iş olarak ilerleyebilir.

### 3.2 Öne alma ve iş türü

“Bu takibi öne al” seçiminde tanıdık iş oluşturma formu mevcut müşteri ve takip bağlamıyla açılır. İş türü, yeni zaman ve o türün gerekli alanları gösterilir. Kullanıcının girdiği uygun yeni zaman varsa taşınır; uygulama kendiliğinden “şimdi” seçip planı değiştirmez.

**21 Aralık 2026 · Ürün sahibi kararı. Mevcut JobCard kimliğini koru.** Form yeni iş oluşturma kadar kolaydır; işlem seçilmiş takip kartının planını günceller. Kaynak kart, döngü kimliği ve üyelik korunur; eski tarihte ikinci açık kart veya ikinci takvim rezervasyonu kalmaz. Yalnız yeniden planlamak üyeliği ilerletmez ve yeni rutin çocuk üretmez. İptal/ikame gerektiren ayrı JOB-009 akışı bu forma gizlenmez.

“İş türü” ile “hangi takip ihtiyacı karşılanıyor?” ayrı olgulardır. Örneğin aynı implant takibi için görüşmenin satış görüşmesine dönüşmesi değerlendirilebilir. Uygun türler ve bu türlerin rutin karar davranışı sunucu sözleşmesinde açıkça eşlenir; yalnız `engagementKind` metnini değiştirerek üyelik kuralı aşılmaz.

- Aynı kanıtlı kapsamı karşılayan, mevcut kart modeliyle uyumlu görüşme türü seçimi açık komutla uygulanabilir. Rutin yükümlülük, seçilen etiket nedeniyle kaybolmaz; tek seferlik iş de kendiliğinden rutine dönüşmez.
- Başka ürün grubuna ait görüşme, ayrı eğitim ihtiyacı veya ürün teslimi seçilen takibi otomatik tüketmez. Kullanıcıya ayrı iş sonucu gösterilir; açık seçimle normal ilgili iş akışına geçilir.
- Ürün teslimi ve satış kendi zorunlu kayıt/kanıt sözleşmelerinde kalır. Planı veya türü değiştirmek teslimat, satış ya da görüşme gerçekleşme kanıtı üretmez.
- Kesin tür uyumluluğu tablosu uygulama tasarımında tanımlanır. Desteklenmeyen dönüşümün nedenini göster; sessiz dönüşüm veya “tamamlandı” üretme.

Son özette eski/yeni tarih, seçilen iş türü, kapsam ve sorumlu görünür. Birincil işlem **“Takibi öne al”** olur. Yeni zaman eski zamandan daha erken değilse “öne alındı” sonucu gösterilmez; yeniden planlama için uygun yetkili yol kullanılır. Başarılı makbuz gerçek eski/yeni planı ve aynı iş kartını gösterir.

### 3.3 Önerilen yetki ve yaşam döngüsü sınırı

| Aktör/durum | Tasarım önerisi |
| --- | --- |
| Atanmış personel; kendi NEW/ACCEPTED takibi; henüz başlamamış; aynı müşteri/kapsam | Dar öne alma komutuyla kendi planını değiştirebilir. Her işlem yeni yönetici beklemesine dönüştürülmez. Bu özel yetki uygulama kararına açık yazılır; mevcut genel PATCH kısıtları korunur. |
| Yetkili MANAGER/ADMIN | Yetki kapsamındaki uygun takip için aynı akışı kullanır. Atama değişirse mevcut devir, teklif ve bildirim kuralları uygulanır. |
| Başka personele atanmış takip veya yönetim müdahalesi gerektiren teklif | Personel otomatik devralamaz, başka kişinin takvimini değiştiremez. Uygun yönetici yolu gösterilir. |
| Aktif yürütme, bekleyen gönderim, terminal kart veya modern bütünlük hatası | Öne alma işlemi yapılmaz; mevcut yetkili yaşam döngüsü/inceleme yolu kullanılır. |
| Üyeliği bilinmeyen legacy takip | Tam olarak seçilmiş kart, mevcut kaynak ve legacy sınıfı korunarak yalnız izinli plan değişikliği değerlendirilebilir. Modern üyelik veya amaç dönüşümü tahmin edilmez. Modern bozuk kayıt legacy diye kabul edilmez. |

Teklifin reddi, süresinin dolması, bırakılması, atama değişikliği veya geçerli kabulünün kaybı bu girişle gizlice düzeltilmez. Uygunluk ve gerekli teklif güncellemeleri ortak sunucu politikasına bağlanır. Daha erken bir plan başarıyla kaydedildiyse START yeni plan üzerinden değerlendirilir; eski tarihin erken başlama engeli bırakılmaz. İşlem kendiliğinden ACCEPT, START, gerçekleşme, submit veya APPROVE üretmez. Mevcut geçmiş görüşme (PM) ve V3 çözüm yolları kendi kanıtlarıyla çalışır.

Müşteriyle kesinleşmiş eski zaman değiştirilirse eski söz tarihçede kalır. Yeni zamanın da müşteriyle kesinleştiği varsayılmaz; gerekiyorsa yeni açık beyan alınır.

## 4. Yeni takibin zamanını personele sorma

Takip gerektiren/istenen görüşmenin sonucunu ve niyetini hazırlarken aynı yüzey içinde sorulur:

> **Bir sonraki takip ne zaman olsun?**
>
> Önerilen zaman: 28 Aralık, 10.00
>
> **“Önerilen zamanı kullan”** / **“Farklı zaman seç”**

Sistem önerisi sunucudan gelir; mevcut D03 7/14 gün hedefleri, kuruluş saat dilimi, süre ve uygun slot kuralları korunur. Bu ek yeni bir “20 gün” varsayılanı tanımlamaz. Önerilen değer formda hazır olabilir; doldurulmuş olması kaydetme, rutin devam teyidi veya müşteri randevu onayı değildir.

**Önerinin dayanağı.** Hazır zaman, geçerli kayıtlı sürüm ve bağlama ait sunucu değerlendirmesinden gelir. Böyle bir değerlendirme yoksa taslak aynı formda kaydedilir ve öneri yüklenir; tarih istemcide tahmin edilmez. Niyet, sonuç, tür, sorumlu veya uygunluğu etkileyen bağlam değişirse eski öneri güncelmiş gibi kullanılmaz. Personelin seçtiği zaman ve gerekçe, kendisine gösterilmiş belirli önerinin sürümü/bağlamıyla saklanır. Sonraki sistem hesabı bu önceki önerinin üzerine yazmaz ve personelin gerekçesini kendiliğinden silmez.

Önerilen zaman kullanılırsa değişiklik nedeni istenmez. Farklı zaman seçilirse ortak tarih/saat kontrolü ve kısa neden listesi açılır. Aşağıdaki liste **önerilen sözlüktür**, mevcut enum iddiası değildir:

| Önerilen neden | Kullanıcıya gösterilecek etiket |
| --- | --- |
| `CUSTOMER_REQUEST` | Müşteri farklı bir tarih istedi |
| `CUSTOMER_UNAVAILABLE` | Müşteri / klinik önerilen tarihte uygun değil |
| `AWAITING_EVALUATION` | Değerlendirme veya deneme sonucunu bekliyoruz |
| `STAFF_AVAILABILITY` | İş programım önerilen tarihe uygun değil |
| `ROUTE_PLAN` | Ziyaret / rota planına uygun başka zaman |
| `EARLIER_ATTENTION` | Daha erken takip gerekiyor |
| `OTHER` | Diğer — kısa açıklama |

Seçenekler değişiklik nedenini kaydeder; tarih doğrulamasını veya doluluk denetimini kaldırmaz. “Diğer” dışında ek serbest metin zorunlu kılınmaz. Son seçim gösterilen öneriye geri dönerse farklı zaman gerekçesi gereksiz yere zorunlu kalmaz.

**Tercih ve kesinleşmiş randevu ayrılır.** “Müşteri farklı tarih istedi” nedeni bile karşılıklı kesin randevu kanıtı değildir. Zamanın tercih mi, müşteriyle kesinleşmiş söz mü olduğu mevcut D03-6 anlamıyla açıkça kaydedilir.

**D03 niyeti korunur.** Bu soru takip hazırlanacak dalda açılır. Ek takip önermeme, gerekçeli döngü sonlandırma talebi veya takipsiz bitebilen eğitim/demo aynı şekilde ifade edilebilir. Bir tarih seçmek boş takip niyetini sessizce “rutin devam” yapmaz. Telefon talebine otomatik saha işi üretilmez.

**Yeni takip onayda oluşur.** Personel önerisi kalıcı taslak ve gönderim snapshot'ına girer. Henüz yalnız öneri varken takvimde gerçek takip kartı varmış gibi makbuz verilmez. Yönetici onayında oluşmuş çocuğa sonradan zaman cevabı bekleyen ikinci bir personel görevi eklenmez.

## 5. Yönetici incelemesi ve plan değişikliği

Yönetici tek yüzeyde şu bilgileri ayırt eder:

| Bilgi | Anlamı |
| --- | --- |
| Sistem önerisi | Personele gösterildiği andaki tarih/saat, öneri kaynağı ve değerlendirme bağlamı |
| Personel tercihi | Seçilen tarih/saat, değişiklik nedeni, varsa açıklama ve zamanın niteliği |
| Gönderilen öneri | İncelenen değişmez gönderim snapshot'ındaki öneri |
| Yönetici kararı | Nihai plan, karar veren ve değişiklik varsa eski/yeni değerler ile kısa gerekçe |
| Oluşan/güncellenen takip | Gerçek komut makbuzundaki kart ve uygulanmış zaman |

Yönetici personelin önerisini kabul edebilir veya uygun başka bir zaman seçebilir. Personelin özgün önerisi ve nedeni silinmez. Değişiklik personelin iş görünümünde ve uygun bildirim/tarihçede açıkça görünür. Bildirim eski/yeni planı doğru yansıtmalı; müşteri teyidi verilmiş gibi konuşmamalıdır.

Geç onayda SYSTEM önerisi mevcut kurallarla yeniden hesaplanabilir. Personele daha önce gösterilen öneri, güncel hesap ve onaylanacak plan ayrı gösterilir. İnsan tarafından verilen belirli zaman sessizce başka slota taşınmaz; geçersiz veya doluysa yönetici geçerli plan seçer ya da mevcut revizyon yolunu kullanır. Değişen saat müşteriyle yeniden kesinleşmiş sayılmaz.

## 6. Tek ve sade etkileşim yüzeyi

Bu ek bir görsel yeniden tasarım değil, [ENG-UI handoff](ENG-UI-uygulama-handoff.md) içindeki ilgili formların kapsamlı davranış ekidir. `PRODUCT.md`, `DESIGN.md`, UI-007/010 ve P-01/P-02/P-03 uygulanır. P-14 yaşam döngüsü göstergesi form adımı veya tıklanabilir sihirbaza dönüştürülmez.

| Yüzey | Okuma ve işlem sırası | Mevcut sahip |
| --- | --- | --- |
| İş oluşturma | Müşteri → mevcut takip özeti ve karar → iş türü ve gerekli alanlar → zaman → işlem sonucu → tek işlem | Mevcut oluşturma sayfası/formu; ikinci bağımsız oluşturma formu açılmaz |
| Personel sonuç/takip niyeti | Görüşme bağlamı → gerçekleşme/sonuç → takip niyeti → önerilen zaman → yalnız değişirse neden → kayıt/teyit sonucu | Mevcut görüşme formu ve gerektiği aşamada JobWorkflowDialog |
| Yönetici kararı | Gönderim bağlamı → personelin zamanı/nedeni → güncel uygunluk → nihai plan → kararın sonucu | Mevcut karar yüzeyi ve FollowUpProposalSection |

Mevcut dedicated sayfa korunur; zaten drawer olan yüzey `ResponsiveFormDrawer` kullanır. `FormControl`, kısa seçenekler için native select, `WheelDateTimeField`, mevcut slot önerileri ve geri bildirim bileşenleri kullanılır. Bağlamda bilinen müşteri ve kaynak tekrar sorulmaz. Bir seferde yalnız seçilen dalın alanları görünür; tarihte değişiklik yoksa neden alanı açılmaz.

Kaydet, kayıtlı sürümden değerlendir, gerekiyorsa rutin planı teyit et ve kontrole gönder ayrı sunucu etkileri olarak kalır. Aynı form bağlamında anlaşılır geri bildirimle yürütülür; kullanıcı ikinci bir zaman formunda aynı cevabı tekrarlamaz. Bu ek gizli otomatik submit veya henüz desteklenmeyen canlı önizleme endpoint'i varsaymaz.

Her formda ilgili bağlamın yanında bir birincil eylem ve uygun “Vazgeç” vardır. Kısa bildirim tek başarı kanıtı olmaz. Mobil tek sütun, açık klavye/tarih seçiciyle erişilebilir alt eylemler, uzun Türkçe metinler, odak ve yedi AppShell modu [ortak kabul kapısına](../../features/connected-workflows-ui-acceptance.md) göre doğrulanır.

## 7. Kayıt, yarış ve hata davranışı

- Aday seçme, form açma ve yerel tür/zaman değiştirme veriyi değiştirmez. Vazgeçme eski takip kartını ve takvim rezervasyonunu korur.
- Öne alma komutu seçilmiş kart kimliği, beklenen kart sürümü, varsa döngü/sürüm bağlamı ve özgün işlem kimliğiyle çalışır. Son yazımda erişim, atama, durum, kapsam, tür uyumluluğu, müşteri/personel uygunluğu ve doluluk yeniden doğrulanır.
- Aynı takip için iki kişi yarışırsa yalnız geçerli tek güncelleme gerçekleşir. Kaybeden işlem yeni bir kart yaratmaz veya başka takibe uygulanmaz. 409'da geçerli girdi korunur, güncel durumla yeniden değerlendirme istenir.
- Plan değişikliği, geçmişe eski/yeni değerlerin eklenmesi, gerekli teklif/rezervasyon etkileri ve makbuz birlikte commit edilir. Bildirim ve canlı güncellemenin kaynağı bu commit'tir; sahte atama olayı kullanılmaz.
- Yeniden deneme aynı işlemin makbuzuna döner. Yanıt kaybı “başarısız” veya “başarılı” diye tahmin edilmez; özgün kimlik, hedef ve gövde korunur. Başarılı makbuz sonraki okuma hatasıyla silinmez.
- Zaman tercihinin yazımı, immutable gönderim snapshot'ı ve yönetici karar kanıtı ENG-A2.1/A2.2 sahipliğinde kalır. Gerekli yeni alanlar için sürümlü API/şema, eski istemci davranışı, restore ve rapor etkisi uygulama diliminde birlikte tasarlanır.
- Plan değişikliği fiilî görüşme zamanını, kaydedilmiş gerçekleşmeyi veya geçmiş performans ölçümlerini yeniden yazmaz. Sıradaki takip ancak normal sonuç ve yönetici kararıyla oluşur.

## 8. Acceptance scenarios — implementation evidence required

The rows below are planned acceptance cases, not executed results.

| ID | Scenario | Required result |
| --- | --- | --- |
| FP-01 | A follow-up is scheduled for day 20; its assignee opens a same-purpose job on day 15 and selects bring-forward. | Preserve the existing job, source and cycle identity; move its valid plan to day 15; leave one open obligation and no reservation at day 20. Complete and approve that same job, then create the required next follow-up exactly once in the same cycle; the old day-20 plan must not reappear or become the new scheduling basis. |
| FP-02 | The user changes compatible visit kind while bringing the plan forward. | Validate the explicit kind/scope mapping; preserve routine membership and its next-step obligations through normal completion and approval. A kind-label change must not suppress the next required follow-up. Unsupported conversion offers the explicit separate-job path. |
| FP-03 | The customer has two follow-ups for different product scopes. | Display only authorized candidates, require explicit selection, and leave the other follow-up unchanged. |
| FP-04 | The new job is a separate delivery, training need or different product purpose. | Use that domain's normal creation and evidence rules; do not close, consume or reclassify the existing follow-up. |
| FP-05 | Staff uses an eligible self-assigned follow-up; another variant belongs to another staff member or has an invalid offer. | Apply the documented narrow self-service capability; enforce cross-assignee and offer recovery boundaries server-side. Show readable but non-actionable follow-ups without granting new read or transfer rights. |
| FP-06 | The user selects a candidate and then cancels or changes customer. | No mutation or lost reservation; no old customer selection, sensitive draft or receipt leaks into the new context. |
| FP-07 | Staff keeps the system time, changes it with a listed reason, uses OTHER, returns to the original suggestion, or changes a field that invalidates the suggestion. | Require a reason only for a different final time and an explanation for OTHER; bind the preference/reason to the shown suggestion context. Re-evaluate invalidated context without silently overwriting the earlier suggestion or staff preference. |
| FP-08 | A preferred time and a customer-confirmed appointment have the same timestamp. | Keep their distinct meaning; selecting a default or a customer-request reason alone never confirms an appointment. |
| FP-09 | Management accepts or changes the staff proposal, including late approval and occupied/past human time. | Preserve the staff preference/reason; show and persist the final difference; do not silently move human time or invent renewed customer confirmation. |
| FP-10 | Staff records the outcome and sends the proposal for review. | Create no child before approval; create exactly the authorized child at approval; do not ask staff to complete a second timing task afterward. |
| FP-11 | Two different action keys race to move the same follow-up; repeat a successful key after response loss. | Commit one valid update, preserve conflicting draft input, and replay the original receipt without extra jobs, audit effects or reservations. |
| FP-12 | The chosen follow-up starts, is reassigned, expires or changes while the form is open. | Re-evaluate current eligibility and versions; never silently retarget or fabricate acceptance/start/completion. A valid new plan controls later START timing. |
| FP-13 | The candidate list fails; Calendar is disabled; legacy membership is unknown; modern membership is broken. | Distinguish read failure, no readable follow-ups and no actionable follow-ups; keep Core planning checks; preserve legacy identity without guessing membership; reject modern corruption. |
| FP-14 | Routine continuation, no-extra-follow-up, cycle-end request, no-follow-up training and phone intent. | Preserve the separate D03 decisions and supported channels; a default date does not manufacture follow-up intent. |
| FP-15 | Roll back a final-stage mutation failure, restore records, and use an older client. | Keep job, cycle, reservation and receipt consistency; preserve preference/decision provenance; reject lossy writes without fabricated legacy mappings. |
| FP-16 | Exercise staff and manager paths in all required AppShell modes and refresh/error states. | Keep one reachable action, conditional fields, focus and valid drafts; provide actual screenshots, interaction evidence and real-command results. |

### FP-01 regression checks · 21 December 2026

- **FP-01a** Move 25 December to 20 December. Assert one active card, the same ID and one reservation. Run the old reminder and lateness jobs after the move. Assert no stale notification, task, adverse metric or overdue item. Preserve the change log.
- **FP-01b** Complete the moved visit. On approval with continuation, create exactly one successor based on that visit (e.g. 30 December). Repeat the request and refresh all views. Assert no resurrected plan. An authorized cycle end creates zero successors.
- **FP-01c** Cancel the form, reject a conflicting write and simulate a lost response separately. The first two keep the previous plan. Resolve the last by receipt. An unrelated purpose stays unchanged in all cases.

## 9. Uygulama yeri ve doğrulama durumu

Bu kapsam ENG-B / AK-03 içinde kalır; ayrı bir genel öneri motoru veya onaylanmış yeni “ENG-B.2” fazı ilan edilmez.

1. ENG-B.1 fiziksel kapsam/üyelik tasarımına aday bulma, kart kimliği korunarak öne alma ve tür uyumluluğu eklenir. Personelin dar yetkisi JOB-010 ile açıkça uzlaştırılır.
2. D03-6 ve ENG-A2.1/A2.2 öneri/snapshot/karar alanlarına zaman kaynağı ve yapılandırılmış gerekçe eklenir. Mevcut sürümlü kapanış ve replay düzeni korunur.
3. ENG-UI-A/B/C ilgili oluşturma, personel, yönetici ve müşteri girişlerinde aynı sözleşmeyi kullanır. Form değişiklikleri mevcut PM/V3 yüzeylerinin kabul edilmiş düzenini temel alır.
4. ENG-ACCEPT, FP-01–16'yı izole PostgreSQL 17, gerçek API/Vite, personel/yönetici oturumları ve gereken tarayıcı/görsel kanıtlarla çalıştırır. PM/V3 ile eşzamanlı dosya sahipliği ilgili uygulama PR'larında koordine edilir.

**ENG-B.1 uygulama durumu · §3.1.** Kontrollü [açık takip okuması](../../../SERVORA_MED_API_DRAFT.md#eng-b1-controlled-follow-up-discovery)
aynı müşterinin erişilebilir FOLLOW_UP görüşmelerini ayrı kart ve varsa döngü
sürümleriyle sunar. İzole kabul, adayların ayrılmasını, atama değişiminde
görünürlüğü ve geri yükleme sonrasındaki okumayı sınar. Üretim kaydı kapalıdır.
**ENG-B.1 uygulama durumu · §3.2–3.3.** İzole sunucuda [öne alma komutu](../../../SERVORA_MED_API_DRAFT.md#eng-b1-controlled-bring-forward)
aynı kartı, süreyi, atananı, amacı ve döngü sürümünü korur.
`SALES_MEETING / FOLLOW_UP` desteklenir. Satış, teslimat ve başka amaçlar
ayrı iş gerektirir. Personel yetkisi yalnız kendi başlamamış takibinde geçerlidir.
Teklif, hatırlatma, plan geçmişi ve tekrar makbuzu aynı işlemde güncellenir.

**ENG-B.1 uygulama durumu · §4, D03-6 öneri okuması.** İzole sunucudaki
[taslak zaman önerisi](../../../SERVORA_MED_API_DRAFT.md#eng-b1-controlled-draft-follow-up-time)
atanan personelin kayıtlı G7/G14 taslağını tek tutarlı okumada değerlendirir.
Teyit öncesinde gösterilebilir. İş, rezervasyon veya müşteri sözü oluşturmaz.
İzole POST, personelin seçimini ve farklı saat gerekçesini gösterilen önerinin
sürümü ve bağlamıyla saklar. GET son tercihi yeni hesaptan ayrı gösterir.
Müşteri talebi randevu teyidi sayılmaz. Tekli ve satışla çiftli gönderimde
geçerli tercih, gösterilen öneri ve gerekçe aynı değişmez gönderim kaydında
saklanır. Gönderilen plan ayrı alanlarda kalır.

D03-6 kapsamında izole kabul testi, gönderimden sonra dolan SYSTEM saatinin
yeniden hesaplanmasını ve personelin seçtiği saatin çakışma halinde açık
yönetici kararı gerektirmesini sınar. Yönetici geçmişinde gönderilen öneri
(A), onay öncesi plan (B) ve onayla oluşan plan (C) ayrı okunur. G7 testi
ilk uygun saati, bir saatlik süreyi ve aynı takip kartının öne alınmasını
doğrular. G14 testinde reddedilen işlem anahtarı FAILED kalır, yeni anahtarla
yapılan düzeltme tek makbuz ve tek takip kartı üretir.

snapshot-v1 geri yüklemesinde tercihli onayların C başlangıç ve bitişi aynı
kurum ve takip kartının FOLLOW_UP_CREATE kaynaklı 1. plan revizyonuyla
eşleşmelidir. Kart sonradan öne alınsa da C ilk saatleri korur. Eksik veya
farklı kaynaklı ilk revizyon, saat uyuşmazlığı ve karar türü ya da B/C
farkıyla çelişen bayraklar reddedilir. Arayüz, tam FP kabulü ve üretim
açılışı bekliyor.

**Agent handoff.** Reconcile ENG-B.1, D03-6, JOB-010 and current main before coding. Design the server-side move, reminder invalidation and retry contract together. Check Calendar, Jobs, customer history, notifications, reporting and intervention views against FP-01a–c. Record exact revision, commands, expected and observed effects, unresolved permission or kind mappings and remaining risks. Capture tutorial media only after the real workflow ships to the isolated test environment. This document does not grant implementation or deployment authority.

**13 Aralık tarihli ilk tasarım ekinin kanıt sınırı** — mevcut belgeler ve ürün talebi üzerinden tasarım/tutarlılık incelemesi yapılmıştır. Yeni sunucu komutu, veritabanı alanı, arayüz veya bildirim uygulanmamıştır. Build, PostgreSQL, Chrome/Chromium/Playwright ve production senaryoları bu ek için çalıştırılmamıştır.
