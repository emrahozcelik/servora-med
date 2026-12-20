# DEMO-RETIRE A+B kapanış kaydı

Karar: [`DECISIONS.md` DATA-001](../../../DECISIONS.md#data-001--managed-demo-data-retirement-demo-retire)
ve slice B eki (B-D1…B-D6). Araştırma ve envanter: [README](README.md) ·
[inventory](inventory.md). **Production: R1 ile yayında (2026-12-10, `a273411`; [R1 yayın kaydı](../2026-12-09-opnex-roadmap/r1-release-record.md)).** Aşağıdaki açık maddeler o tarihte kapandı.

## Teslim edilen dilimler

| Dilim | Teslim | Merge | Resulting-main CI | Kanıt |
| --- | --- | --- | --- | --- |
| Araştırma | Araştırma ve fail-closed emeklilik planı; içerik slice A ile birlikte uzlaştırıldı | [#591](https://github.com/emrahozcelik/servora-med/pull/591) kapatıldı (merge edilmedi) | — | [README](README.md) |
| A | Ürün yüzeyi ve yazma kapanışı: ekran, rota, API, `demo:dev` CLI; migration yok | [#598](https://github.com/emrahozcelik/servora-med/pull/598) → `513ad863bfd46c41b29cff766d9ab9468f32bb68` | run 47185553625: 9/9 başarılı | [Görsel kabul](../../evidence/demo-retire-a/README.md) |
| B | Şema ve veri sınıflarının kaldırılması: migration `080_demo_data_retirement`, JOB-018 `dataScope`, imleç sürüm 2 | [#606](https://github.com/emrahozcelik/servora-med/pull/606) → `8d7392ccb3a2d968ffb5d88b81374f3898642c5e` | run 47425721278: 9/9 başarılı (server-checks, dört server shard, server, web, Auth KDF smoke, release-package) | [Görsel kabul](../../evidence/demo-retire-b/README.md) · [Performans](../../evidence/demo-retire-b/performance/README.md) · [PG17 provası](../../evidence/demo-retire-b/operations/README.md) · [R4 guard host testi](../../evidence/demo-retire-b/operations/r4-host/README.md) |

#606 normal merge commit ile alındı. Exact PR head `6d2e18cb9084cb6c8c9bce5fc5c19cc5065b5657`
(hosted CI run 47420625427 yeşil) merge anında main `97ddf88273cdf0b9df4ab3c7b35f989499a65ec3`
üzerindeydi. Merge commit'in ağacı PR head ağacıyla aynı. Bağımsız ikinci inceleme: merge GO.

## Exact-main release paketi

Resulting main `8d7392ccb3a2d968ffb5d88b81374f3898642c5e`, ağaç
`62be1aa5dfdbaf3ead32d5d97486e9a58b507c0e`. CI `release-package` işi exact SHA ile paket üretti;
artifact `servora-med-release-8d7392ccb3a2d968ffb5d88b81374f3898642c5e` (id 15890782332, saklama
2026-12-18T21:30:10Z'ye kadar) indirilip çalıştırılmadan incelendi:

| Kontrol | Sonuç |
| --- | --- |
| `servora-med-8d7392c….tar.gz` SHA-256 | `aa23cfeedb6a87d5fe2ac5d5a03808fa235a87b0a1a406684b8be2dbdc019dee`; `.sha256` yan dosyasıyla aynı |
| Dosya adı ve içerik exact SHA'ya bağlı | 080 migration, `deployment-db-guard.mjs` (`abf4f3bf…`), `migration-state.mjs`, `server/package.json` ve lockfile git blob'larıyla birebir aynı |
| Migration kataloğu | Pakette 80 / git'te 80 `.sql` |
| Linux uyumu | `*.node` native modül yok |
| Paket sınırı | `ops/recovery-tools/` yok; `.env`, `.git`, AppleDouble, anahtar dosyası yok; demo modülü kalmadı |

Bu doğrulama paket bütünlüğünü kanıtlar; production kabulü veya deploy onayı değildir. Artifact
saklama süresinden sonra yayın gerekirse paket exact SHA'dan yeniden üretilmelidir.

## Açık kalan önkoşullar ve riskler

- **KAPANDI (2026-12-09) — production önkoşulu: kurulu guard ve host profili.** Guard `ops/recovery-tools/db-guard-transition` ([#651](https://github.com/emrahozcelik/servora-med/pull/651), [#654](https://github.com/emrahozcelik/servora-med/pull/654)) ile değiştirildi ve profil yeniden mühürlendi. Özgün kayıt: R4 `forward-recovery` ve
  `pre-migration-abort` aşamaları root olarak kurulu
  `/usr/local/libexec/servora-med/deployment-db-guard.mjs` dosyasını kullanır. Slice B öncesi
  guard, 080'den sonra invariant okumasında `RECOVERY_DATABASE_PROBE_FAILED` ile fail-closed durur
  ([R4 kanıtı](../../evidence/demo-retire-b/operations/r4-host/README.md)). Slice B yayınından
  önce kurulu guard slice B guard'ı (SHA-256
  `abf4f3bfe76223c405bee85938eefc4d8103225f44413f8b810948c9121d8d76`) ile değiştirilmeli ve host
  profili `dbGuardModuleSha256` için yeniden mühürlenmelidir. Bu ayrı yetkili root paket kurulumu
  ve re-seal işlemidir; bu kayıt onu yapmaz ve kapatmaz.
  ([Deploy runbook](../../operations/production-deployment.md)).
- **KAPANDI (2026-12-10) — production release ayrı karar ister.** R1 ile 080 production'da uygulandı (demo önkoşulu 0/0/0). Özgün kayıt: Production migration, deployment ve root paket
  kurulumu yapılmadı. Yayında 080 migration'ı sıfır demo önkoşulunu kendisi uygular; demo satırı
  varsa hiçbir şeyi değiştirmeden durur.
- **NOT_RUN_HOST.** Root gerektiren diğer `ops/tests/*-host.test.mjs` dosyaları tarihsel mühürlü
  fixture ister; geçici guest onları karşılamaz.
- Yerel ortam farkları (ürün hatası değil): yerel PostgreSQL loopback'te `trust` kullandığı için
  `db-auth-contract` yanlış parola aşaması yerelde başarısız, CI'da geçer. Web `duplicate-review-ui`
  F17 main'de de yerelde başarısız.
- Kanıt sınırları: Chromium emülasyonu; fiziksel cihaz, Safari/WebKit, ekran okuyucu ve kontrast
  ölçümü not run. Performans ölçümleri yerel ve sentetiktir; production SLO'su değildir.

## Kaynak emekliliği

[Kaynak kurtarma runbook'u §8](../../operations/local-ci-resource-recovery.md#8-mandatory-post-merge-resource-retirement-not-ci-cleanup)
uyarınca, resulting-main exact-SHA CI başarılı olduktan sonra (hosted mod, run 47425721278).

| Kaynak | Durum |
| --- | --- |
| Colima profilleri, Lima instance ve ek diskleri | Yok (`colima list`, `limactl list`, `limactl disk list` boş) |
| Lima guest `servora-r4-20261012` (R4 guard host testi) | Sahip yetkisiyle 2026-12-04'te `limactl stop` + `limactl delete` ile emekli; kanıt repoda |
| Lima ve Colima indirme önbellekleri (Ubuntu 24.04/26.04 imajları, nerdctl, Colima imajları) | Sahip yetkisiyle (2026-12-04) silindi; sonraki kullanımda yeniden indirilir |
| Hiçbir worktree'nin başvurmadığı, bağlantısı olmayan 6 yerel test veritabanı ve 8 sızmış `servora_auth_<hex>` fixture'ı | Sahip yetkisiyle silindi |
| Bu worktree'nin test veritabanı `servora_med_test_demoretire` | Kapanış PR'ından sonra emekli; `npm run test:db -- provision` ile yeniden üretilir |
| Dallar `feat/demo-retire`, `feat/demo-retire-b` | **HOLD**: depo merge edilmiş dalları tutuyor (otomatik silme kapalı) |
| Dal `docs/demo-retire-research` (#591, merge edilmedi) | **HOLD**: provenance |
| Bu oturumun worktree'si | **HOLD**: oturum yönetiyor; worktree/stash silme bu politikanın dışında |
| `~/.local/share/servora-med` kanıt ve recovery kökü, test dışı yerel veritabanları, `servora_auth_test` | **HOLD**: veri veya sahipliği kanıtlanmadı |
| Production | **HOLD**: dokunulmadı |
