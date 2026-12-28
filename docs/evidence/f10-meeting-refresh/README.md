# F10 son kabul kanıtı

1 Aralık 2026. İş detayı içindeki mevcut görüşme formu ve gerçek AppShell.

| Görsel grup | Derlenen kaynak | Kapsam |
| --- | --- | --- |
| [Main tabanı](final-acceptance/main/measurements.json) | `8aec9c13d57c12f26bd920de7fa78683b4f39bb0` | Temiz ve kirli form yenilemesi, aynı altı görünüm |
| [RECON-B tabanı](final-acceptance/pre-recon/measurements.json) | `8bf21d0a25a4d68b8ef7a2cacaab4d66e7688aee` | 400 sonrası form ve hata bildirimi, standart telefon ve masaüstü |
| [Son kabul](final-acceptance/final/measurements.json) | `6891504bcf6afeaec5324d013ec10725d416d780` | Bütün F10 senaryoları ve etkilenen roller |

Son kabul çekimi için web çalışma zamanı `e124d5b` ile aynıdır. `6891504`
runner’ları ekler. Görsel kanıt commit’i kaynak kodunu veya runner’ı değiştirmez.
Önceki `measurements.json` ve `conflict-retry-measurements.json` kendi kaynak
SHA’larıyla tarihsel kanıt olarak durur. Bu rapor için çekilen 51 görselin tamamı
`final-acceptance/` altında yayımlanır.

## Eş koşullarda karşılaştırma

| Senaryo | Önce | Sonra | Gözlem |
| --- | --- | --- | --- |
| AppShell yerleşimi, 390 × 844 | [Main](final-acceptance/main/refresh-phone-390-app-shell.png) | [Son kabul](final-acceptance/final/refresh-phone-390-app-shell.png) | İş başlığı, yaşam döngüsü ve mobil gezinme sırası aynı. |
| Kirli form yenilemesi, 390 × 844 | [Main](final-acceptance/main/refresh-phone-390-after-update.png) | [Son kabul](final-acceptance/final/refresh-phone-390-after-update.png) | Main sunucu özetini alana yazar. Son kabul yerel özeti tutar, temiz sonuç alanını yeniler. |
| Kirli form yenilemesi, 1440 × 900 | [Main](final-acceptance/main/refresh-desktop-after-update.png) | [Son kabul](final-acceptance/final/refresh-desktop-after-update.png) | Aynı fark masaüstünde görünür. [Güncel kayıt açılır alanı](final-acceptance/final/refresh-desktop-inspect-current.png) klavyeyle açılır. |
| RECON-B, telefon | [Önceki PR başı](final-acceptance/pre-recon/recon-staff-phone-390-draft.png) | [Son kabul](final-acceptance/final/recon-staff-phone-390-draft.png) | Kesin 400 yanıtından sonra yerel özet ve yerel sonuç seçimi korunur. Güncel gerçekleşme saati formda görünür. |
| RECON-B, masaüstü | [Önceki PR başı](final-acceptance/pre-recon/recon-staff-desktop-draft.png) | [Son kabul](final-acceptance/final/recon-staff-desktop-draft.png) | Düzeltme sonrası personel hatalı alanı düzenleyip yeni sürüm üzerinden kaydedebilir. |

## Kabul senaryoları

- **Yenileme ve taşma.** Temiz form yeni özeti uyarısız alır. Kirli form özet
  odağını korur, yalnız temiz alanları günceller. Altı görünümde belge ve form
  yatay taşma ölçümü geçti. [320 × 800](final-acceptance/final/refresh-phone-320-inspect-current.png) ·
  [390 × 844](final-acceptance/final/refresh-phone-390-inspect-current.png) ·
  [768 × 1024](final-acceptance/final/refresh-tablet-inspect-current.png) ·
  [1440 × 900](final-acceptance/final/refresh-desktop-inspect-current.png) ·
  [%200 metin](final-acceptance/final/refresh-text-200-inspect-current.png) ·
  [%400 reflow eşdeğeri](final-acceptance/final/refresh-reflow-400-inspect-current.png)
- **Form ve klavye.** Kompakt tekerlek dokunarak açılır. Escape kapatır ve
  odağı tetikleyiciye döndürür. Görüşme nedeni seçime bağlı açılır. Bekleyen
  kayıtta yazma düğmesi kilitlenir. Kesin doğrulama hatası odak alır. Uygun
  düzeltmeden sonra açık kayıt ve başarılı makbuz görülür. [Tekerlek](final-acceptance/final/recon-staff-phone-390-wheel-open.png) ·
  [Koşullu neden](final-acceptance/final/recon-staff-phone-390-conditional.png) ·
  [Bekleyen](final-acceptance/final/recon-staff-phone-390-pending.png) ·
  [Belirsiz](final-acceptance/final/recon-staff-phone-390-ambiguous.png) ·
  [Kesin hata](final-acceptance/final/recon-staff-phone-390-validation.png) ·
  [Başarılı makbuz](final-acceptance/final/recon-staff-phone-390-receipt.png)
