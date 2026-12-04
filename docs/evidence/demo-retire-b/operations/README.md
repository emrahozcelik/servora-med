# DEMO-RETIRE slice B — migration 080 operasyonel provası

Bu klasör, `080_demo_data_retirement` migration'ının gerçek deployment yolunu
(veritabanı yedeği → geri yükleme → ileri migration → değişmezlik kontrolü)
izole bir PostgreSQL 17 ortamında tekrar eden kanıt koşusunu ve ham kayıtlarını
içerir. Bu bir test değil, operasyonel bir provadır: gerçek `pg_dump`/`pg_restore`
araçları, gerçek `server/dist/db/migrate.js`, gerçek `server/dist/db/schema-check.js`
ve gerçek `ops/scripts/migration-state.mjs` okuyucusu kullanılır.

## Amaç

- Migration 080 uygulanmadan önce alınan bir yedeğin geri yüklenebildiğini,
- Geri yüklenen veritabanının 079 başlığında ve aynı iş invariant'larında olduğunu,
- 080'in gerçek migration CLI'ı ile uygulanabildiğini ve `schema-check` ile
  `COMPATIBLE` raporlandığını,
- 080 sonrası alınan yedeğin tekrar geri yüklendiğinde 080 başlığında kaldığını,
  demo şemasının (kolonlar/tablolar) bulunmadığını ve PK kümelerinin birebir
  aynı olduğunu,
- Demo satırı içeren bir veritabanında 080'in `DEMO_RETIREMENT_PRECONDITION_FAILED`
  ile fail-closed durduğunu ve hiçbir satır/kolon değiştirmediğini
  kanıtlamak.

## Ortam

| Bileşen | Değer |
| --- | --- |
| PostgreSQL sunucusu | 17.11 (Homebrew), `127.0.0.1:5432` |
| `psql` / `pg_dump` / `pg_restore` | 17.11 (Homebrew) |
| Node.js | v26.11.0 |
| Commit | `04b1191941de0adb15c153e3343a129f22078487` (`feat/demo-retire-b`) |
| Bağlantı kaynağı | `server/.env` → `TEST_DATABASE_URL` (loopback, parola içeren rol) |
| Yedek formatı | `pg_dump -Fc --no-owner --no-acl` (üretimdeki `ops/scripts/backup-postgres.sh` ile aynı) |
| Geri yükleme | `pg_restore --exit-on-error --single-transaction --no-owner --no-acl` (üretimdeki `ops/scripts/restore-rehearsal.sh` ile aynı) |
| Veritabanları | `servora_med_test_demoretire_rh_a` … `_d` (yalnızca bu koşunun oluşturduğu) |

## Çalıştırma

```bash
cd server && npm run build
cd ..
node docs/evidence/demo-retire-b/operations/rehearsal.mjs
```

Koşu sonucu `results.json` dosyasına yazılır (adım adım komut, çocuk süreç çıkış
kodu ve kısaltılmış çıktı; parola ve mutlak ev dizini yolları `<redacted>` /
`<repo>` / `<home>` / `<tmp>` ile maskelenir).

## Adım tablosu

| # | Adım | Sonuç |
| --- | --- | --- |
| 00 | Araç sürümleri, git commit, `server/.env` bağlantı kaynağı | PASS |
| 01 | Önceki yarıda kalmış koşuya ait, kendi işaretini taşıyan veritabanlarını temizle | PASS (0 artık) |
| 02 | A veritabanını oluştur | PASS |
| 03 | 001–079 migration'larını gerçek `server/dist/db/migrate-runner.js` API'si ile uygula | PASS (79 migration, head 079) |
| 04 | A'ya gerçekçi BUSINESS grafiği ekle (org, 3 kullanıcı, staff profili, müşteri, kişi, ürün, ziyaret, satış, 2 teslimat, takip, konuşma/mesaj, takvim, audit; `DEMO_DATASET_*` tarihsel audit satırları) | PASS |
| 05 | Gerçek `migration-state.mjs` ile A'yı oku | PASS (`PREFIX_WITH_PENDING`, head 079, `demo_data=0`, `organizations=1 admins=1 staff=1 customers=1 products=1 jobs=5`) |
| 06 | A'yı `pg_dump -Fc` ile yedekle | PASS |
| 07 | A yedeğini B'ye `pg_restore` ile geri yükle | PASS |
| 08 | B head 079 ve invariant çıktısı A ile aynı | PASS |
| 09 | B'yi gerçek `server/dist/db/migrate.js` ile 080'e ilerlet | PASS (`Migration applied: 080_demo_data_retirement.sql`, head 080, 80 satır, demo kolonu/tablosu yok) |
| 10 | Gerçek `server/dist/db/schema-check.js` CLI'ı | PASS (`Schema check: COMPATIBLE (catalog 080_demo_data_retirement, count 80)`) |
| 11 | 080 sonrası B'de `migration-state.mjs` | PASS (`EXACT`, head 080, `demo_data=0`, sayımlar A ile aynı) |
| 12 | 080 sonrası B'yi `pg_dump -Fc` ile yedekle | PASS |
| 13 | B yedeğini C'ye geri yükle | PASS |
| 14 | C head 080, demo kolonu/tablosu yok, invariant ve 60 tablonun PK kümeleri B ile aynı | PASS |
| 15 | D = A yedeği + 1 demo dataset + 1 DEMO kullanıcı; `demo_data=2`, head 079 | PASS |
| 16 | D'de `migrate.js` fail-closed: `DEMO_RETIREMENT_PRECONDITION_FAILED: demo_roots=1, demo_datasets=1, purge_receipts=0`; head 079, satır/kolonlar duruyor, `demo_data=2` | PASS |
| 17 | A–D veritabanlarını düşür ve hiçbirinin kalmadığını doğrula | PASS (0 kayıt) |

