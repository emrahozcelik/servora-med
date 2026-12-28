# ENG-UI-B · AK-06 · Yönetici kararı

[İş Detayı sözleşmesi](../../backlog/2026-12-01-flow-001a-eng-a/ENG-UI-uygulama-handoff.md) §3 ve
[döngü kararları](../../backlog/2026-12-01-flow-001a-eng-a/ENG-B.1-dongu-ve-karar.md)
kapsamındaki kontrollü uygulama. Canlı kabul ve bağımsız inceleme ayrı izlenir.

## Ekran ve doğrulama

İş Detayı ve mevcut JobWorkflowDialog / ReasonDialog içinde müşteri ve gönderen,
personelin beyanı, gönderilen öneri, incelenen plan, ön seçimsiz karar ve etkisi
sırasıyla yer alır. Revizyon ayrı eylemdir. Manuel tarih için WheelDateTimeField kullanılır.
Onaylanmış görüşmede son gönderimin karar kaydı gösterilir.
UI-009 kapsamında mevcut P-01, P-02, P-09 ve P-14 desenleri kullanıldı.
Dar ekranda yinelenen müşteri ve atanan satırı kaldırıldı.
İlişkili seçenekler yerel radyo düğmeleriyle aynı başlık altında gruplandı.

[Ölçüm kaydı](results.json) on koşu içerir. 320 ve 390 piksel telefon, tablet, masaüstü,
%200 kök yazı boyutu, 320 × 225 yeniden akış ve azaltılmış hareket koşullarında yatay sayfa
taşması saptanmadı. 390 pikselde ilk başarılı yanıt kesildi, aynı anahtar ve gövdeyle aynı
makbuz okundu. Tablette sonlandırma reddedildi, masaüstünde kabul edildi.
Ek üç koşuda dolu saate 409 alındıktan sonra yeni bir işlemle tarih değiştirildi,
gerekçeli revizyon gönderildi ve takipsiz eğitim kararı sayfa yenilemesinden sonra doğrulandı.

Manuel senaryoda takip kartı gerçek öne alma komutuyla 10.00’dan 09.00’a taşındı.
Kaynak görüşme yeniden açıldığında V2 yanıtı ve yönetici kararı 10.00’ı korudu.
Aynı ekrandaki takip listesi aynı kart için 09.00’ı gösterdi. Ölçüm kaydı UTC,
ekran Europe/Istanbul saatini kullanır. Eş satışlı senaryoda yönetici ve personel
okumaları kaynak veritabanında ve geri yüklenen kopyada da denetlendi.

Üretim derlemesi, AppShell, Chromium, Fastify iş rotaları, bekleyen ENG-B.1 şeması ve
geçici PostgreSQL 17 kullanıldı. Takip listesi gerçek iş rotasından okundu. Kimlik doğrulama ve diğer yan listeler sentetikti.
Calendar ve canlı olaylar kapalıydı. Eş satış, devir ve aktif üyelik kanıtları
otomatik testlere aittir. Fiziksel cihaz, ekran okuyucu ve WebKit bu koşuda sınanmadı.

## Yeniden çalıştırma

Node 22, PostgreSQL 17 araçları, kurulu bağımlılıklar ve Playwright Chromium gerekir.
`JCID_POSTGRES_BIN` geçici sunucuyu çalıştıracak PostgreSQL 17 araç dizinini gösterir.
Betik yeni bir veri dizini ve yerel Unix soketi kullanır.

```sh
set -eu
(cd server && npm run build)
out=$(mktemp -d)
(cd web && VITE_SERVORA_BUILD_SHA=$(git rev-parse HEAD) npm run build && npm run bundle:check &&
  ENG_UI_MANAGER=1 ENG_UI_OUTPUT="$out" node scripts/eng-ui-a.mjs)
cmp "$out/results.json" docs/evidence/eng-ui-ak06/results.json
git rev-parse HEAD:web HEAD:server/src
```

Ölçülen kaynak ağaçları aşağıdadır. Çalıştırma zamanı ve sentetik kimlikler değişebilir.

```text
web 0de78b8afac119a9d18302b429e76e0b4c9037a7
server/src fd9397779972c537ad20bfb8fa2fbddd0e34f3b2
```

## K-4 yerel arşivi

[İlk doğrulama kaydı](https://github.com/emrahozcelik/servora-med/blob/4f26e7645b7b9f1867d6e5735e15e95f93377d5f/docs/evidence/eng-ui-ak06/README.md) önceki arşive aittir.
Kullanıcının seçimiyle 22 sentetik görüntü yalnızca yerel arşivde saklanır.
ZIP bütünlüğü ve paketin içindeki 24 dosyanın SHA-256 değerleri doğrulandı.
Arşive erişimi olanlar proje kökünde `archive` değişkenine yerel ZIP yolunu vererek doğrulayabilir.

```sh
set -eu
: "${archive:?eng-ui-ak06-0de78b8a.zip yolunu belirtin}"
printf '%s  %s\n' '0b7793e2ae2989cbfbe4b96f2eed5ccc3563dda187713848f7927e8c15451a53' "$archive" | sha256sum --check -
check=$(mktemp -d)
unzip -q "$archive" -d "$check"
(cd "$check" && sha256sum --check SHA256SUMS)
cmp "$check/results.json" docs/evidence/eng-ui-ak06/results.json
```