- **P1/P2.** Başarısız 409 sonrası okuma ile ilk elle okuma taslağı kaybetmez.
  İki yeniden deneme yalnız okur. Güncel GET sonrasında boş saat boş görünür.
  Sonraki açık kayıt `meetingAt: null` ve güncel sürümü taşır.
  [Okuma bildirimi](final-acceptance/final/conflict-phone-390-read-failed.png) ·
  [Boş saat](final-acceptance/final/conflict-phone-390-empty-time.png)
- **Yetkili düzenleyiciler.** STAFF için telefon ve masaüstü, MANAGER için
  telefon, ADMIN için masaüstünde RECON-B geçti. Rol ve yetkiler görsel
  fixture’da sabittir. [Yönetici](final-acceptance/final/recon-manager-phone-390-validation.png) ·
  [Admin](final-acceptance/final/recon-admin-desktop-validation.png)
- **Gerçek komut yolu.** Odaklı JCID koşusunda geçici PostgreSQL 17.12, Fastify
  ve tarayıcı altında gerçek 400, eşzamanlı PATCH, düzeltilmiş PATCH, başarılı
  commit ve özgün istek replay’i doğrulandı. Benzetim ilk gerçek 400 yanıtını
  bağlantı kaybından sonra özgün tekrar isteğine iletir. Son başarılı PATCH
  gerçek sunucuya gider. Sonraki 404 okuma benzetimi access-loss ekranını doğrular.
  [Komut ölçümleri](final-acceptance/live-command-results.json)

## Tekrar üretim

Node 22 ve `web` için `npm ci` gerekir. Playwright Chromium için
`cd web && npx playwright install chromium` çalıştırın veya
`F10_BROWSER_EXECUTABLE` ile kurulu Chrome’u seçin. Yayımlanan çekimler Chrome
158.0.8127.88 ile alındı. Roller sentetik, tarih ve saat sabit, dil `tr-TR`,
zaman dilimi `Europe/Istanbul`. Çekim runner’ı gerçek uygulama girişini ve
üretim CSS’ini kullanır. HTTP yanıtları taklit edilir. Gerçek yenileme zincirini
tetiklemek için tarayıcı `online` olayı kullanılır, SSE devre dışıdır.

Son PR başından aşağıdaki komutları çalıştırın.

```bash
repo_root="$(pwd)"
capture_root="$(mktemp -d /tmp/servora-f10-acceptance.XXXXXX)"

git worktree add --detach "$capture_root/main-source" 8aec9c13d57c12f26bd920de7fa78683b4f39bb0
git worktree add --detach "$capture_root/pre-recon-source" 8bf21d0a25a4d68b8ef7a2cacaab4d66e7688aee
(cd "$capture_root/main-source/web" && npm ci && npm run build)
(cd "$capture_root/pre-recon-source/web" && npm ci && npm run build)
(cd "$repo_root/web" && npm ci && npm run build)

cd "$repo_root/web"
F10_PROFILE=main F10_WEB_ROOT="$capture_root/main-source/web" \
  F10_EVIDENCE_DIR="$capture_root/main" node scripts/f10-meeting-acceptance.mjs
F10_PROFILE=pre-recon F10_WEB_ROOT="$capture_root/pre-recon-source/web" \
  F10_EVIDENCE_DIR="$capture_root/pre-recon" node scripts/f10-meeting-acceptance.mjs
F10_PROFILE=final F10_EVIDENCE_DIR="$capture_root/final" \
  node scripts/f10-meeting-acceptance.mjs

npx vitest run tests/meeting-details.test.tsx tests/meeting-details-stale-error.test.tsx \
  tests/meeting-met-contact.test.tsx tests/meeting-not-held.test.tsx \
  tests/job-detail-committed-refresh.test.tsx
```

Gerçek komut koşusu için `server` içinde `npm ci` çalıştırın.
`JCID_POSTGRES_BIN` ile PostgreSQL 17’nin `initdb` ve `pg_ctl` ikililerinin
dizinini verin. Runner yerel geçici kümesini açar ve kapatır. Kurulu Chrome
kullanılacaksa `JCID_BROWSER_EXECUTABLE` verilebilir.

```bash
cd "$repo_root/web"
JCID_CASE=f10 JCID_POSTGRES_BIN=/path/to/postgresql/17/bin \
  JCID_EVIDENCE_DIR="$capture_root/live-commands" \
  node scripts/jobcard-idempotency-response-loss.mjs
```

## Ölçüm sınırları

- `prefers-reduced-motion: reduce` tüm çekimlerde etkin. %200 metin kök yazı
  boyutuyla simüle edildi. %400 reflow, 1280 × 900’ün 320 × 225 CSS piksel
  eşdeğeri üzerinden ölçüldü. Fiziksel cihaz, yerel tarayıcı zoom’u ve ekran
  okuyucu bu koşuda çalıştırılmadı.
- 44 × 44 CSS piksel kontrol ölçümleri, çekilen etkin hedefler için raporlandı.
  Kapsam iş detayı görüşme formu ve yeni bildirimleri. Kurtarma drawer’ı ve
  MF-01–MF-14 bu değişikliğin etkilenen yüzeyleri arasında yer almıyor.
