# DEMO-RETIRE/B — R4 guard host testi (geçici Lima guest)

`ops/tests/deployment-db-guard-host.test.mjs`, ayrı bir Linux host üzerinde root olarak kurulu
`/usr/local/libexec/servora-med/deployment-db-guard.mjs` dosyasını servis kullanıcısı protokolüyle
(`--hold`: `READY`, `CHECK`, `COUNTS`, `RELEASE`) çalıştırır. R4 `forward-recovery` ve
`pre-migration-abort` aşamaları bu kurulu kopyayı kullanır; normal deploy ise yeni release
dizinindeki `migration-state.mjs` ile guard'ı kullanır ([prova](../README.md)).

## Ortam ve yetki

- Sahip yetkisi (2026-12-04): Lima/Colima kurulabilir, iş bitince kaldırılır, Node 22 kurulabilir.
  Tarihsel `servora-r4-20261012` guest'i 2026-10-27'de silinmişti
  ([R4 sözleşmesi](../../../../operations/r4-forward-recovery.md#evidence-and-platform-limits)).
- Geçici guest: Lima `servora-r4-20261012`, `--mount-none` (ev dizini bağlanmadı), vz, 2 CPU,
  4 GiB, 20 GiB. Ayrıntılar [env.txt](env.txt): Ubuntu 24.04.5, aarch64, systemd 255,
  Node 22.23.3 (nodejs.org arşivi, SHASUMS256 doğrulandı, `/usr/bin/node`), PostgreSQL 17.12
  (PGDG), loopback `scram-sha-256`, parola içeren rol `servora_r4_app`, veritabanı
  `servora_med_test_r4_host`. Parola yalnızca guest'te 0600 dosyadaydı; repoya yazılmadı.
- Kaynak: head `d9e4e38` (`git archive`) ve aynı ağaçtan derlenmiş `server/dist`.
  Testin sabitlediği release yolu (`/opt/servora-med/releases/e4ca2b19…`) bir fixture adıdır;
  içine bu head'in `server/package.json`, lockfile, `dist` ve `npm ci --omit=dev` ile `pg@8.22.0`
  kondu (root:root). Kurulu modül seti `deploy-production-host.sh` `r4_controller` listesidir
  (+ `bootstrap-fence.mjs` importu), root:root 0644.
- Test, root olmayan kullanıcıyla (`emrah`, uid 501) çalıştı; testin kendi koruması bunu ister.
- DB: 001–079 gerçek migration runner ile; 1 kurum, ADMIN ve STAFF rolünde birer kullanıcı,
  1 müşteri (`staff` invariant'ı `staff_profiles` sayar; profil eklenmediği için 0).
  080 guest'te gerçek `dist/db/migrate.js` ile uygulandı (`Migration applied:
  080_demo_data_retirement.sql`; demo kolonu 0, `demo_datasets` yok).
- Fixture notu: ilk 080 denemesi, macOS `tar`'ın eklediği AppleDouble `._*` dosyaları yüzünden
  katalog doğrulamasında (`INVALID_MIGRATION_FILENAME`) fail-closed durdu ve hiçbir şey uygulamadı.
  Bu dosyalar yalnızca guest fixture dizinlerinden silindi ve 080 yeniden çalıştırıldı.

## Sonuç matrisi

| Şema | Kurulu guard | Elle `--hold` probu | Host testi |
| --- | --- | --- | --- |
| 079 | head `abf4f3bf…` | `READY` `EXACT` `COUNTS` `demo_data=0` | 3/3 geçti ([çıktı](run-079-head.txt)) |
| 079 | main `3ea59315…` | — | 3/3 geçti ([çıktı](run-079-main.txt)) |
| 080 | main `3ea59315…` | `READY` `EXACT` → **`RECOVERY_DATABASE_PROBE_FAILED`**, exit 1 | **2/3**; invariant testi başarısız ([çıktı](run-080-main.txt)) |
| 080 | head `abf4f3bf…` | `READY` `EXACT` `COUNTS` `demo_data=0`, exit 0 | 3/3 geçti ([çıktı](run-080-head.txt)) |

Head guard, gerçek kurulu yol üzerinden iki şema tarafında da çalışır. Main guard 080'den sonra
`demo_datasets` okuyamadığı için `COUNTS` adımında fail-closed durur (veri değiştirmez).

## Yayın ön koşulu

Production host'ta root olarak kurulu guard, slice B release'inden **önce** head guard
(`abf4f3bf…`) ile değiştirilmelidir. Bu, ayrı yetkili kök paket kurulumu ve host profili
yeniden mühürleme (`dbGuardModuleSha256`) gerektirir. Aksi halde 080 sonrası bir
`forward-recovery`/`pre-migration-abort` aşaması `RECOVERY_DATABASE_PROBE_FAILED` ile durur.
Normal deploy yolu etkilenmez. `ops/recovery-tools/bootstrap-transition` sabiti bu head guard'a
güncellendi; host kurulumu bu PR'ın kapsamında değildir ve production HOLD sürer.

## Kapsam dışı

Root gerektiren diğer `ops/tests/*-host.test.mjs` dosyaları (controller, approval, history,
emergency handoff, systemd), mühürlü tarihsel source/bootstrap durumu ister; bu yeni guest
onları karşılamaz. Bu dosyalar **NOT_RUN_HOST** olarak kalır. AMD64 eşleniği ve production
kabulü de kapsam dışıdır.

## Temizlik

İş bitince guest durduruldu ve `limactl delete` ile diski birlikte silindi; bu görevin indirdiği
Lima imaj/nerdctl önbellek dosyaları kaldırıldı. Sonuç commit mesajında ve PR açıklamasında.
