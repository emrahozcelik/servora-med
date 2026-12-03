# RESCUE-006/C PostgreSQL performans kanıtı

[JOB-018 ve V1 rapor sözleşmesi](../../features/intervention-operations-report.md) · [RESCUE kapanış kaydı](../../backlog/2026-12-02-rescue-006/006c-closeout.md)

## Ortam ve yöntem

- Main tabanı `3af45f3be54eb92c903bd4b6c403528d47618c5f`, PostgreSQL 17.11, Node 22.23.3, macOS arm64, `work_mem=4MB`, `jit=on`. Tek yerel süreç ve ısınmış tamponlar.
- JOB-018 ilk ve devam sayfaları 25 öğedir. 006/A referansını yeniden üreten tenant’lar 310 ve 3.100 işte aynı iş, teklif, evre ve kanıt dağılımını kullanır. Karışık tenant’lar 3.100 ve 12.400 işte eşit BUSINESS/DEMO iş sayısı taşır. Her iş için iki teklif ve C2 açılış olayı bulunur. Karışık senaryolar `REASONS`, yoğun senaryonun ek kesiti `REPEAT` kohortunu ölçer.
- 7 gün 26 Kasım–2 Aralık 2026, 31 gün 2 Kasım–2 Aralık 2026. Saat 2 Aralık 2026 12:00 UTC. Tarih kapsamı tarihsel kohortlara uygulanır. Değerlendirme anındaki canlı sayaçlar tüm ilgili tarihlerden okunur.
- Her sayfa iki ısınmanın ardından 11 seri örnekle ölçüldü. p50 medyan, p95 en yakın üst sıralama ile 11. örnek. Servis süresi Node ölçümüyle DB, satır eşleme ve imleç işlemini içerir. JSON boyutu son DTO’nun sıkıştırılmamış UTF-8 baytıdır. HTTP taşıma, auth, tarayıcı ve JSON kodlama süreleri servis ölçümünün dışındadır.
- Sayaç gerçek repository sorgusunu izler. Sayfa başına bir sorgu, sabit toplam, eşit özet ve ilk/devam sayfasında toplam 50 farklı kaynak doğrulandı. Tam olarak bu sorgu ve bağlama değerleri ayrı bir sıcak okumada `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` ile çalıştırıldı. Plan süreleri ayrı ölçümlerdir.
- [Ham değerler](measurements.json) · [JOB-018 planları](job-018-plans.json.gz) · [C3 planları](c3-plans.json.gz). Gzip dosyalarını `gzip -cd` ile JSON olarak açın.

Geçici, yalnızca loopback PostgreSQL 17 üzerinde ayrı test veritabanı ve her koşunun sahip olduğu sentetik şema kullanıldı. Çalıştırıcılar kendi şemalarını kapatır. Kaynak yönetimi [yerel test ortamı](../../operations/local-test-environment.md) ve [kaynak kurtarma politikası](../../operations/local-ci-resource-recovery.md) ile sınırlıdır.

Çalıştırıcılar, bağlantı seçenekleri ve fragment içermeyen, yerel test
ortamının ürettiği `TEST_DATABASE_URL` biçimini kabul eder.

```sh
cd server
npm run build
node --env-file=.env --import tsx scripts/benchmark-intervention-operations.ts /tmp/job-018-plans.json.gz
node --env-file=.env ../docs/evidence/rescue-005c3-tracking/benchmark.mjs /tmp/c3-plans.json.gz
```

## JOB-018 ve 006/A karşılaştırması

