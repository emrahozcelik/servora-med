# ENG-UI-A · AK-05 · Düzeltme isteği

26 Aralık 2026 · [İlk sürüm](https://github.com/emrahozcelik/servora-med/commit/f58de75ebef69a49ff3096270517991fd0ccb4ea) · [Ölçülen değişiklik](https://github.com/emrahozcelik/servora-med/commit/ca3051dd08c55daaa7613a11a7a648ebe1159ca8) · [Kalıcı arşiv](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-k4-eng-ui-ak05-ca3051dd) · [ZIP](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-k4-eng-ui-ak05-ca3051dd/eng-ui-ak05-ca3051dd.zip)

## Gözlem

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
