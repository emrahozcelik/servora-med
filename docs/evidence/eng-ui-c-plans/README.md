# ENG-UI-C · Açık takip seçimi ve öne alma

[Yol haritası 6c](../../backlog/2026-12-01-flow-001a-eng-a/ENG-yol-haritasi-ve-karar-kaydi.md)
ve [takip planlama eki §3](../../backlog/2026-12-01-flow-001a-eng-a/ENG-B-follow-up-planning.md)
kapsamındaki ilk müşteri akışı. [Döngü sözleşmesi](../../backlog/2026-12-01-flow-001a-eng-a/ENG-B.1-dongu-ve-karar.md)
uyarınca kart ve üyelik korunur. Tam döngü geçmişi ve bağımsız kök başlatma ayrı işlerdir.

## Ekran

Görüşme / ziyaret planla sayfasında müşteri seçiminin ardından açık takipler gelir.
Takip varsa kullanıcı bir kartı seçer veya “Ayrı iş oluştur” ile formu açar.
Doğrulanmış boş listede doğrudan form açılır. Öne alma adımında müşteri,
kapsam, sorumlu, mevcut zaman, yeni zaman ve işlem etkisi gösterilir. Sonuçta önceki
ve yeni tarih ile aynı karta bağlantı vardır. Sunucu komutu etkinleştirmedikçe
yalnız okuma yapılır. Takip sorgusu kayıtlı olmayan sunucuda normal oluşturma akışı korunur.

UI-009 kapsamında PageHeader (P-03), müşteri seçicisi, ServoraListPagination (P-04),
yerel form ve komut sırası (P-02, P-01) ile WheelDateTimeField (P-12) kullanılır.
Bölüm içindeki okuma hatası ve tekrar deneme, mevcut formun satır içi hata davranışını izler.
Seçim ve kayıt ayrıdır. Tek aday da otomatik seçilmez. Yükleme hatası boş sayılmaz.

## Kanıt

[Ölçümler](results.json) ve [koşucu](../../../web/scripts/eng-ui-plans.mjs)
[kaynak commit](https://github.com/emrahozcelik/servora-med/commit/0d1622376d2241e7c0bbd8d9689f386a22c646b7)
ile eşleşir. Üretim CSS ve AppShell, gerçek Fastify iş rotaları, geçici PostgreSQL 17,
bekleyen ENG-B.1 şeması ve Chromium kullanıldı. 27 Aralık 2026 koşusunda Google Chrome 159.0.8154.112, tr-TR ve Node 22.24 kullanıldı.
Tarayıcı saati senaryo başına sabitlendi.
Veriler sentetik, saat dilimi Europe/Istanbul. Oturum, müşteri ve çevre listeleri taklit edildi.
Yönetici onayı HTTP hazırlığıdır. Tarayıcıda atanmış personel, yönetici ve sistem yöneticisi rolleri sınandı. Calendar ve canlı akış kapalıydı.

- 390 × 844 ve 320 × 800 telefon, 768 × 1024 tablet, 1440 × 900 masaüstü,
  1280 × 900 yüzde 200 kök yazı boyutu, 320 × 225 yeniden akış ve azaltılmış hareket geçti.
  Yatay belge taşması 0 piksel. Seçim hedefi en az 47,75 piksel yüksekliğindeydi.
- Önceki senaryoların kartları açık kaldı. Yedinci kart ikinci sayfadan seçildi.
  Geri ve ileri düğmelerinin hizası ve 44 piksel alt sınırı sınandı.
  Masaüstünde klavye ile seçim ve geçersiz tarih kontrol edildi.
- 390 pikselde tarih seçici açıldı. POST tamamlandıktan sonra ilk başarılı yanıt
  kesildi. Aynı anahtar, gövde ve makbuz doğrulandı. Personelin kabulü korundu.
- 320 pikselde yönetici aynı kartı önce değiştirdi. Personel 409 sonrasında listeyi yeniledi,
  aynı kartı seçti ve korunan saati yeni anahtar ve güncel sürümle açıkça onayladı.
  Her başarılı taşıma kart sürümünü bir artırdı. Döngü sürümü korundu, ek takip oluşmadı.
- Yönetici ve sistem yöneticisi kabul edilmiş kartı taşırken kabulün kaldırılacağını
  işlemden önce gördü. Makbuzdaki etki kartın NEW durumu ve boş kabul alanlarıyla doğrulandı.
  Masaüstünde personel yeniden kabul ettikten sonra özgün yönetici isteği HTTP ile tekrarlandı.
  İlk makbuz döndü. Yeni kabul, sürüm, saat, etkinlik ve bildirim sayıları değişmedi.
  NEW kartta ve personelin kendi kartında kabul kaldırma mesajı gösterilmedi.
- Fiziksel cihaz, WebKit, yardımcı teknoloji ve bağımsız görsel kabul bu koşuda sınanmadı.
  Yüzde 200 koşusunda kök yazı boyutu değiştirildi. Bu ölçüm tüm metinlerin iki kat
  büyüdüğünü kanıtlamaz. Yeni takip adımının önceki sürümde görsel karşılığı yoktu.
  Eski sunucu uyumluluğu bileşen testlerinde 404 ve eksik yetenek başlığı ile sınandı.

## Yeniden çalıştırma

Node 22, PostgreSQL 17 araçları ve Chromium gerekir. JCID_POSTGRES_BIN araç dizinini,
JCID_BROWSER_EXECUTABLE yerel tarayıcıyı belirtir. Koşucu geçici veri dizini ve Unix soketi kullanır.

```sh
set -eu
(cd server && npm run build)
out=$(mktemp -d)
(cd web && npm run build && npm run bundle:check &&
  ENG_UI_PLANS=1 ENG_UI_OUTPUT="$out" node scripts/eng-ui-a.mjs)
cmp "$out/results.json" docs/evidence/eng-ui-c-plans/results.json
git rev-parse HEAD:web HEAD:server/src
```

```text
web ddf23eefd405a0369a84299138bce67c53f32b3f
server/src b152f95b2ccfbaf06817aebfb7ffc81323f94be7
```

## K-4 yerel arşivi

26 sentetik görüntü yalnız yerel arşivde saklanır. ZIP bütünlüğü, benzersiz 29 giriş
ve 28 dosyanın SHA-256 değerleri doğrulandı. Yerel ZIP yoluyla proje kökünden kontrol edilebilir.

```sh
set -eu
: "${archive:?eng-ui-c-plans-ddf23eef.zip yolunu belirtin}"
printf '%s  %s\n' '9be36e6e342236abd50e66ea2b3038f2aac0126072bfbcc6509b4730d0bfadf8' "$archive" | sha256sum --check -
check=$(mktemp -d)
unzip -q "$archive" -d "$check"
(cd "$check" && sha256sum --check SHA256SUMS)
cmp "$check/results.json" docs/evidence/eng-ui-c-plans/results.json
```