Önceki değerler [006/A profilinden](../../features/intervention-operations-report.md#006a-local-postgresql-profile). Aynı 31 günlük ALL / REASONS ilk sayfası karşılaştırıldı.

| İş | Plan A → C ms | Yürütme A → C ms | Shared hit A → C | JSON A → C bayt |
| --- | --- | --- | --- | --- |
| 310 | 10,64 → 10,72 | 20,59 → 21,955 | 5.134 → 5.134 | 9.358 → 9.358 |
| 3.100 | 11,39 → 10,99 | 191,33 → 196,93 | 69.647 → 69.671 | 9.381 → 9.381 |

## JOB-018 sayfalama ve kapsam

Bütün satırlarda bir SQL sorgusu ve 25 sonuç var. Pekiştirme amacıyla eski fixture’ın devam sayfası da ölçüldü. Sıcak planlarda shared disk okuması sıfırdı.

| Fixture | Sayfa | Toplam | Servis p50 / p95 ms | Plan / yürütme ms | Shared hit | Temp oku / yaz | JSON bayt |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 006A fixture 310 31d ALL | İlk | 341 | 38,80 / 45,33 | 10,72 / 21,955 | 5.134 | 0 / 0 | 9.358 |
| 006A fixture 310 31d ALL | Devam | 341 | 39,16 / 42,96 | 11,66 / 20,94 | 5.134 | 0 / 0 | 9.358 |
| 006A fixture 3100 31d ALL | İlk | 3.410 | 209,22 / 216,72 | 10,99 / 196,93 | 69.671 | 0 / 0 | 9.381 |
| 006A fixture 3100 31d ALL | Devam | 3.410 | 211,32 / 234,59 | 10,77 / 209,20 | 69.671 | 0 / 0 | 9.381 |
| mixed 3100 7d ALL | İlk | 770 | 90,21 / 93,05 | 11,38 / 78,99 | 38.674 | 0 / 0 | 9.363 |
| mixed 3100 7d ALL | Devam | 770 | 90,89 / 95,09 | 10,87 / 77,98 | 38.674 | 0 / 0 | 9.363 |
| mixed 3100 7d BUSINESS | İlk | 390 | 57,49 / 59,56 | 10,80 / 38,88 | 17.078 | 0 / 0 | 9.362 |
| mixed 3100 7d BUSINESS | Devam | 390 | 56,79 / 60,95 | 11,06 / 43,16 | 17.078 | 0 / 0 | 9.362 |
| mixed 3100 7d DEMO | İlk | 380 | 57,23 / 60,23 | 10,59 / 39,94 | 17.946 | 0 / 0 | 9.365 |
| mixed 3100 7d DEMO | Devam | 380 | 56,21 / 57,36 | 11,27 / 40,72 | 17.946 | 0 / 0 | 9.365 |
| mixed 3100 31d ALL | İlk | 3.410 | 204,24 / 209,08 | 10,98 / 198,39 | 63.874 | 0 / 0 | 9.381 |
| mixed 3100 31d ALL | Devam | 3.410 | 204,58 / 211,46 | 11,54 / 198,47 | 63.874 | 0 / 0 | 9.381 |
| mixed 3100 31d BUSINESS | İlk | 1.700 | 114,03 / 119,96 | 11,00 / 99,93 | 33.718 | 0 / 0 | 9.393 |
| mixed 3100 31d BUSINESS | Devam | 1.700 | 113,37 / 114,84 | 10,86 / 100,28 | 33.718 | 0 / 0 | 9.393 |
| mixed 3100 31d DEMO | İlk | 1.710 | 114,94 / 117,29 | 10,59 / 103,66 | 36.826 | 0 / 0 | 9.383 |
| mixed 3100 31d DEMO | Devam | 1.710 | 113,65 / 115,46 | 11,20 / 101,43 | 36.826 | 0 / 0 | 9.383 |
| mixed 12400 7d ALL | İlk | 3.080 | 318,18 / 331,25 | 10,63 / 321,11 | 210.738 | 0 / 0 | 9.386 |
| mixed 12400 7d ALL | Devam | 3.080 | 317,92 / 324,42 | 10,81 / 316,34 | 210.738 | 0 / 0 | 9.386 |
| mixed 12400 7d BUSINESS | İlk | 1.560 | 177,15 / 181,29 | 10,56 / 170,12 | 123.458 | 0 / 0 | 9.380 |
| mixed 12400 7d BUSINESS | Devam | 1.560 | 171,46 / 195,89 | 10,24 / 163,29 | 123.458 | 0 / 0 | 9.380 |
| mixed 12400 7d DEMO | İlk | 1.520 | 171,05 / 225,25 | 10,56 / 163,41 | 124.058 | 0 / 0 | 9.383 |
| mixed 12400 7d DEMO | Devam | 1.520 | 170,85 / 175,81 | 10,38 / 165,36 | 124.058 | 0 / 0 | 9.383 |
| mixed 12400 31d ALL | İlk | 13.640 | 766,96 / 809,65 | 10,08 / 818,70 | 320.178 | 3.688 / 1.620 | 9.403 |
| mixed 12400 31d ALL | Devam | 13.640 | 767,82 / 793,82 | 10,18 / 790,85 | 320.178 | 3.688 / 1.620 | 9.403 |
| mixed 12400 31d BUSINESS | İlk | 6.800 | 402,20 / 461,74 | 10,64 / 396,81 | 194.378 | 0 / 0 | 9.393 |
| mixed 12400 31d BUSINESS | Devam | 6.800 | 398,26 / 405,03 | 10,45 / 402,32 | 194.378 | 0 / 0 | 9.393 |
| mixed 12400 31d DEMO | İlk | 6.840 | 398,48 / 429,32 | 10,62 / 399,48 | 194.258 | 0 / 0 | 9.383 |
| mixed 12400 31d DEMO | Devam | 6.840 | 396,81 / 406,67 | 10,07 / 398,62 | 194.258 | 0 / 0 | 9.383 |
| mixed 12400 31d ALL REPEAT | İlk | 1.240 | 710,60 / 718,71 | 10,37 / 733,39 | 320.178 | 3.688 / 1.620 | 7.925 |
| mixed 12400 31d ALL REPEAT | Devam | 1.240 | 713,67 / 728,94 | 10,15 / 733,10 | 320.178 | 3.688 / 1.620 | 7.925 |

## Ertelenmiş C3 performans tekrarı

[005/C3 IC-04](../rescue-005c3-tracking/README.md#ic-04-performans) fixture ve örnekleme düzeni kullanıldı. Senaryolar 1.200 ve 12.000 iş için 10 öğelik ilk ve devam sayfasıdır. Her satırda 1 SQL sorgusu var.

| İş | Sayfa | Toplam | Servis p50 eski → yeni ms | Servis p95 eski → yeni ms | Plan / yürütme ms | Shared hit / read | Temp oku / yaz | JSON bayt |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1.200 | İlk | 24 | 5,58 → 5,98 | 5,95 → 6,75 | 3,12 / 3,05 | 5.137 / 0 | 0 / 0 | 8.183 |
| 1.200 | Devam | 24 | 5,34 → 5,83 | 7,00 → 6,26 | 2,68 / 2,59 | 5.137 / 0 | 0 / 0 | 8.183 |
| 12.000 | İlk | 240 | 27,18 → 25,07 | 71,41 → 26,39 | 2,97 / 23,75 | 51.739 / 0 | 0 / 0 | 8.184 |
| 12.000 | Devam | 240 | 27,48 → 24,97 | 29,53 → 26,57 | 2,54 / 24,04 | 51.739 / 0 | 0 / 0 | 8.184 |

## Bulgular ve açık risk

- 006/A eşlemesinde ilk sayfa yürütmesi 310 işte 20,59 → 21,955 ms ve 3.100 işte 191,33 → 196,93 ms. İki ölçek için yanıt boyutu birebir aynı, geçici tampon yazımı sıfır. Göreli yürütme farkları tek bir EXPLAIN örneğinden geldiği için çalışma zamanı regresyonu sonucu çıkarılamaz. 006/A ve bu main tabanı arasında JOB-018 repository ve servis kaynak farkı yok.
- 12.400 işte 31 günlük ALL sorgusunda REASONS için p95 ilk/devam 809,65/793,82 ms. REPEAT için 718,71/728,94 ms. Dört planda da 3.688 temp okuma ve 1.620 temp yazma bloğu var. Plan bunları ağırlıklı olarak geniş rapor CTE’lerinin taramalarında gösteriyor. Aynı fixture’ın 7 günlük ALL ve 31 günlük ayrı BUSINESS/DEMO koşularında temp yazımı sıfır. İlk ve devam sayfalarının aynı plan büyüklüğü, özet ve kohort parmak izinin her istekte hesaplanması ile tutarlı.
- C3’te 12.000 işte medyan yaklaşık 25 ms. Dört planda da mevcut teklif ve activity iş indeksleri kullanıldı. Her sayfa 26 bayt büyüdü. Ölçüm tabanında kapsam bilgisi ve kapsamı taşıyan imleç sözleşmesi mevcut. Önceki p95 yüksek örneği bu tek süreçli tekrarda gözlenmedi.
- Bir sonraki performans kararı için yoğun tenant dağılımını ve eşzamanlı isteklerde disk-taşma maliyetini ölçmek gerekiyor. Bu kanıt doğrudan bir indeks darboğazı göstermiyor. V1 kapanışında indeks, migration, cache veya worker değişikliği yok.

## Bağlantı doğrulaması sonrası tekrar

Bağlantı seçenekleri içeren test URL'si her iki çalıştırıcıda da PostgreSQL'e
bağlanmadan reddedildi. İzole PostgreSQL 17 üzerinde 30 JOB-018 ve 4 C3
senaryosu tekrar geçti. Her senaryonun sorgu sayısı, sonuç adedi ve JSON
boyutu ilk koşuyla eşleşti.

12.400 işlik 31 gün ALL / REASONS koşusunun ilk ve devam p95 değerleri
812,41 ve 769,81 ms. Bu iki plan ve aynı fixture'ın ALL / REPEAT planları
3.688 geçici okuma ve 1.620 geçici yazma bloğu gösterdi. C3 tekrarında
12.000 işin ilk ve devam sayfa p50 değerleri 25,70 ve 25,71 ms. Dört C3
planında da geçici G/Ç sıfırdı.

## Yerel doğrulama ve kaynak kaydı

- Server derlemesi ve benchmark betiğinin bağımsız TypeScript tip kontrolü başarılı. JOB-018 ve C1/C2/C3 odaklı PostgreSQL kabul koşusu 8 dosyada 113 test ile başarılı.
- Koşu yalnızca 006/C için açılan loopback PostgreSQL 17 örneğini ve `servora_med_test_rescue006c` veritabanını kullandı. `test:db` runner URL’si varsayılan olarak 5432 kullanır. Geçici, repoya alınmayan bir kopya 55489’u geçirerek kanonik rol, veritabanı ve migration adımlarını uyguladı.
- Kısa ömürlü sentetik şemalar koşuların sonunda temizlendi. PostgreSQL sürecini durdurma adımı yerel kaynak emekliliği HOLD kararı nedeniyle otomatik izin denetiminde reddedildi. Geçici PostgreSQL örneği, veri dizini ve bu koşuya ait yerel dosyalar HOLD kapsamında bekliyor.
