# ENG-A2/B · Görüşme, yönetici kararı ve ziyaret döngüleri

**UI/UX inceleme taslağı · main `5f2bd445b95f741a97426bb37b9b775cfdce0b73` (#580).** Bu belge mevcut yüzeylerin hangi bilgiyi, hangi sırada ve hangi sunucu kanıtıyla göstereceğini önerir. Fiziksel veri ve karar sözleşmeleri [ENG-A2.1](ENG-A2.1-veri-ve-okuma.md), [ENG-A2.2](ENG-A2.2-komut-sozlesmesi.md), [D03](ENG-B-D03-karar-paketi.md) ve [ENG-B.1](ENG-B.1-dongu-ve-karar.md) belgelerinde kalır. Tasarım incelemesi GO. Kodlama, migration, genel aktivasyon ve production **HOLD**.

## 13 Aralık eki · Mevcut takibi bulma ve zaman tercihi

[ENG-B takip planlama eki](ENG-B-follow-up-planning.md) bu handoff'a iki bağlı akış ekler: müşteri için iş oluştururken mevcut takibi açık seçimle öne alma ve takip önerisi hazırlanırken sistem zamanını personelin gerekçeli tercihiyle değerlendirme. İlgili oluşturma sayfası/formu ile personel/yönetici karar yüzeyleri aynı sözleşmeyi kullanır. Aşağıdaki aşamalar ayrı sunucu etkileri olarak korunur; kullanıcı aynı zaman bilgisini ikinci bir formda tekrar girmez. Yeni runtime veya görsel kabul bu belge değişikliğiyle sağlanmış değildir.

## 1. Yüzeyler ve sahipleri

| Kullanıcının işi | Giriş ve yüzey | Kullanıcının elinde kalan kanıt |
|---|---|---|
| Saha personeli görüşmeyi kaydeder | Job Detail → Görüşme sonucu → mevcut ResponsiveFormDrawer. Kartın üstündeki durum, yaşam döngüsü ve sorumluluk sırası korunur. | Sayfada kaydedilmiş özet ve kayıt makbuzu. Onaya gönderme ayrı işlemdir. |
| Personel işi kontrole gönderir | Mevcut JobWorkflowDialog, kaydedilmiş beyanı ve sunucunun kabul edebileceği öneriyi gösterir. | Başarılı makbuzdan sonra “Kontrole gönderildi”. Tarihçe o gönderim sürümünü gösterir. |
| Yönetici gönderimi inceler | Onay kuyruğu → Job Detail → mevcut karar girişi. JobWorkflowDialog tipli karar alanlarını ve FollowUpProposalSection plan denetimlerini taşır. Bir karar için tek açık form. | Karar türü, varsa kesinleşen plan ve oluşan işe yetkili bağlantı. Revizyon gerekçesi personelin kartına döner. |
| Kullanıcı müşterinin döngülerini görür | Müşteri Detayı içinde “Ziyaret döngüleri” bölümü. İş geçmişindeki kanonik karta gidilir, dönüşte bölüm ve odak korunur. | Her döngü için güncel iş veya kanıtlı kapanış. Yetkili yönetici ayrı bir rutin başlangıcı açabilir. |

JobCard, müşteri ve rol bağlamı rota/sunucudan gelir. Masaüstünde aynı olgular hizalı satırlarda, telefonda okuma sırasına göre tek sütunda sunulur. Yeni bir uygulama kabuğu veya gezinme hedefi gerekmiyor. [UI-007](../../../DECISIONS.md#L337-L370) · [DESIGN.md](../../../DESIGN.md#screen-principles-and-screen-types) · [Mevcut görüşme yüzeyi](../../../web/src/jobs/MeetingDetails.tsx) · [İşlem diyaloğu](../../../web/src/jobs/JobWorkflowDialog.tsx) · [Müşteri Detayı](../../../web/src/CustomerDetail.tsx)

## 2. Personel · Gerçekleşmeyi ve takip niyetini kaydetme

**390 px telefonda örnek okuma sırası.** Aşağıdaki satırlar tek formun içeriğidir. Saatler ve isimler sentetiktir.

| Formdaki yer | Hekimle görüşüldü | Hekime ulaşılamadı |
|---|---|---|
| Başlık ve bağlam | Görüşme sonucu · Anadolu Dental · Rutin ziyaret | Aynı iş ve müşteri |
| İlk soru | “Görüşme gerçekleşti mi?” → Evet | “Görüşme gerçekleşti mi?” → Hayır |
| Koşullu alanlar | Gerçek saat, isteğe bağlı fiilî kişi, tek gözlem, özet. Planlanan kişi ayrı bilgi olarak kalır. | Neden ve özet. “Diğer” için açıklama. Gerçek saat, fiilî kişi ve ticari sonuç girilmez. |
| Takip | “Bu görüşmeye özel ek takip önermiyorum.” | “Rutin ziyaret planını sürdür.” |
| İşlem sonucu | “Kaydettiğinizde beyan iş kartına yazılacak. Rutin takibi yönetici değerlendirecek.” | Kayıttan sonra, sunucu yaklaşık 7 günlük hedef döndürürse “Önerilen takip yaklaşık 7 gün sonra. Ziyaret yönetici onayında planlanacak.” |
| Alt eylemler | Vazgeç · **Kaydet** | Vazgeç · **Kaydet** |

**Gözlem.** HELD için “Olumlu ilgi bildirdi”, “Karar bekleniyor”, “İlgilenmedi”, uygun eğitim/demo amaçlarında “Ticari olmayan çalışma tamamlandı” ve “Diğer” seçenekleri sunulur. “Diğer” açıklama açar. İlgiyi satış veya ürün bazlı sipariş olarak göstermeyiz. Kullanıcı aynı gözlemi eski sözlükte yeniden seçmez. Gerçekleşme seçimi değiştirilirken kaybolacak saat/kişi/sonuç görünür şekilde belirtilir. Kullanıcı değişikliği geri alabilir. Sunucuya ancak tutarlı birleşim ve gerekli açık temizlemeler gönderilir. Yeni ilgili kişi ekleme mevcut alt formu ve odağa dönüşü kullanır.

**Takip sorusu.** Sunucunun izin verdiği seçenekler görüşme amacı ve süreklilik sınıfına göre gösterilir. Yanıtsız niyet ayrı kalır. “Takip planlanmasını istiyorum” seçimi kanal ve varsa tercih edilen veya müşteriyle kesinleşmiş zamanı açar. Rutin plan teyidi sunucunun gösterdiği etkiye bağlanır. Açık talep “Rutin ziyaret döngüsünün sonlandırılmasını talep ediyorum” ise gerekçe ve etkilenecek rutin görünür. İlgi, isteksizlik veya gerçekleşmeme tek başına sonlandırma talebi oluşturmaz. Telefon talebi otomatik saha ziyaretine çevrilemez. Desteklenmeyen kanal/sonuçta kullanıcıya kaydın taslakta kalma nedeni ve yetkili sonraki yol gösterilir.

**Takip zamanı (13 Aralık kapsam eki).** Takip hazırlanacak dalda “Bir sonraki takip ne zaman olsun?” sorusu sistem önerisiyle açılır. Farklı zaman seçilirse yapılandırılmış neden, “Diğer” için açıklama istenir. Zamanın tercih veya müşteriyle kesinleşmiş söz olması ayrı tutulur. Yönetici personelin özgün zamanı/nedenini ve kendi kararının etkisini birlikte görür. Alanlar mevcut form bağlamında kalır; yalnız ilgili seçimle görünür. [Ayrıntılı etkileşim ve FP-01–16 kabulü](ENG-B-follow-up-planning.md)

**İlk sürümde rutin plan teyidi.**

1. Personel gerçekleşme, sonuç, niyet ve varsa zaman bilgilerini doldurur.
2. **Kaydet** ile geçerli taslak teyit beklemeden saklanır. Kaydedilmemiş değerler varken önceki plan ve teyit eylemi kaldırılır. “Değişiklikler kaydedilince plan yeniden değerlendirilecek” gösterilir.
3. Başarılı kayıttan sonra ENG-A2.2’nin kaydedilmiş karta ait okuma/readiness sözleşmesi planı değerlendirir. Yanıt değerlendirilen kart sürümü, politika, beyan bağlamı, süreklilik sınıfı, gönderime uygunluk, alan bazlı engeller, planın kaynağı, hedef zaman ve zamanın niteliğini gösterir. Arayüz hedefi veya slotu hesaplamaz. Okuma başarısızsa taslak kayıtlı kalır ve yalnızca okuma yeniden denenir. Canlı aday önizlemesi sonraki dilime bırakılır.
4. Teyit gerektiğinde personel gösterilen hedefi ve takip etkisini **Rutin planı teyit et** ile kabul eder. Kontrollü PATCH, teyidi gösterilen bağlama bağlar. İstemci yalnız aynı karta, yetki kapsamına ve hâlâ geçerli kaydedilmiş beyana ait yanıtı kullanır. Etkiyi değiştiren niyet, atama, zaman, amaç veya politika değişikliği yeni değerlendirme ve teyit ister. İlgisiz başlık değişikliği veya teyit PATCH’inin kendi sürüm artışı tek başına yeniden teyit doğurmaz.
5. **Kontrole gönder** güncel kaydedilmiş beyan ve gerekli teyit üzerinden ilerler. Sunucu, beklenen sürüm ve planın uygulanabilirliğiyle birlikte bunları tekli ve çiftli submit’in nihai transaction’ında tekrar doğrular. Kirli form, eksik teyit veya plan engelinde arayüz gerekli eylemi gösterir. Submit taslağı örtülü kaydetmez veya teyit etmez. [Rutin etki teyidi ve submit sözleşmesi](ENG-A2.2-komut-sozlesmesi.md#rutin-etki-teyidi)

Salt legacy kayıt kendi sözleşmesinde açılır. V2 yeteneği yoksa tipli niyeti taşıyamayan yazım engellenir ve uyumlu istemciye yönlendirme gösterilir. “Henüz girilmedi”, “Gerçekleşti · eski kayıt” ve “Eski kayıtta gerçekleşme doğrulanamadı” farklı okuma durumlarıdır. [K2/K3](FLOW-001A-ENG-A.md) · [Drawer ve kişi alanları](../../../web/src/jobs/MeetingDetails.tsx#L446-L599)

## 3. Yönetici · Gönderimi ve uygulanacak planı inceleme

Diyaloğun üstünde müşteri, görüşme amacı, gönderen, gönderim zamanı ve fiilen görüşülen kişi bulunur. Açık olan gönderim snapshot’ı sabittir. Revizyon geçmişi ikincil açılımdır. Atanan ile beyan sahibi farklıysa ikisini de etiketle. **Personelin beyanı → gönderilen öneri → bugün değerlendirilen plan → seçilen kararın etkisi** sırası mobilde de aynıdır.

| Örnek | Yöneticiye gösterilecek karar | Önizleme ve sonuç |
|---|---|---|
| Rutin ziyarette “Ek takip önermiyorum” | Ön seçim yok. “Rutin planla onayla”, “Farklı tarihle onayla” veya “Açıklama için revizyona gönder”. | İlk ikisinde bir rutin takip işi, revizyonda sıfır yeni iş ve açık döngü. Olumlu ilgi için 14, karar bekleniyor/ilgilenmedi/açıklamalı diğer/geçerli NOT_HELD için 7 gün, sunucuya göre tahmini hedeftir. |
| Ayrı gerekçeli sonlandırma talebi | Amaç, ilgili döngü ve personelin gerekçesi görünür. “Sonlandırmayı onayla” veya “Devam planı seçerek reddet”. Revizyon mevcut izinle ayrı yoldur. | Kabul yalnız belirtilen döngüyü kapatır. Rette geçerli devam planı gerekir. Uygun slot yoksa manuel plan veya gerekçeli revizyon sunulur. |
| Eğitim/demo, ek ihtiyaç yok veya tek görüşme istendi | Sunucunun izin verdiği takipsiz tamamlama ya da açıkça istenmiş tek seferlik plan. | “Eğitim tamamlanacak” veya “Bir takip işi açılacak”. Tek seferlik işe rutin süreklilik vaat edilmez. |
| Bağlı satış | Aynı onay yüzeyinde, yetki varsa etkilenen satış ve isteğe bağlı teslimat bölümü. | Takip ziyareti ve fiziksel teslimat ayrı satırdır. Son makbuzda yalnız commit edilen ve okunabilen kartlara bağlantı verilir. |

**Devir örneği.** “Gönderilen öneri · Ece, 16 Aralık 10.00” (A). “İncelenen öneri · Can, 16 Aralık 10.00” (B). Kanıtlı devir satırı farkın nedenini açıklar. Yönetici saati 14.00’e alırsa “Onaylarsanız · Can, 16 Aralık 14.00” görünür. Ancak başarılı makbuzdan sonra “Planlanan ziyaret · Can, 16 Aralık 14.00” (C) yazılır. Müşteriyle 10.00 için kesinleşmiş söz varsa değişiklik açıkça belirtilir. Yeni saat müşteri teyidi kazanmaz. A/B eşleşmesi kanıtlanamıyorsa onay durur ve “Plan değişikliği doğrulanamadı. Güncel kaydı inceleyin” gösterilir.

Farklı tarih seçildiğinde ortak slot denetimi ve WheelDateTimeField, revizyonda gerekçe ve geçerliyse düzeltme vadesi açılır. Her dalda bir birincil düğme, seçilen fiili söyler. İlgili snapshot, kart/eş satış ve döngü sürümleri işlem kimliğine bağlanır. 409 sonrası yeni veriler ve etkisi değişen alanlar gösterilir, yeni hedefe sessiz onay verilmez. Saf legacy onay ve JOB-009 iptal/ikame kendi mevcut girişlerinde kalır. [Plan alanları](../../../web/src/jobs/FollowUpProposalSection.tsx) · [Karar sunumu](../../../web/src/jobs/JobDecisionPanel.tsx) · [D03](ENG-B-D03-karar-paketi.md)

## 4. Müşteri · Döngüyü tanıma ve bağımsız rutin başlatma

Müşteri kimliği ve operasyonel özet korunur. İş geçmişine komşu bir “Ziyaret döngüleri” bölümünde sunucudan yetkili ve sayfalı okuma önerilir. Her rutin ayrı satırdır. Örneğin “İmplant takibi · Sürüyor · Can · 16 Aralık” ile “Görüntüleme cihazı · Sonlandırıldı · 2 Aralık” aynı müşteri altında birlikte görünebilir. Aktif satır güncel işe, sonlandırılmış satır yetkili kapanışa bağlanır. Açılımda personelin talebi, yönetici kararı ve varsa ikame zaman sırasıyla okunur. Sadece müşteriye ait olmak bir işi bu listeye üye yapmaz.

| Sunucunun süreklilik bilgisi | Gösterim ve eylem |
|---|---|
| Kanıtlı yeni rutin kökü, henüz döngü UUID’si yok | Aşağıdaki iş durumu etiketlerinden biri ve yetkili kart bağlantısı gösterilir. |
| Kanıtlı üye | “Sürüyor” veya “Sonlandırıldı”. Yalnız aktif güncel üye ve sunucunun izin verdiği komutlar ilerletilebilir. Geçmiş üye salt okunur. Aktif uçta doğrudan idari geçersizleştirme engeli, varsa yetkili iptal/ikame veya inceleme yolu ile gösterilir. |
| Tek seferlik takip | İlgili iş geçmişinde “Tek seferlik takip”. Bu iş için iptal veya tek seferlik ikame, uygun sunucu komutu varsa sunulur. Rutin bitişi etiketi kullanılmaz. |
| Eski kayıtta üyelik bilinmiyor | “Eski kaydın rutin bağlantısı doğrulanamadı”. Kişinin görmeye yetkili olduğu kaynak iş gösterilebilir. Yeni nesil kaydın zorunlu kanıtı bozuksa ayrı bütünlük hatası ve inceleme gösterilir. |
| Veri yükleniyor / okuma hatası / eski veri / doğrulanmış boş sonuç | Sırasıyla yükleme durumu, okumayı tekrar deneme, güncellik uyarısı veya “Görüntüleyebileceğiniz ziyaret döngüsü yok” gösterilir. Erişilemeyen işler sayı ya da bağlantıyla açığa çıkmaz. |

**UUID öncesinde ilk ziyaret.** Etiket sunucunun bildirdiği kanonik kart durumuna dayanır.

| İlk ziyaret durumu | Etiket |
|---|---|
| Planlanmış | İlk ziyaret planlandı |
| Yürütülüyor | İlk ziyaret sürüyor |
| Onay bekliyor | İlk ziyaret değerlendirmede |
| İptal edilmiş | İlk ziyaret iptal edildi |
| Geçersizleştirilmiş | İlk ziyaret geçersiz kılındı |

Bu kartlar ACTIVE döngü sayısına dahil edilmez. “Sonlandırıldı” yalnız kanıtlı ENDED döngüyü ifade eder. İptal ve geçersizleştirme, döngü kurulmamışsa ilk ziyaretin kart geçmişinde kalır. UUID oluştuğunda liste kanıtlı döngü durumunu gösterir. [ENG-B.1 ilk etki ve INVALIDATE sözleşmesi](ENG-B.1-dongu-ve-karar.md)

**Yeni bağımsız rutin başlat.** Müşteri Detayı’ndaki yönetim girişi tek ResponsiveFormDrawer açar. Kaynak, belirsiz eski zincir veya eğitim/demo sonrası tek seferlik iş olabilir. Staff ihtiyacı bildirebilir. Yeni kök açma eylemi MANAGER/ADMIN yeteneğiyle gösterilir. İhtiyaç iletimi için kabul edilmiş bir komut yoksa arayüz gönderildi makbuzu üretmez.

[27 Aralık 2026 tarihli D03-5 değişikliği](../../../DECISIONS.md#opnex-decisions-and-user-effort) belirsiz eski zincir ve tek seferlik iş sonrası ayrı başlangıç için geçerlidir. Yeni akışta şu adımları uygula.

1. Kaynak işi, erişilebilir açık planları ve geçmişteki belirsizliği göster. Mevcut işler varsa “Mevcut görüşme planları korunacak” bilgisini ver. Okuma hatasını boş liste olarak gösterme.
2. Yetkili yöneticiden farklı amacı, sorumluyu ve gelecekteki ilk ziyaret zamanını al. Yalnız tanımlı ve izinli bir istisnada gerekçe iste. Aynı müşteride başka bir iş bulunması tek başına engel değildir. Aynı kapsamda tekrar veya takvim çakışması varsa yetki sınırında nedenini göster. Gerekçe bu engeli kaldırmaz.
3. Sorumluyu, ilk tarihi ve korunacak işleri göster. **Yeni ziyareti planla** kararı ifade eder. Ayrı bir devir almama kutusu veya koşulsuz ikinci açıklama ekleme. Başarılı makbuz “Yeni rutinin ilk ziyareti oluşturuldu” ve yetkili Job Detail bağlantısı verir. Özgün komutun tekrarı aynı kökü döndürür. Eski kart, başka döngü ve satış korunur. Döngü UUID’si ilk geçerli rutin etkide oluşur. [#580 başlangıç kararları](ENG-B.1-dongu-ve-karar.md)

**Geçiş sınırı.** Yeni akış uyumlu istemci ve sunucu gerektirir. [Mevcut API](../../../SERVORA_MED_API_DRAFT.md#eng-b1-controlled-independent-routine-start) hâlâ güncel `reviewId`, gerçek `reason` ve açık `confirmIndependent: true` ister. Bu sözleşmede alanları gizleyip otomatik teyit gönderme, amaçtan gerekçe üretme. Eski ve yeni komut kimliğini, makbuzları, tekrar ve geri yüklemeyi ayrı doğrula. Personelin rutin plan teyidi, müşteri beyanı ve yönetici onayı kendi kurallarını korur.

**Müşteri form oturumu ve belirsiz sonuç.** #567’deki oturum koruması müşteri kimliği, kullanıcı, kurum, rol ve geçerli erişim kapsamına uyarlanır. Müşteri değiştiğinde yerel taslak ve makbuz yeni ekrana taşınmaz. Belirsiz girişim yalnız özgün müşteri ve yetkili oturum kapsamında çözülür. İstek sürerken kapatma ve ikinci oluşturma engellenir. Yanıt kaybolursa Müşteri Detayı özgün `clientActionId`, hedef ve gönderilen gövdeyi drawer’dan bağımsız olarak aynı yetkili oturumda tutar. Drawer kapalıyken “Oluşturma sonucunu incele” girişi kalır. Yeniden açma özgün girişimi gösterir. Sonuç hâlâ belirsizse yalnızca aynı kimlik ve gövde kullanıcı eylemiyle tekrar gönderilebilir. Liste yenilemesi tek başına sonucu kanıtlamaz. Belirsizlik çözülene kadar ikinci oluşturma ve yeni anahtar engellenir. Aynı müşteri için başarılı makbuz, liste yenilemesi başarısız olsa da görünür ve yalnız liste okuması tekrarlanır. Yetki kaybında taslak, hassas makbuz, bağlantılar ve tekrar eylemi temizlenir. Replay yanıtı da güncel okuma yetkisine göre sunulur. [#567 oturum sınırı](../../../web/src/JobDetail.tsx#L1672-L1675) · [Canlı komut kanıtı](../../evidence/eng-a1-meeting-drawer/README.md)

**Aynı kapsam denetimi, ENG-B.1 uygulama önkoşulu.** Fiziksel model ve kök oluşturma komutu, aynı kapsamı tanımlayan otoritatif sunucu alanlarını, bunların sabit kimliğini ve hangi açık planlarla karşılaştırılacağını birlikte kesinleştirir. Karşılaştırma en azından UUID öncesi açık kökleri ve ACTIVE döngüleri kapsar. Legacy planlarda hangi kalıcı kanıtın kapsamı doğrulayacağı ve kapsam kanıtlanamıyorsa izlenecek yetkili yol da karara bağlanır. Serbest metin benzerliği veya yalnız müşteri kimliği kapsam eşitliğine karar vermez. Takvim, ziyaret tekilliği ve sıklık denetimi ayrı uygulanır. Sunucu, iki farklı istek aynı anda geldiğinde kapsamı müşteri/plan kilitleri altında yeniden doğrular. Aynı kapsam için ikinci kökü reddeder ve yetkisiz detay açıklamaz. Farklı, kanıtlı kapsam ve uygun planla aynı müşteride bağımsız rutin açılabilir. Anadolu Dental’de açık implant rutini ikinci implant rutinini engeller. Görüntüleme cihazı rutini kendi kapsam ve plan denetiminden geçebilir. Yetkili kapsam kuralı ve yarış kanıtı kesinleşene kadar bağımsız başlangıç komutu açılmaz. [Mevcut planlama denetimi](../../../server/src/modules/job-cards/service.ts#L9026-L9043) · [#580 çakışma kararı](ENG-B.1-dongu-ve-karar.md)

## 5. Etkileşim ve erişilebilirlik kabulü

- **Kapatma ve odak.** Mevcut drawer açılırken başlığı ve güvenli kapatma denetimi erişilebilir kalır. Tab ve Shift+Tab üstteki katmanda dolaşır. Wheel kapanınca odağı tarih girişine, drawer kapanınca tetikleyiciye döndür. Tetikleyici artık yetkili değilse güvenli sayfa başlığına dön. ESC açık wheel’i kapatırken alttaki form açık kalır. Yeni kişi oluşturma sonrası seçim ve odak kişi alanına döner.
- **Yerel taslak.** Kapat düğmesi ve izinli dış tıklama aynı kart oturumundaki kirli taslağı korur. Açık **Vazgeç** yerel değişiklikleri atar. Drawer kapanınca “Kaydedilmemiş değişiklikler var” ve “Düzenlemeye devam et” görünür. Temiz form yeni sürümü alır. Kart, kullanıcı veya gerçek erişim kapsamı değişince eski taslak temizlenir.
- **Hata ve bekleme.** Doğrulamada ilk geçersiz alana erişilebilir hata özetiyle ulaşılır. Seçimle açılan alanın etiketi, yardım ve hata metni birbirine bağlanır. Görüşme kaydı/kişi oluşturma beklerken çift gönderim ve kapatma engellenir, nedeni görünür ve sesli okunabilir. Sürüm çakışmasında geçerli girdi kalır. GET başarısızsa yalnız okuma tekrarlanır. Belirsiz yazımda sayfada “Kaydı incele” kalır, çakışan işlemler kilitlidir. Kullanıcı özgün işlem kimliği, hedef, sürüm ve gövdeyle açıkça tekrar deneyebilir.
- **Makbuz.** Sayfa başarılı commit’i bir kez duyurur. Sonraki okumanın başarısız olması makbuzu silmez. Gerçek erişim kaybında hassas bilgi ve eski bağlantılar kaldırılır. Karar reddi, doğrulanamayan sonuç ve teknik hata ayrı metin/ikon/durum rengi alır. Yalnız renkle bilgi verilmez.
- **Yerleşim.** Üretim token’ları, ortak denetimler, en az 44 × 44 CSS px hedef, tek kaydırma alanı ve mobil safe area kullanılır. Uzun müşteri adı, iki satırlı seçenek, gerekçe, açık klavye ve wheel varken alt eylemler erişilebilir kalır. Yerleşim değişince okuma ve sekme sırası iş sırasını izler. [Drawer](../../../web/src/ui/antd/ResponsiveFormDrawer.tsx) · [Ortak tarih alanı](../../../web/src/ui/WheelDateTimeField.tsx) · [#567 kabul kaydı](../../evidence/eng-a1-meeting-drawer/README.md)

## 6. Yedi AppShell modu ve kanıt

Her etkilenen UI PR’ı gerçek AppShell, kanonik rota ve üretim CSS’iyle kendi önce/sonra kanıtını üretir. Aşağıdaki örnekler zorunlu modların odak noktalarıdır. Ortak ana akışlar ilgili personel, yönetici ve müşteri yüzeylerinde yedi modda da çalışır. #567 PNG’leri kabul edilen mevcut davranışı gösterir. Yeni akışların kabulü yeni görüntü ve etkileşim kaydı gerektirir.

| Mod | Özellikle doğrulanacak durum |
|---|---|
| 320 × 800 | NOT_HELD + Diğer, uzun gerekçe ve açık klavye. Metin, hata ve her iki alt eylem erişilebilir. |
| 390 × 844 | Gerçek ilk ekran, wheel/kişi alt formu, kapalı drawer’da kirli/belirsiz durum, sayfa makbuzu. |
| 768 × 1024 | Yönetici A/B/C okuma sırası, koşullu plan alanları, tablet kabuğunda odak ve dönüş. |
| 1440 × 900 | Kuyruk → iş → karar ve müşteri → güncel iş → geri dönüş. Bağlı satış/teslimat etkileri doğru kayda gider. |
| %200 metin | Seçenekler, sahip adları ve uyarılar sarılır. Büyüyen footer odaklanan hatayı veya düğmeyi örtmez. |
| Kalibre %400 reflow | Dar CSS viewport’ta yatay görev kaydırması olmadan plan inceleme, tarih seçme ve açık teyit tamamlanır. |
| Reduced motion | Tüm geçişler hareket olmadan anlaşılır. Görünür odak, metin ve makbuz aynı sonucu iletir. |

Her PR’da rol ve sentetik veri, izin verilen eylemler, mock sınırı, exact SHA/tree, runner/komut, tarayıcı, viewport, zoom ve hareket ayarı kaydedilir. Taşma, hedef boyutu, klavye/ekran okuyucu, yükleme, kesin hata, 409, belirsizlik ve commit sonrası erişim kaybı ölçülür. Aynı ayarlarda baseline ile gerçek PNG’ler bağımsız incelenir. Kapalı kapıdaki senaryo “geçti” sayılmaz. [Connected Workflows kabul kapısı](../../features/connected-workflows-ui-acceptance.md) · [Görsel inceleme yöntemi](../../ui/visual-review-workflow.md)

**Gerçek komut kabulü.** Sentetik HTTP ile yedi modun görüntü kanıtı üretilebilir. Kritik akışların kabulü ayrıca izole PostgreSQL 17, gerçek Fastify ve tarayıcıyla kanonik rota üzerinden doğrulanır. Taşıma katmanı, gerçek commit sonrası yanıt kaybını kontrollü olarak üretebilir. Yazım ve makbuz etkileri veritabanından doğrulanır.

| Uygulama dilimi | Gerçek komut yolunda doğrulanacak senaryo |
|---|---|
| ENG-UI-A | Teyitsiz geçerli taslak → kayıtlı sürümden değerlendirme → teyit → submit. Anlamlı eşzamanlı değişiklikte eski teyit reddedilir. Yanıt kaybında özgün istek aynı sonucu getirir. |
| ENG-UI-B | Tekli ve bağlı satışlı çiftli karar, A/B/C, iki yönetici yarışı ve kayıp yanıt sonrası özgün tekrar. Bir başarılı kapanış oluşur ve iş etkileri yinelenmez. |
| ENG-B.1 Bring Forward · AK-03 | [Öne alma](../../../SERVORA_MED_API_DRAFT.md#eng-b1-controlled-bring-forward) seçilen kartın tarihini değiştirir. Yeni kart oluşmaz. Diğer plan korunur. Eski sürümle taşıma reddedilir. Yanıt kaybından sonra aynı işlem ikinci bir etki üretmez. |
| ENG-UI-C · D03-5 | Aynı kapsamda eşzamanlı farklı anahtarla oluşturma, farklı kapsamda uygun ikinci başlangıç, kayıp yanıt ve drawer’ı yeniden açma. Aynı anahtarla aynı kök döner. Müşteri veya oturum değiştiğinde önceki form ve makbuz yeni bağlama taşınmaz. Başarı sonrası liste hatası makbuzu korur, erişim kaybı hassas bilgiyi ve tekrar eylemini kaldırır. Döngü öncesi iptal ve geçersizleştirme ACTIVE sayısını artırmaz. |

İlgili uygulama PR’ı koşulan kaynak SHA’sını, fixture’ı, komutu, hata enjeksiyonu sınırını ve kalıcı sonuçları yayımlar. [#567 canlı komut runner’ı ve sonuçları](../../evidence/eng-a1-meeting-drawer/README.md)

## 7. Birleşik uygulama sırası

| Gelecekteki PR | Önkoşul ve teslim | Bir sonraki dilime geçiş kanıtı |
|---|---|---|
| 01 · ENG-PRE (tamamlandı) | [#584](https://github.com/emrahozcelik/servora-med/pull/584), özgün legacy makbuzu arama sırasını düzeltti. Mevcut izole PostgreSQL PG05a regresyonlarını koru. | Özgün makbuz, güncel çift yönlendirmesine takılmadan döner ve sıfır ek iş etkisi üretir. Yeni anahtarlı komut güncel çift kuralını uygular. |
| 02 · ENG-A2.1 depolama ve okuma | ENG-PRE kabulü tamamlanır. Eklemeli şema ayrı onay alır. Sürümlü detay/geçmiş, K2, yetki ve eski okuyucu projeksiyonu gelir. | Temiz kurulum, eski veriden yükseltme, iki nesil restore, kayıpsız legacy hash/okuma ve erişim. |
| 03 · ENG-A2.2 yazım ve kapanış | Tüm sunucu örneklerinde uyumlu okuma hazır. Kontrollü PATCH/readiness, tekli/çiftli submit, snapshot, A/B/C ve makbuz. | PostgreSQL komut yollarında bağlam değişimi, niyet–027 uyumu, rutin teyidi, #584 legacy replay regresyonu (PG05a), tipli snapshot/katılımcı kanıtı (PG05b), yarış ve rollback. |
| 04 · ENG-B.1 döngü ve yetenekler | A2 kapanış ve intent bağı hazır. Dört süreklilik sınıfı, üyelik, D03/JOB-009, INVALIDATE koruması, müşteri okuması ve ayrı kök komutu. Fiziksel kapsam kuralı ve açık plan karşılaştırması komuttan önce kesinleşir. | Tek halef, terminal olmayan aktif uç, rol/sınıf ayrımı, iki bağımsız kök, aynı kapsam çakışması, purge ve restore. Canonical kararlar yalnız onaylı uygulama diliminde güncellenir. |
| 05 · ENG-UI-A · Personel | V2 okuma, yazım ve sunucu readiness hazır. Mevcut drawer, kaydedilmiş özet ve ayrı submit bağlanır. | #567 gerilemeleri ve yedi mod. ENG-B gerektiren hücreler sunucu izin verene kadar kalıcı taslaktır. |
| 06 · ENG-UI-B · Yönetici | Hedef snapshot, A/B/C, desteklenen D03 kararları ve uygulanabilir plan önizlemesi hazır. Mevcut karar diyaloğuna bağlanır. | İki yönetici yarışı, devir, slot yokluğu, eş satış ve belirsiz onayda doğru makbuz. |
| 07 · ENG-UI-C · Müşteri | Yetki süzülmüş döngü/iş okuması ve özel başlangıç komutu hazır. Müşteri bölümüne ve drawer’a bağlanır. | Staff görünümü, iki özel başlangıç yolu, gerçek tekrar/çakışma reddi, eski işin korunması ve geri dönüş. |
| 08 · ENG-ACCEPT · Birleşik kabul ve aktivasyon kararı | Eski/yeni istemciler, rapor kohortları ve tamamlanma atfı, modüller kapalıyken çekirdek iş, PostgreSQL/restore, gerçek komut kabulü, yedi mod, bağımsız inceleme ve son commit CI birlikte değerlendirilir. | Olağan saha işi kalıcı taslakta mahsur kalıyorsa genel açılış HOLD. Geri alım yeni yazımı durdururken kayıtlı tipli gönderimleri okuyup güvenle sonuçlandırabilmeli. Production ayrı onay gerektirir. |

UI ekipleri sentetik sözleşmeyle paralel tasarım yapabilir. Gerçek komut bağlama ilgili sunucu dilimine bağlıdır. Job Detail, komut DTO’su, çiftli onay, makbuz veya FLOW-C teslimat dosyalarında eşzamanlı değişim gerekiyorsa sahip PR’lar sıralanır. Bu taslakta yeni API, ekran görüntüsü, test sonucu veya çalışma zamanı davranışı yayımlanmıyor.
