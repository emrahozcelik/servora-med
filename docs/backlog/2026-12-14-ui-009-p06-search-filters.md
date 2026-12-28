# UI-009 P-06 · Arama, filtreler ve listeye dönüş

14 Aralık 2026 · #697 ile ölçülen kapsamda kapandı · Production HOLD

## 16 Aralık 2026 · P-06.5 güncellemesi

[Yazarken arama standardı](../../DESIGN.md#p-065--live-search) yeni modüllerde ve
değiştirilen aramalarda geçerlidir. İşler listesinde de sonuçlar yazarken
güncellenir. Enter beklemeyi atlar. Gelişmiş filtrelerin taslağı ayrı kalır.
Aşağıdaki #697 kaydı ilk iki pilotun o tarihteki davranışını belgeler.

## Kapanış kararı

[Main CI](https://github.com/emrahozcelik/servora-med/actions/runs/49253116712) 10/10 geçti. [Uygulama kanıtı](../evidence/ui-009-p06/README.md) 22 tarayıcı akışını, 201 hedef örneğini ve 74 görüntüyü kapsıyor. İkinci sayfadan filtre kaldırma 22 kez, açık müşteri panelinde gecikmiş yanıt 9 kez, takip görünümünden sıfırlama 11 kez sınandı. [Ana yol haritası](2026-12-12-ui-009-standardization-roadmap.md#72-wave-2-progress) kaynak ve paket kaydını içerir.

**P3 · Ürün sahibi şimdilik kabul etti.** Geciken görünümünde takip seçimini açıp tarih yazan kullanıcı aynı panelde seçimi kapatıp tekrar açarsa geçici tarihler geri gelebilir. Amaç tarihlerin tekrar yazılmasını önlemek. Geciken sorgusuna manuel tarih aralığı gönderilmez. Taslak rozet veya uygulanan filtre olarak sayılmaz. Vazgeç sonrasında kalıcı olması ya da sorguya karışması kabul edilmedi.

Aşağıdaki ilk tasarım ve inceleme sınırları tarihsel kayıttır.

## Tasarım kararı

Kullanıcı ilk bakışta hangi kayıtları gördüğünü, yazdığı metnin uygulanıp uygulanmadığını ve temizleme sonucunda hangi listede kalacağını anlayabilmeli. Müşterilerde yazarken aramayı, işlerde Ara ile gönderimi, personelde üç durum seçimini koruyalım. Yeni bir filtre motoru, yeni API veya personele arama eklemeyelim.

**Kapsam.** Müşteriler ve İşler iki pilot. Personel değişmemesi gereken örnek. Uygulama genelindeki arama, rapor dönemleri, katalog, takvim ve Müdahale Merkezi bu kararla değişmez. İleride her biri kendi veri ve yetki kurallarıyla değerlendirilmeli.

## Mevcut davranış ve öneri

| Sıra | Bugün | Öneri |
| --- | --- | --- |
| P-06.1 Müşteriler | “Anadolu” + Aktif + İstanbul, mobilde 3 olarak sayılıyor. Panelde yalnız iki ölçüt seçili. | Arama görünür kalır. Düğme “Filtreler, 2 etkin” der. Aktif ve İstanbul tek dokunuşla ayrı kaldırılabilir. Masaüstünde atanmamış seçeneği, uygulanan ölçütler ve toplu temizleme aynı satıra sığarsa birlikte yer alır. |
| P-06.2 İşler | Tür ve öncelik sayılıyor ancak değerler kapalı panelde kalıyor. Kullanıcı “Seramik” yazdığında “Titanyum” sonuçları hâlâ görünüyor. Mobil filtreleri açıp kapatmak metni geri alıyor. | Liste üzerinde Ürün teslimi ve Yüksek görünür. Metin değişince son uygulanan sorgu belirtilir. Ara veya Enter yeni aramayı gönderir. Mobil paneli açmak ya da kapatmak dışarıdaki taslağı silmez. |
| P-06.3 Filtreler ve temizleme | Öncelik düzenlenirken geçerli değer görünmüyor. Geciken’de toplu temizleme Aktif işlere döndürüyor. | Sadece değişen alanda Taslak ve geçerli değer gösterilir. Bir ölçütü kaldırmak görünümü korur. Toplu temizlemenin bugünkü etkisi sürer ve düğmenin yanında veya üzerinde önceden açıklanır. |
| P-06.4 Listeye dönüş | Mobil müşteri bağlantısı doğrulanmış sorguyu taşıyor fakat yalnız “Müşteriler” yazıyor. Masaüstünde sayfa yolu ana listeye gidiyor. | Mobilde tek bağlantı “Filtreli listeye dön” olur. Masaüstünde bu bağlantı yalnız farklı ve geçerli hedef varsa sayfa yolunun yanında görünür. |
| Kontrol · Personel | Sistem yöneticisi Aktif, Pasif ve Tümü seçeneklerini görüyor. Yöneticiye etkin kayıtlar geliyor. | Yeni kontrol yok. Profil dönüşünde mevcut yerel sayfa ve seçim korunur. Pasif etiketi görünür kalır. Tümü varsayılan seçim değildir. |

## Ekran düzeni ve sahiplik

P-03 başlık ve güvenli dönüş → P-05 görünüm şeridi → arama ve filtre düğmeleri → uygulanmış ölçütler → P-04 liste ve sayfalama. P-01 işlem düğmeleri, P-02 panel odağı ve P-14 iş göstergesi korunur. Bu öneri UI-009 kataloğuna henüz kabul edilmiş bir kart eklemez.

- **Mobil.** Mevcut dar görünümde arama alanı, işlerde Ara simgesi, filtre simgesi ve sayaç bir arada. Arama kutusundaki × yalnızca aramayı kaldırır. Düğmeler için görünen simgenin dışında gerçek hedef alanı ayrılır. Etkin ölçüt yokken ek satır ve sıfır rozeti yok. Çok sayıda seçimde ilk satıra sığan ölçütler ve “N diğer filtre” ile mevcut panelin açılması önerilir. Uzun bir değer için tamamı panelde okunur. Kesilme veya düğme çakışması yerine büyütülmüş metinde akış alt satıra geçer.
- **Masaüstü.** Müşteri alanları yerinde kalır. İşlerde diğer ölçütler mevcut açılır bölümde düzenlenir. Tür ve öncelik bölüm kapalıyken de kaldırılabilir. Doğrulanmamış kişi adı veya ham teknik kimlik özet olarak gösterilmez. Yetkili ad yoksa “Sorumlu seçili” veya “Müşteri seçili” kullanılır.
- **Bileşenler.** CustomerList ve JobFilters kendi ölçütlerini oluşturur. JobWorkspace ve job-search geçerli görünümü ve URL’yi yönetir. FilterSheet / ResponsiveDrawer, mevcut durum düğmeleri, PageHeader, ServoraListPagination ve tasarım tokenları korunur. Ortaklaştırma kararı iki pilot sonrasında verilir.

## Davranış sözleşmesi

1. **Sayım.** Yalnız uygulanmış, varsayılandan farklı daraltmalar sayılır. Arama, açılmamış taslak, sayfa, Liste/Pano, seçili hızlı görünüm ve takip kapsamı sayılmaz. İşlerde mevcut durum eşlemesi korunur. Tarih sınırları ayrı alanlardır. Atanmamış seçildiğinde sorumlu seçimi temizlenir. Rolün erişemediği alanlar özet veya seçenek olarak açılmaz.
2. **Taslak.** Müşteride metin mevcut bekleme süresiyle uygulanır. Mobilde panel kendi taslağını tutar. Uygula yalnız panel ölçütlerini, mevcut uygulanmış arama ile gönderir. Vazgeç, Escape ve perde panel değişikliklerini bırakır. Dış arama taslağı korunur. Masaüstünde işlerin Ara düğmesi mevcut formu gönderir. Ayrı görünüm ve durum kontrollerinin bugünkü anlık geçişi korunur. Bir okuma başarısızsa eski sonuçlar yeni sorgu sonucu gibi sunulmaz. Yeniden deneme son uygulanmış koşulları kullanır.
3. **Kaldırma.** Tek bir ölçüt düğmesi yalnız o ölçütü kaldırır. Arama × düğmesi bekleyen metni ve uygulanmış sorguyu temizler, diğer ölçütleri korur. Değişiklikler ilk sayfaya gider. Her kaldırmadan sonra odak en yakın kalan ölçüte, hiç kalmadıysa filtre düğmesine veya ilgili arama alanına geçer. Yeni veri gelişi kullanıcının taşıdığı odağı geri almaz.
4. **Toplu temizleme.** Arama, filtreler, ilgili taslaklar ve sayfa sıfırlanır. İşlerde mevcut Aktif işlere dönüş korunur. Örneğin Geciken’de masaüstü “Temizle ve Aktif işlere dön” der. Mobilde Tümünü temizle düğmesinin üstünde sonuç yazılıdır. Tek başına hızlı görünüm temizleme nedeni sayılmaz. Sunucunun gecikme hesabı ve geçerli Liste/Pano kısıtları değişmez.
5. **Dönüş.** Mevcut iç hedef ve rol doğrulaması geçerliyse uygulanmış sorgu, seçenekler, geçerli görünüm ve sayfa korunur. Yalnızca sayfa değişmişse “Listeye dön” kullanılır. Sayfa yolu değişmez. Geçersiz hedef, yetki kaybı ve doğrudan girişte güvenli hiyerarşi kullanılır. Bağlantı tarayıcı geçmişine bağımlı olmaz. Yerel personel durumu ve gönderilmemiş metin URL’ye yazılmaz.

## Kabul önerisi

- Yedi AppShell görünümü, özellikle 320 ve 390 px’de ilk iş aksiyonu, alt gezinme, panel içi kaydırma ve sanal klavye. Gerçek 44/88 CSS px hedef, ileri ve geri Tab, Enter, Escape, görünür odak, etiket ve ekran okuyucu duyurusu.
- Tek sorgu, tek filtre, iki ölçüt, uzun ad, çok ölçüt, ikinci sayfa, sonuçsuz liste, geç gelen yanıt, hata ve yeniden deneme. Alan temizleme ile toplu temizlemeyi ayrı sınayın. Sıralama ve komut sürümü korunmalı.
- İşlerde “Titanyum” → “Seramik” → panel → Vazgeç ve Uygula ayrı ayrı. Tür ve Yüksek → Acil taslağı. Geciken, takip, onay, düzeltme, biten ve pano kısıtları. Durum ve görünüm üyeliğini iki kez saymayın.
- Yönetici, sistem yöneticisi ve personel. İkinci sayfadan başlık, satır boşluğu veya yetkili işlemle detaya geçiş ve açık geri bağlantısı. Tarayıcı ileri/geri, yenileme, geçersiz hedef ve pasif kayıt. Önceki rolün filtre değerlerini göstermeyin.

## Görsel inceleme sınırı

Main a8e849b, CI 49228142787, artefakt 16724274710. Yerel Chromium, sentetik veriler. 320×800, 390×844 ve 1440×900 için yedi çift. Öneriler yalnızca render edilmiş maketlerdir. Personel bilinçli olarak aynıdır. 390 px’de ilk müşteri satırının üstü 278 → 316 px, ilk iş 320 → 345 px. 1440 px’de ilk müşteri 418 → 359 px, ilk iş 443 → 443 px. Bu değerler örnek içerik içindir. 320 px’de gösterilen ilk işin işlem düğmesi yaklaşık 701 px’de bitiyor, alt menü 738 px’de başlıyor.

Bu inceleme işlevsel uygulama kabulü, bağımsız uygulama incelemesi, fiziksel cihaz, kurulu Safari, ekran okuyucu veya canlı veri testi içermez.
