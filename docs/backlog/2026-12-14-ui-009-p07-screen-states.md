# UI-009 P-07 · Ekran durumları

14 Aralık 2026 · CLOSED · Dört dilim, ölçülen kapsam · Production HOLD

## Kapanış değerlendirmesi

[#699](https://github.com/emrahozcelik/servora-med/pull/699) · [PR CI 9/9](https://github.com/emrahozcelik/servora-med/actions/runs/49283604283) · [Main CI 10/10](https://github.com/emrahozcelik/servora-med/actions/runs/49292037927) · [Paket ve kaynak eşleşmesi](2026-12-12-ui-009-standardization-roadmap.md#72-wave-2-progress) · [Kabul kaydı](../evidence/ui-009-p07/README.md)

| Dilim | Kabul edilen davranış |
| --- | --- |
| P-07.1 | Yükleme sırasında boş liste mesajı yok. Boş içerik sorgunun yetkili kapsamını anlatır. |
| P-07.2 | Son uygulanan arama ve taslak ayrılır. 401 mevcut oturum doğrulamasını çalıştırır. 403 ilgili korunan veriyi kaldırır. Sorgu, sayfa ve pano geçişlerinde eski sonuçların yeni adreste göründüğü altı DOM kontrolü düzeltildi. |
| P-07.3 | Son doğrulanan rapor ve sunucu zamanı tekrar deneme sırasında uyarıyla korunur. Yetki kaybında kaldırılır. |
| P-07.4 | Personel seçenekleri okunamazsa yetkili müşteri sonuçları korunur. Seçili filtre silinmez. Tekrar yalnız seçenekleri yükler. Oturum kaybında iki kaynağın da içeriği görünümden kaldırılır. |

Son uygulama kaynağı `2d3f071`, PR başı `47e2627`, birleşen main `e9d237e`. 44 tarayıcı akışı ve 14 oturum senaryosu geçti. Bağımsız incelemelerde açık P1/P2 kalmadı. C2 hizası düzeltildi. Üretim ortamına müdahale edilmedi.

**Açık sınırlar.** Müşteri filtresi düzenleme kısayolu, diğer raporlar ve personel sorgularının ayrıştırılması ayrı değerlendirilir. Fiziksel cihaz, kurulu Safari ve yardımcı teknoloji kabulü açık. P-12 istisnaları, NAV-200 ve P-14 korunur. P-07 kapanışı P-08 uygulamasından bağımsızdır; P-08 uygulaması ve nihai incelemesi ayrı [draft PR #701](https://github.com/emrahozcelik/servora-med/pull/701) üzerinde izlenir. Aşağıdaki ilk tasarım planı tarihsel kayıttır. Sonuçlar için kabul kaydı esas alınır.

## İlk tasarım

**Öncelik.** Kullanıcı önce hangi veriye güvenebileceğini, sonra ne yapabileceğini anlamalı. Bir listenin boş olduğunu söylemek için o listeye ait yetkili, başarılı ve güncel bir yanıt gerekir. Boş yanıt kayıt geçmişini kanıtlamaz. Başlıklarda “Henüz” kullanmayın.

## İncelenen ekranlar ve uygulama sırası

| Dilim | Mevcut davranış | Öneri ve mevcut bileşen |
| --- | --- | --- |
| P-07.1 · Müşteriler, ilk yükleme | Yerel yükleme başlığı ve iki dolu blok var. | LoadingSkeleton ile “Müşteriler yükleniyor” ve satırları temsil eden çizgiler. İskelet hiçbir kayıt sayısı vaat etmez. Mevcut satır parametreleriyle başlayın. |
| P-07.1 · Personel, Tümü | “Personel bulunamadı” arama sonucunu çağrıştırıyor. | EmptyState ile “Personel profili yok”. Yalnız Tümü başarıyla boş dönerse. Aktif veya pasif seçiminde o seçimin adını verin. Personel ekleme yetkisi varsaymayın. |
| P-07.1 · Müşteriler, varsayılan liste | “Henüz müşteri kaydı yok” tüm kuruma ilişkin bir iddia. Varsayılan sorgu pasif kayıtları dışarıda bırakır. | EmptyState ile “Aktif veya aday müşteri yok”. Mevcut Yeni müşteri eylemi gerçekten sunuluyorsa ona yönlendirin. İkinci bir oluşturma düğmesi yok. |
| P-07.2 · Personel işleri, arama ve öncelik | Metin ile filtre aynı genel mesaja düşüyor. | EmptyState, uygulanmış metni ve seçimi açıklar. “Aramayı temizle” yalnız q değerini kaldırır. “Filtreleri düzenle” mobil paneli veya masaüstü alanlarını açar. |
| P-07.2 · Geciken işler, daraltma yok | Uygulanmış daraltma olmadan filtre değiştirme öneriliyor. | “Geciken işiniz yok” ve “Aktif işleri göster”. Diğer hızlı görünümlerde de o üyeliği adlandırın. Üyelik değişikliği açık kullanıcı seçimi gerektirir. |
| P-07.2 · İşler, bağlantı koptu | Mevcut Tekrar dene çalışması korunabilir. Büyük hata işareti ve genel başlık öne çıkıyor. | ResultState hata sunumunda “Sunucuya ulaşılamadı”. Arama ve filtrelerin korunduğunu söyleyin. Tekrar dene aynı okumayı yineler. HTTP 5xx için bağlantı teşhisi uydurmayın. |
| P-07.2 · Müşteri listesine erişim reddi | 403 genel yükleme hatası olarak görünüyor. | ResultState 403 ile “Müşteri listesine erişiminiz yok”. Korunan veri, sayılar ve bağlı eylemler temizlenir. Yetkili bir hedefe dönüş sunulur. Genel Bakış yalnız kullanılabildiğinde gösterilir. |
| P-07.3 · Müdahale Operasyon Analizi | Yenileme hatasında son başarılı sonuç ve uyarı korunuyor. “Canlı durum” başlığı sürüyor. | Mevcut rapor uyarısına değerlendirme zamanını ve tek yenileme eylemini alın. “Son doğrulanan durum” başlığı kullanın. Başarıda güncel başlığı geri getirin. |
| P-07.4 · Müşteriler, sorumlu seçimi | Müşteri isteği başarılıyken personel seçeneklerinin 503 yanıtı Promise.all nedeniyle tüm sonucu kapatıyor. | Ana listeyi koruyun. Sadece bağımlı seçiciyi geçici olarak kilitleyin. Satırdaki yetkili müşteri verisi ile seçim kaynağı ayrı. “Personel listesini yenile” yalnız seçenekleri ister. |

## Ekran ve bileşen sözleşmesi

- Liste sırası P-03 başlığı ve yetkili eylemler, P-05 görünümü, P-06 uygulanmış filtreler ve taslak, ilgili durum, P-04 satırlar ve mevcut sayfalama. P-01 eylem önceliği, P-02 odak ve P-14 iş yaşam döngüsü korunur. İlk açılışta mevcut araçların yeri değişmez.
- Rapor sırası başlık ve dönem, sunucu değerlendirmesi, yenileme durumu, ölçüler ve ayrıntılar. Tarih aralığından bağımsız kuyruk açıklaması korunur. Saat kaynağı sunucu evaluatedAt ve raporun saat dilimidir. Tarayıcı zamanı doğrulama zamanı olarak gösterilmez.
- Sunum sahipleri web/src/ui/antd içindeki EmptyState, ResultState ve LoadingSkeleton. Liste ve rapor sahipleri verinin geçerliliğine, yetkiye ve eylemlere karar verir. Yeni sağlayıcı, genel önbellek, paralel bileşen ailesi veya yeni API önerilmiyor. Mevcut bileşenlerin desteklemediği çizgi geometrisi ve küçük hata simgesi yalnız görsel öneridir. Ortak varsayılanı değiştirmeden önce diğer tüketicileri kontrol edin.
- İlk pilotlar web/src/CustomerList.tsx, StaffProfiles.tsx, jobs/JobList.tsx ve jobs/JobWorkspace.tsx. Ek örnekler reports/InterventionOperationsReport.tsx ile useInterventionReport.ts. Kapsamın dayanağı server/src/modules/crm/repository.ts içindeki listCustomers. Tüm uygulamaya otomatik yayılım ve P-08 bildirimleri kapsam dışında.

## Geçişler ve güvenlik

1. Oturum ve yetki önceliklidir. 401 mevcut oturum akışına gider. 403 durumunda ilgili veri, taslakta sızabilecek seçenek adları, eski sayılar ve ayrıntılar kaldırılır. İkincil kaynağın 403 yanıtı ana erişimin de kaybedildiği anlamına gelmez. Ana yetki belirsizse önce yeniden doğrulayın. Rolü gereği personel kaynağını istemeyen kullanıcı kısmi veri uyarısı görmez.
2. Yalnız aynı oturum, kurum, kullanıcı, yetki, veri kaynağı, kapsam, uygulanmış sorgu, sıralama, sayfa ve dönem için doğrulanmış önceki okuma tutulabilir. Yeni bağlamda iskelet gösterin. Geç yanıtları yok sayın. Aynı raporun yenilenememesi ayrı durumdur. Süresi belirsiz eski veriden yeni yazma izni çıkarmayın.
3. Okuma hatasında bekleyen işlem bitene kadar tekrarı tekilleştirin. Başarı ve ikinci hata anlaşılır biçimde duyurulsun. Düzenlenen taslağı, sayfayı ve kaydırmayı koruyun. Önceki filtreyi kullanan istek, henüz gönderilmemiş aramayı uygulamaz. Yazma işlemleri otomatik yinelenmez.
4. Geçersiz sayfa önce mevcut sayfalama kurallarıyla düzeltilir. Başarılı boş yanıtta varsayılan kapsam, seçili görünüm ve kullanıcı daraltmasını ayrı değerlendirin. Yalnız metin varsa yalnız metin eylemi gösterin. Tümünü temizle görünüm değiştiriyorsa P-06 uyarısını koruyun.
5. Kısmi veride yalnız doğrulanmış alanlar gösterilir. Bilinmeyen değere “Alınamadı”, bekleyene “Yükleniyor”, doğrulanmış sayıya gerçek 0 yazılır. Hiç yetki olmayan alan ve sayı gizlenir. Etkin sorumlu kimliği sessizce silinmez. Adı doğrulanamadığında “Sorumlu seçili” korunur. Başarısız ikincil okumayı tekrarlamak ana listeyi yeniden yüklemez.

## İlk tasarım incelemesi ve planlanan kabul (tarihsel)

- 6e15c434c56b6454d431cb8b819506c308215e55 · GitHub Actions 49253116712 · artefakt 16737181083. Yerel Chromium, gerçek paket ve sentetik API. Her senaryoda mevcut ekran ve aynı verilerden hazırlanmış statik maket var. 320×800, 390×844, 1440×900. Toplam 27 çift. Zamanlar sentetik örneğe aittir.
- Uygulama onayından sonra her pilotta ilk okuma, gecikmiş yanıt, boş cevap, tekrarlanan hata, başarılı tekrar, rol ve kurum değişimi, sorgu yarışı, ikinci sayfa ve geri dönüş test edilir. 403 sonrasında önceden gösterilmiş içerik erişilebilirlik ağacında da kalmamalı. 503 ve 403, gerçek sıfır ve bilinmeyen, eski ve kısmi veri ayrı testlerdir.
- Klavye ve ekran okuyucu için tek durum duyurusu, hata ve yükleme önceliği, etkin odağın korunması, kapanan düğmeden güvenli dönüş, 44/88 px gerçek hedefler, yedi AppShell modu, WebKit, azaltılmış hareket, uzun metin ve 200% yeniden akış kabulü gerekir.
- Görsel inceleme işlevsel kabul sağlamaz. Bağımsız uygulama incelemesi, gerçek cihaz, kurulu Safari, yardımcı teknoloji ve canlı veri testleri yapılmadı. Tasarım kararı uygulama kabulü yerine geçmez.

## Ürün sahibinin son kararları

- Başlık son uygulanan sorguyu izler. Örnekler “Titanyum” için sonuç yok, Seçilen filtrelere uygun iş yok, Geciken işiniz yok, Planlanmış takip işi yok, Onay bekleyen iş yok ve Bu alana erişim yetkiniz yok. Gönderilmeyen taslak okumayı değiştirmez.
- Rapor başarılı olduğunda “Güncel değerlendirme” gösterilir. Yenilenirken önceki doğrulanmış içerik kalır. Hata sonrası “Son doğrulanan durum” ve sunucu değerlendirme saati, tekrar denenirken de başarıya kadar görünür. Yetki kaybı bu kuralın önüne geçer.
- Kurum, kullanıcı veya yetki değişiminde önceki kapsama ait içerik gösterilmez. 403 sonrasında korunan içerik ve sayılar temizlenir. Eski yanıt yeni sorguyu ezemez. Yalnız başarısız okuma tekrarlanır. Bilinmeyen değer sıfıra çevrilmez.
- Bağımsız bir okuma başarısızsa erişilebilir ve doğrulanmış diğer veriler kullanılabilir kalır. Seçili sorumlu filtresi kendiliğinden silinmez. StaffProfiles içindeki personel, kullanıcı ve profil sorgularını ayırma daha sonra değerlendirilecek. Bu pilot yalnız müşteri bağımlılığını ayırır.
