# ENG-UI-C · Açık takip seçimi ve öne alma

[Yol haritası 6c](../../backlog/2026-12-01-flow-001a-eng-a/ENG-yol-haritasi-ve-karar-kaydi.md)
ve [takip planlama eki §3](../../backlog/2026-12-01-flow-001a-eng-a/ENG-B-follow-up-planning.md)
kapsamındaki ilk müşteri akışı. [Döngü sözleşmesi](../../backlog/2026-12-01-flow-001a-eng-a/ENG-B.1-dongu-ve-karar.md)
uyarınca kart ve üyelik korunur. Tam döngü geçmişi ve bağımsız kök başlatma ayrı işlerdir.

## Ekran

Görüşme / ziyaret planla sayfasında müşteri seçiminin ardından açık takipler gelir.
Kullanıcı bir kartı seçer veya ayrı iş formuyla devam eder. Öne alma adımında müşteri,
kapsam, sorumlu, mevcut zaman, yeni zaman ve işlem etkisi gösterilir. Sonuçta önceki
ve yeni tarih ile aynı karta bağlantı vardır. Sunucu komutu etkinleştirmedikçe
yalnız okuma yapılır. Takip sorgusu kayıtlı olmayan sunucuda normal oluşturma akışı korunur.

UI-009 kapsamında PageHeader (P-03), müşteri seçicisi, ServoraListPagination (P-04),
yerel form ve komut sırası (P-02, P-01) ile WheelDateTimeField (P-12) kullanılır.
Bölüm içindeki okuma hatası ve tekrar deneme, mevcut formun satır içi hata davranışını izler.
Seçim ve kayıt ayrıdır. Tek aday da otomatik seçilmez. Yükleme hatası boş sayılmaz.

## Kanıt

[Ölçümler](results.json) ve [koşucu](../../../web/scripts/eng-ui-plans.mjs)
[kaynak commit](https://github.com/emrahozcelik/servora-med/commit/e9f0bbdde162a7a8df6df6146a6df880122a2056)
ile eşleşir. Üretim CSS ve AppShell, gerçek Fastify iş rotaları, geçici PostgreSQL 17,
bekleyen ENG-B.1 şeması ve Chromium kullanıldı. 27 Aralık 2026 koşusunda Google Chrome 159.0.8154.112, tr-TR ve Node 22.24 kullanıldı.
Tarayıcı saati senaryo başına sabitlendi.
Veriler sentetik, saat dilimi Europe/Istanbul. Oturum, müşteri ve çevre listeleri taklit edildi.
Yönetici onayı HTTP hazırlığıdır. Tarayıcı aktörü atanmış personeldir. Calendar ve canlı akış kapalıydı.

- 390 × 844 ve 320 × 800 telefon, 768 × 1024 tablet, 1440 × 900 masaüstü,
  1280 × 900 yüzde 200 kök yazı boyutu, 320 × 225 yeniden akış ve azaltılmış hareket geçti.
  Yatay belge taşması 0 piksel. Seçim hedefi en az 47,75 piksel yüksekliğindeydi.
- Önceki senaryoların kartları açık kaldı. Yedinci kart ikinci sayfadan seçildi.
  Geri ve ileri düğmelerinin hizası ve 44 piksel alt sınırı sınandı.
  Masaüstünde klavye ile seçim ve geçersiz tarih kontrol edildi.
- 390 pikselde tarih seçici açıldı. POST tamamlandıktan sonra ilk başarılı yanıt
  kesildi. Aynı anahtar, gövde ve makbuz doğrulandı. Her senaryoda kart sürümü bir arttı.
  Yeniden okunan kartın durumu ve döngü sürümü korundu, fazladan takip oluşmadı.
- Fiziksel cihaz, WebKit, yardımcı teknoloji ve bağımsız görsel kabul bu koşuda sınanmadı.
  Yüzde 200 koşusunda kök yazı boyutu değiştirildi. Bu ölçüm tüm metinlerin iki kat
  büyüdüğünü kanıtlamaz. Yeni takip adımının önceki sürümde görsel karşılığı yoktu.
  Eski sunucu uyumluluğu ve yönetici düzeltmesi bileşen testleriyle sınırlıdır.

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
web 3417d5a90bd05442fdac111de65d3c07cafb9c64
server/src b152f95b2ccfbaf06817aebfb7ffc81323f94be7
```

## K-4 yerel arşivi

25 sentetik görüntü yalnız yerel arşivde saklanır. ZIP bütünlüğü, benzersiz 28 giriş
ve 27 dosyanın SHA-256 değerleri doğrulandı. Yerel ZIP yoluyla proje kökünden kontrol edilebilir.

```sh
set -eu
: "${archive:?eng-ui-c-plans-3417d5a9.zip yolunu belirtin}"
printf '%s  %s\n' 'ce2c93e01e26480312238d26d7a837d9c14bf648b117aa5c8b7934a30be71b90' "$archive" | sha256sum --check -
check=$(mktemp -d)
unzip -q "$archive" -d "$check"
(cd "$check" && sha256sum --check SHA256SUMS)
cmp "$check/results.json" docs/evidence/eng-ui-c-plans/results.json
```
