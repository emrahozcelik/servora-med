# ENG-A1 görüşme drawer’ı kabul kanıtı

2 Aralık 2026. Başlangıç noktası `b43790feefe481e6a13e42531eed1408946efbf8` (PRE-2 sonrası main, #565 ortak tekerlek CSS’i dahil). Adayın derlenen kaynak ve runner SHA’sı `7f04b281724a89c3b0306d31ed3b32df70d11bb1`. Son PR başı bu kaynağa ölçümleri, görselleri ve yönetici regresyon testinin bildirim kapsamı düzeltmesini ekler. Derlenen web çalışma zamanı ve runner aynı kalır.

## Yedi modda önce ve sonra

Her satırda aynı sentetik STAFF kaydı, üretim CSS’i, AppShell, rota ve ekran ayarı kullanıldı. Masaüstü ve %200 metinde mevcut tarih denetimi yerel tarayıcı girdisi, kompakt modlarda mevcut `WheelDateTimeField` açılır tekerleği kullanıyor. Adayda sayfadaki formun yerini salt okunur özet ve tek düzenleme girişi alıyor. İş başlığı, yaşam döngüsü ve mobil gezinme sırası korunuyor.

| Mod | Ayar | Main | ENG-A1 |
| --- | --- | --- | --- |
| Küçük telefon | 320 × 800 | [Alanlar](baseline/drawer-staff-phone-320-fields.png) · [Eylemler](baseline/drawer-staff-phone-320-actions.png) | [Giriş](drawer/drawer-staff-phone-320-entry.png) · [Alanlar](drawer/drawer-staff-phone-320-fields.png) · [Eylemler](drawer/drawer-staff-phone-320-actions.png) |
| Standart telefon | 390 × 844 | [Sayfa](baseline/drawer-staff-phone-390-page.png) · [Alanlar](baseline/drawer-staff-phone-390-fields.png) | [Sayfa](drawer/drawer-staff-phone-390-page.png) · [Alanlar](drawer/drawer-staff-phone-390-fields.png) · [Eylemler](drawer/drawer-staff-phone-390-actions.png) |
| Tablet | 768 × 1024 | [Alanlar](baseline/drawer-staff-tablet-fields.png) · [Tekerlek](baseline/drawer-staff-tablet-wheel.png) | [Alanlar](drawer/drawer-staff-tablet-fields.png) · [Tekerlek](drawer/drawer-staff-tablet-wheel.png) · [Eylemler](drawer/drawer-staff-tablet-actions.png) |
| Masaüstü | 1440 × 900 | [Alanlar](baseline/drawer-staff-desktop-fields.png) · [Eylemler](baseline/drawer-staff-desktop-actions.png) | [Alanlar](drawer/drawer-staff-desktop-fields.png) · [Eylemler](drawer/drawer-staff-desktop-actions.png) |
| %200 metin | 1280 × 900, kök font %200 | [Alanlar](baseline/drawer-staff-text-200-fields.png) · [Eylemler](baseline/drawer-staff-text-200-actions.png) | [Alanlar](drawer/drawer-staff-text-200-fields.png) · [Eylemler](drawer/drawer-staff-text-200-actions.png) |
| %400 reflow eşdeğeri | 1280 × 900 üzerinden 320 × 225 CSS piksel | [Alanlar](baseline/drawer-staff-reflow-400-fields.png) · [Eylemler](baseline/drawer-staff-reflow-400-actions.png) | [Giriş](drawer/drawer-staff-reflow-400-entry.png) · [Tekerlek](drawer/drawer-staff-reflow-400-wheel.png) · [Eylemler](drawer/drawer-staff-reflow-400-actions.png) |
| Azaltılmış hareket | 390 × 844, `prefers-reduced-motion: reduce` | [Alanlar](baseline/drawer-staff-reduced-motion-fields.png) · [Tekerlek](baseline/drawer-staff-reduced-motion-wheel.png) | [Alanlar](drawer/drawer-staff-reduced-motion-fields.png) · [Tekerlek](drawer/drawer-staff-reduced-motion-wheel.png) · [Eylemler](drawer/drawer-staff-reduced-motion-actions.png) |

[Baseline ölçümleri](baseline/measurements.json) ve [aday ölçümleri](drawer/measurements.json) her PNG’yi ve geometriyi listeler. Main’deki 26 ve adayın 51 PNG’sinin tamamı yayımlandı. [Dosya doğrulama listesi](SHA256SUMS). Etkin ve ölçülen aday hedefleri en az 44 × 44 CSS piksel ve merkezleri düzeyinde örtülmemiş. Belge, form ve drawer ölçümlerinde yatay taşma yok. Masaüstü baseline’daki kaydet düğmesinin yüksekliği 43,59 px. Eşik baseline’da karşılaştırma amacıyla ölçüldü ve adayda geçiş koşulu olarak uygulandı. Reflow çekimlerinde giriş ve form eylemleri kendi kaydırma konumlarında gösterilir.

## Davranış ve kanıt

| Senaryo | Sonuç |
| --- | --- |
| Özet, roller, düzenleme girişi | STAFF telefon ve masaüstü, [MANAGER telefon](drawer/drawer-manager-phone-390-fields.png) ve [ADMIN masaüstü](drawer/drawer-admin-desktop-fields.png). Drawer tek birincil kayıt eylemi, koşullu başarısız görüşme nedeni ve mevcut JOB-008 öneri adımını açıklayan işlem önizlemesi içeriyor. |
| Odak, tekerlek, kapatma | Drawer açılış odağı, iki yönlü Tab döngüsü, Vazgeç’te girişe dönüş ve tekerlekte Escape sonrası tarih denetimine dönüş doğrulandı. [Tekerlek açık](drawer/drawer-staff-phone-390-wheel.png) |
| Kişi alt formu | Dört giriş kapat–açta korundu. İptal düğmesi odağı kişi ekleme girişine döndürdü. Enter ile gerçek istemci komutu çalıştı. Başarıda seçim ve odak ilgili kişi listesine geçti. [Bekleyen kişi kaydı](drawer/drawer-safety-phone-390-contact-pending.png) · [Kişi seçildi](drawer/drawer-safety-phone-390-contact-added.png) |
| Bekleyen yazılar | Kaydedilen görüşme veya oluşturulan kişi yanıtı beklenirken Escape, kapatma, dış alana tıklama ve Vazgeç kilitli. Tab ve Shift+Tab odağı modalda tutuyor. [Bekleyen görüşme kaydı](drawer/drawer-safety-phone-390-save-pending.png) |
| Doğrulama ve belirsiz yazım | Kesin hata odaklanan hata bildirimiyle, belirsiz sonuç odaklanan uyarıyla gösterildi. Drawer kapat–açtan sonra tekrar isteği aynı kimlik, sürüm ve gövdeyi taşıdı. [Doğrulama](drawer/drawer-safety-phone-390-validation.png) · [Belirsiz sonuç uyarısı](drawer/drawer-safety-phone-390-unknown-message.png) · [Özgün isteği tekrar dene](drawer/drawer-safety-phone-390-unknown.png) |
| F10, RECON-B, P1/P2 | Temiz alan güncel kaydı alır, yerel değişiklik korunur. Kesin 400 ile ertelenmiş kanonik güncelleme birlikte işlendi. Çakışma sonrası ilk GET başarısız olduğunda kullanıcı yalnızca okumayı tekrar edebildi. Sonraki açık yazımda boş saat `null` ve sürüm günceldi. [RECON-B](drawer/drawer-safety-phone-390-recon-b.png) · [Çakışma okuması](drawer/drawer-safety-phone-390-conflict-read.png) |
| Onaya gönderme doğrulaması | Mevcut gönderim komutu eksik görüşme alanları döndürdüğünde personel düzenleme yetkisine sahipse bu alanlar görüşme drawer’ında işaretlenir ve hata özeti odaklanır. Mevcut onaya gönderme ve takip komutları aynı şekilde yürütülür. |
| Makbuz ve kapsam değişimi | Başarılı kayıt drawer kapanınca Job Detail’de tek makbuz olarak gösterildi. Kart, kullanıcı veya düzenleme erişimi değiştiğinde yerel girişler oturumla birlikte atıldı. Erişim kaybı sonrasında eski form kaldırıldı. [Sayfa makbuzu](drawer/drawer-safety-phone-390-page-receipt.png) · [Canlı komut sonuçları](live-command-results.json) |

UI-F’nin ilgili yüzeyleri bu tabloda ve [#563 F10 regresyonlarında](../f10-meeting-refresh/README.md) ele alındı. MF-01–14 yönetici kurtarma karar formuna ait ve ENG-A1’e uygulanmıyor. Takip ve onaya gönderme diyaloglarını kapsayan yeni bir kabul senaryosu veya karar eklenmedi.

## Yeniden üretim

Node 22 ve `web`/gerçek komut koşusu için `server` bağımlılıklarını kurun. Yayımlanan çekimler Chrome 158.0.8127.88, `tr-TR`, `Europe/Istanbul` ve sabit `2026-11-26T11:00:00.000Z` ile alındı. Görsel koşu gerçek Vite üretim derlemesini ve HTTP sınırında sentetik oturum, izin, iş detayı, kişi ve ilişkili yanıtları kullanır. SSE kapalı, gerçek yenileme akışı `online` olayıyla başlatılır. Baseline profili, aynı runner’ı eski üretim derlemesi üzerinde yürütür.

Aday SHA’sını checkout ederek çalıştırın. Belirtilen Chrome yerine Playwright Chromium kullanılıyorsa `npx playwright install chromium` çalıştırıp tarayıcı ortam değişkenini kaldırın.

```bash
repo_root="$(pwd)"
capture_root="$(mktemp -d /tmp/servora-eng-a1.XXXXXX)"
chrome=/usr/bin/google-chrome

git worktree add --detach "$capture_root/baseline-source" b43790feefe481e6a13e42531eed1408946efbf8
(cd "$capture_root/baseline-source/web" && npm ci && npm run build)
(cd "$repo_root/web" && npm ci && npm run build)
cd "$repo_root/web"

F10_PROFILE=drawer-base F10_WEB_ROOT="$capture_root/baseline-source/web" \
  F10_EVIDENCE_DIR="$capture_root/baseline" F10_BROWSER_EXECUTABLE="$chrome" \
  node scripts/f10-meeting-acceptance.mjs
F10_PROFILE=drawer F10_EVIDENCE_DIR="$capture_root/drawer" F10_BROWSER_EXECUTABLE="$chrome" \
  node scripts/f10-meeting-acceptance.mjs

npm exec -- vitest run tests/meeting-details.test.tsx tests/meeting-details-stale-error.test.tsx \
  tests/meeting-met-contact.test.tsx tests/meeting-not-held.test.tsx \
  tests/job-detail-committed-refresh.test.tsx tests/job-detail.test.tsx \
  tests/inline-form-action-spacing.test.ts tests/overlay-focus.test.ts \
  tests/customer-create-side-flow.test.tsx tests/manager-review.test.tsx
```

Canlı komut runner’ı geçici PostgreSQL 17.12 kümesi, gerçek Fastify ve tarayıcı kullanır. Gerçek doğrulama hatası, eşzamanlı yazım, düzeltilmiş yazım, iletimde kaybolan başarı yanıtı ve özgün tekrar denendi. Son başarılı PATCH gerçek veritabanına yazıldı. Ardından access-loss ekranı sentetik bir 404 ile sınandı.

```bash
(cd "$repo_root/server" && npm ci)
cd "$repo_root/web"
JCID_CASE=f10 JCID_POSTGRES_BIN=/path/to/postgresql/17/bin \
  JCID_EVIDENCE_DIR="$capture_root/live" JCID_BROWSER_EXECUTABLE="$chrome" \
  node scripts/jobcard-idempotency-response-loss.mjs
```

## Sınırlar

%200 metin kök yazı boyutuyla, %400 reflow kalibre CSS viewport ile temsil edildi. Bu koşu Chrome masaüstü emülasyonunu kullandı. Fiziksel cihaz, Safari, yerel tarayıcı yakınlaştırması ve ekran okuyucu ayrı olarak çalıştırılmadı. Rol render’ları sentetik izin verisini, gerçek komut koşusu ise odaklı F10 sunucu yollarını doğrular. Bağımsız inceleme ve son PR SHA’sının hosted CI sonucu [#567’de](https://github.com/emrahozcelik/servora-med/pull/567) kaydedilir.

## #567 bağımsız inceleme sonrası P1 ve P2

Bu koşu, `fbbd71436a65665f272c9db567ff5ef8833357dd` incelemesinden sonra yapılan iki düzeltmeyi doğrular. Güncel [55 aday çekimi ve geometri kaydı](review-fixes/measurements.json) `bbbfaee0a44c7eb1aeccc8bdbdc2e83d17fbf598` kaynak ve runner commit’iyle alındı. Yukarıdaki 26 main çekimi aynı baseline olarak kullanılabilir. Kanıt commit’i çalışma zamanını ve runner’ı değiştirmez.

| Senaryo | Doğrulanan davranış |
| --- | --- |
| P1, drawer kapalı | Sonucu belirsiz yazım kart oturumunda saklanır. Sonucun doğrulanamadığı görünür, kullanıcı **Kaydı incele** ile döner. Bağımsız durum kilidi **Kontrole gönder** ve diğer çakışan komutları devre dışı bırakır. [Uyarı](review-fixes/drawer-safety-phone-390-unknown-closed.png) · [Kilitli işlem](review-fixes/drawer-safety-phone-390-unknown-submit-locked.png) |
| P1, kesinleşme ve erişim | Yalnız aynı istek kimliği, sürümü ve gövdesi kullanıcı eylemiyle yeniden gönderilir. Kart salt okunur duruma geçerse ve görüntüleme yetkisi sürüyorsa aynı istek sayfadan çözülebilir. Kanonik GET 404 döndüğünde sayfa erişim kaybını gösterir ve tekrar girişini kaldırır. Normal başarı, kesin doğrulama reddi ve kanonik okuma hatası farklı akışlardır. [Gerçek Fastify/PostgreSQL sonuçları](review-fixes/live-command-results.json) |
| P2, kaydedilmemiş taslak | Kapalı drawer’da **Kaydedilmemiş değişiklikler var** ve **Düzenlemeye devam et** görünür. Önceki kayıtlı özet yerinde kalır. Normal taslak onaya göndermeyi kilitlemez. Mevcut gönderim diyaloğunun erişilebilir açıklaması, yalnızca kayıtlı görüşme bilgilerinin kullanılacağını söyler. [Kapalı drawer](review-fixes/drawer-safety-phone-390-draft-closed.png) · [Gönderim uyarısı](review-fixes/drawer-safety-phone-390-draft-before-submit.png) |

Yedi modluk aday koşusu aynı Node 22, Chrome 158, sabit tarih, zaman dilimi ve `F10_PROFILE=drawer` komutuyla yeniden üretilebilir. Yeni durumlar standart telefonda gerçek AppShell ve sentetik HTTP ile sınandı. Birim ve ekran regresyonları salt okunur geçişi, 404 erişim kaybını, kapalı drawer’dan kilitli ve yeniden açılabilir akışları ve taslak atıldığında bildirimin kalkmasını kapsar. [Dosya doğrulama listesi](review-fixes/SHA256SUMS).
