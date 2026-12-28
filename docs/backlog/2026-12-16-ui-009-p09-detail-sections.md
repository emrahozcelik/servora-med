# UI-009 P-09 · Detay ekranları ve bilgi hiyerarşisi

16 Aralık 2026 · Wave 3 · Tasarım kabul edildi · [Uygulama kanıtı](../evidence/ui-009-p09/README.md) · Ölçülen kapsamda CLOSED · Yayın HOLD

[Program yol haritası](2026-12-12-ui-009-standardization-roadmap.md) · [Tasarım kuralları](../../DESIGN.md#screen-principles-and-screen-types) · [UI-005](../../DECISIONS.md#ui-005-mobile-job-work-priority) · [P-08](2026-12-14-ui-009-p08-feedback-confirmation.md)

## Karar önerisi

İlk bakışta üç soruyu yanıtlayalım. Hangi kayıttayım? Şu an ne önemli? Hangi işlemi yapabilirim? Bir bilgi kullanıcının kararını değiştiriyorsa açık kalsın. Her kaydın bilgi sırası kendi iş akışına göre belirlensin.

Başlangıç sürümü [`1c617ef`](https://github.com/emrahozcelik/servora-med/commit/1c617ef1e6d3492d9c81df64025947f3c745d731). Mevcut ekranlar yerel web derlemesi, Chromium ve [sentetik S3-B yanıtları](../../web/scripts/ui-009-s3b-fixtures.mjs) ile alındı. Öneriler aynı ekranların tarayıcıda geçici olarak düzenlenmiş statik taslaklarıdır. Örnek verilerin saati İstanbul, 5 Kasım 2026. İş ve satış örneklerinde konuşma bulunmaması senaryonun parçasıdır. Yerel P09.html ve P09.pdf içinde 4 × 3 karşılaştırma vardır.

## Önerilen uygulama sırası

### P-09.1 · İş kartı — personel

[JobDetail](../../web/src/JobDetail.tsx) ve [sorumluluk paneli](../../web/src/jobs/JobWorkflowPanels.tsx). Devam eden görüşmede müşteri ve plan uzun kayıt tablosunda kalıyor. Öneri düğmesi tek başına bir satır kaplıyor.

- Başlık, durum, öncelik ve P-14 sırasını koru. Müşteriyi, plan aralığını, planlanan kişiyi ve sorumluyu görev bağlamında göster. Gece yarısı geçişinde iki tarihi de yaz. Planlanan kişi ile fiilen görüşülen kişiyi ayrı tut.
- Öneri düğmesini mevcut uygunluk koşullarında plana yaklaştır. Açık, belirsiz ve kesinleşmiş önerinin sonuçlarını P-08 yüzeyinde koru. Sorumluluk ve ana komut mobilde birlikte, genişte işlem grubu sağda kalsın.
- Görüşme sonucunda fiilî zaman, sonuç, kişi ve takip zamanı önce gelsin. Açıklamayı ve ikincil kayıt bilgilerini açılabilir tut. Zorunlu koşulların hepsi güncel ve sağlanmışsa listeyi sayıyla özetle. İlk eksik veya geçersiz koşulda ayrıntıları göster.
- Aktif müdahale, gecikme, revizyon, erken başlatma, PM/V3 incelemesi, saha teyidi, engel ve belirsiz işlem bilgilerini katlama. “Görevi çözüme ulaştır” tek giriş olarak kalır. Toplu bir kart şablonu kurma.

### P-09.2 · Müşteri — yönetici

[CustomerDetail](../../web/src/CustomerDetail.tsx). Mevcut operasyon özeti son etkileşimle başlıyor. Sorumlu ve birincil kişi farklı bölümlerde, aşağıda kalıyor.

- Durum ve türden sonra sorumlu personel, konum, müşteri telefonu ve birincil kişi. Kişi adı mevcut yetkili irtibat bağlantısını kullanır. Müşteri telefonunu kişinin telefonu gibi sunma.
- Sonraki planlı iş, onay ve revizyon durumu, takip bağlantısı birlikte. Son etkileşim ve son görüşme sonucu kendi tarihleriyle ayrı kalsın. Adres, e-posta ve vergi bilgileri açılabilir. Düzenleme, kişi ekleme ve iş geçmişi filtreleri kendi bölümlerinde kalır.
- Masaüstünde solda kimlik ve kişiler, sağda plan ve son gelişmeler. Mobilde kimlik ve plan ilk sırada. Özet alınamazsa doğrulanmış müşteri bilgilerini koru. Eksik ilişki, erişim kaybı ve yükleme hatasını ayır. Yeni CRM işlevi veya ek sorgu önerilmiyor.

### P-09.3 · Satış — yönetici kontrolü

[Satış bilgileri](../../web/src/jobs/SaleDetails.tsx) ve [işlem alanı](../../web/src/JobDetail.tsx). Mobilde mevcut kararlar ürünlerden önce görünüyor. UI-005 sırasını koruyarak kararın kapsamını açığa çıkaralım.

- Müşteri, fiilî satış zamanı, sorumlu ve teslimat durumu kararın yanında. “2 kalemi incele” aynı kaydın ürün başlığına gider. Uygulamada odağı başlığa taşı, karar alanına geri dönüşü koru. Ürün kalemi sayısı doğrulanmış satırlardan gelir. Miktar, SKU ve birim satır bazında kalır.
- Geniş ekranda ürünler ile karar grubu yan yana. Onay koşulları sadece tümü doğrulandığında özetlenebilir. Yönetici onayı, düzeltme, geri çekme ve iptal aynı sırada ve aynı kurallarla çalışır. Onay ayrı teyit gerektirir.
- Bağımsız satış, erişilebilir bağlı ziyaret, erişimi kısıtlı kaynak ve bekleyen doğrulama ayrı gösterilir. Satış, teslimat, ödeme ve stok anlamları korunur. Kaynağın erişimi doğrulanmadan eski bağlantıyı gösterme. Bağlı satış ve saha teyidindeki zorunlu bilgiler açık kalır.

### P-09.4 · Personel — yönetim görünümü

[StaffProfiles](../../web/src/StaffProfiles.tsx). Yönetici bugün açık düzenleme formu ve gizli not girişinden sonra iş geçmişine ulaşıyor.

- Durum, unvan, bölge, yönetici ve telefon okunur bir özetle başlar. Operasyon raporu bağlantısı mevcut yetkisiyle korunur. Pasif hesap etiketi açık kalır. Yönetici atanmamışsa eksik veriyle karıştırma.
- “Profili düzenle” aynı sürümlü formu açar. Kaydedilmemiş taslağı, alan hatasını veya devam eden işlemi katlama ile kaybetme. Gizli yönetim notları ayrı ve başlangıçta kapalıdır. Yetkisiz kullanıcıya istek, içerik, sayı veya boş başlık gösterilmez. Personelin kendi profilinde yalnız mevcut yetkiler kullanılır.
- İş geçmişi, filtreleri ve haftalık raporlar açık. Geniş ekranda sağ sütunda, mobilde profil özetinin altında. Haftalık rapor, PDF ve iş bağlantılarını değiştirme.

## İlk ekran ölçümleri

Değerler ekranın üstünden hedefin başlangıcına kadar CSS pikselidir. Eşleşen örnekte mevcut → taslak. Küçük değer öğenin daha yukarıda başladığını gösterir.

| Öğe | 320 × 800 | 390 × 844 | 1440 × 900 |
| --- | ---: | ---: | ---: |
| İş · müşteri adı | 1238 → 283 | 1168 → 243 | 951 → 421 |
| İş · Kontrole gönder | 673 → 565 | 631 → 548 | 1223 → 694 |
| İş · Yöneticiye öneri gönder | 275 → 354 | 233 → 314 | 404 → 438 |
| Müşteri · birincil kişi adı | 1502 → 282 | 1433 → 282 | 1098 → 328 |
| Müşteri · sonraki iş bağlantısı | 407 → 404 | 384 → 404 | 324 → 309 |
| Satış · ana onay | 580 → 553 | 513 → 509 | 1201 → 819 |
| Satış · satılan ürünler | 1796 → 836 | 1568 → 773 | 1159 → 565 |
| Personel · iş geçmişi | 1309 → 491 | 1264 → 491 | 1222 → 253 |

Ödünleşim açıktır. Öneri düğmesi 390 px'de 81 px, sonraki iş bağlantısı 20 px aşağı iner. İkisi de ilk ekranda kalır. Mobil satış ürünleri hâlâ kaydırma gerektirir. Bu yüzden bölüm bağlantısı önemlidir. Altı iş ve satış taslağında ana düğmenin alt kenarına yakın örnek nokta hedefe ulaştı. Üç genişlikte sayfa yatay taşmadı. P-14 DOM içeriği eşleşti. 320 px’de P-14 aşama metni mevcut ve önerilen örneklerde satır kırıyor. P-14 koruma altında.

## Tasarım onayından sonraki kabul

1. Mevcut PageHeader, RecordDescriptions, bölüm ve açma kontrollerini değerlendir. Tekrarlanan ihtiyaç kanıtlanmadan ortak bileşen ekleme. P-01 aksiyon ve klavye sırası, P-02 form ve odak, P-03 geri dönüş ve P-04/P-06 filtre bağlamını koru.
2. P-07 için yükleme, boş, hatalı, kısmi, eski veri, 401, 403, kurum ve rol geçişi, geciken eski yanıt. Yetkisiz içerik ilk çizimde bile bulunmamalı. P-08 için sonuç kesinleşmişken tekrar yazma olmamalı.
3. Aktif ve pasif, uzun isim, eksik irtibat, atanmış ve atanmamış yönetici, bağlı ve bağımsız satış, PM/V3, gecikme, hata, açık form ve kirli taslak senaryoları. Gerçek ikinci sayfadan dönüş, derin bağlantı ve getirilen bölüme odak doğrulanmalı.
4. Yedi AppShell görünümü, Chromium ve WebKit, 44/88 px hedefler, Tab ve Shift+Tab, Enter, Escape, odak dönüşü, sabit menü açıklığı, büyütme ve azaltılmış hareket. [Connected Workflows kabulü](../features/connected-workflows-ui-acceptance.md) uygulanır. Fiziksel cihaz, Safari ve yardımcı teknoloji ayrıca ölçülür.

Yukarıdaki ölçümler ilk taslağa aittir. P-09.1 ikinci tasarımında mavi işlem açıklaması, yeşil hazırlık özeti ve görüşme bağlamında düzenleme onaylandı. Uygulama ölçümleri ayrı kanıt dizinindedir.

## 16 Aralık kapanışı

[#716](https://github.com/emrahozcelik/servora-med/pull/716) dört pilotla birleştirildi. #715 uyumu sonrası [PR kontrolü](https://github.com/emrahozcelik/servora-med/actions/runs/49779530117) `e48a758` için 11/11 geçti. [Merge koşusunda](https://github.com/emrahozcelik/servora-med/actions/runs/49782433243) `e309382ae3ecf8ca52fd76ff83c4ee13abc593f9` için 11 kontrol geçti. Main ilerlediği için paketleme REMOTE_MAIN_MISMATCH ile durdu. Bu koşu başarısızdır. #718 sonrasında [güncel main](https://github.com/emrahozcelik/servora-med/actions/runs/49782457365) `d23bd4261be0ddaaf181bce677107d6f7deea505` 12/12 geçti. Release artefaktı 16992374118. İki SHA arasındaki tek ürün kaynak farkı BackupRecoveryPage.tsx. Paket indirilmedi ve dağıtım yapılmadı.

### UI-GUARD-001 kesişimi

#715 içindeki 26 web kaynak dosyası ile açık PR dosyaları karşılaştırıldı. #716 personel, müşteri ve iş detaylarına dokunuyor. #718 yedekleme bölüm geçişinde sorgu değiştiğinde taslak kaybını gideriyor. Diğer açık PR'larda doğrudan dosya kesişimi görülmedi. Bu inceleme bütün tüketicilerin davranış kabulü değildir.

- Personel profilinde #715 form referansı, kayıt kilidi ve başarı sonrası başlangıç değeri korundu. P-09 gizli not ve profil alanlarını katlarken bileşenler korunuyor. İki yerel koşuda 97 ve 229 test geçti. İkinci sayı geçici beş profil kontrolünü içeriyor. Bunlar katlama ve rota değişimi, eski değere dönüş, kayıt sürerken çıkış, hata ve başarıdır.
- Müşteri genel bilgi formunda sayfadan ayrılma korunuyor. Mevcut başlığa tekrar tıklamak ise formu kaldırıp taslağı bırakıyor. Bu davranış #715 tabanında da var. Takip önerisi, katlamada taslağı koruyup yalnız açık Vazgeç eyleminde bırakmak. Ayrı [CRM PR #719](https://github.com/emrahozcelik/servora-med/pull/719) (`00141d7`) katlama ve iptali ayırıyor. Yedi dosyada 105 test ve iki tarayıcıda dört sentetik çıkış kontrolü geçti. 16 Aralık’ta #719 ile main’e girdi. [Main CI](https://github.com/emrahozcelik/servora-med/actions/runs/49806555872) 12/12 geçti.
- İş ekranında görüşme düzenleme aynı işleyiciyi kullanıyor. Personel önerisi ve not koruması korunuyor. Satış ürünlerine geçiş sayfa içi odak hareketi. Yeni form veya yeni kayıt yolu yok.
- İlk 28 sentetik görüntü merge öncesi kanıttır. Fiziksel cihaz, kurulu Safari ve yardımcı teknoloji açık. İlk main koşusu başarısız olduğu için kaynak emekliliği HOLD. Worktree, arşivler, stash, diskler ve kümeler korunuyor.
