# UI-009 P-08 · Geri bildirim ve onay

14 Aralık 2026 · Tasarım önerisi · Uygulama ve production HOLD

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
