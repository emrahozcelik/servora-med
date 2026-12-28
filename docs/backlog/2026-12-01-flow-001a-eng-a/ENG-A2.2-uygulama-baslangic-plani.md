# ENG-A2.2 · Görüşme komutları ve tarihçe için uygulama planı

**20 Aralık 2026 · Revizyon 2 · Karar taslağı.** [#782](https://github.com/emrahozcelik/servora-med/pull/782) BR7 eksiğini kapattı. [#785](https://github.com/emrahozcelik/servora-med/pull/785) görüşme komutlarının hazırlığını tamamladı. **A2.2-A kodlaması onaylandı.** [#786](https://github.com/emrahozcelik/servora-med/pull/786) sonrasında yalnız A dilimi taslak incelemede. [ENG Space](https://chatgpt.com/space/page_4553d07873e4819190a4b33c4e656aa5) üzerindeki 18 Aralık onayı ENG-3 ile sınırlıydı. Bu plan uygulama, merge, migration, dağıtım veya aktivasyon yetkisi vermez.

## 1. Başlangıç ve kapsam

[Ana dal e6fd9292](https://github.com/emrahozcelik/servora-med/commit/e6fd929249a164e3d0ba034b7d5212ccab94c405) · [CI](https://github.com/emrahozcelik/servora-med/actions/runs/50542892131) ilk denemede PostgreSQL istemcisi kurulurken durdu. İkinci deneme 20 Aralık 09.09 TSİ’de tamamlandı. 12/12 iş geçti ve aynı commit için yayın paketi üretildi. [Son doğrulanan dağıtım](https://github.com/emrahozcelik/servora-med/actions/runs/50503651399) 19 Aralık’ta `74b95e51` sürümüne yapıldı. #782 ve #785 bu sürümde yok. Son oturumda V5b ve tarihçe yazıcısı kapalıydı. Bu güncellemede canlı sistem sorgulanmadı.

[#706](https://github.com/emrahozcelik/servora-med/pull/706), [#723](https://github.com/emrahozcelik/servora-med/pull/723) ve [#724](https://github.com/emrahozcelik/servora-med/pull/724) ile gelen [087](../../../server/src/db/migrations/087_eng_meeting_history.sql) / V10, V1/V2 okuma ve geçmiş tutarlılığı korunur. 087’yi değiştirme veya geçmişe dönük gönderim üretme. [#770](https://github.com/emrahozcelik/servora-med/pull/770), [#772](https://github.com/emrahozcelik/servora-med/pull/772) ve [#774](https://github.com/emrahozcelik/servora-med/pull/774) rol, profil, geçiş ve kesinti kurtarma altyapısını sağladı.

Kural kaynakları [yol haritası §4–8](ENG-yol-haritasi-ve-karar-kaydi.md), [komut sözleşmesi §1–6](ENG-A2.2-komut-sozlesmesi.md), [fiziksel sözleşme §2–7 ve §11](ENG-A2.1-fiziksel-sema-ve-restore.md), [K3 matrisi](FLOW-001A-ENG-A.md) ve [ENG-B.1](ENG-B.1-dongu-ve-karar.md). Açık [#692](https://github.com/emrahozcelik/servora-med/pull/692) tasarım girdisidir. JOB-008/009/010, SALE-002/003, PM/V3 Core ve MOD-007/011 sınırları korunur.

## 2. Revizyon 1’den sonra kapanan işler

| Teslim | Doğrulanan davranış | PR’da raporlanan yerel testler |
| --- | --- | --- |
| [#782](https://github.com/emrahozcelik/servora-med/pull/782) · [Ana dal CI](https://github.com/emrahozcelik/servora-med/actions/runs/50534964930) | Legacy ve V5a format 1, aktif V5b format 2 üretiyor. BR7 arşivi kendi sürümüne geri yüklüyor. Hedef erişime kapalı kalıyor ve canlı profil değişmiyor. | 113/113 geçti. İki izole PG17 kümesinde 30 kabul, 39 birim ve 44 geçiş testi. |
| [#785](https://github.com/emrahozcelik/servora-med/pull/785) · A2.2 hazırlığı | PATCH makbuzu dönmeden güncel okuma yetkisi denetleniyor. V1 geçmişi geri yüklenirken o sürümün süre kuralları uygulanıyor. | 207 geçti. 173 birim, 30 kabul/katalog ve 4 seçili regresyon. Filtre dışındaki 31 test bu toplama dahil değil. |

**Profil v2 için yeniden doğrula.** PG12a matrisini yeni profil ile tekrarla. Yanlış SHA, eksik profil, bozuk manifest ve format düşürme reddedilmeli. İzole hedefte pending kayıt, guard sahipliği, kapalı runtime/migrator ve `fencedAclDigest` doğrulanmalı. [People fixture](../../../server/tests/helpers/people-checkpoint.ts) kullan. Eski profilin kabulü v2’yi kapsamaz.

**Komutlar için açık işler.** #785 yeni migration, profil v2 veya tarihçe yazıcısı getirmedi. [#584](https://github.com/emrahozcelik/servora-med/pull/584) ile korunan özgün makbuz aramasını güncel satış yönlendirmesinden önce çalıştır. Yeni tipli komutlar için yetki kaybı ve tekrar senaryolarını ayrıca test et.

## 3. A2.2 için önerilen PR sırası

Her satır ayrı inceleme ve geri dönüş sınırıdır. Aşağıdaki harfler bu planın önerisidir. A–E boyunca varsayılan paket işaretsiz, genel yazım kapalı kalır. Olumlu testler yalnız izole ortamda doğrulanmış aktif V5b ve gerçek runtime rolüyle yürütülür. Test düzeni üretim paketine etkinleştirme yolu eklemez. Legacy, V5a, V5b v1 ve geçersiz profil ile yeni tipli yazım girişimlerinin hiçbir kalıcı etki yaratmadığını göster.

| Dilim | Yapılacak iş | Birleşme öncesi asgari kanıt |
| --- | --- | --- |
| A · DB koruması ve profil v2 | Yeni eklemeli migration, profil ve katalog doğrulaması. Şema, profil ve arşiv sürümlerini ayrı değerlendir. | PG01–03, PG11a, PG14. Gerçek runtime ile izin ve ret matrisi, eski sürüme geri yükleme ve ayrı ileri yükseltme. |
| B · Taslak ve teyit | Görüşme PATCH, genel kart değişiklikleri, ortak gönderilebilirlik ve teyit denetimi. | PG08–09. Eski istemci, yetki kaybı, atlanan alan ve açık null, bağlam değişimi, teyit vektörleri. |
| C · Gönderim | Tekli ve bağlı satışlı 049 işlemleri, 027 önerisi, ilk gönderim kaydı ve özgün makbuz. | PG04–06. Eşzamanlı istek, tek açık gönderim, terminal hata ve özgün tekrar. Kapanışlar hazır olana dek yalnız izole test. |
| D · Karar ve personel devri | Onay, revizyon, geri çekme, izinli iptal ve INVALIDATE. Devir kanıtları, takip ve teslimat. | PG06–07, PG10–11b. Tüm kapanışlarda tek sonuç, tam devir zinciri ve atomik geri alma. |
| E · Bütünleşik kabul | İki kümeli geri yükleme, karma istemci, önceki sürüm, eski makbuz ve rapor regresyonları. | PG12a–c, PG13 ve ilgili PG14 tekrarları. Kalan ENG-B.1 ve UI bağımlılıklarını ayrı raporla. |

### A · Yetki genişletmeden önce

- Yeni migration numarasını ve katalog sürümünü uygulama gününde belirle. [K-ENG3-2](ENG-3-uygulama-baslangic-plani.md) gereği `detail_format=1` geri alınamaz. Kimlik ve beyan bağlamını koruyan fiziksel trigger ile V5b profil v2 birlikte doğrulanmadan 18 sütuna güncelleme izni verme. Tipli değerleri legacy’ye çevirme ve başka müşteriye taşıma girişimlerini doğrudan SQL ile de dene.
- [Profil v1](../../../server/src/db/eng-profile.ts) değişmeden kalır. v2’de yalnız gerekli sütunlara izin ver. İki kimlik sütunuyla INSERT, detay DELETE yasağı, iki slotun yalnız guard tarafından güncellenmesi ve tarihçenin değişmezliği sürer. Önce tüm detay yazıcılarını yeniden tara. Mevcut iki INSERT ve yedi UPDATE sütunu dışında yazım bulursan izin listesini genişletmeden incele. Sahiplik devrini §7.3/7 uyarınca tek işlemde doğrula. Aktif ve kapalı hedef izin özetlerini taze kurulum ve geri yüklemede karşılaştır.
- [Başlangıç denetimi](../../../server/src/db/eng-gates.ts), [platform kataloğu](../../../server/src/db/platform-access.ts) ve [aday rebind aracı](../../../ops/recovery-tools/v5b-rebind.mjs#L505-L527) için önceki sınır V10 ve profil v1 idi. Desteklenen eski ve yeni eşleşmeleri açıkça listele. Yanlış kombinasyon, eksik kayıt, pending profil veya yanlış fiziksel DB yazımı açamaz. 087’den yükseltme, sıfır migration geri dönüşü ve ilerlemiş ledger için yalnız ileri kurtarma senaryolarını sınamadan geçişi kabul etme.

### B · Kaydetme ve gönderilebilirlik

- [Görüşme PATCH](../../../server/src/modules/job-cards/service.ts#L4183) için kurum, kart, rol, atama, SALES_MEETING, beklenen sürüm ve IN_PROGRESS / REVISION_REQUESTED denetle. [Girdi denetimi](../../../server/src/modules/job-cards/meeting-details-input.ts) gönderilmeyen alanı korur, izinli null alanı temizler. HELD → NOT_HELD geçişinde saat, fiilî kişi, tipli sonuç ve eski takip zamanı kalırsa tamamını reddet. K3 kapsamında tutarlı NOT_HELD taslağında neden, özet veya OTHER açıklaması eksikse kayda izin ver, gönderimi engelle (T). Çelişkili birleşimi reddet (X). Anlamlı değişiklik yoksa mevcut hatayı koru.
- Genel kart düzenlemesi de aynı bağlamı korur. Beyan varsa kişi boşken bile müşteri değişemez. Amaç veya uygulanabilir planı değiştiren atama değişirse K3 ve teyidi yeniden değerlendir. Beyanı yapan, güncel atanan ve gönderen ayrı saklanır.
- [Kritik işlem](../../../server/src/db/critical-action.ts) tek sürüm artışı, değişen alan adları, kalıcı olay ve makbuzu birlikte yazar. Makbuz tekrarında güncel okuma yetkisini yeniden denetle. Yeni yazım veya olay üretme. PATCH sırasında 049 rezervasyonu, gönderim, 027 veya çocuk oluşmaz. Olay yalnız yeni commit sonrasında yayımlanır.
- GET, PATCH ve iki gönderim yolu [aynı politikayı](../../../server/src/modules/job-cards/submission-policy.ts) kullanır. GET sürümü, engeli ve düzeltilecek alanları verir, takvim yeri ayırmaz. §6.1’deki 19 değerli V1 dizisini ve üç sabit vektörü kullan. Başlık, geçici slot ve teyit PATCH’inin kendi sürüm artışı teyidi bozmaz. Kesin müşteri saati, etkili atanan, süre veya politika değişirse yeniden teyit gerekir. Güncel kart sürümü yine aranır.

### C · Tekli ve çiftli gönderim

1. **Güncel erişim ve özgün tekrar.** [Hash sözleşmesini](../../../server/src/modules/job-cards/critical-action-request-hash.ts) V1’de sabit tut. Özgün katılımcı ve sürümlerle aynı anahtar ve içerik aynı makbuzu döndürür. Farklı içerik 409 verir. Yetki kaybında bağlı kimlikleri de gizle. Tekli gönderim → geri çekme → satış bağlama → ilk isteği tekrarlama sıfır yeni etki üretmeli.
2. **Yeni komut.** Sunucuda kayıtlı taslağı oku. Revizyon istenen kartta gönderimden önce RESUME gerekir. Yalnız kayıpsızlığı kanıtlanan G0/G7/G14 durumlarını değerlendir. G0 önerisizdir. 7/14 gün esnek hedeftir. Kesin müşteri saatini kaydırma. T taslak kalır, X reddedilir. FOLLOW_UP etiketi rutin üyelik kanıtı değildir. Tek seferlik işten otomatik rutin halef üretme. UNKNOWN_LEGACY durumunda üyelik tahmin etme. GY, kanıtsız rutin üyeliği ve desteklenmeyen telefon kanalı açılmaz. Uyumlu görünen 027, eş satış girişi veya eski istemci bu denetimi aşamaz.
3. **049.** Kısa rezervasyonda kartları ID sırasıyla kilitle. Dış konum çağrısını satır kilitleri dışında yap. Son işlemde makbuz, kullanıcılar, müşteri, kişi/ürün, ID sıralı kartlar ve intent sırasını koru. Katılımcı, sürüm, yetki, süre, teyit ve 027 uyumunu tekrar doğrula. Yeni erken sıra kilidi gerekirse işlemi durdur. DB saatiyle süreyi işten önce ve sonra kontrol et.
4. **Tek commit.** Ziyaretin 044 activity’si, gönderilmiş sürümü, katılımcıları, kişi ve beyanı, özgün öneri A ve varsa kanonik teyit girdisini tek değişmez snapshot’a bağla. Gönderim sırasında takip oluşturma.

| Yeni komutun durumu | Beklenen etki |
| --- | --- |
| Tekli ziyaret | Bir geçiş, bir intent, bir snapshot, bir makbuz. |
| Uyumlu eş satış ACCEPTED / IN_PROGRESS | İki geçiş, iki intent, bir ziyaret snapshot’ı ve tek makbuz. |
| Satış zaten WAITING_APPROVAL | İki intent ve tek makbuz. Satış sürümü ve activity sayısı değişmez. |
| Satış NEW / REVISION_REQUESTED veya hazır değil | Ziyaret kısmen ilerlemez. Uygun satış komutu veya düzeltme gerekir. |
| Yeni çiftte satış sürümü yok / tekli istekte fazladan satış sürümü var | Sırasıyla 400 ve 409. Özgün makbuz daha önce aranır. |

### D · Karar, kapanış ve devir

- Tarihçe öncesi saf legacy’de geçmiş üretme. İşaretli legacy’de açık hedefi kilit altında activity, intent ve başarılı makbuzla çöz. Tipli komutta istemcinin incelediği snapshot ID ve beklenen sürümler birlikte zorunlu. Eski hedef 409 verir. Eksik kanıt veya ikinci kapanışta yazma.
- **A** gönderimdeki özgün öneri, **B** karar anındaki kilitli 027, **C** kesinleşen plan ve gerçek çocuk kimliği ile ilk başlangıç/bitiştir. Yönetici değişikliği ve sistemin geç onay ayarını ayrı sakla. [Personel devri](../../../server/src/modules/people/offboarding.ts) ve her 027 değiştiricisi önceki uç, aktör, sürümler, tam eski/yeni değerler ve makbuzla bağlanır. A→B→A dönüşünde bile eksik halka onayı durdurur.
- Yetkili MANAGER/ADMIN onayında C ve varsa tek takip ziyarete bağlanır. Teslimat yalnız aynı işlemde tamamlanan satışa bağlanır. APPROVE dışı B/C boş kalır. Revizyon ve geri çekme çocuk üretmez. CANCEL mevcut JOB-009 yolunu korur. ADMIN INVALIDATE ayrı kritik işlem ve makbuz kullanır, yeni 049 intent’i açmaz. ACTIVE güncel üye korunur. RESUME gönderim oluşturmaz, yeni gönderim yeni kimlik alır.

### E · Kabul ve geri dönüş

- [Komut §6](ENG-A2.2-komut-sozlesmesi.md) örneklerini gerçek API girişlerinden iki bağlantıyla READ COMMITTED ve REPEATABLE READ düzeylerinde çalıştır. PATCH/submit, approve/approve, approve/withdraw, approve/revision, INVALIDATE/approve ve devir yarışlarını iki sırada da dene. Her yarışta en fazla bir komut aynı başlangıç sürümünden ilerleyebilir. Kart, sürüm, slot, 027, snapshot, kapanış, çocuk, teslimat, makbuz ve kalıcı olay farklarını birlikte ölç.
- Her yazma adımına hata enjekte et. Kesin hatada iş etkisi sıfır kalır, yalnız 049 rezervasyon/başarısızlık izi kalabilir. Belirsiz commit veya kayıp yanıtta özgün anahtarla sonucu çöz. Yeni anahtarla otomatik tekrar yok.
- Aynı sürüme geri yüklemede 19 konumlu V1 teyit girdisi, tarihsel süre kuralları ve zincirin iki yönlü küme eşitliğini denetle. Zaman dilimi, politika ve güncel çocuk saati değişse bile C ve özgün makbuz korunur. Bozuk kanıt hedefi açmaz. Eski binary yeni ledger’ı reddeder.
- Açılıştan önce tüm sunucu örnekleri tipli taslağı okuyabilmeli ve açık gönderimleri kapatabilmeli. Yazım durursa yeni girişleri engelle, açık gönderimleri yetkili kapanışa veya korumalı incelemeye al. Veri silme, format düşürme ve eski binary’ye otomatik dönüş yok.

## 4. Karar ve teslim

1. **A dilimi incelemede.** [088](../../../server/src/db/migrations/088_eng_declaration_guard.sql) ve V11, profil v2 ile eşleşir. 087/V10 ve v1 korunur. Her iki aktif profil de arşiv biçimi 2 kullanır. B–E ve genel açılış bekliyor.
2. **Doğrulama.** Her PR güncel main’den başlar. Önce başarısız regresyon, sonra düzeltme, sunucu derlemesi, iki izole PG17 kümesi, sunucu testleri ve web derlemesi gelir. [049](../../../server/tests/job-card-lifecycle-intent-proofs-postgres.test.ts), [çiftli tekrar](../../../server/tests/sale-002-s2-pair-idempotency-postgres.test.ts), [devir](../../../server/tests/staff-offboarding-postgres.test.ts) ve [BR7](../../../server/tests/platform-db-access-postgres.test.ts) testlerini genişlet. Her kabul satırında PASS, FAIL veya NOT RUN belirt.
3. **Teslim** için PR ve Space §11’e tam base/head SHA, kapsam, test sayıları, atlananlar, kanıtlar ve kalan riski yaz. Gerçek veri, sır, ham istek veya kanonik teyit metni ekleme. Güncel commit için CI ve bağımsız inceleme, ayrı merge onayı, ardından main CI ve release-package gerekir.
4. **Genel açılış** ayrı karardır. V5a şeması doğrulanmalı, aktif V5b gerçek runtime rolüyle kanıtlanmalı, ENG-ACCEPT bitmeli, ürün sahibi ve operasyon onay vermelidir. Yol haritasındaki ENG-B.1 → UI-A/B/C → ENG-ACCEPT → BR5 izole prova ve başlangıç ölçümü kabulü korunur. Süreklilik kanıtı gerektiren hücreler ENG-B.1’e, arayüz ve eski istemci kabulü ilgili UI dilimlerine kalır. R4 yalnız yetkili kurtarmada kullanılır.
