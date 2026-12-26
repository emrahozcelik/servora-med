# ENG-UI-A · AK-05 · Düzeltme isteği

26 Aralık 2026 · [İlk sürüm](https://github.com/emrahozcelik/servora-med/commit/f58de75ebef69a49ff3096270517991fd0ccb4ea) · [Ölçülen değişiklik](https://github.com/emrahozcelik/servora-med/commit/ca3051dd08c55daaa7613a11a7a648ebe1159ca8) · [Kalıcı arşiv](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-k4-eng-ui-ak05-ca3051dd) · [ZIP](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-k4-eng-ui-ak05-ca3051dd/eng-ui-ak05-ca3051dd.zip)

## #843 · Aynı oturumda ikinci erişim kaybı

[Ölçülen kaynak](https://github.com/emrahozcelik/servora-med/commit/a057f8e23c57bd2ce4613664b26a2c9a544034b2) · [Ölçümler](repeat-results.json) · [K-4 arşivi](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-k4-eng-ui-ak05-ca3051dd/eng-ui-ak05-access-a057f8e2.zip)

İki Vitest regresyonu aynı ekranda ilk kayıp ve yetkili okumadan sonra ikinci reddi sınar. Birinde canlı güncelleme işareti ve kart 404, diğerinde geçmiş 403 ve kart 401 kullanıldı. Geç gelen ilk yanıt yeni formu etkilemedi. İkinci kart erişimi reddinde kaydedilmemiş form kaldırıldı. Art arda iki 503 boyunca içerik gizli kaldı. Yeniden doğrulamada ek yazma olmadı.

Yedi Playwright görünümü geçti. Tablette ikinci 503 sonrasında odak yeniden kontrol düğmesinde kaldı ve klavyeyle tekrar denendi. İki erişim kaybının aynı oturumda birleşmesi Vitest kapsamındadır. Tarayıcı kanıtı sentetik ağ yanıtları kullanır. Web derlemesi, paket boyutu ve 516 web testi geçti. Önceki 240 izole testin sunucu ağacı değişmedi.

Aşağıdaki komutlarda bu ölçümün kaynağını kullanın. Web ağacı `c3fe969f929c4a63394a578b37133945fad73c28`. GitHub'dan indirilen ZIP yerel paketle eşleşti. 22 sentetik görüntü ve dört doğrulama dosyasının SHA-256 değerleri ile ZIP CRC denetimi geçti.

```sh
set -eu
out=$(mktemp -d)
gh release download ui-009-k4-eng-ui-ak05-ca3051dd --pattern 'eng-ui-ak05-access-a057f8e2.zip' --dir "$out"
(cd "$out" && echo 'ac7fe6eefd74db7bfadd88413986f9dfd7571a4791b59d8ff93d565b7924324b  eng-ui-ak05-access-a057f8e2.zip' | sha256sum -c - && unzip -q eng-ui-ak05-access-a057f8e2.zip && sha256sum -c SHA256SUMS)
cmp "$out/results.json" docs/evidence/eng-ui-ak05/repeat-results.json
```

## #843 · Kesin erişim reddi sonrası okuma kesintisi

[Ölçülen kaynak](https://github.com/emrahozcelik/servora-med/commit/5694c37311663c6891600b08b39c7665304ffacf) · [Ölçümler](access-results.json) · [K-4 arşivi](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-k4-eng-ui-ak05-ca3051dd/eng-ui-ak05-access-5694c373.zip)

- **İş Detayı, P-07.** 320 px telefonda geçmiş okumasına 401 verildi ve kart okumasının bağlantısı kesildi. Tablette geçmiş okuması JOB_CARD_NOT_FOUND, kart okuması 503 döndürdü. İki durumda da yanıt beklerken ve hata sonrasında kart adı, müşteri, eski ve yeni özet, gerekçe ve kaydedilmemiş taslak görünmedi. Açık form ve düzenleme düğmesi kaldırıldı. Bekleme için LoadingSkeleton, tekrar için ResultState kullanıldı.
- **Yeniden erişim.** Klavyeyle yalnız okuma tekrarlandı. Yetkili kart döndükten sonra geçmiş ayrıca istendi. Form kayıtlı özeti gösterdi. Kaydedilmemiş veri geri gelmedi, ek yazma olmadı. Masaüstünde ikinci kesin ret kartı kapattı. Sunucu yetkileri değiştirilmedi. Bu testler sentetik kimlik ve denetimli ağ yanıtları kullanır.
- **Kalıcı kontroller.** Vitest iki ret türünün hem 503 hem bağlantı hatasıyla birleşimini, yanlış personele atanmış yanıtı ve oturum hatasından dönüşü sınar. Tekil gönderim yokluğu ile doğrudan geçmiş 503 hatasında düzenleme korunur. Yedi tarayıcı görünümü, 514 web ve 240 izole sunucu testi, derlemeler ve paket boyutu kontrolü geçti.
- **Tekrar üretim.** Aşağıdaki komutlarda bu ölçümün kaynağını kullanın. Web ağacı `b003be4d4ab2c4eef00e1f80bbd90c4be0139c44`. GitHub'dan indirilen ZIP yerel paketle eşleşti. 21 sentetik görüntü ve dört doğrulama dosyasının SHA-256 değerleri ile ZIP CRC denetimi geçti.

```sh
set -eu
out=$(mktemp -d)
gh release download ui-009-k4-eng-ui-ak05-ca3051dd --pattern 'eng-ui-ak05-access-5694c373.zip' --dir "$out"
(cd "$out" && echo 'a4bad13c75114e3d5cac983b339ebe2b483de55c9ad9b3f0bb4bc80c46ef32df  eng-ui-ak05-access-5694c373.zip' | sha256sum -c - && unzip -q eng-ui-ak05-access-5694c373.zip && sha256sum -c SHA256SUMS)
cmp "$out/results.json" docs/evidence/eng-ui-ak05/access-results.json
```

## #843 · Önceki iki P2 düzeltmesinin ölçümü

[Ölçülen kaynak](https://github.com/emrahozcelik/servora-med/commit/f16766a838ffa5f05bc6af4edd0bc1065a57b097) · [Ölçümler](p2-results.json) · [P2 arşivi](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-k4-eng-ui-ak05-ca3051dd/eng-ui-ak05-p2-f16766a8.zip)

- **Yeniden gönderim.** 390 px telefonda ikinci gönderim İş Detayı üzerinden yapıldı. Sunucu yanıtı kayıttan sonra kesildi. Aynı işlem anahtarı ve gövdeyle yapılan tekrarda makbuz alındı. Kart okumasında bir kez 503 döndürüldü. Eski düzeltme ve karşılaştırma gizlendi. Güncel durumu yenile işlemi yazma yapmadan yönetici kontrolündeki kartı getirdi. Yönetici aynı kartı farklı bir gerekçeyle tekrar iade etti. Form ikinci gönderimle açıldı, kayıt sonrası fark bu gönderime aitti. İlk gönderim değişmedi.
- **Erişim.** Masaüstünde açık formda kaydedilmemiş değişiklik varken tekil geçmiş ve ardından kart okumasına atama devrini temsilen 404 verildi. Form, gerekçe ve görüşme bilgileri kaldırıldı. Gerçek atama veya oturum değişikliği yapılmadı. Kalıcı web testleri ayrıca oturum kaybını, 403 sonrasında kartın veya yalnız görüşme yetkisinin kaybını, yetkinin sürmesini ve tekil kayıt yokluğu ile 503 durumunda taslağın korunmasını kapsar.
- **Sonuç.** Yedi Playwright görünümü, 509 web ve 240 geçici PostgreSQL 17 sunucu testi, iki derleme ve paket boyutu kontrolü geçti. Web ağacı `30c43b276d4dd5554ecf83a6fc7741d181573275`. Aşağıdaki yeniden çalıştırma adımlarında P2 kaynağını kullanın. İlk ölçümün betikleri kendi arşivinde korunur.
- **K-4.** 17 sentetik ekran görüntüsü ve dört doğrulama dosyasını içeren ZIP GitHub'dan indirildi. Bayt eşitliği, CRC ve 21 dosyanın SHA-256 değerleri doğrulandı.

```sh
set -eu
out=$(mktemp -d)
gh release download ui-009-k4-eng-ui-ak05-ca3051dd --pattern 'eng-ui-ak05-p2-f16766a8.zip' --dir "$out"
(cd "$out" && echo 'adb7101b39c78ea45f080216bcd18db8b80000994d7f6e9db1351491937c10cc  eng-ui-ak05-p2-f16766a8.zip' | sha256sum -c - && unzip -q eng-ui-ak05-p2-f16766a8.zip && sha256sum -c SHA256SUMS)
cmp "$out/results.json" docs/evidence/eng-ui-ak05/p2-results.json
```

## İlk ölçüm

[Önce](before.json) personel kaydı düzenleyebiliyor, son gönderimle farkı göremiyordu. [Sonra](after.json) aynı görevde yönetici gerekçesi düzenleme sırasında görünür kaldı. İlk açılışta fark yoktu. Personel önceden doldurulan özeti değiştirdiğinde tek başarılı PATCH sonrasında yalnız görüşme özeti değişti. Klavyeyle açılan alanda gönderilen ve kayıtlı metin ayrı okundu.

Yedi ayarda da devam işleminden sonra fark korundu. Tekrar gönderimde yeni bir gönderim kimliği oluştu, önceki gönderimin çözüm dahil JSON içeriği aynı kaldı ve karşılaştırma kapandı. Önceki sürümün koşusu kayıttan sonra biter. Ekran görüntüleri durumu gösterir, piksel eşitliği ölçülmez.

- UI-009 P-01, P-02, P-07, P-09. İş Detayı, durum ve mevcut eylemler, görüşme özeti, gerekçe ve açılır fark, kayıtlı beyan ve etki. Düzenleme mevcut ResponsiveFormDrawer içinde. Yeni desen veya istisna yok.
- Telefon 390 ve 320, tablet, masaüstü, %200 kök yazı boyutu, 320 × 225 yeniden akış ve azaltılmış hareket. Yatay belge taşması yok. En küçük açma hedefi 48 CSS pikseli. En dar başlık 16 em. %200 metinde yan sütun alta alındı ve başlık en az 32 px olarak sınandı.
- Node 22.24.0, PostgreSQL 17.12, Chrome 159.0.8154.112, tr-TR, Europe/Istanbul. Her koşuda sentetik kimlikler ve çalıştırma anından bir saat önce gerçekleşmiş görüşme. Üretim derlemesi, AppShell, Playwright, Fastify ve geçici PostgreSQL üzerinde bekleyen ENG-B.1 şeması. Gerçek kart, beyan, gönderim ve geçmiş rotaları. Düzeltme, devam ve yeniden gönderim API üzerinden. Kimlik doğrulama ve yan listeler sentetik, Calendar ve canlı bildirimler kapalı. Fiziksel cihaz, WebKit, ekran okuyucu ve üretim kabulü bu ölçüme dahil değil.
- Sunucu ve web derlemeleri, paket boyutu denetimi, 409 web ve 240 izole sunucu testi geçti. Web ağacı `d007c4a899e02ce8afe01bfcdafa0cd72b8bdc7f`. Arşiv etiketi ilk sürüme bağlıdır. Ölçülen kaynak ve ağaçlar ZIP içindeki SOURCE.txt dosyasındadır.

## Yeniden çalıştırma

Önce f58de75e web derlemesini ayrı bir dizinde saklayın. Ölçülen sürümde sunucu ve web bağımlılıklarını kurup iki pakette de `npm run build` çalıştırın. PostgreSQL 17 araçları, yerel Chrome ve önceki dist dizini için mutlak yollar kullanın. Depo kökünden çalıştırın.

```sh
set -eu
cd web
export JCID_POSTGRES_BIN=/path/to/pg17/bin JCID_BROWSER_EXECUTABLE=/path/to/chrome
export ENG_UI_REVISION=1
out=$(mktemp -d)
ENG_UI_BASELINE=/path/to/base/dist ENG_UI_OUTPUT="$out/before" node scripts/eng-ui-a.mjs
ENG_UI_OUTPUT="$out/after" node scripts/eng-ui-a.mjs
```

## K-4 doğrulaması

Arşivde 7 önce ve 14 sonra görüntüsü, iki ölçüm, iki betik, kaynak kaydı ve SHA-256 listesi var. GitHub'dan indirilen 1409395 baytlık ZIP yerel kopyayla eşleşti. CRC ve 26 dosyanın SHA-256 doğrulaması geçti. Depo kökünden doğrulayın.

```sh
set -eu
(cd docs/evidence/eng-ui-ak05 && sha256sum -c SHA256SUMS)
out=$(mktemp -d)
gh release download ui-009-k4-eng-ui-ak05-ca3051dd --pattern 'eng-ui-ak05-ca3051dd.zip' --dir "$out"
(cd "$out" && echo '75bd6f31ea3066be8c9f107044cef6178a5dcbad4fe093fd66eeb19d8fd9af77  eng-ui-ak05-ca3051dd.zip' | sha256sum -c - && unzip -q eng-ui-ak05-ca3051dd.zip && sha256sum -c SHA256SUMS)
cmp "$out/before/results.json" docs/evidence/eng-ui-ak05/before.json
cmp "$out/after/results.json" docs/evidence/eng-ui-ak05/after.json
```
