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

Üretim derlemesi, AppShell, Chromium, Fastify iş rotaları, bekleyen ENG-B.1 şeması ve
geçici PostgreSQL 17 kullanıldı. Kimlik doğrulama ve yan listeler sentetikti.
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
web 4ce920d5d0f89c9cff5b7bb7d8d26ced4c829bbd
server/src fd9397779972c537ad20bfb8fa2fbddd0e34f3b2
```

## K-4 yerel arşivi

Kullanıcının seçimiyle 22 sentetik görüntü yalnızca yerel arşivde saklanır.
ZIP bütünlüğü ve paketin içindeki 24 dosyanın SHA-256 değerleri doğrulandı.
Arşive erişimi olanlar proje kökünde `archive` değişkenine yerel ZIP yolunu vererek doğrulayabilir.

```sh
set -eu
: "${archive:?eng-ui-ak06-4ce920d5.zip yolunu belirtin}"
printf '%s  %s\n' '2787a0090e6e0419d19590ff3f970d7716be13896a72bdded4d092bb6b836af5' "$archive" | sha256sum --check -
check=$(mktemp -d)
unzip -q "$archive" -d "$check"
(cd "$check" && sha256sum --check SHA256SUMS)
cmp "$check/results.json" docs/evidence/eng-ui-ak06/results.json
```
