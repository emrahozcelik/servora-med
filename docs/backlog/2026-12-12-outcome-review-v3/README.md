# OPNEX · Sonuçlandırma İncelemesi v3

[Uygulama kararı ve kanıt sınırları](implementation.md) geçerlidir. Ürün sahibi altı kararı kabul etti. İlk tasarımdaki koşullu ifadeler karar öncesine aittir. Yerel uygulama izni yayın yetkisi vermez.

12 Aralık 2026 · Ürün sözleşmesi · Kaynak tabanı `d5ae4c7250d55da0f3b08b3af2cacc5218ce6a18`

**Hedef** — Yönetici gerçekte yapılan işi, aynı kartın geçmişini ve müşterinin gelecek randevusunu koruyarak doğru onay yoluna gönderebilsin. Yapılmamış işte gerçek plan veya gerekçeli iptal yolunu seçebilsin. Başarı, doğru işin bir kez onaylanması ve başka hiçbir ticari olayın uydurulmamasıyla ölçülür.

[Karar matrisi](decisions.md) · [Fiziksel model](physical-model.md) · [V3 çalışma zamanı](runtime.md) · [İlk geçiş tasarımı](rollout.md) · [Kabul planı](acceptance.md) · [İnceleme kaydı](review.md)

## Karar sınırı

