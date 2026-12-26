# ENG-UI-A · Personel görüşme taslağı ve açık teyit

26 Aralık 2026 · [#841](https://github.com/emrahozcelik/servora-med/pull/841) · [K-4 arşivi](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-k4-eng-ui-a-841-6949aff) · [Görseller ve doğrulama dosyaları (ZIP)](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-k4-eng-ui-a-841-6949aff/eng-ui-a-841-6949aff.zip)

## Üç P2 düzeltmesinin doğrulaması

[Ölçülen kod ve betik](https://github.com/emrahozcelik/servora-med/commit/8e598d1996ec0cf9aa8e3bae1d706fc0e319b61a) · [Ölçümler](p2-results.json) · [28 ekran görüntüsü, betik ve doğrulama dosyaları (ZIP)](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-k4-eng-ui-a-841-6949aff/eng-ui-a-841-8e598d1.zip)

Web ve sunucu derlemeleri, 397 web testi ve 180 sunucu testi geçti. Yedi tarayıcı ayarında gönderim başına tek etkinlik ve tek snapshot doğrulandı. Ölçümlerde `status` gönderim sonrasını, `reopened` yönetici onayından sonra personelin tekrar açtığı kartı gösterir.

- Telefon, tablet ve masaüstünde yönetici onayı gerçek API üzerinden verildi. Personel tamamlanan kartta kaydedilen beyanı okuyabildi. Yalnızca 409 `MEETING_CONTRACT_UPGRADE_REQUIRED` yanıtı V2 okumayı başlatır.
- %200 metin boyutunda eski takip zamanı boşluk tuşuyla kaldırıldı. Esnek plan yeniden hesaplandı ve açıkça teyit edildi. Geçmiş ve gelecek tarihten farklı kesin zamana geçişler bileşen testlerinde sınandı.
- Masaüstünde ilk beyandan önce yazma kapalıyken düzenleme izni sunulmadı. Teyit sonrasında yazma durdurulduğunda kayıt okunabildi, düzenleme ve yeni gönderim engellendi. Yazma açılınca aynı kart gönderilebildi.

İndirilen `eng-ui-a-841-8e598d1.zip` (1.909.504 bayt) yerel paketle birebir eşleşti. GitHub özeti, CRC ve 31 dosyanın SHA-256 doğrulaması geçti. ZIP SHA-256 değeri `611cfc7cc6e7f843baca401b004c5a2374eb923e4383ef4b8ec4973ee9c6f862`. Kaynak ağaçları ve ortam sürümleri arşivdeki `SOURCE.txt` dosyasında kayıtlıdır. Personel ve yönetici kimlikleri sentetiktir.

## İlk ölçüm

[Önce](before/results.json) kontrollü kart yedi ayarda da açılamadı. [Sonra](after/results.json) personel her ayarda taslağı kaydetti, kayıtlı takip etkisini teyit etti ve ayrı işlemle kontrole gönderdi. Her kartta tek gönderim etkinliği ve tek değişmez gönderim satırı doğrulandı. Web tarafında 384, sunucuda 180 odaklı test geçti.

- İş Detayı, `/jobs/:id`. Mevcut durum (P-11), eylem alanı (P-01), `ResponsiveFormDrawer` (P-02), görüşme özeti ve etki (P-09), sayfa makbuzu (P-08) korundu. Boş formda ilk hatalı alan odaklandı ve istek gönderilmedi. Kaydetme ve teyit hedefleri en az 44 CSS pikseli yüksekliğindeydi. Belgede yatay taşma saptanmadı.
- 390 px telefonda kaydetme, azaltılmış harekette gönderim yanıtı başarılı işlemden sonra kesildi. Özgün istek tekrarlanırken adres, JSON gövdesi, işlem anahtarı ve durum kodu karşılaştırıldı.
- Tablette takip niyeti boşken sunucu yaklaşık 14 günlük hedef gösterdi. Niyet açık teyitle kaydedildi. Masaüstünde eşzamanlı değişiklik hedefi 7 güne indirdi. Eski sürüm 409, yeni sürümle eski teyit 400 aldı. Güncel plan teyit edilip gönderildi.

## Görsel arşiv ve doğrulama

[K-4](../../backlog/2026-12-17-ui-009-consolidation-roadmap.md#L75) uyarınca 7 önce ve 24 sonra görüntüsü kalıcı arşivde tutulur. ZIP ayrıca iki ölçüm dosyası, iki test betiği, kaynak kaydı ve 36 dosyanın SHA-256 listesini içerir. Odak ve dar ekran örnekleri arşivdeki `after/phone-320-validation.png`, `after/phone-320-end-request.png` ve `after/text-200-end-request.png` dosyalarındadır.

GitHub'dan indirilen `eng-ui-a-841-6949aff.zip` (1.812.916 bayt) yerel paketle birebir eşleşti. GitHub varlık özeti, ZIP'in CRC denetimi ve 36 dosyanın SHA-256 doğrulaması geçti. Depodaki `SHA256SUMS` ilk iki ölçüm kaydını ve P2 koşusunu kapsar.

Depo kökünden çalıştırın.

```sh
set -eu
evidence=docs/evidence/eng-ui-a
(cd "$evidence" && sha256sum -c SHA256SUMS)
out=$(mktemp -d)
curl -fLsS 'https://github.com/emrahozcelik/servora-med/releases/download/ui-009-k4-eng-ui-a-841-6949aff/eng-ui-a-841-6949aff.zip' -o "$out/archive.zip"
echo '4d0d8f2b2040b768d176760b2aa31f5d96559a6b027a684e15863684b72a5f8e  archive.zip' | (cd "$out" && sha256sum -c -)
unzip -q "$out/archive.zip" -d "$out/files"
(cd "$out/files" && sha256sum -c SHA256SUMS)
cmp "$out/files/before/results.json" "$evidence/before/results.json"
cmp "$out/files/after/results.json" "$evidence/after/results.json"
cmp "$out/files/runners/after.mjs" web/scripts/eng-ui-a.mjs
```

## Kaynak ve kapsam

- Karşılaştırma kaynağı `31738837a93dd4b6b979cd86107f64816e3dcf7b`, önceki çekimin betiği `34d2170d3dde28f2b96aa66456888a3ed2cb4e5a`.
- Ölçülen kaynak `6949afffaf96323248c4871c4f18c47bf0b16dd7`. Görseller dal geçmişinden çıkarıldıktan sonra [aynı kaynak ve betik](https://github.com/emrahozcelik/servora-med/tree/64f3e3d802f9282d5fba60fd028c19869aa51517/web) `64f3e3d802f9282d5fba60fd028c19869aa51517` commit’indedir. İki sürümde de `web` ağacı `8ea0e6e16afb1bf936514f136c490ace705d29ef`. Arşivleme sırasında testler veya çekimler tekrarlanmadı.
- Node 22.24.0, PostgreSQL 17.12, Chrome 159.0.8154.112, tr-TR, Europe/Istanbul. [Test betiği](../../../web/scripts/eng-ui-a.mjs) gerçek AppShell ve üretim CSS’iyle Playwright kullanır. Fastify kart, görüşme ve gönderim isteklerini `inject` ile işler. Geçici kümede 088 ve yalnız bu koşu için `server/pending/eng-b1.sql` kurulur. Personel oturumu ve çevre listeleri sentetiktir. SSE kapalıdır.
- 320 × 800, 390 × 844, 768 × 1024, 1440 × 900, %200 kök metin, 320 × 225 CSS pikseliyle dar yeniden akış ve azaltılmış hareket sınandı. Tekli rutin ziyaretler kapsamda. Bağlı satışla tarayıcı kabulü, ayrı zaman tercihi ve gerekçe komutu, gerçek oturum ve roller, ekran okuyucu, fiziksel cihaz ve mobil klavye, gerçek %400 yakınlaştırma ve bağımsız görsel inceleme açık. Tam ENG-ACCEPT açık.

## Yeniden çalıştırma

P2 koşusu için [güncel test betiğini](../../../web/scripts/eng-ui-a.mjs) kullanın. İlk ölçümün betiği ilk arşivdeki `runners/after.mjs` dosyasıdır. Önceki çekimi aynen üretmek için arşivdeki `runners/before.mjs` sürümünü ayrı çalışma kopyasında aynı betik yoluna yerleştirin. `ENG_UI_BASELINE` için karşılaştırma kaynağının derlenmiş web dizinini belirtin. Sunucu testleri ayrı geçici test veritabanı gerektirir.

```sh
(cd server && npm run build)
(cd web && npm run build)
export JCID_POSTGRES_BIN=/path/to/postgresql/17/bin
export JCID_BROWSER_EXECUTABLE=/path/to/chrome
(cd web && ENG_UI_OUTPUT=/tmp/eng-ui-after node scripts/eng-ui-a.mjs)
(cd web && ENG_UI_OUTPUT=/tmp/eng-ui-before ENG_UI_BASELINE=/path/to/31738837/web/dist node scripts/eng-ui-a.mjs)
(cd web && node_modules/.bin/vitest run tests/jobs-api.test.ts tests/meeting-submit-gate.test.tsx tests/job-detail.test.tsx tests/job-workflow-presentation.test.ts tests/meeting-details.test.tsx tests/meeting-details-stale-error.test.tsx tests/meeting-met-contact.test.tsx tests/meeting-not-held.test.tsx)
(cd server && npm test -- --run --testTimeout=45000 tests/eng-draft.test.ts tests/job-card-submission-readiness.test.ts tests/meeting-reader-policy.test.ts tests/sales-meeting-input.test.ts tests/eng-b1-meeting-source.test.ts)
```
