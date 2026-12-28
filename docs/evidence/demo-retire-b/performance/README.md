# DEMO-RETIRE/B PostgreSQL performans kanıtı

[DATA-001 slice B](../../../../DECISIONS.md#addendum--slice-b-decisions-2026-12-03) ·
[JOB-018 ve V1 rapor sözleşmesi](../../../features/intervention-operations-report.md) ·
[RESCUE-006/C kabul ölçümü](../../rescue-006c-performance/README.md) ·
[DEMO-RETIRE/B görsel kabulü](../README.md)

## Ortam ve yöntem

- Ölçüm tabanı `04b1191941de0adb15c153e3343a129f22078487` (main birleşimi), ağaç
  `b644ce7563a8a10fc6108fb232f07a1255de34d2`. 006/C kabul tabanı
  `3af45f3be54eb92c903bd4b6c403528d47618c5f`. Çalışma ağacında yalnızca iki benchmark
  aracı dosyası değişti: `server/tests/support/intervention-operations-profile.ts` ve
  `server/scripts/benchmark-intervention-operations.ts` (diff SHA-256
  `4dccbd8ce504d8d8f6a7edab22be618b8f478007c11e2167a33d0b8c662ed454`). Ürün kodu,
  migration ve 006/C kanıt dosyaları değişmedi.
- PostgreSQL 17.11 (Homebrew), Node 22.23.3, macOS arm64, `work_mem=4MB`, `jit=on`.
  Tek yerel süreç ve ısınmış tamponlar. 006/C ile aynı Node sürümü açık ikili yoluyla
  seçildi; `node` PATH'te v26 idi.
- Tek veri evreni (`DATA-001` B-D2). Eski "mixed" tenant'ın BUSINESS/DEMO ayrımı kaldırıldı;
  iş, teklif ve activity dağılımı aynı kaldı (aynı sayılar, durumlar, çapalar, oranlar).
  Eski ALL özet iş toplamı artık tek evrenin özet iş toplamıdır; detay vaka toplamları da
  değişmedi.
- Senaryolar: 006/A referansı 310 ve 3.100 işte 31 gün; eski mixed tenant 3.100 ve 12.400
  işte 7 ve 31 gün; 12.400 işte 31 gün REPEAT. 7 gün 26 Kasım–2 Aralık 2026, 31 gün
  2 Kasım–2 Aralık 2026. Saat 2 Aralık 2026 12:00 UTC.
- Her sayfa iki ısınmanın ardından 11 seri örnekle ölçüldü. p50 medyan, p95 en yakın üst
  sıralama ile 11. örnek. Servis süresi Node ölçümüyle DB, satır eşleme ve imleç işlemini
  içerir. JSON boyutu son DTO'nun sıkıştırılmamış UTF-8 baytıdır. HTTP taşıma, auth,
  tarayıcı ve JSON kodlama süreleri servis ölçümünün dışındadır.
- Sayaç gerçek repository sorgusunu izler. Sayfa başına bir sorgu, sabit toplam, eşit özet
  ve ilk/devam sayfasında toplam 50 farklı kaynak doğrulandı. Tam olarak bu sorgu ve
  bağlama değerleri ayrı bir sıcak okumada `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` ile
  çalıştırıldı. Plan süreleri ayrı ölçümlerdir.
- [Ham değerler](measurements.json) · [JOB-018 planları](job-018-plans.json.gz) ·
  [C3 planları](c3-plans.json.gz) · [JOB-018 tekrar koşusu](job-018-benchmark-repeat.log).
  Gzip dosyalarını `gzip -cd` ile JSON olarak açın.

Geçici, yalnızca loopback PostgreSQL 17 üzerinde ayrı test veritabanı ve her koşunun sahip
olduğu sentetik şema kullanıldı. Çalıştırıcılar kendi şemalarını kapatır. Kaynak yönetimi
[yerel test ortamı](../../../operations/local-test-environment.md) ve
[kaynak kurtarma politikası](../../../operations/local-ci-resource-recovery.md) ile
sınırlıdır.

Çalıştırıcılar, bağlantı seçenekleri ve fragment içermeyen, yerel test ortamının ürettiği
`TEST_DATABASE_URL` biçimini kabul eder.

```sh
cd server
npm run build
npm test -- --run tests/intervention-operations-report-postgres.test.ts
/opt/homebrew/opt/node@22/bin/node --env-file=.env --import tsx \
  scripts/benchmark-intervention-operations.ts \
  ../docs/evidence/demo-retire-b/performance/job-018-plans.json.gz
/opt/homebrew/opt/node@22/bin/node --env-file=.env \
  ../docs/evidence/rescue-005c3-tracking/benchmark.mjs \
  ../docs/evidence/demo-retire-b/performance/c3-plans.json.gz
```

C3 çalıştırıcısı `demo_datasets`, `demo_dataset_id`, `data_class` veya `dataScope`
kullanmıyordu; değişiklik gerekmedi.

## JOB-018 karşılaştırması

Her satır aynı senaryonun 006/C kabul satırıyla karşılaştırılır (eski mixed tenant için
ALL satırı). Tablodaki **Toplam**, 006/C ile aynı şekilde detay (vaka) toplamıdır. Özet iş
toplamı ayrıca doğrulandı: 7 günde 700 ve 2.800, 31 günde 3.100 ve 12.400; bunlar eski
ALL toplamlarıdır.

| Fixture | Sayfa | Toplam | Servis p50 006/C → B ms | Servis p95 006/C → B ms | Plan / yürütme 006/C → B ms | Shared hit 006/C → B | Temp oku / yaz 006/C → B | JSON 006/C → B bayt |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 006A fixture 310 31d | İlk | 341 | 38,80 → 34,38 | 45,33 → 35,97 | 10,72 / 21,96 → 9,54 / 19,36 | 5.134 → 5.131 | 0 / 0 → 0 / 0 | 9.358 → 9.332 |
| 006A fixture 310 31d | Devam | 341 | 39,16 → 31,65 | 42,96 → 38,77 | 11,66 / 20,94 → 9,32 / 20,62 | 5.134 → 5.131 | 0 / 0 → 0 / 0 | 9.358 → 9.332 |
| 006A fixture 3100 31d | İlk | 3.410 | 209,22 → 183,08 | 216,72 → 190,50 | 10,99 / 196,93 → 9,41 / 180,10 | 69.671 → 69.627 | 0 / 0 → 0 / 0 | 9.381 → 9.355 |
| 006A fixture 3100 31d | Devam | 3.410 | 211,32 → 185,19 | 234,59 → 189,20 | 10,77 / 209,20 → 9,37 / 179,09 | 69.671 → 69.627 | 0 / 0 → 0 / 0 | 9.381 → 9.355 |
| mixed 3100 7d (eski ALL) | İlk | 770 | 90,21 → 86,65 | 93,05 → 116,85 | 11,38 / 78,99 → 9,41 / 72,06 | 38.674 → 38.647 | 0 / 0 → 0 / 0 | 9.363 → 9.337 |
| mixed 3100 7d (eski ALL) | Devam | 770 | 90,89 → 81,97 | 95,09 → 85,01 | 10,87 / 77,98 → 9,37 / 69,81 | 38.674 → 38.647 | 0 / 0 → 0 / 0 | 9.363 → 9.337 |
| mixed 3100 31d (eski ALL) | İlk | 3.410 | 204,24 → 183,60 | 209,08 → 192,40 | 10,98 / 198,39 → 15,31 / 214,01 | 63.874 → 63.847 | 0 / 0 → 0 / 0 | 9.381 → 9.355 |
| mixed 3100 31d (eski ALL) | Devam | 3.410 | 204,58 → 186,27 | 211,46 → 204,02 | 11,54 / 198,47 → 9,20 / 178,84 | 63.874 → 63.847 | 0 / 0 → 0 / 0 | 9.381 → 9.355 |
| mixed 12400 7d (eski ALL) | İlk | 3.080 | 318,18 → 284,56 | 331,25 → 291,52 | 10,63 / 321,11 → 9,58 / 303,32 | 210.738 → 186.482 | 0 / 0 → 0 / 0 | 9.386 → 9.360 |
| mixed 12400 7d (eski ALL) | Devam | 3.080 | 317,92 → 281,83 | 324,42 → 289,07 | 10,81 / 316,34 → 9,39 / 290,44 | 210.738 → 186.482 | 0 / 0 → 0 / 0 | 9.386 → 9.360 |
| mixed 12400 31d (eski ALL) | İlk | 13.640 | 766,96 → 747,67 | 809,65 → 766,64 | 10,08 / 818,70 → 9,36 / 762,14 | 320.178 → 295.922 | 3.688 / 1.620 → 3.688 / 1.620 | 9.403 → 9.377 |
| mixed 12400 31d (eski ALL) | Devam | 13.640 | 767,82 → 737,29 | 793,82 → 760,76 | 10,18 / 790,85 → 9,14 / 750,53 | 320.178 → 295.922 | 3.688 / 1.620 → 3.688 / 1.620 | 9.403 → 9.377 |
| mixed 12400 31d REPEAT | İlk | 1.240 | 710,60 → 682,88 | 718,71 → 713,31 | 10,37 / 733,39 → 9,73 / 727,62 | 320.178 → 295.922 | 3.688 / 1.620 → 3.688 / 1.620 | 7.925 → 7.899 |
| mixed 12400 31d REPEAT | Devam | 1.240 | 713,67 → 708,72 | 728,94 → 718,92 | 10,15 / 733,10 → 9,64 / 728,92 | 320.178 → 295.922 | 3.688 / 1.620 → 3.688 / 1.620 | 7.925 → 7.899 |

## C3 performansı

C3 fixture ve örnekleme düzeni 006/C ile aynıdır: 1.200 ve 12.000 iş için 10 öğelik ilk ve
devam sayfası. Her satırda 1 SQL sorgusu var.

| İş | Sayfa | Toplam | Servis p50 006/C → B ms | Servis p95 006/C → B ms | Plan / yürütme 006/C → B ms | Shared hit / read 006/C → B | Temp oku / yaz 006/C → B | JSON 006/C → B bayt |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1.200 | İlk | 24 | 5,98 → 6,59 | 6,75 → 7,74 | 3,12 / 3,05 → 2,71 / 2,65 | 5.137 / 0 → 5.140 / 0 | 0 / 0 → 0 / 0 | 8.183 → 8.157 |
| 1.200 | Devam | 24 | 5,83 → 6,25 | 6,26 → 6,58 | 2,68 / 2,59 → 2,63 / 3,74 | 5.137 / 0 → 5.140 / 0 | 0 / 0 → 0 / 0 | 8.183 → 8.157 |
| 12.000 | İlk | 240 | 25,07 → 26,06 | 26,39 → 27,01 | 2,97 / 23,75 → 2,50 / 23,56 | 51.739 / 0 → 51.712 / 0 | 0 / 0 → 0 / 0 | 8.184 → 8.158 |
| 12.000 | Devam | 240 | 24,97 → 25,58 | 26,57 → 28,91 | 2,54 / 24,04 → 2,61 / 22,64 | 51.739 / 0 → 51.712 / 0 | 0 / 0 → 0 / 0 | 8.184 → 8.158 |

## CRM mükerrer kayıt kaynak taraması

080, `customers_duplicate_source_idx` (`(organization_id, id) WHERE data_class = 'BUSINESS'`)
indeksini kaldırır; predikatsız hâli mevcut benzersiz `customers_organization_id_id_key`
ile aynıdır. [`crm-source-scan.mjs`](crm-source-scan.mjs) aynı şemada ve aynı veride önce
001–079'u uygular, 079 sorgusunu (`data_class` yüklemleriyle) ölçer, ardından 080'i
uygulayıp gönderilen `DUPLICATE_SOURCE_SQL` sorgusunu ölçer. Veri: kiracı başına 40.000
müşteri (aynı biçimde ikinci bir kiracıyla), durumlar prospect/active/inactive dönüşümlü,
`LIMIT 20.001` (`DUPLICATE_LIMITS.sourceCustomers + 1`). İki ısınma ve 11 örnek; ham
değerler ve planlar [crm-source-scan.json.gz](crm-source-scan.json.gz).

| Sorgu | Satır | p50 079 → 080 ms | p95 079 → 080 ms | Yürütme 079 → 080 ms | Shared hit | Temp | Plan düğümleri | İndeks 079 → 080 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| Çapasız | 20.001 | 8,15 → 7,97 | 11,33 → 8,76 | 4,25 → 4,53 | 20.134 → 20.134 | 0 / 0 | Limit, Index Scan | `customers_duplicate_source_idx` → `customers_organization_id_id_key` |
| Çapalı | 20.001 | 8,77 → 8,25 | 10,18 → 9,80 | 4,69 → 4,77 | 20.138 → 20.138 | 0 / 0 | Limit, Result, Index Scan, Index Only Scan | `customers_duplicate_source_idx` → `customers_organization_id_id_key` |

Plan şekli ve tampon sayısı aynı kaldı; sıralama düğümü ve geçici G/Ç yok. Çalıştırıcı
satır sayısını, sıralama/temp yokluğunu ve 080 planının `customers_organization_id_id_key`
kullandığını assert eder. Mevcut CRM performans kapıları head 080 üzerinde
`CRM_DUPLICATE_PERF=1` ile geçti: `tests/crm-duplicate-register-perf.test.ts` (3 test;
20.000 inceleme, 40.000 müşteri, 1.000.000 kişi) ve
`tests/crm-duplicate-review-heads-perf.test.ts` (1 test).

```sh
cd server
/opt/homebrew/opt/node@22/bin/node --env-file=.env \
  ../docs/evidence/demo-retire-b/performance/crm-source-scan.mjs <out.json>
CRM_DUPLICATE_PERF=1 DATABASE_URL=$TEST_DATABASE_URL npm test -- --run \
  tests/crm-duplicate-register-perf.test.ts tests/crm-duplicate-review-heads-perf.test.ts
```

## Bulgular, gürültü ve bayraklar

Yerel tek süreçli ölçümlerdir; mutlak süreler makineden makineye ve koşudan koşuya değişir.
Bu kayıtta p50 farkını ±%10, p95 farkını ±%20 içinde gürültü sayıyorum; p95'te %20'den
fazla kötüleşme ayrıca bayraklandı. Plan/yürütme tek bir `EXPLAIN` örneğidir; tek başına
regresyon kanıtı değildir. Ayrı tekrar koşusunda 12.400 31d ilk sayfa p95'i 933,40 ms oldu
(kayıttaki 766,64 ms); yoğun senaryoda koşular arası varyans yüksektir.

- **p95 bayrağı:** `mixed 3100 7d` ilk sayfa p95 93,05 → 116,85 ms (+%25,6). Aynı satırda
  p50 90,21 → 86,65 ms (−%3,9), yürütme 78,99 → 72,06 ms (−%8,8) ve devam p95
  95,09 → 85,01 ms (−%10,6). p95, 11 örneğin en yükseğidir; tek örneğe dayanır ve
  regresyon sonucu çıkarılamaz, ancak eşik gereği bayraklandı. Ayrı bir tekrar koşusunda
  aynı satır p50 81,91 / p95 83,34 ms ve 38.652 shared hit verdi; bu, 116,85 ms'lik
  örneğin koşuya özgü gürültü olduğunu destekler. Diğer hiçbir p95 006/C'ye göre %20'den
  fazla kötüleşmedi; çoğu düştü.
- **Shared hit değişimleri:** 006A 310 5.134 → 5.131; 006A 3.100 69.671 → 69.627;
  mixed 3.100 7d 38.674 → 38.647; mixed 3.100 31d 63.874 → 63.847; mixed 12.400 7d
  210.738 → 186.482 (−%11,5); mixed 12.400 31d ve REPEAT 320.178 → 295.922 (−%7,6);
  C3 1.200 5.137 → 5.140 (+3); C3 12.000 51.739 → 51.712 (−27). Düşüşler sınıf
  kolonlarının, sınıf yüklemlerinin ve kapsam yükleminin kalkmasıyla uyumludur; nedensellik
  ayrıca ölçülmedi. Hiçbir satırda shared disk okuması yoktu.
- **Temp blokları:** 12.400 31d (eski ALL) ve REPEAT'ta 3.688 okuma / 1.620 yazma aynı kaldı;
  diğer bütün satırlarda 0 / 0. Değişim yok.
- **Toplamlar:** JOB-018'de 341 / 3.410 / 770 / 3.410 / 3.080 / 13.640 / 1.240 ve C3'te
  24 / 240 aynı. Özet iş toplamları (7 gün 700 ve 2.800; 31 gün 3.100 ve 12.400) eski ALL
  toplamıyla eşit doğrulandı; seeded iş sayısıyla 006A eşleşmesi de korundu.
- **JSON:** her satırda −26 bayt. Nedeni B-D3: imleç sürüm 2 kapsam öğesini taşımıyor.
  C3 imleci de aynı sözleşmeyi kullanıyor; bu bir regresyon değil, sözleşme değişikliğidir.
- **C3 plan şekli:** dört plan artık `job_card_assignment_offers_state_idx` indeksini de
  kullanıyor (006/C planlarında yoktu; liste 4–5'ten 5–6'ya çıktı). Geçici G/Ç yok;
  süreler kabul edilen aralıkta. C3 medyanları 1.200 işte +%7…+%10, 12.000 işte +%2…+%4
  aralığında; %20 eşiğinin altında.
- 12.400 işte 31 günlük senaryo ve REPEAT'ta geçici taşma 006/C'deki açık risk olarak
  aynen duruyor. Bu kanıt bir indeks, migration veya cache değişikliği önermiyor.

## Yerel doğrulama

- `cd server && npm run build` başarılı.
- `cd server && npm test -- --run tests/intervention-operations-report-postgres.test.ts`
  başarılı: 1 dosya, 11 test. Veritabanı `servora_med_test_demoretire`, migration başı
  `080_demo_data_retirement`.
- İki benchmark da bütün assertions ile geçti; plan dosyaları ve ham değerler bu dizinde.
- Kaynak: yalnızca bu worktree'nin izole loopback PostgreSQL 17 test veritabanı
  (`servora_med_test_demoretire`). Geçici sentetik şemalar koşu sonunda temizlendi.
  Yerel kaynak emekliliği HOLD.
