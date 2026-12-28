# Sonuçlandırma incelemesi · Yerel doğrulama

Ürün sahibinin altı kararı kabul edildi. T1, T2, E1 ve S1 ayrı pozitif yayın koşullarıdır. G ve tekrar önleme aynı yayın kapsamındadır. Bu rapor ilk yerel prova sırasındaki yayın ve ENG bekleme kararlarını belgeler. Güncel işlemler için [V3 çalışma zamanı](runtime.md) ve [MOD-007](../../../DECISIONS.md#mod-007--jobcard-ownership-and-r4-boundaries) geçerlidir.

## Ekran sözleşmesi

Yönetici mevcut “Görevi çözüme ulaştır” panelinde incelemeyi açar. Sonuç talebi, zaman veya personel değiştirme kararından ayrı, açık seçim gerektirir. Karar öncesinde kart, sorumlu, plan, mevcut beyan, sonuç ve sonraki taraf görünür. Onay ekranında fiilî saat ve bildiren gösterilir. Personel kartında teslim sorusu ve her kalemin miktarıyla saati ayrı görünür. Boş, kısmi veya bilinmeyen teslimde onaya gönderim yoktur. Görüşme, gerçek saat ve dayanakla kaydedilir. İade ve geri çekme gerekçelidir.

P01, P02 ve P14 yüzeylerinde mevcut AppShell, çekmece, form alanları, tarih seçici ve bildirim alanı korunur. Tek bir bekleyen işlem kilidi, klavye sırası, alan açıklaması, yakın hata, yenileme ve işlem sonucu geri bildirimi gerekir. Eski sürüm, eksik kanıt veya yetki kaybında yeni karar oluşturulmaz. Ağ belirsizliğinde aynı işlem kimliğiyle sonuç sorgulanır. Yedi görünümde masaüstü ve mobil kabulü ayrı kaydedilir.

## Kanıt sınırı

E1'e özel salt okunur kontrolde tek atama, açılıştaki kabul, önceki plan, kabul sırasında açılan talep ve yalnız plan ile durumu değiştiren ikinci revizyon doğrulandı. Kabulün sıfırlanması ve yeni teklif aynı işlemdeydi. Üretim satırları depoya taşınmaz. İşlem kimliği tarihsel anahtar değildir. Fiilî gerçekleşme ve sonraki ziyaretin amacı personel ve yönetici doğrulaması gerektirir.

Kaynak main d5ae4c7250d55da0f3b08b3af2cacc5218ce6a18 üzerinde 082/v5 doğrulandı. İnceleme adayı 083/v6, ENG adayı 084/v7. V5b açılmaz. İzole PostgreSQL 17 deneyiyle yetki ve restore sınırları denendi. Aday kodun kendi kabul sonuçları ayrıca değerlendirilir.

## Yerel uygulama ve kanıt

Uygulama kodu `ebdc30f74ba3625aa66ebcfde56f3870db3f253c`. Satış eşleştirme testi `8c664ba81a2f00aa57c080fd9946f1a74a6024ba` ile eklendi. [PostgreSQL kabulü](../../../server/tests/outcome-review-postgres.test.ts) yalnız sentetik veriler kullanır. Bu sonuçlar, [yayın kontrol listesinin](acceptance.md) tamamının geçtiği anlamına gelmez.

| Case | Positive result | Negative or integrity result |
|---|---|---|
| T1 | A manager requests evidence. The assignee records full physical delivery with item time and quantity. The original card reaches WAITING_APPROVAL and then COMPLETED through regular approval. | No fabricated acceptance or START. Partial quantity, another operator and a changed replay are rejected. A deferred failure rolls back the result. |
| T2 | A confirmed handover can reach ordinary approval. Prior CORRECTED history survives. | A sale and payment claim grant no delivery authority. An unknown handover can be withdrawn while disabled. The card stays NEW with no delivery marker. Two competing requests yield one winner. |
| E1 | A verifiable prior cycle can reach IN_PROGRESS with the original meeting time. Explicit release, independent visit creation, a matching independent target and a held follow-up slot are separate choices. | Missing ancestry, missing plan choice and an out-of-window time block recovery. A prospective follow-up remains held through withdrawal and revision. Only APPROVE creates it. |
| S1 | The original never-accepted meeting can reach review from DECLINED or an effectively expired OPEN offer. The operator and manager supply distinct evidence and decisions. | No inferred acceptance. A stale decision fails. JOB-010 persists expiry with its notice. An inconsistent expiry cannot authorize recovery. |
| G1–G6 | Six overdue accepted meetings enter IN_PROGRESS through the assigned operator's direct report. | No artificial change request or start. A qualifying existing request keeps its PM path. |
| Sales | S1, E1 and G each support a linked sale, a paired submission and paired approval. | Identical requests replay and another sale is rejected. |
| Prevention | Early reporting withdraws the offer. Fulfilment elsewhere requests a relationship review only. | No new offer enum. A stale tab cannot reoffer or cancel during review. A risky reset requires an explicit decision. |

### Sınırlar

- `JOB_OUTCOME_REVIEW_ENABLED` ayrı ve varsayılan kapalıdır. Açık incelemeler kapatma sonrasında okunabilir. İade, geri çekme ve özgün başarılı işlemin tekrarı korunur. Kapatma tamamlanmış bir işi geri almaz.
- Bekleyen inceleme sırasında eski kararın kanıtı değişirse tekrar doğrulama gerekir. Süre aşımını veya yeni bir atamayı sessizce eski kararın kapsamına alma. Belirsizliği gideremeyen kişi incelemeyi gerekçeyle geri çekmeli veya iade etmelidir.
- E1 için sonraki gerçek ziyaret bağımsızsa ayrı ziyaret korunur. JOB-008 zorunlu takibi yalnız onay üretir. Gelecek planın amacı belirsizken mevcut randevuyu serbest bırakma. Erken “amaç başka şekilde karşılandı” bildirimi başka bir kartı kendiliğinden bağlamaz.
- 24 saat RPO ve 4 saat RTO değişmedi. Son doğrulanmış yedek kesitinin kendi içindeki kanıt, ilişki, sahiplik ve ACL tutarlılığı zorunludur. Sonraki kayıpları belirlemek için o yedekten bağımsız bir kaynak gerekir. Son ana kadar eksiksizlik güvencesi verilmez. Belirsiz dış etkiler mutabakata kalır. Otomatik tekrar oynatma ve yeni WAL/PITR altyapısı yoktur.
- İzole provada 082 üzerinde 68 mekanik kontrol, aday 083 üzerinde 9 kayıtlı kontrol ve ayrı platform testleri yürütüldü. Adayın restore deneyi veri taşıyan legacy ve işaretli hedeflerde ACL sapmasını ve bozuk makbuzu reddetti. Ayrık çalışma rolünün üretim geçişine izin verilmedi.
- [Tarihsel R4 testi](https://github.com/emrahozcelik/servora-med/blob/948de17104b4bd6d1d442e49aea8a560d0f8bea6/ops/recovery-tools/outcome-review-contract.test.mjs) tam plan, tek kullanımlık izin, yön, nesil ve bakım engelini sentetik olarak sınar. Ayrı Linux deneyi PM aracından türetilen laboratuvar kopyasıyla yalnız dosya, kilit, profil ve fence gidiş dönüşünü sınar. Bu iki deney birlikte gerçek bir üretim aracının kuruluma hazır olduğunu kanıtlamaz.


## Yerel kabul özeti

| Koşu | Sonuç | Kanıt sınırı |
|---|---|---|
| Sunucu, dört ayrı PostgreSQL 17 veritabanı | 5.883 geçti, 8 atlandı | `8c664ba` üzerinde 476 test dosyası geçti. İlk koşudaki geçici veritabanı silme zaman aşımı temiz tekrarda oluşmadı. |
| Son test değişiklikleri | 29/29 | `d765bfd58612c1cf5aa160a552f3f4fe72e26d1f` üzerinde 27 sonuçlandırma ve 2 BR7 testi aynı koşuda geçti. Önceki toplamla örtüşür. |
| Platform | 19/19 | İki ayrı yerel PostgreSQL kümesi. |
| Web | 4.213/4.213 | 312 dosya. Paket boyutu, yerel dist ve responsive smoke kontrolleri geçti. |
| Görsel kontrol | 91/91 | Yedi görünümde 13 durum. İki açık tarayıcı sekmesinde ayrıca beş aşama izlendi. |
| R4 | 24/24 · 22/22 · 1/1 | Sırasıyla sözleşme ve PM testleri, uyarlanmış laboratuvar aracı ve izole Linux root gidiş dönüşü. |

Dört grubun ardından yalnız test ve belge değişiklikleri yapıldı. Genişletilmiş test E1'de kesin kabul saati olmayan ispatlı talebin bir mikrosaniye öncesini reddetti. Eşzamanlı iki onaydan biri başarılı oldu ve tek takip oluştu. Eski sürümün sabitlenmiş okuyucuları gerçek V6 iş ve müdahale uçlarını, yedi rapor kırılımını, takvim, uygulama içi bildirim ve Web Push durumunun JSON çıktısını okuyabildi. Açık sekme deneyi sentetik API cevapları kullanır.

Atlanan sekiz testten iki BR7 testi ayrıca açıldı. İlk denemede süper kullanıcıya ait geçici hedef bütünlük kontrolünde reddedildi. Negatif kontrol kalıcı teste alındı. Geçici hedefi kısıtlı yükleme rolüyle oluşturan iki test geçti. Özel formatlı gerçek dump ve `age` şifrelemeli tam veri kurtarmada yerel nesne deposu kullanıldı. Kalan altı test gerçek R2 ve ilgisiz CRM performans koşularıdır. Bunlar çalıştırılmadı.

Bağımsız inceleme, hosted CI, uçtan uca bildirim teslimi, hesap kapatma ve inceleme sırasında süre değişimi, tam erişilebilirlik kabulü ve R4 üretim aracının kesinti deneyi açık. Canlı geçiş kararı verilmedi.
