# Müşteri 2.0 — Customer 360° ve müşteri veri kalitesi

**Gözlem:** 2026-12-15 · main `fa96fed346730c41ac6939112733b8d502a67c26`.
**Statü:** Ürün sahibinin 14–15 Aralık görüşmelerinde kabul ettiği araştırma yönü; ayrıntılı teknik tasarım ve uygulama HOLD. Bu belge migration, aktivasyon, production işlemi veya kodlama yetkisi vermez. Mevcut kabul edilmiş sözleşmeler geçerlidir.

## 1. Amaç ve kapsam

Müşteri 2.0, müşterinin tekil ve güncel bir kanonik kaydı etrafında personelin ilişki bağlamını, sahipliğini, ziyaret/satış/teslim geçmişini ve sonraki işleri birleştiren hedef deneyimdir. Customer 360° mevcut ekran iddiası veya ikinci müşteri master'ı değildir. CRM müşteri/Contact verisinin sahibi, JobCard, Sale, Delivery ve diğer alanlar kendi operasyonel gerçeklerinin sahibi kalır.

Ürün yönü: mükerrer kayıtları sonradan inceleme yükü yerine başlangıçta önlemek; personelin sorumluluğundaki müşteri bilgisini düzenli tamamlamak ve güncellemek; gerektiğinde yöneticinin güvenli manuel tekilleştirme yapmasını sağlamak. OPNEX yardımcı olmalı, gereksiz iş kartı ve onay üretmemelidir.

## 2. Mevcut durum — 14 Aralık kod incelemesi

