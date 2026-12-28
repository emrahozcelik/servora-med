# UI-009 P-08 · Geri bildirim ve onay

16 Aralık 2026 · Ölçülen kapsamda kapandı · Wave 2 tamamlandı

#701, `fa96fed346730c41ac6939112733b8d502a67c26` ile main’e alındı. [Main CI](https://github.com/emrahozcelik/servora-med/actions/runs/49375656014) paketleme dahil 10/10 geçti. [P-09 tasarım incelemesi](2026-12-16-ui-009-p09-detail-sections.md) sıradaki adımdır.

## Kapanış değerlendirmesi

[PR #701](https://github.com/emrahozcelik/servora-med/pull/701) · `feat/ui-009-p08-feedback` · [Kaynak `972dc65`](https://github.com/emrahozcelik/servora-med/commit/972dc65c786f61ece9b0d3857e917732ee535fff) · [Kanıt `419feb9`](https://github.com/emrahozcelik/servora-med/commit/419feb9e89e2db24d3cf73bf463dc8733c29dd15) · Main tabanı `73202cb` · Birleşim `9f147a3` · [Nihai kanıt arşivi](../evidence/ui-009-p08/final-review/)

| Dilim | Kaynak | Kabul edilen davranış |
| --- | --- | --- |
| P-08.1 · CRM irtibat kaydı | `1194fc9` | Doğrulanmış kayıt teyidi `İlgili kişi bilgileri` başlığının yanında simge + `Kaydedildi` olarak gösterilir; tam satır başarı kutusu formu aşağı itmez. Yeni düzenlemede, kişi veya sürüm değişiminde kalkar. 409, belirsiz yazma, karşılaştırma, yetki kaybı ve birincil kişi değişikliği ayrı kalır. |
| P-08.2 · Personel önerisi | `5a25797` | Belirsiz gönderim (`Önerinin durumu` / `Durumu kontrol et`), başarısız kontrol (`Tekrar kontrol et`), açık talep yokken güvenli tekrar (`Açık öneri bulunamadı` / `Aynı öneriyi tekrar dene`, özgün `clientActionId`, içerik ve sürüm) ile kesinleşen kayıt/okuma hatası (`Öneriniz iletildi` / salt okunur `İş bilgilerini yenile`) ayrılır. P-14 şeridi, 401 `SessionReadError` + `onRevalidate` ve 403 terminal erişim durumu korunur. |
| P-08.3 · Bildirim merkezi | `94af8ac`, `634c36a`, `624438e`, `972dc65` | `identityKey` ile oturum ayrımı; başarılı temizleme makbuzu ile başarısız liste/sayaç okumaları ayrı; bilinmeyen sayaç `0` gösterilmez; toplu temizleme yenilemeye kadar kilitlenir; `Bildirim bilgilerini yenile` yalnız eksik okumaları yineler ve yeni bildirimleri korur; Popconfirm panel içinde açılır, `Vazgeç` odağı ve ilk `Escape` yalnız onu kapatır; 401/403 P-07 sözleşmesini uygular. Görüntülenen veri, sayaç, makbuz, hata ve eylemler `scopeGen` ile geçerli `visibilityKey` kapsamına bağlıdır. |
| P-08.4 · Kalıcı silme ve iş iptali | `b4eb328`, `634c36a` | İlgili kişi silme doğrulanmış kişi ve müşteri adına, `Bu işlem geri alınamaz.` uyarısına, geçmiş kısıtına ve müşteri kaydının korunmasına; iş iptali doğrulanmış iş başlığına, gece yarısını geçen planın iki tarihine, `İptal edilen iş yeniden açılamaz.` sonucuna ve zorunlu gerekçeye dayanır. `Vazgeç` → `Kalıcı olarak sil` / `İşi iptal et` sırası ve P-02 odak/Escape davranışı korunur. |

Ortak bileşenlerde yeni modal veya karar motoru oluşturulmadı: `CompactConfirmationAction`, `ConfirmationAction`, `ReasonDialog` ve `SessionReadError` genişletildi; mevcut tüketicilerin varsayılan davranışı korundu. Yeni çalışma zamanı bağımlılığı eklenmedi. P-12 istisnaları ve NAV-200 değişmedi.

### Nihai inceleme düzeltmeleri (P2-1, P2-2)

Bağımsız ürün incelemesi güncel main ile birleştirilmiş ağaçta iki yeni P2 bulgusu yeniden üretti; ikisi de `972dc65` içinde kapatıldı ve kalıcı regresyon testleriyle güvenceye alındı:

- **P2-1 (kapandı) — görünürlük kapsamı değişiminde eski DOM.** `visibilityKey` değişiminde eski liste ve sayaç pasif `useEffect` ile temizleniyordu; ilk committed DOM eski mesaj bildirimini ve rozeti gösteriyordu (`[true, false, false]`). Artık `NotificationCenter.tsx` görüntülenen listeyi, sayacı, makbuzu, hatayı, bekleyen eylem kilitlerini ve ilgili eylemleri `scopeGen` ile geçerli görünürlük kapsamına bağlar (P-07 `queryKey`/kapsam eşleştirme yaklaşımı). Kapsam değişiminde ilk committed DOM yükleme durumunu gösterir; eski öğe, rozet, hata, makbuz ve açık Popconfirm ilk DOM'da bulunmaz. Panel açık kalır, kullanıcı görünümü korunur ve odak panel içinde tutulur. Kalıcı test React `Profiler` `onRender` ile ilk committed DOM'u doğrular.
- **P2-2 (kapandı) — kapsam değişiminden sonra eski navigasyon.** `markNotificationRead` yanıtı beklenirken `messaging:true → messaging:false` geçişinde eski aktivasyon `/messages?conversation=conv-1` adresine gidiyordu. Mevcut `activationRef` ve istek nesli mekanizmaları kapsam nesliyle birleştirildi; kapsam değişiminde uçuştaki aktivasyon, dismiss, toplu temizleme (okunanları/tümünü) ve okuma devamları geçersizleşir. Gecikmiş başarılı veya başarısız sonuçlar ile 401/403 yanıtları yeni kapsamda navigasyon, eski içerik, eski hata veya eski makbuz üretmez. Yeni bir genel durum yönetimi altyapısı eklenmedi.

### Doğrulama

- **Kalıcı testler:** `notification-center.test.tsx` 56 → 67 test. P2-1 için ilk committed DOM örneklemesi; P2-2 için gecikmiş başarılı aktivasyon, başarısız aktivasyon (genel hata, 401, 403), başarılı/başarısız dismiss, başarılı/başarısız toplu temizleme ve okunanları temizleme senaryoları; ayrıca güncel main'deki PM/V3 `job.outcome_review_requested` ve `job.outcome_review_answered` bildirimlerinin render ve iş kartı navigasyonu. Yeni testlerin 10/11'i düzeltme öncesi kaynakta başarısız olur (`10 failed | 57 passed`); PM/V3 kapsam testi eski kaynakta da geçer.
- **Yerel doğrulama (Node `v22.23.4`):** `npm run build` PASS; `npm run bundle:check` PASS (110 JS chunk, tümü ≤ 500.000 byte); `npm test -- --run` **314/314 dosya, 4.358/4.358 test** PASS; P-08 tarayıcı kabulü **39/39 akış, 0 hata, 156/156 gerçek hedef, 70 ekran görüntüsü** PASS; `smoke:responsive` PASS; `smoke:c2` 116/116 kontrol, 40 yüzey PASS; P-02.4 21/21, P-03 35/35, P-04 28/28, P-06 22/22, P-07 44/44, P-07 oturum 14/14 PASS.
- **Kanıt:** `624438e` için ilk arşiv (`docs/evidence/ui-009-p08/`, 70 görüntü, `results.json`, `SHA256SUMS`) korunur; `972dc65` için ölçüm ve görüntüler `docs/evidence/ui-009-p08/final-review/` alt klasöründe ve `final-review/SHA256SUMS` içindedir. `419feb9` ürün ağacı `972dc65` ile birebir aynıdır. #701 exact-head hosted CI (`419feb9`, [koşu 49355439919](https://github.com/emrahozcelik/servora-med/actions/runs/49355439919)) 9/9 uygulanabilir kontrolle geçti (release-package atlandı, 0 hata); PR birleştirildi.
- **Ölçülmeyen sınırlar:** Fiziksel mobil/masaüstü cihazlar, kurulu Safari, fiziksel tarayıcı yakınlaştırması, sanal klavye, ekran okuyucu/yardımcı teknoloji ve canlı PostgreSQL/Fastify yetki kabulü yerel sentetik koşuda `NOT_RUN`. Kapsam değişiminin ilk DOM'u jsdom'da React Profiler ile doğrulandı; gerçek tarayıcıda eski verinin ekranda kalma süresi ayrıca ölçülmedi. #700 dokümantasyonu #701'den ayrı tutulur. Bu kapanış yeni bir yayın veya aktivasyon yetkisi vermez.

Aşağıdaki tasarım önerisi bölümü tarihsel kayıttır. Uygulama sonuçları için bu kapanış değerlendirmesi ve PR #701 kanıtları esastır.

## Amaç

Kullanıcı tek bakışta ne olduğunu, neyin belirsiz kaldığını ve sıradaki düğmenin ne yapacağını anlayabilmeli. En kritik ayrım, yanıtı kaybolmuş bir gönderim ile sunucunun kabul ettiği ancak ekranın yenileyemediği bir işlem arasında.

[UI-009 yol haritası](2026-12-12-ui-009-standardization-roadmap.md) · [P-02](2026-12-12-ui-009-p02-overlay-focus-plan.md) · [P-07](2026-12-14-ui-009-p07-screen-states.md) · [Tasarım sözleşmesi](../../DESIGN.md) · [Ürün kararları](../../DECISIONS.md)

## Önerilen sıra ve karşılaştırma

| Dilim | Mevcut ekran | Öneri ve sınır |
| --- | --- | --- |
| P-08.1 · CRM irtibat kaydı | Tam satır başarı mesajı formu aşağı itiyor. | İlgili kişi bilgileri başlığında onay simgesi ve “Kaydedildi”. Tek durum duyurusu. Yeni düzenleme başladığında, sürüm veya kişi değiştiğinde eski teyit kalkar. |
| P-08.2 · Personel önerisi, yanıt yok | “Gönderim doğrulanamadı” uyarısı var. Kontrolün ne yaptığı açık değil. | “Öneriniz ulaşmış olabilir”. Aynı iş, saat, neden ve açıklama görünür. “Durumu kontrol et” yalnız okur. Otomatik tekrar yok. |
| P-08.2 · Kontrol sonucu | Açık öneri bulunamaması başarısız gönderim sanılabilir. | “Kontrol sonucu” ve “Açık öneri bulunamadı”. Önceki öneri sonuçlanmış olabilir. Yalnız mevcut güvenli koşullarda “Aynı öneriyi tekrar dene”. |
| P-08.2 · Kayıt doğrulandı, okuma başarısız | “Öneriniz iletildi” ile yenileme uyarısı birleşiyor. Eski başlatma talimatı ve pasif eylemler görünmeye devam ediyor. | “Öneriniz iletildi” başlık olur. Son doğrulanan bilgiler ayrıca etiketlenir. “İş bilgilerini yenile” yalnız okur. Örnek ekranda kullanılamayan teklif ve başlatma eylemleri yerine kısa açıklama bulunur. |
| P-08.3 · Bildirimler | “Tümünü temizle” son adımda “Temizle” oluyor. | Okunmamışların da kişinin listesinden kalkacağını ve bağlı kayıtların korunacağını belirt. İkinci düğme yine “Tümünü temizle”. Okunanları temizleme ayrı kalır. |
| P-08.4 · İlgili kişiyi kalıcı silme | Pencere hedefi adıyla tekrarlamıyor. | Kişi adı → bağlı müşteri → geri alınamazlık → geçmiş koşulu → Vazgeç / Kalıcı olarak sil. Yalnız izinli kullanıcı ve uygun kayıt. |
| P-08.4 · İş iptali | İş ve saat arka planda. Gerekçenin kaydedileceği alanla ilişkisi zayıf. | İş adı → mevcut plan → geri alınamaz sonuç → zorunlu neden ve iş geçmişi açıklaması → Vazgeç / İşi iptal et. Yalnız örnekteki tek komut. |

Önce sınırlı bir kayıt mesajıyla yerleşimi doğrula. Ardından yanlışlıkla tekrar gönderim riski taşıyan personel önerisini ele al. Kısa onay ve kalıcı kararları ayrı değerlendir. İlk pilotta mevcut düzeni gereksiz yere değiştirmemek için bildirim, toast veya yeni modal ekleme.

## Ekran sahibi ve davranış

- [ContactManagement](../../web/src/ContactManagement.tsx) alan hatasını alanla, kaydı doğrulanmış sonucu bölümle ilişkilendirir. 409, karşılaştırma, kilitli kayıt ve belirsiz yazma uyarısı yerinde kalır. Sonuç mesajı kaybolduğunda odak gövdeye düşmemeli. Birincil kişi değişikliği ile sıradan bilgi güncellemesi ayrılır.
- [JobDetail](../../web/src/JobDetail.tsx) ve [personel önerisi](../../web/src/jobs/ChangeRequests.tsx) sonucu sunucunun makbuzuna bağlar. “İletildi” yalnız öneri için geçerlidir. Yönetici kararı, tarih değişikliği veya tamamlanma anlamına gelmez. P-14 adımları ve geçmiş korunur. Açık bilgiyi, geçmişi ve yetkili diğer eylemleri gizleme. Eski talimatı yalnız doğrulama bekleyen özel durumda askıya al.
- Öneri doğrulanamazsa ilk kontrol başarısız olduğunda “Tekrar kontrol et” yine yalnız okur. Açık talep varsa göster. İş, sürüm, kullanıcı, kurum, yetki veya görevli değişirse tekrar yazma izni verme. Mevcut uygunluk kuralı sağlanırsa yalnız açık kullanıcı eylemi özgün içerik ve `clientActionId` ile tekrar yazabilir. Kapatma, zaman aşımı, geri dönüş ve çift tıklama otomatik yazma başlatmaz.
- [NotificationCenter](../../web/src/notifications/NotificationCenter.tsx) ve `CompactConfirmationAction` kısa kararı tetikleyicinin yanında tutar. [Sunucu kapsamı](../../server/src/modules/notifications/repository.ts) alıcı, kurum ve görünür türlerle sınırlı. Yüklenmiş sayfadan toplam üretme. Başarı teyidi ile sonradan başarısız olan liste ve sayaç okumalarını ayır. Temizleme sonucunu tekrar yazdırma. Henüz bilinmeyen sayıyı sıfır gösterme.
- [ConfirmationAction](../../web/src/ui/antd/ConfirmationAction.tsx) kalıcı silme için, [JobWorkflowDialog](../../web/src/jobs/JobWorkflowDialog.tsx) içindeki mevcut gerekçe akışı iptal için kullanılır. Başlık ve kimlik doğrulanmış kayıtla aynı olmalı. Gece yarısını geçen planın iki tarihi de görünür. Plan yoksa saat üretilmez. Özel takip, satış, teslimat ve onay sonuçları kendi sözleşmelerine bağlı kalır.
- Ekran içi teyit yeterliyse ikinci bir genel bildirim yok. Kısa, karar gerektirmeyen ve sonradan bulunabilen bilgi için gerektiğinde mevcut `useAppFeedback` kullanılabilir. Kalıcı hata, güvenlik uyarısı ve kullanıcı kararı zamanla kaybolmaz. Global bildirimlerde müşteri veya personel bilgisi yer almaz. Alternatifli kararlar mevcut drawer içinde kalır. Yeni bir durum deposu, bildirim kuyruğu veya ortak karar bileşeni önerilmedi.

## Uygulama onayı sonrasındaki kabul

1. Başarı ve hata tek kez duyurulur. Renk dışında yazılı sonuç ve uygun simge bulunur. Bekleyen işlem ayrı gösterilir, yüzde uydurulmaz. Geç yanıt yanlış karta taşınmaz. Yetki kaybında P-07 geçerli.
2. Geri alınamaz kararda güvenli ilk odak, gerekçede alan odağı, Tab ve Shift+Tab çevrimi, Escape ve tetikleyiciye dönüş doğrulanır. Beklemede ikinci komut yok. Eksik neden ilk hataya odaklanır. Düğme sırası P-01, panel ve odak kuralları P-02 ile aynıdır.
3. İstek günlüğünde okuma, yazma ve tekrar sayıları doğrulanır. Başarıdan sonra okuma 503 → tekrar okuma 503 → başarı, kayıp yanıt, geç yanıt, profil değişimi ve 401/403 dahil edilir. Onay, ret ve yalnız bilgilendirme aynı yeşil başarı ifadesine dönüştürülmez.
4. Her pilot yedi AppShell modunda, klavye, uzun isim, yerel saat, azaltılmış hareket, %200 metin, dar yeniden akış, 44/88 CSS px gerçek hedefler ve WebKit ile kontrol edilir. C2 ortak sonuç hizası, P-02.4, P-07, P-03 bağlam ve P-14 gerilemeleri izlenir. Gerçek cihaz ve yardımcı teknoloji ayrıca raporlanır.

## Görsel dayanak

14 Aralık 2026 · #699 sonrası `e9d237e4a12d2025bfebd4da10d8e5227eeef6cd` · artefakt 16755352307 · Chromium 140.0.7339.186 · tr-TR · Europe/Istanbul · sentetik 13 Aralık 2026 13.00 TSİ. Yerel Playwright, paket içindeki web/dist ve [mevcut pilot verileri](../../web/scripts/ui-009-p02-pilots.mjs) ile yönetici, sistem yöneticisi ve personel görünümleri. Ek yanıtlar sentetik. Temizleme, iptal ve silme onaylanmadı.

Yerel teslimler P08.html ve P08.pdf içinde yedi senaryo × üç genişlik (320×800, 390×844 ve 1440×900), toplam 21 karşılaştırma. Solda paket görüntüsü, sağda aynı içerikten hazırlanan statik tasarım. HTML tek sütuna düştüğünde önce mevcut, sonra öneri yer alır. Görseller uygulama kabulü sağlamaz. Canlı kayıt, ürün kodu ve API değişmedi.