T1, T2, E1 ve S1 ayrı zorunlu pozitif yayın koşullarıdır. G1–G6 ve tekrar önleme aynı yayın kapsamındadır. 12 Aralık yayın ve ENG bekleme kayıtları ilk geçişe aittir. [MOD-007](../../../DECISIONS.md#mod-007--jobcard-ownership-and-r4-boundaries) ile PM ve V3 çekirdek JobCard kapsamındadır. ENG kendi şema ve yetki koşullarıyla ilerler.

| Karar konusu | Kabul edilen yön |
|---|---|
| İlk saha gereksinimi S1 | Hiç kabul edilmemiş ancak gerçekten gerçekleşmiş satış görüşmesini ayrı bir yol ve pozitif kabul şartı olarak aynı kapsama al. |
| E1 geçmiş ispatı | Kesin kabul kaydını tercih et. Kesin saat yoksa yalnız ispatlı, kesintisiz ACCEPTED talebi sonrasını alt sınır olarak kabul et. |
| E1 ve JOB-008 | Bağımsız ziyareti koru. Zorunlu takibi yalnız APPROVE üretir. Var olan ilgisiz kartı takip olarak benimseme. Aynı amaca ait ayrı kayıt veya belirsizlikte otomatik dönüşümü durdur. |
| G1–G6 | Açık erteleme gerektirmeyen, atanan personelin gerçek saatle başlattığı dar ek yol. Mevcut PM komutuna veya uygunluğuna değişiklik yok. |
| Erken bildirim | `RESULT_REPORTED` inceleme olayı olsun. Teklif gerçekten geri çekilsin. Yeni bir teklif durumu eski web'e ulaşmasın. |

Her yeni geçiş, sahibi olan JOB-006/010/014/016, SALE ve takvim belgelerinde uygulama öncesinde açık değişiklik olarak onaylanmalı. Karar verilmemiş bir dalın yokluğu “çözüldü” olarak raporlanamaz.

## Ortak akış

1. Yönetici **Görevi çözüme ulaştır** panelinden gerçek sonucu sorar. Personel uygun kartta doğrudan “Daha önce yaptım” veya “Amaç başka şekilde karşılandı” diyebilir. İkincisi ilişki incelemesidir. Serbest metin, ödeme, süre aşımı ve plan tek başına kanıt oluşturmaz.
2. Sunucu tek değerlendirmeyle izinli işlem, gerekçe, beklenen taraf, kaynak revizyonu ve süre sınırını döndürür. Liste, detay ve müdahale merkezi aynı sonucu kullanır. Ekran karar yetkisi vermez. Özellikle kartın genel durumu ve inceleme aşaması ayrı görünür.
3. Her kartta tek açık inceleme. `AWAITING_STAFF` personel yanıtı, `AWAITING_MANAGER` yönetici incelemesi, `APPLIED` sonucun doğru iş akışına aktarımı, `RETURNED` açıklamayla olağan sürece dönüş, `WITHDRAWN` geri çekme, `SUPERSEDED` dayanağın değişmesi. Son dört durum kapalıdır. Kullanıcıya “Sonuç onaya gönderildi” veya “Görüşmenin sonucunu girin” denir. APPLIED hiçbir zaman otomatik COMPLETED üretmez.
4. Yönetici gerekçe ve hedef kişiyi görür. Atanmış aktif personel yalnız kendi beyanını yapar. Sonuç veri girişi personelde, işin son onayı yetkili yönetici veya admindedir. Eski ve yeni beyanlar, fiilî saatler, sunucu kayıt ve karar anları ayrıdır. Geri çekme kaydı silmez. Kısmi, üçüncü kişi, çelişki veya bilinmeyen sonuç yöneticide incelemeye döner.
5. Kesin sonuçta türe özgü komut yürür. Genel tamamlama, başkasının yerine kabul, geçmiş START/konum, otomatik ödeme, satış, stok, teslim veya haftalık rapor üretilmez. Onaya gönderilen gerçek bir işte mevcut revizyon, geri çekme ve onay kuralları işler.

## Tekrarı önleme

- **Teklif yanıtı** — Uygun tekliflerde ret formundan önce gerçek sonuç bildirimi ayrı bir seçimdir. Açıklamadan otomatik seçim yapılmaz. “İş yapılmadı” normal ret yoludur. “Zaten yapıldı” onaylanmadığında gerekçesi ve sonraki işlem hem personele hem yöneticiye gösterilir.
- **Yönetici müdahalesi** — Açık sonuç incelemesi varsa yeni teklif, plan değişikliği veya devir öncesi incelemenin akıbeti açıklanır. İlgili beyanı açık bırakarak genel PATCH ile atlamak yasaktır. Yetkili zorunlu offboarding eski yetkiyi sonlandırır ve kanıtı yönetici incelemesine bırakır. Yeni görevli selefi adına beyanda bulunamaz.
- **Kabulü sıfırlayan değişiklik** — Kabul edilmiş, geçmiş planlı veya açık talepli görüşmede “Görüşme gerçekleşti mi?” sorulur. Evet seçimi uygun PM veya G yolunu açar. Bilinmiyor seçimi planı ve talebi korur. Hayır seçimi gerçek tarih değişikliği, hedef talebin RESCHEDULED kapanışı ve yeni teklifi atomik kaydeder. Sadece kişi değişmişse RESCHEDULED kullanılamaz. Plan değişmese de kabulü kaldıran tüm yönetici yollarında sunucu aynı korumayı uygular. Zaten uygun PM hiçbir yönetici kararını beklemez.
- **Geçersiz zaman** — Yeni teklifin etkin açılışı `max(istek anı, son açılış + 1 ms)`. Mevcut JOB-010 politikasında açılış + 10 dakika bitişe eşit veya daha geçse aynı saate devir ve yeniden teklif öneri, ön seçim, aday arama ve gönderimden çıkar. Başlangıç geçmiş fakat süre yeterliyse mevcut açık teyit gerekir. Zaman bilinmiyorsa öneri yok. Sunucu kayıtta yeniden denetler.
- **Erişilebilirlik** — Tek panel, ilk ekranda durum ve sonraki sorumlu, tek birincil eylem. İptal ayrı ve ön seçimsiz. Kritik alanda odak, 44 px hedef, taşmayan hata özeti, kaydetme kilidi ve geri dönüş odağı korunur. Gerçek saat boş başlar. Eski veri veya belirsiz ağ sonucunda taslak korunur, kendiliğinden tekrar yazılmaz.

## Kabul ve teslim sırası

Önce açık kararlar ve sahip belgeler, sonra fiziksel model ve sürüm doğrulaması, uyumlu okuyucular, ortak inceleme, T1/T2, E1, S1 ve G, önleyici kontroller, izole kabul ve ayrı yayın kararı. Kullanıcı onayına göre bölünen her aşamada çözülmemiş vakalar görünür kalır. Bu dokümanlarda yalnız anonim örnekler bulunur. Hiçbir kart kimliği, yayın tarihi, belirli ret ifadesi veya toplu veri düzenlemesi uygunluk koşulu değildir.

## Mevcut açık işlerde izlenecek yol

İlk incelemenin dağılımı iki teslimat, önceki dönemi incelenecek bir görüşme, güncel kabulü olan altı gecikmiş görüşme ve iki olağan gelecek teklifidir. Bu dağılım canlı durum garantisi vermez. Vaka kodları test örüntüleridir. Hiç kabul edilmemiş görüşme S1, ilk gereksinimi sınamak için eklenen sentetik örnektir.

- **Bugün** yönetici T1'de kalem, miktar, teslim eden ve zamanı, T2'de önce fiziksel teslimin gerçekleşip gerçekleşmediğini sorar. E1'de geçmiş görüşmenin gerçek zamanı ile gelecek randevunun amacı ayrı teyit edilir. Belirsizken eski talep ve gelecek randevu korunur. Yalnız ertelendiyse ve yeni tarih doğrulanmışsa “Talebi kayda al ve kapat” kararı gerekçeyle değerlendirilebilir. Bu karar görüşmeyi tamamlamaz.
- **G1–G6** için gerçekten yapılmış görüşme varsa güncel PM uygunluğu kontrol edilir. Uygun olmayan kartta gerçek saat ve sonuç teyidi saklanır. Düğmeyi açmak için talep üretilmez. **P1–P2** normal teklif yanıtını bekler. Gerçekleşmemiş işte geçerli yeni plan, gereksiz işte gerekçeli iptal mümkündür. Gerçekleşmiş ve kaydedilemeyen iş, zorla başlatma veya geriye dönük kabul olmadan açık kalır.
- **Gelecekte onaylı yayın sonrası** yönetici aynı kartı tekrar açar. Kaynaklar değiştiyse eski ekrandan işlem yapamaz. Kanıt ve karar sağlandığında uygun dal işletilir. Görevli değiştiyse veya geçmiş kanıt eksikse hangi koşulun karşılanmadığı ve sonraki mutabakat sorumlusu gösterilir. Kayıp kanıtı sistem kendiliğinden tamamlamaz.

## 12 Aralık uygulama eki

[Yerel uygulama ve kabul sınırları](final-slice.md) ile [geçmiş gerçekleşmelerde saha kanıtı incelemesi](field-evidence-review.md) birlikte okunmalıdır. Ek onay politikası henüz öneridir.
