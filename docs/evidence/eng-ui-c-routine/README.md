# ENG-UI-C · Müşteri detayından bağımsız rutin başlangıcı

[Yol haritası 6c](../../backlog/2026-12-01-flow-001a-eng-a/ENG-yol-haritasi-ve-karar-kaydi.md)
ve [D03-5](../../backlog/2026-12-01-flow-001a-eng-a/ENG-B.1-dongu-ve-karar.md)
için [kontrollü başlangıç sözleşmesini](../../../SERVORA_MED_API_DRAFT.md#eng-b1-controlled-independent-routine-start)
kullanan müşteri detayı. Sunucunun varsayılan ayarı değişmedi.

## Ekran ve sınırlar

- Müşteri detayında mevcut sayfa başlığı (P-03), kimlik, özet ve iletişim bilgilerinin ardından
  iş geçmişinden önce bağımsız rutin bölümü gelir (P-09). Etkin yönetici veya sistem yöneticisi
  için kayıtlı rotayı kontrol eder. İlk 404 yanıtında bölüm görünmez. Personel sorgu göndermez.
- “Planları incele” güncel listeyi yeniden okur. Tek seferlik görüşme ve belirsiz geçmiş ayrı
  gösterilir. Kimlik ve sürüm bilgileri yerel açılır ayrıntıdadır. Yetkili açık görüşmelerin
  tamamı gösterilir. Geçmişte kapanmış tüm döngüler bu okuyucunun kapsamı dışındadır.
- Müşteri detayındaki mevcut sayfa içi form düzeni kullanılır (P-02). Tek işlem için amaç,
  gerekçe, aktif personel, WheelDateTimeField (P-12) ve devralmama teyidi alınır.
  Formdaki tek eylem satırında (P-01) ayrı vazgeçme ve gönderme düğmeleri bulunur.
  Başarılı yanıt ilk planlanan zamanı ve oluşan iş kartının bağlantısını gösterir.
- İnceleme değiştiğinde eski teyit kaldırılır. Kullanıcı güncel listeyi görüp tekrar teyit eder.
  Yanıt kaybolduğunda aynı müşteri ve yetkili oturumda form kapatılıp açılabilir.
  “Oluşturma sonucunu incele” yalnızca özgün isteğin tekrarına izin verir.
- Personel ataması reddedildiğinde önce ilgili müşterinin planlarını okuma yetkisi,
  ardından güncel personel listesi doğrulanır. Amaç, gerekçe ve zaman korunur.
  Yeni personel seçimi ve teyit gerekir. Müşteri erişimi kesin olarak reddedilirse
  önceki plan, taslak, makbuz, bağlantı ve tekrar eylemi kaldırılır.
  Geçici okuma hataları ve personel listesi hatası başarılı makbuzu silmez.

## Doğrulama

[Kaynak commit](https://github.com/emrahozcelik/servora-med/commit/9ec4940d63d949506c3b36397c9fec32f09b74db),
[ölçümler](results.json) ve [tarayıcı senaryosu](../../../web/scripts/eng-ui-routine.mjs).
27 Aralık 2026, Google Chrome 159.0.8154.112, Node 22.24, tr-TR, Europe/Istanbul.
Tarayıcı saati senaryo başına 10–16 Şubat 2099 saat 10.00 olarak sabitlendi.
Üretim derlemesi, AppShell ve gerçek Fastify rutin rotası geçici PostgreSQL 17 üzerinde
bekleyen ENG-B.1 şemasıyla kullanıldı. Oturum, personel ve müşteri verisi, özet
ve çevre servisleri sentetiktir. İş geçmişi testteki planlardan türetildi.
Calendar ve canlı akış kapalıydı. Bağımsız başlangıç sadece test sunucusunda etkinleştirildi.

- Yedi mod geçti. 390 × 844, 320 × 800, 768 × 1024, 1440 × 900, 1280 × 900
  yüzde 200 kök yazı boyutu, 320 × 225 yeniden akış ve azaltılmış hareket.
  Yatay belge taşması sıfır, gönderme hedefi en az 44 piksel. Tablet sistem yöneticisi,
  diğer modlar yönetici rolüyle çalıştı.
- 390 pikselde ilk başarılı yanıt kesildi. Form kapatılıp açıldığında kendiliğinden yazım
  yapılmadı. Kullanıcının tekrarı aynı komutla aynı makbuzu döndürdü.
  768 pikselde teyit sonrası seçilen personel veritabanında pasifleştirildi. İlk yazım
  403 döndürdü. Form yeni seçim ve teyitten sonra yeni komut kimliğiyle 200 aldı.
  320 pikselde eşzamanlı başlık ve sürüm değişikliği 409 üretti. Amaç ve saat korundu,
  teyit kaldırıldı, yeni inceleme ve komut kimliğiyle tek kayıt açıldı.
- Masaüstünde klavyeyle açılış ve teyit eksikliğinde alan odağı sınandı.
  Her koşuda mevcut iki plan korundu, bağımsız ve kaynaksız tek kart eklendi.
  Kontrol edilen müşteride henüz döngü kaydı oluşmadı.
- Bileşen testleri eski sunucu, yetki ve müşteri değişimi, geç yanıt, yanlış makbuz,
  çakışma ve hata durumlarını kapsar. Müşteri ekranı testleri ayrıca çakışma sonrası
  yeniden yükleme, eşzamanlı erişim reddi, geç gelen başarı, personel hatasının iki
  yanıt sırası ve erişim geri geldiğinde yeni okuma davranışını doğrular.
  Müşteri kaydı sürerken pencere odağı ek bir müşteri sorgusu başlatmaz.
  Bu sırada rutin oluşturulursa erişim ayrıca denetlenir. Geç kalan müşteri kaydı
  kesin ret sonrasında makbuzu geri getirmez.
  Eski sunucunun gerçek ikili dosyası, fiziksel cihaz,
  WebKit, ekran okuyucu, gerçek tarayıcı yakınlaştırması, tam kontrast taraması ve
  bağımsız görsel kabul çalıştırılmadı. ENG-ACCEPT ve üretim açılışı ayrıdır.

C2 görsel kabul koşusunda (`cd web && npm run smoke:c2`) 40 ekranda 118 kontrol geçti.
Yönetici müşteri detayında isteğe bağlı rota 404 verdiğinde bölümün gizli kaldığı
390 ve 1440 pikselde sınandı. C2 kendi sentetik API yanıtlarını kullanır.

## Yeniden çalıştırma

JCID_POSTGRES_BIN PostgreSQL 17 araç dizinini, JCID_BROWSER_EXECUTABLE Chrome yolunu belirtir.

```sh
set -eu
(cd server && npm run build)
out=$(mktemp -d)
(cd web && npm run build && npm run bundle:check &&
  ENG_UI_ROUTINE=1 ENG_UI_OUTPUT="$out" node scripts/eng-ui-a.mjs)
cmp "$out/results.json" docs/evidence/eng-ui-c-routine/results.json
git rev-parse HEAD:web HEAD:server/src
```

```text
web ab554fe7c2f77c02eed8f06fc299b99c423d6c93
server/src b152f95b2ccfbaf06817aebfb7ffc81323f94be7
```

## K-4 yerel kanıtı

25 sentetik ekran görüntüsü yalnızca yerel arşivdedir. ZIP bütünlüğü,
28 benzersiz giriş ve 27 dosya özeti doğrulandı.

```sh
set -eu
: "${archive:?eng-ui-c-routine-ab554fe7.zip yolunu belirtin}"
printf '%s  %s\n' 'c01be43c362004a7023d67bf2317740447e168caa831797bdabfe8c695338855' "$archive" | sha256sum --check -
check=$(mktemp -d)
unzip -q "$archive" -d "$check"
(cd "$check" && sha256sum --check SHA256SUMS)
cmp "$check/results.json" docs/evidence/eng-ui-c-routine/results.json
```
