# UI-009 P-09 · Dört detay ekranı

Kaynak `066b07fd58e32c047af4329ce68654e4e00d8a12` · Taban `1c617ef` · 16 Aralık 2026

- Görüşmede kayıt düzenleme ve öneri aynı bağlamda. Sonuç düzenleme, geri çekme ve iptal ayrı kalır. Mavi sonuç vurgusu ve yalnız güncel, eksiksiz hazırlıkta yeşil özet korunur.
- Müşteride sorumlu, konum, telefon, birincil kişi ve plan öne alınır. Özet yükleme hatası eksik ilişki olarak sunulmaz.
- Satış ürünleri ile karar alanı arasında odak geçişi vardır. Teslim bilgisi ayrıdır.
- Personelde düzenleme ve yetkili gizli notlar kapalı başlar. Açıp kapatmak taslakları korur.

## Ölçüm

Node 22 ile web build, bundle kontrolü ve 317 dosyada 4434 test geçti. C2 116/116 ve mobil iş önceliği kontrolü geçti. Önceki responsive koşusunda teslimat ilk ekran gerilemesi bulundu. Görüşme ve satış bağlamını ayırdıktan sonra ilgili geometri testi geçti. Tam responsive zinciri için hosted CI kaydı esas alınır.

`web` içinde derleme sonrasında `P09_OUT=/tmp/p09 node scripts/ui-009-p09-acceptance.mjs` yerel Chromium, sabit saat ve sentetik API ile dört ekranı yedi görünümde açar. 28/28 akış geçti. JSON değerleri CSS px cinsindendir. Üç standart genişlikte iş ve satış ana düğmelerinin yüksekliği ve alt kenara yakın bir nokta sınandı. Satış odağı, irtibat bağlantısı, görüşme eylemleri, profil ve not taslağı ayrıca kontrol edildi. Görüntüler ilk ekranı gösterir. Fiziksel cihaz, kurulu Safari, yardımcı teknoloji, gerçek yakınlaştırma ve canlı yetki testi yapılmadı.

## İnceleme

Model Fleet’in bağımsız kaynak incelemesinde müşteri başlıkları, 404 ayrımı, eski hazırlık durumu, boş özet, başarılı yenileme ve karar alanına dönüş ele alındı. Son iki düzeltme ayrıca doğrulandı. Aktif uyarılar her zaman açık kalır. P1/P2 açık bulgu yok. Merge ve production HOLD.

## CI sonrası dar düzeltme

İlk [CI koşusu](https://github.com/emrahozcelik/servora-med/actions/runs/49766958231) haftalık rapor düzeninde 390 px ve %200 metinde yatay taşma yakaladı. `2063e6ca193294bbe9668ca65179c5434df8cd01` ile sorumluluk sütunu sınırlandı ve panel içi taşma kontrolü eklendi. Haftalık rapor düzen testi, web derlemesi ve 28/28 pilot akışı yeniden geçti. 28 görsel aynı kaldı. Ekran altındaki iş eyleminin konumu değiştiği için job-text-200.json güncellendi. Bağımsız inceleme bu son CSS ve test değişikliğinden önce tamamlandı.