- CRM Slice 4A: [#379](https://github.com/emrahozcelik/servora-med/pull/379) aday/karşılaştırma, [#380](https://github.com/emrahozcelik/servora-med/pull/380) kalıcı inceleme ve geçmiş, [#381](https://github.com/emrahozcelik/servora-med/pull/381) inceleme kayıtları, [#382](https://github.com/emrahozcelik/servora-med/pull/382) performans iyileştirmesi main'e girmiştir. 4B merge uygulanmamıştır.
- Aday üretimi aynı kurumda prospect/active/inactive müşterilerin normalize edilmiş **tam isim veya telefon eşitliği** üzerindedir. E-posta/tam adres ancak aynı isimle ek gerekçe; Contact bilgisi destekleyici kanıt; farklı vergi numarası çelişki sinyalidir. Yaklaşık isim, şirket eki ve yazım hatası eşleştirmesi yoktur. Aday sırası UUID temellidir; confidence/risk sıralaması yoktur.
- Aday ekranı yönetim rolüne açıktır; doğrulama/ret/yeniden açma ve geçmiş vardır, ancak karar müşteriyi birleştirmez, silmez veya pasifleştirmez. Değişen anlamlı kanıt eski kararı yeniden incelemeye açabilir. 4A sözleşmesinin güvenlik ve performans sınırları korunur.
- Yeni müşteri formunda adın iki karakterinden sonra 250 ms debounce ile normal müşteri araması, en fazla beş sonuç ve engelleyici olmayan uyarı vardır. Varsayılan arama pasifleri içermez; telefon alanı değişiminde ayrı aday sorgusu yoktur. Arama hatası öneri listesini boşaltabilir. Sunucu aynı kurumda dolu aynı normalize vergi numarasını reddeder; isim/telefon tek başına create engeli değildir.
- Son başarılı deploy [49386191030](https://github.com/emrahozcelik/servora-med/actions/runs/49386191030) aynı SHA'yı taşır. Son belgelenmiş R1 env kaydında `CRM_DUPLICATE_COMPARISON_ENABLED` tanımsız ve varsayılan false; canlı süreçte güncel değer bu incelemede ölçülmedi. MOD-008 bu aktivasyonun CRM sahipliğinde kaldığını belirtir. Bu belge 4A'yı etkinleştirmez.
- DEMO-RETIRE sonrası eski BUSINESS açıklaması aday ekranında kalmıştır; sonraki emeklilik/UX diliminde gözden geçirilir. Yeni geliştirme için bağımsız araştırma ve güncel exact-ref doğrulaması gerekir.

Kod kanıtı: [aday algoritması](https://github.com/emrahozcelik/servora-med/blob/fa96fed346730c41ac6939112733b8d502a67c26/server/src/modules/crm/duplicate-candidates.ts), [create UI](https://github.com/emrahozcelik/servora-med/blob/fa96fed346730c41ac6939112733b8d502a67c26/web/src/CustomerList.tsx), [create servisi](https://github.com/emrahozcelik/servora-med/blob/fa96fed346730c41ac6939112733b8d502a67c26/server/src/modules/crm/service.ts), [karşılaştırma](https://github.com/emrahozcelik/servora-med/blob/fa96fed346730c41ac6939112733b8d502a67c26/web/src/DuplicateCustomers.tsx), [4A sözleşmesi](../../../features/crm-duplicate-review/README.md).

## 3. Müşteri kimliği ve baştan mükerrer önleme

Yeni müşteri akışı kolay kalır: önce mevcut müşteri aranır, uygun kayıt varsa kullanılır, yoksa manuel yeni kayıt oluşturulur. Kontrol kurum genelinde, pasif müşteriler dahil çalışmalıdır; başka personelin portföyü ile eşleşme halinde mevcut yetkiler korunmalı, hassas bilgi ifşa edilmemelidir. Kurum dışına veri sızmaz.

Araştırılacak sinyaller:

| Sinyal | Hedef davranış |
| --- | --- |
| Aynı normalize vergi numarası | Mevcut benzersizlik kuralı korunur; şube/lokasyon modeli ayrı tasarım konusu |
| Aynı isim ve telefon | Güçlü mevcut kayıt önerisi |
| Farklı isim, aynı telefon | Olası eşleşme |
| Benzer isim ve yakın/aynı doğrulanmış adres/konum | Olası eşleşme |
| Türkçe karakter, yazım hatası, ticari unvan/şirket eki farkı | Kontrollü yaklaşık eşleştirme araştırması |
| Aynı bina, ortak telefon veya aynı isim | Tek başına kesin kimlik kanıtı değildir; ayrı şubeler/müşteriler korunur |

Öneriler açıklanabilir olmalı; yeni müşteriyi gerçekten oluşturma seçeneği meşru farklı kayıtlar için korunmalı. İsim/telefon benzerliğiyle otomatik merge veya kesin engel yok. Sunucu yetkili ve kanonik kontrol, idempotency, kayıp yanıt ve eşzamanlı create yarışları ayrıca tasarlanıp test edilir. Normal arama ile mükerrer kontrolünün amaçları ayrıdır; beş sonuç sınırı, sıralama ve hata durumları yeniden değerlendirilir.

## 4. Veri kalitesi ve sürekli güncelleme

Personel sorumlu olduğu müşterilerin bilgilerini mümkün olduğunca eksiksiz, doğru ve güncel tutar. İlk kayıtta bilmediği bilgileri uydurmaya zorlanmaz. Asgari oluşturma şartı ve duruma/türe göre gerekli veya uygulanamaz alanlar daha sonra belirlenir.

Profil hedefleri: ad/ticari unvan, müşteri türü, telefon, e-posta, adres, doğrulanmış konum, vergi bilgileri, ilgili kişiler ve rolleri, sorumlu personel, ilişki durumu/ihtiyaçlar, son bilgi doğrulaması; ziyaret, satış ve teslim geçmişi ilgili alanların kanonik okumalarıdır. Eksik ve güncelliğini kaybetmiş bilgileri anlaşılır göster; profil tamamlama oranı kullanılacaksa yalnız uygulanabilir alanlardan hesapla, personel puanı/sıralaması oluşturma.

Personel ziyaret ve normal müşteri işlemleri sırasında bilgiyi kolayca düzenleyebilir. Gereksiz tekrar, ayrı görev kartı, zorunlu her-ziyaret anketi veya bildirim yağmuru yok. Doğrulama ile düzenleme farklı olaylardır; veri kaynağı ve doğrulama zamanı anlamlı biçimde izlenir. Telefon görüşmesi fiziksel ilk ziyaret yerine geçmez.

## 5. Harita ve navigasyon — dış veri içe aktarımı yok

**Kabul edilen ürün yönü:** Google bir veri kaynağı değil, harici konum/keşif/navigasyon yardımcısıdır. OPNEX müşteri verisini kendisi toplar ve doğrular. Google Places/Geocoding üzerinden ad, telefon, adres, koordinat, kategori, Place ID veya başka Google içeriği içe alınmaz, eşleştirme veri seti yapılmaz, otomatik doldurma/kalıcı kopyalama, scraping veya toplu lead aktarımı yapılmaz. Önceki Places/Place ID ve ücretsiz API kotası fikirleri bu son ürün kararıyla kapsam dışıdır. Kullanıcı harici haritadan işletmeyi bulabilir; OPNEX'e yalnız bağımsız elde ettiği/doğruladığı kendi müşteri bilgilerini manuel girer. Harita sonucunu kopyalayıp müşteri veritabanı oluşturmak bu iznin parçası değildir.

- **Öncelik:** Müşteri profilinde “Bilgileri güncelle” yanında “Yol tarifi al”; aynı navigasyon bağlantısı ilgili fiziksel ziyaret/satış/teslim iş kartlarında bağlama uygun olarak araştırılır. Google Maps URL API anahtarı gerektirmez; desteklenen cihazda uygulama, aksi halde tarayıcı açılır. Hedef, OPNEX'in kendi doğrulanmış adresi veya koordinatıdır. Harici arama linki kullanıcıyı Google'a taşır; sonuçları OPNEX almaz.
- **Opsiyonel profil haritası:** Belirli ölçekli, kompakt önizleme için canlı Maps Embed API tercih edilir; PNG görünümü şart değildir. Embed'in mevcut fiyatlandırması ücretsiz ve sınırsız olsa da API anahtarı/faturalandırma hesabı gerekir. Yalnız Embed'e ve yetkili web origin'lerine sınırlı anahtar; diğer ücretli API'ler kapalı. Ücretli çağrıya otomatik geçiş yok. Harita açma/navigasyon API anahtarı olmadan da çalışır.
- Google Static Maps PNG, ekran görüntüsü, tile veya Google markasını/atıflarını kırpan görsel indirip saklama, proxy ile arşivleme veya yeniden sunma yok. Static Maps ayrı fiyatlandırılır; ücretsiz kullanım dilimi kalıcı ücretsiz lisans değildir. Canlı Google sunumunda logo/atıf ve kullanım şartları korunur. Harita entegrasyonu uygulama öncesinde güncel hizmet şartları, fiyatlar, boyut/zoom ve gizlilik açısından yeniden doğrulanır; PNG'nin koşulsuz serbest olduğu varsayılmaz.
- Gizlilik: dış hizmete yalnız navigasyon/harita için gerekli adres/koordinat gönderilebilir; müşteri kimliği, personel, satış, ödeme, iş ve iç geçmiş gönderilmez. Harici bağlantı/iframe yükleme ve IP/referrer etkisi açıklanır; tercihen kullanıcı eylemiyle yükleme, uygun referrer politikası ve CSP değerlendirilir. Müşteri profilinin normal kullanımı Google isteğine bağımlı olmaz.
- OPNEX konumu: personelin açık onayıyla cihaz GPS'inden saha konumu doğrulama önerisi; mevcut action-scoped geolocation altyapısı yeniden kullanılabilirliği araştırılır. Doğruluk, zaman, yetki, güncelleme ve yanlış konum düzeltmesi tasarlanır. Mevcut ziyaret kanıtının anlamı değiştirilmez; sürekli personel takibi, arka plan toplama veya otomatik müşteri konumu yazımı yoktur.
- Harita kullanılamıyorsa manuel adres/konum ve müşteri işlemleri devam eder. Harita veya GPS sinyali fiziksel ziyaretin tamamlandığını kanıtlamaz.

Resmi başvuru kaynakları (uygulama öncesi tekrar doğrula): [Maps URLs](https://developers.google.com/maps/documentation/urls/get-started), [Embed kullanım/faturalandırma](https://developers.google.com/maps/documentation/embed/usage-and-billing), [Embed gösterim](https://developers.google.com/maps/documentation/embed/embedding-map), [Static Maps kullanım/faturalandırma](https://developers.google.com/maps/documentation/maps-static/usage-and-billing), [Maps Platform şartları](https://cloud.google.com/maps-platform/terms), [API güvenliği](https://developers.google.com/maps/api-security-best-practices).

## 6. Sahiplik ve Customer 360°

Mevcut sorumlu personel/portföy, kurum/rol erişimi ve güvenli devir ilkeleri korunur. Personel kendi müşteri bilgisini yetkisi dahilinde tamamlar, yönetici gerektiğinde müdahale eder. Yeni rol oluşturulmaz. İlişkili geçmiş ve diğer personel verisi mevcut yetki sınırlarıyla okunur.

Tek müşteri profilinden geçmiş görüşmeler/sonuçlar, satılan ürünler, satışlar, teslimatlar, bağlı işler, takvim ve takipler, sorumlu personel ve izinli operasyonel bilgiler erişilebilir olmalıdır. Ödeme bilgisi ancak mevcut kanonik yetkili kaynak kapsamında; finans/stok ikinci kez tutulmaz. Şube/lokasyon ve gelecekte cihaz/servis bağlantıları ayrı tasarım alanlarıdır. ENG-B bağımsız loop/membership ve takip sürekliliği kuralları değişmez.

## 7. Güvenli manuel tekilleştirme ve eski 4A'nın geleceği

Yetkili yönetici, algoritmanın aday göstermediği kayıtlar dahil (aynı personelin farklı adlarla oluşturduğu kayıtlar örneğin) iki müşteri seçip karşılaştırabilmelidir. Ana kayıt seçimi, çelişen alanların çözümü, ilgili kişiler ve şube ayrımı, etkilenecek açık/tamamlanmış iş ve kayıtların önizlemesi ve açık onay gerekir. Öneri veya önizleme tek başına birleştirme değildir.

Tekilleştirme tasarımı şu riskleri çözmeden uygulanamaz: aynı kurum ve rol, eşzamanlı değişiklik/sürüm ve yeniden deneme, referanslar ve eski kimlikle erişim, satış/ödeme/teslim/iş kartı/rapor/mesaj/audit/takip ve geçmiş ilişki sürekliliği, açık işler ve planlar, Contact tekilliği, sahiplik çelişkisi, kanonik okuma ve restore/reconciliation. Tarihsel satış ve operasyon gerçekleri yeniden yazılmaz veya toplamlar sessizce değiştirilmez. Eski kimlik doğrudan silinmemeli; güvenli alias/retirement yaklaşımı ve tarihsel bağlantı çözümlemesi teknik tasarıma tabidir. Atomik işlem/geri kazanım ve kanıtlı denetim kaydı gerekir. Otomatik merge, toplu silme veya sıradan pasifleştirmeyi merge diye kullanma yoktur.

4A'yı olduğu haliyle etkinleştirme hedefinden vazgeçilir (canlı durum ayrıca doğrulanır). Aday algoritması, karşılaştırma, gerekçeli ret/tekrar öneriyi azaltma ve değişmez inceleme geçmişi gibi yararlı parçalar yeni veri kalitesi/tekilleştirme deneyiminde değerlendirilebilir. Bağımsız inceleme kuyruğu yeni kabiliyet kabul edilince emekliye ayrılabilir; kalıcı karar ve audit verisini koru. Önce envanter ve taşıma/uyumluluk tasarımı, sonra emeklilik; bu belge eski kodu, flag'i veya tabloları kaldırmaz. R4 yeni ürün kabiliyeti için ikinci operatör/yönetim katmanı değildir; CRM ve platform altyapısı kendi sınırlarında kalır.

## 8. Yeni müşteri keşfi

İleride yönetici/personel harici haritada sektör/bölge araması yapabilir; kendi keşfettiği ve bağımsız doğruladığı müşteriyi manuel oluşturabilir ve mevcut yetkilerle ziyaret planlayabilir. OPNEX dış arama sonuçlarını çekmez, içe aktarmaz, Google sonuçları üzerinde toplu çapraz eşleme yapmaz. Portföy genişletme, yakın müşteri ziyareti ve takvim/ENG-B bağlantıları yalnız OPNEX verisiyle araştırılır. İlk ziyaret ve normal planlama/onay kuralları değişmez.

## 9. Çalışma sırası ve kabul kapıları

[Mevcut OPNEX yol haritası](../../../backlog/2026-12-09-opnex-roadmap/README.md) gereği ENG kabulünden sonra ayrı ürün hattı. Aşağıdaki sıra araştırma önerisidir, uygulama onayı değildir. Her dilim için mevcut davranış ölçümü, teknik sözleşme, risk ve kabul kanıtı ayrı hazırlanır.

| Dilim | Araştırma/teslim hedefi |
| --- | --- |
| C2-01 | Exact-ref CRM 4A/create envanteri, gerekirse ayrı yetkiyle salt okunur production ölçümü; sentetik eşleşme kalite seti |
| C2-02 | Müşteri kimliği, yeni kayıt önleme, arama ve create yarış/idempotency tasarımı |
| C2-03 | Profil veri kalitesi, alan doğrulaması, personel güncelleme UX'i |
| C2-04 | Adres/GPS, ücretsiz Maps URL, opsiyonel canlı Embed; lisans ve gizlilik kontrolü |
| C2-05 | Sahiplik, şube/lokasyon sınırı, izinli Customer 360° ve kanonik geçmiş |
| C2-06 | Manuel tekilleştirme teknik tasarımı, önizleme, bütünlük, geri kazanım ve açık işler |
| C2-07 | Harici müşteri keşfi ve ziyaret planlama; veri aktarımı yok |
| C2-08 | Yeni kabiliyet kabulü sonrası 4A bağımsız arayüz/altyapı emeklilik planı |

Asgari kabul vakaları: yazım/unvan varyasyonu, aynı ad farklı şube, ortak telefon, pasif kayıt, yetki dışı müşteri, tenant ayrımı, arama hatası, eşzamanlı create, kayıp yanıt, yanlış GPS, harita yokken normal akış, ücretli API çağrısı olmaması, dış veri kopyalanmaması, manuel çift seçimi, açık iş ve tarihsel referanslar, tekrar merge isteği, rollback/restore ve kanonik raporların korunması. UI-007/UI-009 standartları ve yedi AppShell modu için mobil/desktop erişilebilirlik kanıtı korunur. Gerçek müşteri verisi test fixture'ı olmaz.

## 10. Kaynaklar ve açık kararlar

Önceki araştırma kökeni: 3 Aralık main `bf62b83`; [CRM 4A](../../../features/crm-duplicate-review/README.md), [DECISIONS.md](../../../../DECISIONS.md) ARC-003, CRM-S2-001, CRM-S4A-001; [#580](https://github.com/emrahozcelik/servora-med/pull/580), [#581](https://github.com/emrahozcelik/servora-med/pull/581), [#582](https://github.com/emrahozcelik/servora-med/pull/582), [OPNEX vizyonu](../../../product/opnex-vision.md), [modül sınırları](../../../architecture/core/module-boundaries.md), [açık kararlar](../../OPEN-DECISIONS.md).

Açık kararlar: mevcut runtime 4A durumu, aday eşikleri ve test seti, asgari/uygulanabilir profil alanları ve doğrulama periyodu, konum/şube kimliği, harita gösterim biçimi ve lisans kontrolü, merge veri modeli ve işlem sınırı, önceki inceleme kayıtlarının emeklilik/erişim planı. Teknik tasarım onayı, kodlama onayı ve production onayı ayrı kalır.