Özet: **18/18 adım PASS**, koşu `PASS`, `results.json` içinde 18 adım kaydı
(00–17) ve tüm kontrol maddeleri `ok: true`.

### Kaydedilen kritik çıktılar

A (079, 080 öncesi):

```text
catalog_head=080_demo_data_retirement
applied_head=079_sale_delivery_attempts_writer
pending_versions=080_demo_data_retirement
migration_status=PREFIX_WITH_PENDING
organizations=1 admins=1 staff=1 customers=1 products=1 jobs=5 demo_data=0
```

B (080 sonrası):

```text
applied_head=080_demo_data_retirement
migration_status=EXACT
organizations=1 admins=1 staff=1 customers=1 products=1 jobs=5 demo_data=0
```

D (negatif, 080 denemesi sonrası):

```text
error: DEMO_RETIREMENT_PRECONDITION_FAILED: demo_roots=1, demo_datasets=1, purge_receipts=0
applied_head=079_sale_delivery_attempts_writer
demo_data=2
```

## Kapsam dışı (bu provada kanıtlanmayanlar)

- **Şifreli üretim yedek formatı**: üretimdeki `age` ile şifreleme, manifest,
  sha256 sidecar, R2/offsite kopya ve saklama politikası burada çalıştırılmadı.
  Bu prova yalnızca düz `pg_dump -Fc` + `pg_restore` yolunu kullanır.
- **Lima R4 host testi**: bu provada değil, geçici bir Lima guest'te ayrıca
  koşturuldu: [r4-host](r4-host/README.md). Kurulu guard'ın `--hold`
  protokolü iki şema tarafında da doğrulandı; main guard'ın 080 sonrasında
  fail-closed durduğu ve host kurulumunun yayın ön koşulu olduğu orada.
  systemd/servis kimliği ve `run_release_node` izolasyonu yine kapsam dışı.
- **Gerçek systemd deploy**: `deploy-production-host.sh` çalıştırılmadı; release
  staging, sudo kimlik ayrımı, systemd unit'leri ve Caddy ACL'leri kapsam dışı.
  `migration-state.mjs` yine de deployment host ile aynı argv (release dizini
  olarak repo kökü) ve aynı ortam değişkenleriyle (`DATABASE_URL`,
  `NODE_ENV=production`) çağrıldı; ancak `servora-med` servis kullanıcısı yerine
  koşuyu yapan kullanıcı olarak çalıştı.
- **WAL/PITR, zamanlanmış yedek, backup observation**: kapsam dışı.
- **Eşzamanlı yazıcı yarışı**: 080'in `LOCK TABLE` semantiği ayrı kabul
  testinde (`server/tests/demo-data-retirement-migration-080-postgres.test.ts`)
  kanıtlanır; bu prova tek süreçli operasyonel akışı hedefler.
- **Üretim ölçeğinde veri ve süre ölçümü**: fixture küçük ve sentetiktir;
  süreler temsili değildir.

## Güvenlik notları

- Yalnızca `servora_med_test_demoretire_rh_<a|b|c|d>` adlı, bu koşunun
  oluşturduğu veritabanları kullanıldı; hepsi `try/finally` ile (hata olsa da)
  düşürüldü ve sonunda hiçbirinin kalmadığı doğrulandı.
- `servora_med`, `servora_med_test_demoretire` ve diğer paylaşılan veritabanlarına
  dokunulmadı; üretim/staging erişimi yok.
- Kaynak, migration, test veya `ops/` betikleri değiştirilmedi; yalnızca bu
  klasördeki `rehearsal.mjs` ve `results.json` eklendi.
- `results.json` parola içermez; mutlak ev dizini yolları maskelenir.
