# RESCUE-005/C — 09 C2 depolama karşılaştırması

**Karar: V1 için B** ([10](10-owner-decisions-2026-12-01.md) K-01). Bu rapor
C2/C3 uygulamasını veya bir migration'ı yetkilendirmez; ölçümler production
performans garantisi değildir.

## Adaylar ve yöntem

- **B:** mevcut `JOB_ASSIGNMENT_OFFER_OPENED.metadata.recovery`. Yazım mevcut
  activity ile aynı transaction ve tekillik okuma tarafında.
- **B′:** teklif satırında nullable `job_card_assignment_offers.recovery_context`
  JSONB. Eski satırlar NULL, backfill yok. Ayrı migration ve sahip kararı gerekir.

PostgreSQL 17.11, Apple Silicon. İki aday aynı oturumda, gerçek migration
şemasından `LIKE … INCLUDING ALL` ile alınan geçici tablolarda ölçüldü.
Sütun, CHECK ve indeksler kopyalandı. FK'ler kopyalanmadığı için bozuk
referanslar sentetik olarak sınanabildi. B′ sütunu yalnız geçici tabloya
eklendi. Katılım, mevcut 005/A SQL yardımcıları ve [02 §4](02-c2-storage-architecture.md#4-okuma-ve-yorum)
doğrulamalarıyla hesaplandı. Yalnız past-start kaynaklı müdahale için ölçüm,
o tarihteki C3-S3 önerisini (takip dışı) uyguladı; sahip bu kapsamı K-02 ile
dahil etti. Past-start üyeleri ve `role` alanı C3 IC-04 ölçümünde eklenir. Derlenmiş sunucu kodu
`00476c3` ile `8aec9c1` arasında aynı. Yöntem ve komutlar [09a](09a-storage-measurement-script.md).

## Ölçüm

Tek makinede, `VACUUM ANALYZE` ve üyelik doğrulamasından sonra
`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` çalıştırıldı. Süreler PostgreSQL
execution time, bloklar root plandaki local hit + local read toplamıdır.
İlk ve devam sayfaları 25 öğe ile sınırlı. Devam planı B'nin ilk sayfa son
anahtarını her iki adaya verir. Bu, adayların kendi cursor davranışını
karşılaştıran bir uçtan uca API testi değildir.

| Senaryo | İş / teklif / activity | Bekleyen | B / B′ üye | B / B′ ilk sayfa ms | B / B′ devam ms | B / B′ ilk sayfa blok |
| --- | --- | --- | --- | --- | --- | --- |
| Normal, 1.200 iş | 1.200 / 4.417 / 19.237 | 99 | 47 / 58 | 0,907 / 0,704 | 0,835 / 0,667 | 1.275 / 761 |
| Normal, 12.000 iş | 12.000 / 45.685 / 201.755 | 600 | 297 / 368 | 6,788 / 4,933 | 5,977 / 4,313 | 9.196 / 6.175 |
| Ağır geçmiş, 12.000 iş | 12.000 / 92.054 / 502.934 | 72 | 49 / 50 | 1,503 / 1,107 | 1,286 / 1,101 | 3.358 / 2.916 |

SQL assertion, her sentetik sınıfın üyeliğini ve ortak üyelerde aynı tam
sıralama anahtarını doğruladı. Farkların tamamı çift OPENED activity
vakalarıdır (11 / 71 / 1). B bunları UNKNOWN sayar, B′ tekil teklif
satırındaki geçerli payload ile üyelik üretebilir. Bu yüzden tüm üyelerin
sayım ve sayfa sonuçlarının birebir eşit olması beklenmez. En erken mevcut
deadline üç koşuda da aynıydı. Başka iş/kuruma ait referans, malformed UUID,
eksik çözüm alanı, boş kaynak dizisi ve bilinmeyen sürüm elendi. Eşleşen
zincir kabul edildi, değişmiş kaynaklı zincir elendi. Sonradan tarafsız
kapanan talebin daha önce kaydedilen açık JSON `null` kanıtı geçerli kaldı.

12.000 işin normal koşusunda 529 aday teklif okundu. İki plan da kanonik
teklif için mevcut organization/job/open indeksini kullandı. B, OPENED
kaydı için `job_card_activity_logs_organization_id_job_card_id_id_event_key`
indeksini 529 kez, zincir öncülü için 84 kez kullandı. Tenant ve iş indeks
koşulunda, `metadata->>'offerId'` filtredeydi. B′ bu activity okumalarını
yapmadı. Mevcut indekslerle sonuç alınması üretim ölçeğinde indeks
gereksinimini tek başına kapatmaz. Soğuk önbellek, eşzamanlı yük, üretim DTO
join'leri ve ağ/payload maliyeti ölçülmedi. IC-04 gerçek C3 sorgusuyla
tekrar ölçülür.

## Operasyon ve bütünlük

| Ölçüt | B | B′ |
| --- | --- | --- |
| Şema ve readiness | Şema değişikliği yok. Yeni v1 payload için uygulama uyumluluğu gerekir. | Nullable sütun ve readiness; deploy/restore sırası kontrol edilmeli. Rewrite/backfill planlanmaz, DDL kilidi ayrıca değerlendirilir. |
| Atomiklik ve rollback | Aynı transaction'da append; rollback kanıtı da geri alır. | Aynı transaction'da insert; rollback kanıtı da geri alır. |
| Eşzamanlılık ve tekrar | Mevcut iş kilidi, PATCH sürüm, REOFFER receipt; çift activity okumada fail-closed. | Aynı komut koruyucuları; teklif satırı bir payload taşır. Kapanış güncellemeleri alanı değiştirmemeli. |
| JSON ve referanslar | Küçük v1 şeması, en çok iki kaynak, serbest metin yok. SQL'de şekil, tenant, iş ve zincir doğrulaması. | Aynı sınırlar. CHECK metadata şeklini destekleyebilir; JSON içi referans için yine uygulama ve SQL doğrulaması gerekir. |
| Saklama ve arşiv | İşe bağlı activity; ayrı retention bulunmadı. Gelecekte activity arşivi/temizliği kanıtın kullanılabilirliğini etkiler. | İşe bağlı teklif; teklif retention veya arşivleme politikasına tabi. |
| Yedekleme ve geri yükleme | Tüm DB `pg_dump -Fc`. Eski yedekte anahtar yoksa UNKNOWN. | Aynı akış. Eski yedeğin uygun schema readiness sonrası NULL satırları UNKNOWN. |
| Demo temizliği | Activity kayıtları demo iş kapsamından silinir. | Teklif satırları aynı demo temizliği transaction'ında silinir. |
| Görünürlük | OPENED presenter `NONE`; raw metadata istemciye açılmaz. | Yeni sütun teklif DTO'suna eklenmez. |

Saklama, demo temizliği ve yedekleme sonucu kaynak denetimidir.
Restore veya demo purge deneyi yapılmadı.

## Öneri

B′ daha az blok kullanıyor ve doğal tekillik sağlıyor. Bu ölçüm
hacimlerinde B de düşük milisaniye mertebesinde kaldı ve migration
gerektirmiyor. **Öneri B.** B′ seçilirse ayrı sahip onayı ve §5/IC-14
değişikliği gerekir. Her iki aday da eksik veya bozuk kanıtta fail-closed
kalır. Sahip seçimi #562'de sabit bir kararla kayda alınmalı.

Ölçüm betiği SHA-256: `c096447f375a31e9199690654a9c65d83d675a48d6778f03930982f2262f2769`.
