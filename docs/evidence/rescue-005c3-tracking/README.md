# RESCUE-005/C3 PostgreSQL kabulü

Uygulama tabanı [C2 #568](https://github.com/emrahozcelik/servora-med/pull/568)
commit'i `aaa4932bc1be68e0a91acea60b6df4fffcb870c6`. C3, C2
doğrulayıcısını ve aktif kuyruğun üyelik ifadesini paylaşır.
Production HOLD. Arayüz kabulü C4-b kapsamındadır.

## Yerel doğrulama

- Node.js 22 ile server ve web `npm run build` başarılı.
- PostgreSQL 17 üzerinde 7 paket, 100 test başarılı. Gerçek PATCH/REOFFER ve
  `ACKNOWLEDGED_ONLY` çözümüyle CTX üyelik geçişleri doğrulandı. Ayrı
  yaşam döngüsü testleri, kanıtlı bir teklif hâlâ açık olsa bile iptal edilen
  veya geçersiz kılınan işin takipten çıktığını doğruluyor.
- Takip testleri hatalı/çoğul kanıt, yabancı referans, request sonucu ve aktör
  eşleşmesi, bir adımlık zincir, 049 rezervasyonu, tenant/cursor ayrımı,
  mikrosaniye sırası, yenileme sınırı ve gerçek Fastify rotasını kapsar.

```sh
cd server
npm run build
npm test -- --run tests/intervention-tracking.test.ts tests/intervention-tracking-postgres.test.ts tests/intervention-queue-postgres.test.ts tests/intervention-history-postgres.test.ts tests/intervention-history-races-postgres.test.ts tests/intervention-recovery-evidence.test.ts tests/intervention-recovery-evidence-postgres.test.ts
node --env-file=.env ../docs/evidence/rescue-005c3-tracking/benchmark.mjs
```

## IC-04 performans

İki sentetik tenant ayrı ayrı 1.200 ve 12.000 işe sahip. Her işte dört geçmiş
teklif ve ilgili OPENED activity var. İşlerin %10'unda güncel, yanıtlanabilir
teklif ve %2'sinde doğrulanabilir C2 kanıtı var. Müşteri ve personel alanları
gerçek DTO'dan okunuyor. İlk ve devam sayfası 10 öğeli. Her senaryoda iki
ısınma isteği ve 11 ölçüm var. Betik derlenmiş C3 servisini çağırıyor, her
istekte tek PostgreSQL sorgusu kullanıldığını ve toplamın sayfadan bağımsız
kaldığını doğruluyor ve bizzat o sorguyu `EXPLAIN (ANALYZE, BUFFERS)` ile
çalıştırıyor.

| İş | Sayfa | Takip toplamı | Servis p50 | Servis p95 | EXPLAIN yürütme | Shared buffer hit | JSON |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1.200 | İlk | 24 | 5,58 ms | 5,95 ms | 2,34 ms | 5.065 | 8.157 bayt |
| 1.200 | Devam | 24 | 5,34 ms | 7,00 ms | 2,34 ms | 5.065 | 8.157 bayt |
| 12.000 | İlk | 240 | 27,18 ms | 71,41 ms | 23,94 ms | 51.019 | 8.158 bayt |
| 12.000 | Devam | 240 | 27,48 ms | 29,53 ms | 26,99 ms | 51.019 | 8.158 bayt |

Dört plan mevcut teklif sırası ve activity iş indekslerini kullandı
(`job_card_assignment_offers_job_idx`, `job_card_activity_logs_org_job_id_key`).
Diskten okunan shared buffer ve temp yazımı sıfırdı. Müşteri ve personel
projeksiyonu SQL'de sayfa sınırından sonra yapıldı. Ölçüm tek yerel süreçte
ısınmış sentetik veriyle alındı. Soğuk cache ve eşzamanlı production yükü
ölçülmedi. Bu ölçüm için bir indeks veya migration eklenmedi.
