# ENG-B.1 · Rutin ziyaret döngüsünün kimliği ve kararları

**İnceleme taslağı.** Taban `7984263a3275cf7a5269b4f458429a44bcc1a91f` (#579). D03 ürün kararları kabul edildi. Sabit UUID, ayrı üyelik, ilk döngü etkisinde kurulum ve manuel yan işlerin otomatik devralmaması inceleme sonrası seçilen tasarım yönüdür. 2 Aralık ürün sahibi onayıyla §5’te iki ek ürün kararı netleştirildi. Kabul kaydı #580 merge’üdür; fiziksel DDL ve komut uygulaması ayrıca incelenir. Kodlama, migration, genel aktivasyon ve production HOLD. [D03 kararları](ENG-B-D03-karar-paketi.md) · [ENG-A2.1 veri modeli](ENG-A2.1-veri-ve-okuma.md) · [ENG-A2.2 komut sözleşmesi](ENG-A2.2-komut-sozlesmesi.md)

Aynı klinikte implant ve görüntüleme cihazı için bağımsız iki rutin ziyaret yürüyebilir. Birinin takibini kapatmak diğerine dokunmamalı. Üstelik JOB-009 ikamesi, iptal edilen kartla aynı kaynak ziyareti gösterir. Kaynaksız bir FOLLOW_UP yeniden planlandığında bu kaynak ikisinde de boş kalabilir. Bu yüzden müşteri, konu, atanan veya kaynak kartından döngü kimliği hesaplamak yerine değişmez bir UUID ve kanıtlı kart üyeliği önerilir. [Kaynak bağı](../../../server/src/db/migrations/022_job_card_follow_up_links.sql) · [İkame kartının oluşturulması](../../../server/src/modules/job-cards/service.ts#L8116-L8159)

## 13 Aralık eki · Mevcut takip ve zaman tercihi

[ENG-B takip planlama eki](ENG-B-follow-up-planning.md), iş oluşturma sırasında mevcut takibi bulup açık seçimle öne alma, uygun iş türünü seçme ve yeni takip önerisinde personelden zaman/gerekçe alma talebini kaydeder. Bu kapsam AK-03 ve D03-6 içinde tasarlanır. Önerilen ilk uygulama mevcut takip kartı ve döngü kimliğini korur; önceden açılmış bağımsız yan işe otomatik üyelik veya genel PATCH ile amaç dönüşümü vermez. Kendi henüz başlamamış takibini öne alma için önerilen dar personel yetkisi JOB-010'da açıkça ele alınacaktır. Ayrıntılı komut ve tür eşlemesi inceleme taslağıdır; runtime uygulanmış sayılmaz.

## 1. Fiziksel model önerisi

| Kayıt | Anahtarlar, sahiplik ve doğrulama |
|---|---|
| Rutin döngü | Önerilen `visit_cycles` satırında UUID, kurum, müşteri, BUSINESS/DEMO ve varsa dataset, başlangıç kartı, ACTIVE/ENDED, monoton sürüm, güncel üye kartı ve kapanış kanıtı bulunur. Kurum + başlangıç kartı tekildir. Müşteri birden fazla bağımsız döngüye sahip olabilir. Oluşum anı ve kurucu komut activity’si saklanır. |
| Üyelik | Önerilen `visit_cycle_members` satırında kurum, döngü, kart, önceki üye, giriş biçimi (başlangıç / rutin onay çocuğu / JOB-009 rutin ikamesi) ve oluşturucu işlem kanıtı bulunur. Kurum + kart tekildir. Önceki üye aynı döngüdedir. Önceki üyeden en fazla bir rutin halef çıkabilir. Başlangıç satırının öncülü boştur. Normal işletimde üyelik satırı değişmez. |
| Karar kanıtı | D03 için #578’in gönderim kapanışı, JOB-009 için yetkili CANCEL activity’si ve makbuz kullanılır. Kanıt, döngü kimliğini ve önceki/sonraki döngü sürümünü taşır. İkamede JOB_CREATED ve `replacesJobCardId` da bağlanır. Döngü durumu aynı transaction’da güncellenir. İkinci bir yönetici karar defteri açılmaz. |

Kurum ve kart kapsamı bileşik FK ile korunur. Döngünün güncel kartı aynı döngünün üyesini göstermelidir. ACTIVE satırın tam bir güncel üyesi ve uygulanabilir, terminal olmayan güncel işi; ENDED satırın ise bir sonlandırma kanıtı ve sıfır güncel üyesi vardır. Commit edilmiş ACTIVE uç COMPLETED/CANCELLED/INVALIDATED olamaz. Son üye tarihçede kalır. Düzenli müşteri bağı, veri sınıfı/dataset, uygun görüşme türü ve oluşturucu komutun yetkisi kilit altında ayrıca doğrulanır. Kurum + müşteri + durum üzerinden listeleme ve döngü + üye üzerinden geçmiş okuması yeterlidir. İşin sürümü ile döngünün sürümü farklı işlemleri korur.

**FK ve ilk kurulum (P3-01).** (Kurum, döngü, kart) bileşik benzersizliği üzerinden aynı döngüye ait öncül ve güncel uç FK’leri kurulur. (Kurum, kart) tekil; NULL olmayan öncül başına tek halef ve döngü başına tek kök zorlanır. Önerilen çözüm güncel üye bileşik FK’sini transaction sonuna ertelenebilir yapmaktır (DEFERRABLE; kesin DDL ayrıca incelenir). Kök kart kilidi altında yeni döngü satırı son geçerli uç kimliğiyle, kök ve gerekiyorsa halef üyelik aynı transaction’da eklenir; commit öncesinde tüm bağlar doğrulanır. İlk işlem bitişse ENDED ve bitiş kanıtıyla kurulur, kök üye saklanır. ACTIVE için geçici NULL uçla CHECK gevşetilmez. Restore yükleme sırası, ertelenmiş FK doğrulaması, tek kök/halef ve terminal olmayan uç semantiği test edilir.

**Alternatifler.** Kartta yalnız bir `cycle_id` sütunu okumayı kolaylaştırır, ancak ikame ile normal çocuğu, üyeliğin kaynağını ve devam/sonlandırma için ortak kilidi ayrıca çözmek gerekir. Kaynak zincirini her okumada yürümek tarihsel gezinmede kullanılabilir. Aynı kaynağa bağlı manuel yan işler ve kaynaksız ikameler için bu yöntem tek başına güvenilir üyelik üretmez.

## 2. İlk üye, halef ve istisnalar

### Sunucuya ait süreklilik sınıfları (P2-01)

`engagementKind` tek başına süreklilik kanıtı değildir. Mevcut onay çocuğu SALES_MEETING ise FOLLOW_UP amacı taşır ve JOB-008/JOB-009 bu amaca göre karar verir. [Onay çocuğu](../../../server/src/modules/job-cards/service.ts#L3340-L3384) · [JOB-008/009 predikatları](../../../server/src/modules/job-cards/follow-up-policy.ts#L102-L134). Yeni sözleşmede sunucu oluşturma kanıtı ve üyelikten dört semantik sınıfı çözer; fiziksel enum/sütun adları uygulama tasarımına bırakılır. Buradaki UNKNOWN_LEGACY, ENG-A2 gerçekleşme sınıfından ayrı bir olgudur.

| Sınıf | Üyelik ve karar etkisi |
|---|---|
| Kanıtlı yeni rutin kökü | Sürümlü başlangıç kanıtı var, henüz UUID yok. İlk geçerli devam/sonlandırma etkisinde kimlik kurulur; rutin karar kuralları UUID öncesinde de geçerlidir. |
| Kanıtlı döngü üyesi | Sabit UUID ve doğrulanmış üyelik. Yalnız ACTIVE güncel üye döngüyü ilerletebilir/sonlandırabilir; geçmiş üye ucu geri alamaz. |
| Tek seferlik takip / rutin dışı yan iş | Sürümlü rutin dışı kanıt. FOLLOW_UP amacı taşısa bile JOB-008 zorunlu rutin çocuk üretmez. Açık talep yalnız izinli tek seferlik aksiyona yol açabilir. |
| UNKNOWN_LEGACY | Yeni nesil işaret yok, eski üyelik belirlenemiyor. Mevcut legacy JOB-008/009 sürer; çıktısı otomatik modern kök/üye sayılmaz. |

Yeni tek seferlik FOLLOW_UP iptalinde geçerli yeni tarihle atomik ikame veya gerekçeli tek işi iptal etme mümkündür. İkame tek seferlik sınıfı devralır; UUID ve END_CYCLE kanıtı oluşmaz. Mevcut END_CYCLE payload’ı tek iş iptali olarak sessizce yeniden yorumlanmaz. Kontrollü kurulumda V2 istemcisi gerekçeyle CANCEL_ONCE veya yeni tarihle RESCHEDULE gönderir. Karar işlem kimliğine girer. Bekleyen gönderim aynı işlemde kapanır. Eski istemci tek seferlik işi iptal edemez. İşaretsiz eski kayıtlarda JOB-009 korunur. [İptal kapısı](../../../server/src/modules/job-cards/follow-up-policy.ts#L179-L210). Eksik modern sınıf/üyelik veya çelişkili kaynak bütünlük hatasıdır; NULL üyelik tek başına tek seferlik, yeni kök veya legacy muafiyeti değildir. Eski istemci veya genel PATCH sınıfı değiştiremez.

### Yetkili geçmiş okuması

[Kontrollü müşteri geçmişi](../../../SERVORA_MED_API_DRAFT.md#eng-b1-controlled-customer-visit-history)
ziyaretleri kart bazında listeler. Yönetici kendi kurumundaki müşteri ziyaretlerini,
personel yalnız kendisine atanmış kartları görür. Devirden sonraki ilk okumada
yetki yeniden denetlenir. Bir sayfada güncel kartın görünmemesi döngünün bittiği
anlamına gelmez. Bitişi doğrulayan kayıt `ENDED` durumudur. Eski, belirsiz kayıtlar
ve tek seferlik işler döngüye eklenmez. Aynı müşteri için ayrı amaçla planlanan
ziyaret mevcut döngünün saatini veya üyelerini değiştirmez.

### Üyelik kuralları

- **Yeni bağımsız başlangıç.** Kontrollü yazımda yeni CUSTOMER_VISIT veya bağımsız FOLLOW_UP açık rutin başlangıç niyetiyle yaratılırken sunucu bu kartın yeni kök olmaya uygun olduğunu sürümlü oluşturma kanıtında belirtir. Öneri, UUID ve ilk üyeliği ilk döngü etkisi sırasında atomik oluşturmaktır. Dolayısıyla boş plan, PATCH veya submit kendi başına etkin döngü üretmez. İlk işlem D03-4 kabulüyse aynı transaction’da başlangıç ve bitiş kaydedilir. Yeni bağımsız FOLLOW_UP’ın ilk işlemi JOB-009 iptali de olabilir. Yeni kök işareti olmayan eski kart, tek seferlik iş veya legacy’den doğan çocuk aynı yoldan otomatik köke dönüştürülemez.
- **Onayla devam.** Güncel üyenin onay çocuğu aynı döngüyü devralır. Yeni üyelik, eski üye, kapanış snapshot’ı ve gerçek çocuk ID’si birbirini doğrular. Önceki üyeyi atlayarak yeni uç seçilemez. JOB-008’in onay çocuklarında derinlik sınırı bulunmaz. Genel manuel takipte mevcut 10 seviye sınırı sürer.
- **JOB-009 ikamesi.** Yeni kart döngüde iptal edilen kartın halefidir. Operasyonel `source_job_card_id` ise iptal edilenin kaynak ziyaretini veya mevcut null değerini korur. Böylece soy ve ikame geçmişi ayrı okunur. Saat, doluluk, müşteri sıklığı, talimat, öncelik, kişi, atanan, DEMO dataset ve JOB-010 teklif kuralları mevcut komuta aittir. [JOB-008 ve JOB-009](../../../DECISIONS.md#L3142-L3275)
- **Manuel ve rutin dışı işler.** Aynı karttan manuel iş açmak o döngünün güncel üyesini değiştirmez. İkinci bir manuel işi mevcut döngüye bağlamak için yetkili ve açık bir devir komutu gerekir. Bu komut ve mevcut uç üzerindeki etkisi onaylanana kadar otomatik üyelik verilmez. D03-5 kapsamındaki eğitim veya demo takipsiz tamamlanabilir. Açık taleple üretilen tek sonraki iş kendi kaynağı ve tek seferlik sınıfıyla gösterilir. Rutin dışı atanın döngü üyeliği çocuğa varsayılmaz. Manuel devir ilk sürüm dışıdır; mevcut uç etkisi ve ortak kilit/kanıt sözleşmesi ayrı kabul edilene kadar kapalıdır.
- **Bağlam değişikliği.** Üye kartın müşterisi veya amacı değişip üyelik anlamını bozacaksa genel kart PATCH’i reddedilir. Geçerli atama değişikliği döngü kimliğini korur. Yeni kökün bağlamı da üyelik öncesi korunur; genel PATCH müşteri/amaç değişikliğiyle sınıfı örtülü dönüştüremez. #579’daki kurala göre özgün beyan sahibi, yeni atanan ve planı onaylayan kişi ayrı izlenir. Eski teyitlerin yeniden kullanımı etki bağlamına göre denetlenir. Satışa, fiziksel teslimata veya aynı müşterideki diğer işlere üyelik aktarılmaz.

## 3. D03 karar politikası

| Beyan ve saha örneği | Karar ve etkisi |
|---|---|
| “Hekim numuneyle ilgilendi, rutin ziyarette değerlendirelim.” | Teyit edilmiş rutin devamda INTERESTED için hedef 14 takvim günüdür. DECISION_PENDING durumunda açık tarih veya teyit edilmiş devamda 7 gün kullanılır. Boş niyet için etki gösterilip teyit alınır. |
| “Hekime ulaşılamadı.” | Geçerli nedenli NOT_HELD için rutin devam hedefi 7 gündür. Gerçek saat/kişi/sonuç boş kalır. NOT_HELD nedeni OTHER ise açıklama gerekir. |
| “Bu görüşmeye özel ek takip önermiyorum.” | Yönetici rutin planla onaylar, farklı geçerli tarihle onaylar veya gerekçeli revizyon ister. Ön seçim yoktur. Her iki onayda bir çocuk ve yeni güncel üye, revizyonda sıfır çocuk ve aynı güncel üye vardır. Rutin devamda olumlu ilgi 14 gün, karar bekleme, NOT_INTERESTED, açıklamalı HELD/OTHER veya geçerli NOT_HELD 7 gündür. |
| “Klinik bu ürün grubu için rutin ziyareti sonlandırmamızı istiyor.” | Gerekçeli D03-4 talebi gönderime bağlanır. Yönetici kabul ederse yalnız bu döngü ENDED olur ve çocuk açılmaz. Reddederse uygulanabilir devam planı ve bir çocuk gerekir. Açık tarih yoksa 7 gün hedeflenebilir. |
| “Salı 10.00’da arayın.” | İstenen kanal ile iş türü, tercih edilen zaman ile müşteriyle kesinleşmiş zaman ayrı tutulur. FLOW-C telefon temsilini belirleyene kadar otomatik saha ziyareti önerilmez. Süre veya kanal değişikliği yeniden değerlendirilir. |

7/14 gün kuruluşun yerel takviminde değerlendirme tarihine eklenir. Otomatik planda kaynak saat, 15 dakika taban ve ızgara, 08–19 çalışma aralığı, pazar ve mevcut 30 günlük arama ufku korunur. Uzak hedef için JOB-008’in ayrı hedef ufku uygulanır. Rutin plan teyidi belirli bir saat için müşteri onayı sayılmaz. Geç onayda SYSTEM zamanı yeniden hesaplanabilir. İnsan seçimi doluluk ve geçerlilik denetiminden geçer. Uygun slot yoksa yönetici manuel geçerli plan seçer veya revizyon ister. Takipsiz rutin devam, tarihsiz atlama ve geçersiz planla başarılı ret üretilmez. [Zaman politikası](../../../server/src/modules/job-cards/follow-up-policy.ts#L212-L287)

**D03-1 kontrollü sunucu uygulaması.** [V2 taslak ve onay akışında](../../../SERVORA_MED_API_DRAFT.md#eng-b1-controlled-pending-decision)
kanıtlı rutin kök ve aktif üyede HELD / DECISION_PENDING desteklenir.
Boş niyette gösterilen önizlemenin kabulü açık devam seçimi ve teyit gerektirir.
Esnek G7 hedefi ile müşteriyle kesinleşmiş saat ayrı korunur. İzole kabulde
ilk onay döngüyü başlatır, sonraki onay aynı UUID ile sürümü artırır.
Gönderim ve onay makbuzlarının kimlikleri geri yüklemeden sonra da sınanır.
Telefon, ek takip istememe ve döngü bitişi ayrı kararlardır. Bu değişiklik
arayüzü veya üretim yazımını açmaz.

**D03-2 olumlu ilgi önizlemesi.** [V2 taslağında](../../../SERVORA_MED_API_DRAFT.md#eng-b1-controlled-interest-preview)
kanıtlı rutin kök veya aktif üyede HELD / INTERESTED beyanının yalnızca niyeti
eksikse rutin devam etkisi gösterilir. Esnek hedef 14 yerel takvim günüdür.
Müşteriyle kesinleşmiş geçerli saat korunur. Önizleme niyet seçmez, saat ayırmaz
ve gönderime izin vermez. Personel bu planı açık seçim ve teyitle kabul edebilir.
Ek takip istememe ve rutin bitişi ayrı kararlardır.

**İki farklı rutin bitiş yolu.** D03-4, gönderimi inceleyen yönetimin kararıdır. JOB-009 ise kanıtlı rutin veya mevcut saf legacy FOLLOW_UP iptal komutudur. Yeni tek seferlik işin iptali §2’de ayrıdır. Kim mevcut politikaya göre iptal edebiliyorsa o kişi `RESCHEDULE` veya yapılandırılmış neden ve açıklamayla `END_CYCLE` seçer. Bu yola ek yönetici onayı konulmaz. JOB-010 bayrakları ve kart durumu iptal yetkisine uygulanır. Bekleyen gönderim varsa CANCEL aynı işlemde o çevrimi kapatır. Satışa iptal yayılmaz. Henüz üye olmamış yeni CUSTOMER_VISIT kökünün mevcut iptalinde UUID veya rutin bitiş kanıtı üretilmez. [İptal alanı](../../../server/src/db/migrations/062_follow_up_cycle_end_reason.sql) · [Komut yetkisi](../../../server/src/modules/job-cards/policy.ts#L156-L168)

### D03-3/4 kontrollü sunucu uygulaması

V2 ve izole döngü defteriyle GY beyanları, yöneticinin gerekçeli revizyonu,
otomatik veya tarihli devamı ve ayrı bitiş talebini kabul ya da reddetmesi
[API sözleşmesinde](../../../SERVORA_MED_API_DRAFT.md#eng-b1-controlled-manager-review)
tanımlıdır. [Kabul senaryoları](../../../server/tests/helpers/eng-acceptance.ts)
aynı müşteride bağımsız döngüleri, eş satışları, çakışan yönetici kararlarını,
ilk kararda bitişi ve geri yüklemeden sonra tekrarı kapsar.

**29 Aralık 2026 · JOB-009.** [Kontrollü iptal komutu](../../../SERVORA_MED_API_DRAFT.md#eng-b1-controlled-routine-cancellation)
işaretli bağımsız FOLLOW_UP kökünde veya aktif uçta çalışır. İkame üyeliği
önceki kartı ve JOB_CANCELLED işlemini saklar. Bağlı satış ve diğer döngüler
korunur. Bekleyen gönderim varsa aynı işlemde kapanır. Önceki şemada bu yol
kapalı kalır. [Karar kaydı](../../../DECISIONS.md#controlled-eng-b1-routine-cancellation--2026-12-29)
JOB-010 yetkisini korur. Tek seferlik işler, rapor geçişi, arayüz ve genel
aktivasyon ayrı çalışmalardır.

## 4. Atomik devam veya sonlandırma

1. Yetkili özgün komut için önce kayıtlı tekli/çiftli kimlik ve özgün katılımcı aranır. Tam replay eski makbuzu döndürür. Bugünkü üye, eş satış veya döngü durumu tekrarın hedefini değiştirmez. Yeni tipli kararda görüntülenen snapshot, döngü ve beklenen sürümleri açıkça hedefle. İlk kökte henüz UUID yoksa hedef kart kimliği ve açık başlangıç niyetiyle doğrula. Legacy isteğin hash’ine sunucuda çözülen kimlik ekleme.
2. 049 rezervasyonunu koru. Finalization’da makbuz anahtarı → ID sıralı kullanıcılar → müşteri → kişi → ürün → ID sıralı mevcut kartlar → 049 intent’leri (varsa) → ID sıralı döngüler ortak kilit protokolüdür. Döngü kilidi ilk iş etkisi ve realtime sıralama kilidinden önce alınır. Onay, JOB-009 iptal/ikame, INVALIDATE koruması, üyelik bağlamını değiştirebilen genel PATCH ve ilerideki manuel devir aynı göreli sıraya uyar. Mevcut JOB-009 ikame ve manuel takip yardımcıları müşteri denetimini kart kilidinden sonra yapabildiğinden yeni döngü kilidi eklenmeden gereken müşteri ve diğer referans kilitleri öne alınır veya önceden alınan kilit yeniden kullanılır. [Referans kilidi](../../../server/src/modules/job-cards/service.ts#L2876-L2893) · [Manuel takip](../../../server/src/modules/job-cards/service.ts#L3207-L3251) · [İkame](../../../server/src/modules/job-cards/service.ts#L8116-L8159). Döngü kilidi altında henüz kilitlenmemiş mevcut kart/kullanıcı/referansa dönülmez; yeni oluşturulan satır ayrıdır. Ön okumadaki üyelik, referans veya kart kümesi değişmişse 409 ve yeniden okuma gerekir. INVALIDATE gibi 049 dışındaki critical-action yollarında sahte intent açılmaz. Yeni kökte başlangıç kartı kilidi ve tekil kök anahtarı çift oluşturmayı önler.
3. Aynı transaction’da yetki, kart/eş sürümü, kuruluş/müşteri/veri sınıfı/dataset, saklanan süreklilik sınıfı, güncel snapshot, mevcut döngü varsa ACTIVE durum, beklenen döngü sürümü ve güncel üye eşleşmesini doğrula. Yeni kökte başlangıç kanıtı ve henüz üyelik bulunmadığı doğrulanır; UUID yokluğu rutin etkiden muafiyet değildir. A/B/C kanıtını ve niyet–027 uyumunu kontrol et. Geçerli devamda çocuk ve üyelik oluştur, güncel üyeyi taşı ve döngü sürümünü bir artır. Bitişte gerekçeli kanıtı bağla, güncel üyeyi kaldır ve sürümü bir artır. Revizyon/geri çekme üyeliği veya döngü sürümünü ilerletmez.
4. Kapanış, kart geçişleri, varsa eş satış/teslimat, çocuk veya ikame, üyelik, döngü ve başarılı makbuz birlikte commit edilir. Alt adım veya 049 süre kontrolü hata verirse tüm iş etkileri geri alınır. Geçerli eski replay sıfır ek üye/çocuk oluşturur. Eşzamanlı farklı anahtarlarla devam ve bitişte yalnız ilk geçerli geçiş sonuçlanır. Kaybeden yeni uca otomatik uygulanmaz. [Komut ve replay sözleşmesi](ENG-A2.2-komut-sozlesmesi.md) · [Mevcut finalization](../../../server/src/modules/job-cards/repository.ts#L5902-L6054)

**INVALIDATE (P2-02).** Mevcut ADMIN komutu aktif takip çocuğu olmayan kartı geçersiz kılabilir. [INVALIDATE](../../../server/src/modules/job-cards/service.ts#L1753-L1789). İlk sürümde ACTIVE döngünün güncel üyesinde doğrudan INVALIDATE, kart/döngü kilidi altında tüm iş etkilerinden önce reddedilir. Mevcut yetkiye/duruma uygun iptal/ikame veya gerekçeli D03-4 kararı gösterilir; uygun yol yoksa inceleme gerekir. Terminal kart ACTIVE uç bırakılamaz. Geçmiş üyenin izinli tarihsel geçersizleştirmesinde mevcut aktif çocuk korumaları sürer; üyelik/halef/kapanış/döngü yeniden yazılmaz. Henüz üyelik kazanmamış rutin kök veya rutin dışı/legacy kartın izinli INVALIDATE’ı döngü kurmaz, ticari bitiş sayılmaz. WAITING_APPROVAL çevriminde tarihçe zorunluysa açık snapshot ayrı değişmez INVALIDATE kapanışıyla aynı critical-action transaction’ında kapanır. ADMIN yetkisi, sürüm, activity, makbuz ve mevcut idari etkiler korunur; olmayan 049 kapanış intent’i uydurulmaz. Eş satış otomatik geçersizleştirilmez. [ENG-A2.1](ENG-A2.1-veri-ve-okuma.md) · [ENG-A2.2](ENG-A2.2-komut-sozlesmesi.md).

İptal, geçersizleştirme ve sonradan yapılan veri düzeltmesinin tarihsel onay/sonlandırmayı yeniden açma yetkisi yoktur. Önerilen ilk etki anında oluşturma kuralıyla henüz üyelik kazanmamış yeni CUSTOMER_VISIT iptalinde mevcut davranış sürer. Kimliği kanıtlanmış fakat durumu/üyesi bozuk döngüde güncel komut bütünlük hatası verir. Bu durum eski kayıt muafiyetine çevrilmez.

## 5. Eski zincirler, restore ve kabul

Eski kartlar ilgili JOB-008/009 komutlarını kullanmaya devam eder. Eski bir ilişkiyi göstermek ile D03’e o döngüyü kapatma yetkisi vermek ayrı işlemlerdir. Aynı kurum/müşteri, aynı atanan, yakın tarih veya aynı kaynak tek başına üyelik kanıtı değildir. Pozitif eski JOB_CREATED/APPROVE veya CANCEL/ikame bağı ilgili olayı kanıtlayabilir. Sabit kimlik ve bütün zincir tekil olarak doğrulanamıyorsa üye **UNKNOWN_LEGACY** okunur. Toplu geriye dönük üyelik yazılmaz. Birden çok aday, kopuk kaynak, sınıf/dataset farkı veya döngüsel eski soyda tipli devam/sonlandırma engellenir. Tarihsel veri kaybı olmadan yeni, açıkça bağımsız bir zincir başlatma aşağıdaki ürün kararıyla mümkündür. Okuyucu ve komut bu belirsizliği ayırt edemiyorsa ilgili tipli senaryo sahaya açılmaz.

### Kontrollü sunucu uygulaması — bağımsız başlangıç

> **[27 Aralık 2026 tarihli D03-5 değişikliği](../../../DECISIONS.md#opnex-decisions-and-user-effort).** Aşağıdaki iki başlangıç yolunda yeni ürün kararı, ayrı devir almama teyidinin ve koşulsuz ikinci gerekçenin yerini alır. Farklı amaç, sorumlu ve ilk ziyaret zamanı incelendikten sonra “Yeni ziyareti planla” kararı ifade eder. Gerekçe yalnız tanımlı ve izinli istisnada istenir. Yetki, güncel plan incelemesi, mükerrer kayıt ve çakışma denetimleri korunur.
>
> Aşağıdaki eski girdi ve makbuz koşulları [mevcut API](../../../SERVORA_MED_API_DRAFT.md#eng-b1-controlled-independent-routine-start) ile geçmiş işlemleri açıklar. Uyumlu geçişe kadar `reviewId`, `reason` ve `confirmIndependent: true` zorunludur. İstemci kullanıcı adına gerekçe veya teyit üretemez.

İki ürün sahibi kararının [GET ve POST sözleşmesi](../../../SERVORA_MED_API_DRAFT.md#eng-b1-controlled-independent-routine-start)
aynı müşteri için açık ziyaretleri ve eski kayıt belirsizliğini gösterir.
MANAGER veya ADMIN güncel incelemeyi teyit ederek kaynaksız bir CUSTOMER_VISIT açar.
Sunucu aynı kapsamı, açık kartın kök amacıyla veya bu kayıt yoksa başlığıyla karşılaştırır.
Farklı sözcüklerle anlatılan aynı ihtiyacı ayırt etmek yöneticiye aittir.
İlk rutin etkisine kadar UUID ayrılmaz. Tek seferlik takip, eski işler ve diğer zincirler korunur.
[Karar kaydı](../../../DECISIONS.md#job-008--controlled-eng-b1-independent-routine-start-d03-5)
fiziksel üyelik ve JOB-009 sınırlarını açıklar. Arayüz ve üretim açılışı bu dilimin dışındadır.

### Ürün sahibi kararı 1 — Belirsiz eski zincirden bağımsız rutin başlangıcı

**Mevcut sözleşme.** Aşağıdaki teyit ve gerekçe koşulları eski komut biçimine aittir. Yeni arayüz [27 Aralık kararını](../../../DECISIONS.md#opnex-decisions-and-user-effort) izler.

Yetkili MANAGER/ADMIN, üyeliği UNKNOWN_LEGACY olan müşteride yeni bağımsız rutin başlatabilir. Staff ihtiyaç bildirebilir; bu özel başlangıcı kendi başına onaylayamaz. Yetki kapsamındaki belirsizlik, açık ziyaretler ve planlar yöneticiye gösterilir. Yeni amaç/kapsam, sorumlu, geçerli ilk ziyaret planı ve gerekçe zorunludur; yönetici eski zinciri devralmadığını ve kapatmadığını açıkça teyit eder. Ayrı yeni kök kartı açılır; eski kart yeni üye/kök olarak kullanılmaz. Eski kayda yetkili bilgi referansı verilebilir, üyelik veya sahte bitiş üretilmez. Yeni kök işareti, aktör/gerekçe ve komut kimliği oluşturma makbuzuyla birlikte kaydedilir; UUID ilk geçerli rutin etkide oluşur.

Açık eski iş varlığı bütün müşteriyi kilitlemez; bağımsız rutinler mümkündür. Ancak çakışan veya aynı kapsamı tekrarlayan açık plan göz ardı edilemez. Normal takvim, müşteri ziyaret tekilliği, aktif müşteri/personel, veri sınıfı/dataset ve yetki kontrolleri geçmeli; yeni rutinin ayrımı gerekçelendirilmelidir. Gerçek tekrar/çakışma sürüyorsa önce mevcut yetkili düzeltme yoluyla çözülür, yeni başlangıç reddedilir. Sunucu çakışmayı yetkisiz detay sızdırmadan denetler. Eşzamanlı yeni başlangıçlar müşteri/plan kilitleri altında tekrar doğrulanır; müşteri ID’si tekillik anahtarı yapılmaz. Özgün oluşturma replay’i aynı kökü, ilk etki replay’i aynı UUID/halefi döndürür. Eski işler, üyelikler, snapshot’lar ve satışlar otomatik değişmez. Modern bozuk üyelik/kanıt bu legacy yoluyla atlanamaz.

### Ürün sahibi kararı 2 — D03-5 tek seferlik takipten yeni rutin

Eğitim/demo sonrası açık ihtiyaçla oluşan tek seferlik görüşme, olumlu sonuç, FOLLOW_UP amacı veya kaynak kart nedeniyle sürekli rutine dönüşmez. Daha sonra gerçek rutin ihtiyaç doğarsa yetkili MANAGER/ADMIN amaç, sorumlu ve ilk planı belirleyip çakışmaları denetleyerek ve yürürlükteki sözleşmenin gerekçe koşulunu uygulayarak ayrı yeni kök başlatır. İlk sürümde mevcut tek seferlik kartın yerinde üyeye dönüşümü, geriye dönük eğitim/demo/tek seferlik üyelik veya eski döngünün yeniden açılması yoktur. Önceki işin kaynak ve sonucu ayrı kalır; yeni rutin ilk etkide yeni UUID alır. Eski tek seferlik iş otomatik kapanmaz. Staff önerisi rutin başlatmaz. Manuel devir ilk sürüm dışıdır. [D03-5](ENG-B-D03-karar-paketi.md)

**Karma istemciler.** **P2-03:** GET/readiness, PATCH, tekli/çiftli submit ve kapanışlar kayıtlı süreklilik sınıfını ve varsa üyeliği ortak sunucu kuralıyla çözer. Kanıtlı yeni rutin kökte veya ACTIVE güncel üyede eski NO_DECISION/NOT_INTERESTED ya da boş 027 ile takipsiz APPROVE mümkün değildir. Rutin onay ya uygulanabilir tek halef ya ayrı açık D03-4 kabulüyle kanıtlı bitiş üretir; revizyon/geri çekme ucu korur. JOB-009 ikame/bitiş yalnız kendi açık komutunda uygulanır. Saf legacy muafiyet yalnız gerçekten legacy sınıfındadır. Kanıtlı döngüde eski JOB-009 istemcisinin açık RESCHEDULE/END_CYCLE girdisi etkileri kayıpsız taşıyorsa sunucu üyeliği, güncel ucu ve sürümü kart/döngü kilidi altında doğrular. Aksi halde sürüm yönlendirmesi verir. Karar alanlarını ve plan/döngü etkisini göstermeyen istemciden tipli D03 onayı veya yeni tek seferlik iptal kabul edilmez. Eski kayıpsız yol da beklenen kart sürümü ve kilit altında çözülen üyelikten bağımsız değildir. İşaretli bir kartta üyeliğin eksikliği, kapsamda olmayan eski bir kart gibi işlenemez. Kurum, müşteri ve döngü üyeliği aynı kartın güncel erişimi denetlenmeden kullanıcıya açıklanmaz.

| Sentetik kabul | Kanıtlanacak sonuç |
|---|---|
| Aynı klinikte iki bağımsız zincir | Birinin D03-4 kabulü yalnız onun durumunu değiştirir. Diğerinin üyesi, sürümü ve işleri sabit. |
| JOB-009 bağlı ve kaynaksız ikame | Her iki durumda bir iptal + bir ikame, aynı kanıtlı döngü ve doğru önceki üye. Kaynaksız örnekte operasyonel kaynak null kalır. Legacy belirsiz örnekte mevcut ikame gerçekleşebilir, tipli üyelik üretilmez. |
| D03 devam ve JOB-009 bitiş/ikame yarışı | İki gerçek bağlantıyla aynı başlangıç sürümünde işlemler yarıştırılır. Bir geçiş, geçerli tek uç veya kanıtlı bitiş. İkinci komut sıfır iş etkisi üretir. |
| Ziyaret revizyonu sonrası satış bağlanıyor ve ilk tekli işlem tekrar geliyor | Özgün tekli makbuz döner. Yeni çift rezervasyonu, döngü, üye veya teslimat oluşmaz. Farklı gövde reddedilir. |
| Atama devri ve geç onay | Özgün beyan ve A snapshot’ta, kanıtlı yeni öneri B ve nihai C kapanıştadır. Kesin saat çatışması veya PHONE niyetine saha önerisiyle onay reddedilir. |
| D03-5 çocuğu ve manuel yan iş FOLLOW_UP/POSITIVE; tek seferlik iptal/ikame | Sırf amaç/sonuç ile rutin halef/UUID yok. İkame aynı tek seferlik sınıfta, tek iş iptali rutin bitiş değil. Yeni rutin ayrı yönetim komutu; legacy JOB-009 hash/anlamı korunur. |
| Belirsiz eski zincirden bağımsız başlangıç, eşzamanlılık ve replay | Mevcut API’de açık teyit ve gerekçeyi, yeni akışta olağan durumda bu iki ek girdi olmadan verilen kararı ayrı sına. Yönetici farklı amaç, sorumlu ve planla tek kök açar. Eski kayıtlar UNKNOWN_LEGACY kalır. Yetkisiz Staff, çakışan plan, modern bozuk üyelik veya veri sınıfı farkı reddedilir. Bağımsız kapsam pozitif örnektir; replay aynı kök/UUID. |
| Tek seferlik işten yeni rutin | Ayrı yönetim kararıyla yeni kök; eski eğitim/demo/tek seferlik geçmişi değişmez. Yerinde dönüşüm yok. |
| ACTIVE uç INVALIDATE; APPROVE/CANCEL/INVALIDATE yarışı | Doğrudan invalidation sıfır iş etkisi. İzinli rutin dışı bekleyen kartta tek INVALIDATE kapanışı ve mevcut admin etkileri; rutin bitiş/çocuk yok. Geçmiş üyede tarihsel kapanış değişmez. |
| Modern kök/ACTIVE üye, eski istemci NO_DECISION/NOT_INTERESTED ve boş 027 | Takipsiz onay yok; tekli/çiftli komut ve eski PATCH aynı kapıdan geçer. Saf legacy pozitif karşı örnek. |
| İlk UUID, karşılıklı FK ve ortak kilit sırası | İlk devamda tek kök/halef/geçerli uç, ilk bitişte tek kök/ENDED/kanıt. FK ve tekillik hatası rollback. JOB-009/onay/PATCH/INVALIDATE yarışlarında ters kilit veya terminal uç yok; manuel devir kapalı. |
| Restore, purge ve erişim | Döngü ve üyelik kimlikleri, geçiş sırası, kapanış ve makbuz bağları korunur. ENDED döngüde aktif uç, başka kuruma ait üye, çift halef, eksik kanıt veya döngüsel öncül bütünlük hatasıdır. DEMO purge bağımlılıkları silme öncesi sayar. BUSINESS’a geçen bağda işlem durur. Başka kuruma veya eski atanana geçmiş sızmaz. |
| En son adımda hata ve geçerli tekrar | Üyelik/çocuk, satış teslimatı veya makbuz hatasında eski kart ve döngü sürümleri korunur. Başarılı özgün komut restore sonrası tekrarlandığında aynı kimlikler döner. |

**İnceleme kararları (2 Aralık 2026).** Sabit UUID + ayrı üyelik, ilk etki anında kurulum ve manuel yan işlerin otomatik devralmaması seçildi. P2-01 süreklilik sınıfları, P2-02 INVALIDATE, P2-03 karma istemci kapısı, P3-01 FK/kilit ve iki ürün kararı yukarıda netleştirildi. Ürün sahibi iki ayrı yönetim onaylı yeni kök yaklaşımını kabul etti; #580 merge’ü belge kabul kaydıdır. Fiziksel DDL, enum ve özel başlangıç/iptal komutu ayrıca incelenir. Manuel devir ilk sürüm dışıdır. Erişim, rollout ve geri alım #578/#579’daki sürümlü kapılara bağlıdır. Yeni yazıcı kapatılınca kanıtlı açık döngüler eski yazıcıdan atlanamaz. Uygulama yetkisi verildiğinde değişen JOB-008/009 politikaları testleriyle birlikte canonical kararlara işlenir. Bu belge yeni runtime veya PostgreSQL/restore kanıtı içermez.

### D03-3/4 yerel doğrulama · 25 Aralık 2026

`85e8a4e` tabanında server ve web için `npm run build`, strict TypeScript ve
`git diff --check` geçti. İki izole PG17 kümesinde
`vitest run tests/platform-db-access-postgres.test.ts` 44/44 geçti. Karar
yarışı ve hasarlı kapanış kanıtı testleri bu pakete dahildir. İlgili 37
dosyada 604/604 geçti. `npm test -- --run` ilk koşusunda 6.287 başarılı,
5 başarısız, 53 atlanan test vardı. Ayrı SCRAM kümesinde DATABASE_URL ve
TEST_DATABASE_URL ile yeniden çalıştırılan db-auth-contract ve
web-push-lifecycle dosyaları 15/15 geçti. Atlanan 53 testten 44'ü yukarıdaki
PG17 kabulünde koşuldu. Dört CRM performans, dört yedekleme ve bir karma
sürüm testi bu doğrulamanın dışında kaldı.

### Yetkili geçmiş ve süreklilik · 29 Aralık 2026 · yerel doğrulama

- İlk HTTP testi geçmiş uç noktasında 404 aldı. Son koşuda açık ve bitmiş
  döngüler, bağımsız amaç, belirsiz geçmiş, sayfalama sırasında devir,
  personel çıkışı ve geri yükleme aynı müşteri üzerinde doğrulandı.
  Yanıtı kaybolan iptal ve saati değişen ikame için özgün makbuz korundu.
- İzole PG17 platform ve katalog paketi 64/64 geçti. İlk koşuda 120 saniyede
  zaman aşımına uğrayan üyelik testi, yalnız bu testin sınırı 240 saniyeye
  çıkarılınca 199 saniyede tamamlandı. Yedi sunucu dosyasında 175/175,
  dokuz web dosyasında 302/302, CRM ve bağımsız rutin dosyalarında 136/136 geçti.
- Chrome’da yönetici iptal penceresi sentetik yanıt kaybı, kapatıp açma ve
  klavyeyle doğrulama adımlarında aynı anahtar ve gövdeyi kullandı. 390×844,
  320×800, 768×1024, 1024×900, 1440×960, 1280×900 (%200 metin), 320×225
  ve 390×844 (azaltılmış hareket) görünümlerinde pencerenin yatay taşması
  0 piksel, eylem düğmelerinin en düşük yüksekliği 44 pikseldi.
- Ana dalın `0d957820` web okuyucusu ile güncel okuyucu, aynı kaydın
  PG17 HTTP yanıtlarında yazar açık ve kapalıyken sınandı. Yayımlanmış eski
  paket, sunucu geri dönüşü ve tüm uygulama üzerinden ENG-ACCEPT bu kontrolün
  dışındadır. Üretim ayarları ve varsayılan etkinleştirme değişmedi.

### Kayıp iptal yanıtı ve devir · 29 Aralık 2026 · yerel doğrulama

- İlk testte güncel iş okunduğunda iptal sonucunu doğrulama eylemi kayboldu.
  Artık yönetici aynı iş detayında pencereyi kapatıp açınca, iş iptal edilmiş
  görünse bile özgün isteğini doğrulayabilir. Kendiliğinden tekrar yoktur.
  İlk istek kaydedilmediyse doğrulamanın işi tamamlayabileceği açıklanır.
- Sentetik kullanıcılarla gerçek Fastify ve PG17 üzerinde, rolü değişen
  yöneticinin eski isteğinin makbuz alabildiği görüldü. Düzeltmeden sonra
  ilk kayıt ve tekrar yetkisizken 403 döndü. Yetki geri geldiğinde ilk kayıt
  aynı anahtarla tamamlandı. Başarılı tekrar ilk ikameyi korudu, ek etki
  oluşturmadı. Devir ve geri yükleme sonrasında özgün gerçekleştiren ile yeni
  atanan ayrıldı. Yeni personel diğer amaç kartlarını ve özgün sonucu okuyamadı.
- İki kanıt görünümü geçici kopyada sabitlendi. Tek seferlik iptal işaretini
  yanlış değere çevirme ve boş döngü anahtarı ekleme ayrı ayrı reddedildi.
- Chrome’da yukarıdaki sekiz görünümde hem iptal hem ikame sınandı. İş detayı
  sentetik güncel okuma veya anlık bildirimle bir sürüm ilerledi. Klavyeyle
  doğrulama aynı istek içeriğini ve ikame saatini korudu. Yatay taşma olmadı,
  düğmeler en az 44 piksel yükseklikteydi. Ayrı oturumlarla uygulama kabulü,
  yayımlanmış eski istemci ve sunucu geri dönüşü ayrıca doğrulanacak.
- Toplu koşu kesilince PG17 platform ve katalog paketi dört grupta tekrar
  tamamlandı. Ortak ön koşullar tek sayıldığında 64/64 test geçti. Seçili
  sunucu testleri 175/175, web testleri 504/504 geçti. Sunucu derlemesi, katı
  tür denetimi, web derlemesi ve 132 JavaScript parçasının boyut kontrolü geçti.

### Oturum kaybında iptal doğrulaması · 29 Aralık 2026 · #855

- İlk regresyon koşusunda 401 ve eksik ikame yanıtı dahil 13 örnek başarısız
  oldu. Düzeltmeden sonra 18 web dosyasında 783/783 test, derleme ve paket
  boyutu kontrolü geçti. Aynı kişi, farklı hesap veya kurum, oturum kapanışı,
  bağlantı hatası, kaydedilmiş ve hiç kaydedilmemiş ilk istek ayrı sınandı.
- Chrome’da yukarıdaki sekiz görünümde sentetik yanıt kaybı, güncel kart,
  ikinci istekte 401, gizli kart, anlık bildirim, aynı kimlikle okuma ve
  açık kullanıcı seçimiyle özgün isteği tekrarlama sınandı. Oturum kontrolü
  iptal göndermedi. Asıl kart, sürüm, son durum ve ikame kimliği doğrulanmadan
  yöneticiye başarı gösterilmedi. Gerçek kullanıcı oturumları ENG-ACCEPT’e ait.

### Eşzamanlı oturum kaybı · 29 Aralık 2026 · #855

- Anlık olayla başlayan kart okuması ve iptal yanıtı ayrı ayrı bekletildi.
  İki yanıt sırası, işlem kaydedilmeden bağlantının kesilmesi, farklı hesap,
  çıkış, 403/404 ve kimlik doğrulandıktan sonra ulaşan eski başarı yanıtı
  sınandı. Oturum kesilince geç yanıt ekranı açamadı. Yeniden okumada daha
  önce görülen en yüksek kart sürümünün altı kabul edilmedi.
- Yönetici doğrulamasında üç takip kararı için yanlış kart, durum, sürüm ve
  kararla uyuşmayan ikame yanıtları reddedildi. İkame kimliği ayrı bir UUID
  olmalıdır. Yetkisiz bağlantıları göstermeyen personel sözleşmesi korundu.
- İlk 11 başarısız örnek düzeltmeden sonra geçti. Web testlerinde 19 dosyada
  848/848, web derlemesi ve paket boyutu kontrolü başarılı. Chrome’da dört
  görünümde önce okuma, dört görünümde önce iptal yanıtı serbest bırakıldı.
  Sentetik oturum ve ağ yanıtlarıyla her seferinde aynı açık doğrulama isteği
  korundu. Oturum kontrolü kendiliğinden iptal göndermedi.
