# DELIVERY-001 · Geri çekme ve yeniden planlama kararları

14 Aralık 2026 · [Çalışma kaydı](https://chatgpt.com/space/page_bc9dc2f353348191b1fe5b32833079b4) · [Audit](DELIVERY-AUDIT-001.md) · [Kalıcı tasarım](DELIVERY-001.md)

## FIX-08 için #696 kapsamı

Olumsuz yanıtını geri çeken personel gerekçe bildirir. Tek açık inceleme yönetici kararını bekler. Beyanı okumak, bildirimi kapatmak veya eski bir isteği tekrarlamak incelemeyi kapatmaz. İş NEW kalır. Satış, atama, teslim, stok, GPS ya da miktar kaydı yaratılmaz.

| Seçenek | Yetki, uyumluluk ve geçiş | Karar |
|---|---|---|
| Ayrı yönetici takip kaydı | İkinci kimlik, iki kuyruğun birleştirilmesi, devir ve kapanış için yeni sahiplik ve tekrar kuralları gerekir. Eski istemci takip kaydını tanımaz. | Kapsam dışında |
| Aynı inceleme, AWAITING_MANAGER ve son olay WITHDRAW | Mevcut tek açık inceleme indeksi, olay sırası, aktör denetimi, makbuz, bildirim ve sürüm kilidi korunur. 084 kapanmayan geri çekmeyi reddettiği için yeni 085/V8 denetimi gerekir. | #696 adayı |

| Önceki durum ve komut | Sunucu sonucu |
|---|---|
| REPORT_NOT_DELIVERED → atanmış personelin gerekçeli WITHDRAW isteği | Aynı kimlikte sürüm artar. İlk beyan ve zamanı ayrı görünür. İkinci geri çekme sunulmaz. Yönetici kararı tek satırda kalır. |
| Yönetici okur veya yetkisiz kişi karar dener | Okuma durum değiştirmez. Etkin rol, kurum, güncel sürüm ve görevli sunucuda doğrulanır. Eski sürüm reddedilir. |
| Teslimatta yönetici CONFIRM ile yeniden bilgi ister | İş açık ve aynı inceleme AWAITING_STAFF. Personel yeni yanıt verir. Bu işlem fiziksel teyit sayılmaz. |
| Görüşmede geri çekilen olumsuz yanıt | Olumlu CONFIRM yok. Yönetici gerekçeli RETURN kullanır. Gerekliyse uygun kartta yeni REQUEST başlatır. |
| Yetkili yönetici RETURN yapar | Yalnız inceleme kapanır. Yeni plan, devir ve iptal kendi kontrollerinden geçer. |
| Önkoşullar kapalı | Personelin geri çekme hakkı ve yöneticinin RETURN yolu korunur. Olumsuz yanıtın geri çekilmesi kuyruğu kapatmaz. Diğer geri çekmeler eski kapanış davranışını korur. |
| Aynı işlem tekrar edilir veya iki karar çakışır | Tam tekrar ilk makbuzu döndürür. Başka işlem kimliğiyle eski sürüm kazanamaz. Geç hata tüm yazımları geri alır. |

Eski istemciler mevcut evreyi görür. Yeni açıklamayı ve gerekçeleri ayırmak için web güncellenir. Eski 084 altında zaten kapanmış kayıtlar otomatik açılmaz. Tarihsel risklerin yetkili tarama kapsamı ve görüşmelerde tek adımlı yeniden isteme ihtiyacı ürün sahibinin açık kararlarıdır. Sıradan devir ile zorunlu personel ayrılışındaki mevcut yetki kaldırma işlemi farklıdır. Yetki kaldırma süreci değiştirilmedi.

## FIX-08-R1 ve SALE-003 uyumu

14 Aralık 2026 · [Güncel kapsam kararı](https://chatgpt.com/space/page_bc9dc2f353348191b1fe5b32833079b4)

Teslimatta CONFIRM ek bilgi ister. Olumsuz beyanın ardından ilk geri çekme yapılsa da yapılmasa da, teknik önkoşullar kapanırsa personel yanıt veremediğini bildirebilir. Aynı incelemedeki son olumsuz beyan, zamanı ve yeni geri çekme gerekçesi yöneticide görünür. Yetkili RETURN veya izinli sonuç kaydı gerekir. Önceden olumsuz yanıtı olmayan ilk istek güvenli biçimde kapanabilir. 086/V9 bu ayrımı yeni yazımlarda denetler. Önceden kapanmış satırlar değişmez.

Mevcut olumsuz teslimat formu ve olayında personel beyanı ayrı tutulur. Tekrar kararı SALE-003 üzerinden verilir. Metin yorumlanmaz. Hiçbir seçenek fiziksel teslim kanıtı, başlangıç veya stok kaydı üretmez. Aşağıdaki davranışlar uygun, sonlanmış bir denemeden sonra geçerlidir. Canlı veya tamamlanmış deneme, geçersiz zincir ve mevcut kanıt engelleri her zaman önceliklidir.

| Önceki denemelerdeki bilgi | Olağan SALE-003 yeniden deneme kararı |
|---|---|
| Hiç teslim edilmedi, geri çekme ve başka risk yok | Mevcut gerekçeli tekrar. Başlanmış denemede mevcut teyit korunur. |
| Belirsiz, eski serbest metin veya geri çekilmiş sıfır | Mevcut yönetici teyidi olmadan tam tekrara izin verilmez. Yönetici hiçbir ürün teslim edilmediğini doğrulayamıyorsa bu seçeneği kullanmaz. |
| Kısmi beyan | Tam tekrar engellenir. Geri çekme veya iptal kalanı belirlemez. Teyit kutusu bu engeli aşamaz. Önceki kısmi beyanla çelişen yeni sıfır beyanı da tek başına tam tekrarı açmaz. |
| DECLARED veya UNVERIFIABLE | Mevcut engel korunur. |

Yeni bir müşteri araması, ayrı ekran, komut veya tablo yok. Mevcut PM/V3 müşteri teyidi korunur. Personel beyanı ile gerçek miktar ayrıdır. Eski metinden kısmi miktar belirlenemediği ve kalan 4 için henüz güvenli kayıt bulunmadığı için DA-P1-01 ve DA-P1-02 açıktır.

## Tarihsel öneri · iptal edilen geçici mutabakat

Aşağıdaki öneri ve karar listesi arşivdir. Uygulanmayacak. Aktif kapsam [hedefli kısmi teslimat iyileştirmesidir](DELIVERY-001.md).

**Önceki öneri iptal edildi.** Yeni mutabakat komutu, tablo, miktar yazımı ve yeniden deneme engeli bu PR’a dahil edilmedi. Bu öneri, #696’da yönetici kararından sonra bile açık kalan riski hedefler.

| Karar noktası | Öneri ve sonucu |
|---|---|
| Kim | Aynı kurumdaki satış ve denemeyi görmeye yetkili etkin yönetici veya yönetici yetkili admin. Beyan sahibi kendi sıfır teslim kararını veremez. Daha dar yetki gerekip gerekmediğini ürün sahibi seçer. |
| Kanıt | Satış müşterisinin uygun ve önceden kayıtlı CRM irtibatı, görüşme zamanı, yöntem, kapsam, gerekçe, olayı kaydeden kişi ve sunucu kayıt zamanı. İrtibat uygunluğu mevcut müşteri teyidi kurallarıyla sınanır. İrtibat yoksa inceleme veya ayrı yetkili eskalasyon gerekir. İnsan teyidi fiziksel stok kanıtına dönüştürülmez. |
| Bağ | Kurum, satış ve sürümü, önceki deneme ve sürümü, incelenen olay kimlikleri ve sürümleri, ürün ve birim kapsamı birlikte bağlanır. Tek satırın sıfır olması tüm satışa izin vermez. |
| Sonuç | Tüm kapsam için doğrulanmış sıfır, sadece mevcut SALE-003/003A koşullarıyla tam tekrara adaydır. Kısmi veya belirsizde tam tekrar açılmaz. Metinden sayı çıkarılmaz. RETURN, WITHDRAW, iptal ve geçersiz kılma kendi başlarına sıfır kanıtı sağlamaz. |
| Geçerlilik | Yeni beyan, düzeltme, değişen satış veya deneme, çelişen teslim kanıtı ve değişen kapsam önceki izni geçersiz kılar. Eski karar geçmişte kalır. |
| Geçmiş ve bekleme | Güvenilir bağ varsa aynı değerlendirme yapılır. Belirsiz eski DECLARED kayıtlarına sayı atanmaz. Sorun olmayan zincirler mevcut yolda kalır. Açık incelemenin sahibi ve sonraki değerlendirme zamanı görünür olmalı. Süre dolması izin üretmez, gecikme yöneticiye taşınır. |

### API, veritabanı ve kullanıcı kabulü

| Deney | API ve veritabanı | Kullanıcı sonucu |
|---|---|---|
| Belirsiz veya geri çekilmiş 6/10 açıklamasından sonra yeniden 10 | Satış, zincir, son denemeler ve ilişkili kanıtlar aynı işlemde kanonik sırayla kilitlenir ve yeniden okunur. Yetkili sıfır yoksa 409, yeni iş yok. | Nedeni ve karar sahibini göster, mutabakata yönlendir. |
| Tam kapsam sıfır teyidi | Güncel yetki, müşteri irtibatı, zaman ve olay bağları geçerli olmalı. Mevcut açık veya tamamlanmış deneme engeli korunur. | Güvenli yeni deneme bir kez açılır. |
| İki yönetici veya yeni beyanla yarış | Birebir tekrar aynı makbuz, çelişen veya eski sürüm 409. Tek halef. Geç hata yetim karar, iş veya bildirim bırakmaz. | Tek sonuç gösterilir, güncel durum yeniden yüklenir. |
| Başka kurum, eski personel, kendi onayı veya rol kaybı | Yazım yok. Yetkisiz kullanıcıya kaynak açıklaması, müşteri veya irtibat dönmez. | Korunan içerik temizlenir. |
| Eski istemci ve restore | Eski uç noktadan dolanma yok. Yedekten dönüşte olay bağı, yetki ve sürüm doğrulanır. Belirsiz geçmiş yeniden incelenir. | İşin açık kalma nedeni ile sonraki adım görünür. |

**DA-P1-02 ayrı kalır.** 10 satış, 6 kabul, 4 açık örneğinde geçici öneri, satış sorumlusunun mevcut operasyon takibinde satış ve iş referansı, teyit edilmiş açık miktar, sonraki müşteri teması, sorumlu ve gözden geçirme tarihiyle takip etmesidir. Bu öneri otomatik bakiye veya ikinci iş oluşturmaz. Kalıcı tasarımın ilk iki dilimi satış satırı ve normal teslimat bakiyesine öncelik verir.

**Manuel risk kabulü yapılmadı.** Bu yolu seçmek için adlandırılmış sorumlu, kapsanan kurum ve denemeler, telafi kontrolü, bitiş ve son inceleme tarihi ile açık ürün sahibi onayı gerekir. Bunların hiçbiri varsayılmadı.

**Kalıcı model için yedi seçim** [tasarım belgesinde](DELIVERY-001.md) yer alıyor. Kabul anı, mutabakat yetkisi, aynı kart veya yeni tahsis, iade ve değişimin ticari etkisi, 079 ve V3 zinciri, satış satırı kimliği ile birim hassasiyeti, tarihsel DECLARED geçişi kararlaştırılmalı. Tüm dilimlerde yarış ve restore kabulü zorunludur. Depo/Stok tamamlanması önkoşul değildir.
