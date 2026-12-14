# DELIVERY-AUDIT-001 · Hedefli kısmi teslimat iyileştirmesi

14 Aralık 2026 · [Güncel kapsam](https://chatgpt.com/space/page_bc9dc2f353348191b1fe5b32833079b4) · [Deneyler](DELIVERY-AUDIT-001.md) · [PM/V3 düzeltmesi](DELIVERY-001-reconciliation.md)

**Tek sorun, iki açık risk.** Önceden teslim edilmiş miktar yeniden planlanabiliyor (DA-P1-01). Kalan miktar takipten düşebiliyor (DA-P1-02). Ayrı geçici mutabakat ve geniş DELIVERY projesi iptal edildi. Bu riskleri #696 dışında hedefli bir miktar değişikliğiyle birlikte ele alın.

## Mevcut kart ve onay

Personel her satış kalemi için gerçekleşeni girer. Sistem ilk planı korur ve onaylı toplamdan kalanı hesaplar. Onayı bekleyen miktar ikinci kez planlanamaz. Yönetici aynı kartta teslimatı değerlendirir. Satış değişecekse mevcut satış yetkileri ve düzeltme kuralları geçerlidir. Depoya geri götürülen teslim edilmemiş ürün, müşterinin sonradan iadesinden ayrıdır. Fiziksel stok hareketi oluşturulmaz.

| Satış ve ilk plan | Gerçekleşen | Beklenen sonuç |
|---|---|---|
| 10 | 10 | Olağan onay, kalan sıfır |
| 10 | 6 | Ziyareti onayla, satış 10 kalır, yalnız 4 yeniden planlanabilir |
| 10 | 6 ardından 4 | İlk 6 korunur, ikinci onayla toplam 10, kalan sıfır |
| 10 | 6, müşteri 4’ü istemiyor | Yetkili satış düzeltmesi ayrıca kabul edilirse satış 6 ve kalan sıfır |
| 10 | 0 veya bilinmiyor | Sıfırda mevcut tekrar kuralları. Belirsizlikte tek kartta yönetici değerlendirmesi, otomatik gerçekleşme yok. |

## #696 sınırı ve gereken dar karar

Olağan yolda teslimat satırındaki quantity güncellenebiliyor. Satışın miktarı değişmiyor. Kalem değişikliği geçmişi aynı ürünün birden çok satış satırını tekil bağlamak için yeterli değil. V3, ürün ve miktarı EXCEPT ALL ile karşılaştırıyor ve tam teslim için tüm satırları istiyor. Çok girişimli özel geçmiş tamamlama [mevcut V3 kabulü](../backlog/2026-12-12-outcome-review-v3/decisions.md) dışında. Uygun yeni deneme olağan akıştan ilerler.

[SALE-003](../../DECISIONS.md#sale-003--late-delivery-and-delivery-attempts-for-an-approved-sale) ile 079, satışta tek canlı veya tamamlanmış teslimata izin veriyor. Onaylanmış ilk 6 korunurken ikinci bir teslimata yer açmak salt arayüz değişikliğiyle mümkün değil. **Önerilen tek kural değişikliği** yalnız kanıtlanmış pozitif bakiye için bir sonraki bağlı ziyarete izin vermek. Tek açık iş, doğrusal zincir ve tamamı teslim edilmiş satış engeli korunmalı. Bu sözleşme değişikliği ayrı ürün kararı bekliyor. 079 bu PR’da değiştirilmedi.

Sonraki küçük PR, satış kalemi kimliğini ve ilk planı mevcut teslimat satırıyla güvenilir biçimde bağlamalı. Olağan ve V3 aynı miktar kontrolünü kullanmalı. Satış ve zincir kilidi altında her satırda onaylı toplamı ve bekleyen planları yeniden doğrulamalı. İndeksi kaldırmak tek başına yeterli değil. Eksik bağda tahmin yapılmamalı. İlk uçtan uca kabul 10 → 6 → 4, ardından çoklu satır, fazla ve negatif adet, aynı isteğin tekrarı, yarış ve geri alma. Stok veya finans entegrasyonu önkoşul değil.

---

## Tarihsel tasarım · uygulama kapsamından çıkarıldı

Aşağıdaki yedi karar, altı dilim ve ayrı kayıt önerileri yalnız tarihsel gerekçeyi korur.

## Önce çözülecek risk

Bir dağıtım görevinin kapanması, müşteriye karşı borcun bitmesi anlamına gelmez. DA-P1-01 aynı 10 ürünü tekrar planlama, DA-P1-02 ise açık 4 ürünü kaybetme riskidir. İkisi de açık.

**Dar kapsamlı geçici seçenek.** Yeniden deneme komutu satış ve önceki denemeleri aynı işlemde kilitledikten sonra zincirde çözümlenmemiş bir olumsuz teslimat yanıtı olup olmadığını kontrol edebilir. Dayanak kartın güncel durumu değil, kurum ve satışla bağı doğrulanmış denemelerdeki olay kimlikleri, sürümleri ve varsa son yetkili mutabakat kararıdır. Mevcut tek olumsuz seçenek hiç, kısmi ve bilinmeyen teslimatı ayıramaz. Sayı veya niyet serbest metinden çıkarılmaz.

- Hiçbir şüpheli olay veya başka teslim kanıtı bulunmayan denemelerde mevcut SALE-003/003A kontrolleri aynen sürer. Yeni karar mevcut yasakları aşamaz.
- Açık inceleme varken önce sonuç incelenir. RETURN incelemeyi kapatır. İptal, geçersiz kılma, devir ve WITHDRAW geçmişteki riski kendi başına çözmez. Önceki sürümlerde yalnız geri çekme bulunan belirsiz geçmiş otomatik sıfır sayılmaz.
- Ürün sahibi kabul ederse beyan sahibinden farklı, o kurumdaki yetkili yönetici müşteri irtibatını, zamanı, kanıt kaynağını ve gerekçeyi belirterek ilgili deneme ve olay sürümleri için “hiç teslim edilmedi” kararı verebilir. Kanıt kapsamı, rol ve saklama süresi onaylanmadan bu yeni kayıt oluşturulmaz. Yeni bir olay veya düzeltme eski kararı geçersiz kılar.
- Kısmi veya bilinmeyen sonuç tam miktarın yeniden planlanmasına izin vermez. Kısmi miktarın yeniden tahsisi kalıcı modele bağlıdır. Bu koruma tek başına DA-P1-02’yi çözmez.
- Alternatif, korumayı erteleyip belgeli risk kabulüyle manuel izleme yapmaktır. Bu yolda uygulama fazla planı engelleyemez. Yönetici sorumlusu, kapsam ve son inceleme tarihi ürün sahibince belirlenmelidir.

**FIX-08 için ayrı karar.** Mevcut geri çekme yetkisini korumayı öneriyoruz. Personel hatalı beyanı neden göstererek geri çeker, önceki içerik geçmişte kalır. Operasyonel sorun yönetici tarafından görüldü veya çözüldü kararı verilene kadar görünür kalmalıdır. Seçenekler, geri çekilen beyana bağlı ayrı bir yönetici takip kaydı veya incelemede düzeltme bekleyen bir durumdur. Birinci seçenek mevcut kapalı durum ve eski istemcilerle daha uyumlu, ikinci seçenek daha az kayıtlı ama durum makinesi ve geçiş maliyeti daha yüksektir. Her ikisi de açma, kapama, yeniden bildirim, devir, kapalı ön koşulda geri çekme ve tekrarlı işlem kurallarının onayını gerektirir. #696 bu kuralları değiştirmez.

## Model seçenekleri

| Boyut | A · Aynı kart | B · Bağlantılı işler | Önerilen hibrit |
|---|---|---|---|
| Kullanım | Aynı personel birden çok teslim bildirir | Ayrı ziyaretler ayrı planlanır | Plan ve sorumlu değişmiyorsa A, bağımsız ziyaret veya devir varsa B |
| Bütünlük | Gerçekleşmeler eklenir, önceki değer ezilmez | Her iş kaynak satırına tahsis edilir | Aynı satır için tek sunucu hesabı ve atomik tahsis |
| Operasyon | Az kart, uzun takip | Daha fazla atama ve onay | Açık işlerin sorumlusu belli, otomatik kart yok |
| Geçiş | Çoklu gerçekleşme ve düzeltme gerekir | 079, soy zinciri, tahsis ve V3 uygunluğu değişir | Önce ortak kaynak bağı, sonra iki işleyiş |
| Depo | Gerçekleşme kimliği | Tahsis ve gerçekleşme kimliği | Tek fiziksel olay için tekrar güvenli bağlantı |

## Ürün sahibinin yedi kararı

1. **Kabul.** Personel beyanı hemen düşülürse yanlış beyanda kalan görünmez. Öneri, yönetici kabulüne kadar miktarı beklemede göstermek ve ikinci kez ayırmamaktır. Müşteri teyidinin hangi yollarda gerekli olacağı ayrıca belirlenir. PM/V3 teyit kapısı ve kendi beyanını onaylama yasağı korunur.
2. **Mutabakat.** Yukarıdaki dar koruma veya belgeli risk kabulü. Geçmişte güvenilir eşleşme yoksa otomatik yeniden teslim yerine yetkili inceleme önerilir.
3. **İş bölme.** Aynı plan sürerse aynı iş, farklı sorumlu, adres veya bağımsız randevu gerekiyorsa kalan tahsisten yeni iş önerilir. Geçmişteki ilk 6 ürünün sorumlusu değişmez. İşin yerine geçme ile kalan için ek iş farklı ilişkilerdir.
4. **İade ve satış düzeltmesi.** 10 satış, 6 kabul, 2 iade için net teslim 4. Kesin iade ticari yükümlülüğü 8’e indirirse açık 4, değişim borcu sürerse açık 6. İade tek başına yeniden sevk emri oluşturmaz. Hatalı kayıt önceki olaya bağlı düzeltmedir. Satış azaltımı kabul edilmiş miktarın altına inerse mutabakat gerekir. İptal yalnız kullanılmayan tahsisi serbest bırakabilir.
5. **Zincir.** 079’un tek açık veya tamamlanmış deneme kuralı bugünkü sözleşmedir. B için satışın tamamı yerine aynı tahsisin tek canlı halefi, döngüsüz önceki deneme bağı ve tüm işlerin toplamına karşı kaynak satırı kontrolü önerilir. V3’ün 083 uygunluk sorgusunda önceki kart engeli ancak tam zincir, kanıt ve tahsis doğrulanınca değişebilir.
6. **Kimlik ve miktar.** Aynı ürün aynı satışta iki satırsa satır kimlikleri ayrı kalır. Kurum, satış, satır, ürün ve birim birlikte doğrulanır. İlk sürümde kaynağın izin verdiği hassasiyet korunur. Kesir veya dönüşüm kuralsızsa reddedilir. Sessiz yuvarlama ve ürün adına göre birleştirme yapılmaz.
7. **Geçmiş.** Güvenilir satır bağı veya kabul kararı olmayan DECLARED kayıtları tarihsel beyan olarak kalır. Otomatik kesin teslim, açılış bakiyesi veya stok olayı yok. Kayıtları belirsiz bırakmak ile yetkili tek tek mutabakat arasında karar gerekir.

## Önerilen veri, komut ve okuma sözleşmesi

Fiziksel adlar ve migration numaraları ayrılmadı. Satış satırı ticari miktarı taşır. Her kaynak satırına bağlı bir yükümlülük, sürüm ve temel birim önerilir. Tahsis satırı, deneme ve işi, sorumluyu, planlanan miktarı ve serbest bırakmayı tutar. Gerçekleşme olayı tahsis, kaynak satırı, olay ve kayıt zamanları, aktör, miktar, birim ve kanıt bağlantısı taşır. Kabul, ret, düzeltme ve iade önceki olaya bağlı ayrı kayıtlardır. Tarihçe güncellenmez. JobCard yaşam döngüsü ve nihai iş onayı mevcut sahibinde kalır.

**Hesap** — Açık yükümlülük, düzeltilmiş ticari miktardan net kabul edilmiş teslim düşülerek bulunur. Planlanabilir miktardan ayrıca bekleyen beyanlar ve tahsislerin henüz bildirilmemiş bölümü düşülür. Her birim tek gruptadır. Örneğin 10 tahsis, 6 bekleyen, 4 henüz bildirilmemiş ise planlanabilir 0. Altısı kabul edilip dört serbest bırakılırsa açık ve planlanabilir 4. Bilinmeyen kapsam mutabakata gider. Negatif veya fazla sonuçlar sıfıra kırpılmaz.

| Komut önerisi | Yetki ve önkoşul | Sonuç veya ret |
|---|---|---|
| Planla / böl | Yetkili yönetici, güncel kaynak ve tahsis sürümleri | Aynı işlemde kaynak satırı kilidi, tahsis ve iş. Fazla miktar veya belirsizlikte ret |
| Bildir / düzelt | Atanmış personel, geçerli zaman aralığı, açık tahsis | Önceki olaya bağlı yeni kayıt. Başkasının satırı ve kabul edilmiş geçmişin üzerine yazma reddedilir |
| Kabul / mutabakat | Ayrı yetkili yönetici, gerekli teyit ve kanıt kapsamı | Yalnız incelenen sürüm için kabul. Düzeltmede eski teyit taşınmaz |
| İade / değişim | Satış ve fiziksel iade alanlarının yetkili kararları | İlk gerçekleşmeye bağlı miktar, gerekçe ve ticari etki. Kabul edilenden fazla iade reddedilir |

Komutlar kurum kapsamını sunucudan alır. İstemci işlem kimliği, beklenen sürüm, kaynak ve satır kimlikleri, miktar ve birim gönderir. Aynı işlemin birebir tekrarı önceki makbuzu verir. Farklı içerik, değişmiş sürüm ve çözülmemiş mutabakat ayrı hata nedenleriyle döner. Çok satırlı işlemlerde satırlar sabit sırada kilitlenir. Olay, tahsis, makbuz ve bildirim birlikte commit edilir veya birlikte geri alınır. Okuma modeli sipariş, kabul, bekleyen, belirsiz, açık, ayrılmış, planlanabilir miktarlar ve izinli sonraki adımı üretir. Raporlar planı teslim saymaz.

**Personel** mevcut P-02 formunda “Tamamını teslim ettim”, “Kısmen teslim ettim”, “Teslimat gerçekleşmedi” veya “Doğrulayamıyorum” seçer. Kısmi seçim ürün, miktar, zaman ve gerekçe açar. **Yönetici** aynı bağlamda “10 sipariş · 6 teyit bekliyor · 4 henüz teslim edilmedi” görür. P-01 işlem grubunda yalnız izinli kararlar sunulur. P-14 iş durumunu gösterir. Kullanıcıya teknik bakiye hesabı veya otomatik oluşturulmuş ek kart yönetimi yüklenmez.

**Sınırlar** — ENG görüşme ve takip amacını korur. Satış ticari değişikliği, WH-A rezervasyon, çıkış ve iade kabulünü, lojistik sevkiyatı, finans tahsilatı yönetir. İleride aynı kaynak olay kimliği ve hareket türü ikinci stok hareketi oluşturamaz. MOD-011 kapsamında PM ve V3 Core’da kalır. Yeni aktivasyon anahtarı yoktur.

## Kabulden sonraki dilimler

Her dilimde aşağıdaki şartlara ek olarak kesin commit üzerinde tüm gerekli CI grupları, temiz kurulum ve desteklenen yükseltme/geri yükleme, iki rolde Chrome ve Chromium, yedi AppShell koşulu, gerekçeli hata, klavye ve yeniden bağlanma kanıtı gerekir. Bir dilimin kabulü sonraki için otomatik yetki vermez.

| Dilim | Olumsuz test, eşzamanlılık ve yetki | Geri yükleme ve kullanıcı kabulü |
|---|---|---|
| 1 · Kimlik ve yükümlülük | Kurum dışı satır, çift kaynak, farklı birim ve eşzamanlı ilk yazım | Eski katalog ve marker ile restore. Belirsiz tarihçe açıkça işaretli |
| 2 · Olağan teslim | İki personelin aynı 4’ü ayırması, fazla ve sıfır miktar, yetkisiz kabul | 6+4 geri yükleme. Açık miktar ve sorumlu tek yerde görünür |
| 3 · V3 | Eski teyit, kendi onayı, paralel normal ve V3 beyanı, geç hata | Açık inceleme ve makbuz korunur. Sahte başlangıç veya konum yok |
| 4 · Bölme ve tekrar | Çatal, döngü, eşzamanlı iptal ve devir, eski personel erişimi | Önceki bağ ve kalan tahsis korunur. Yeni ziyaret ile tekrar ayrılır |
| 5 · İade ve tarihçe | Çifte iade, fazla ters kayıt, yetkisiz geriye dönük karar | Kaynak olay ve düzeltme geçmişi korunur. Kesin iade ve değişim ayrı |
| 6 · Modül bağlantıları | Tekrarlı ve ters sırada olay, başka kurum, tüketici kesintisi | Yeniden oynatmada çift hareket yok. Modül yokken hayali stok veya finans durumu gösterilmez |

Önce eklemeli şema, uyumlu okuyucu ve karşılaştırmalı rapor denenir. Eski istemci güvenle temsil edemediği yeni durumu değiştirememelidir. Geçişte tarihsel satırlar sınıflandırılır, belirsizler insan incelemesine ayrılır. Geri dönüşte yeni yazımlar durdurulur, kanıt korunur, uyumlu okuyucuya dönülür. Yeni veriyi kaybedecek eski ikili veya yıkıcı geri migration kullanılmaz. Yalıtılmış kopyada BR7, ACL, guard, katalog ve geri yükleme tatbikatı tamamlanmadan yayın önerilmez. ENG ile sıra güncel main üzerinden tekrar belirlenir.
