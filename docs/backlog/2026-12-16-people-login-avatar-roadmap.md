# Personel, Giriş Ekranı, Profil Fotoğrafı ve Genel Bakış — Karar Özeti ve Uygulama Yol Haritası

16 Aralık 2026 · OPNEX / SERVORA-MED · PEOPLE · AUTH · UI

**Kapsam ve durum:** Bu belge; `servora-med` deposundaki mevcut personel, giriş ekranı, profil fotoğrafı (`PEOPLE-001`) ve Genel Bakış kararlarını tek yerde toplar ve ürün sahibinin 16 Aralık 2026 tarihli yeni tasarım yönü için aşamalı uygulama dilimlerini (`PL-01` → `PL-05`) tanımlar.

§1 mevcut davranışı, §2 ve §4 ise 16 Aralık 2026 tarihli ürün kararlarını gösterir. Uygulama sırası ve kabul ölçütleri §3’te yer alır. Bu belge yalnızca karar kaydıdır. Kod, veri silme, migration ve production deploy kapsam dışıdır.

**Başlangıç sürümü:** `origin/main` = `d23bd42` (PR #715 `UI-GUARD-001 phase 5`, PR #716 `UI-009 P-09` ve PR #718 `UI-GUARD-001 phase 5 realbuild` dahil).
**PR #716 hizalaması:** PR #716 (`P-09.4`) `e309382` ile main’e birleştirildi ve `web/src/StaffProfiles.tsx` detay sıralamasını güncelledi. Personel detay ekranı geliştirmeleri (`PL-02`) bu güncel düzen üzerine, `P-09.4` kazanımları korunarak uygulanır.

---

## 1. Mevcut kabul edilmiş kararlar (özet)

- **Marka ve rol dili (`PROD-001`, `Slice 04`):** Platform adı **OPNEX**; son kullanıcı arayüzünde kurulumun beyaz etiketli kimliği (**Dünya Dental** — *"İş ve operasyon yönetimi"*) gösterilir. Roller sabittir: `ADMIN` (*Sistem yöneticisi*), `MANAGER` (*Yönetici*), `STAFF` (*Personel*).
- **Kullanıcı ve personel profili ayrımı (`003_people.sql`):** `users` kimlik/oturum tablosudur; `staff_profiles` yalnızca `STAFF` için tek işlemde oluşturulur. İlk girişte `must_change_password = true` geçerlidir.
- **Yaşam döngüsü, offboarding ve geri dönülemezlik (`U3`, `U3-A` / PR #441, `R4A/R4B`, `OF-09`):** İş geçmişi olan personel kalıcı silinemez; offboarding tek işlemde açık işleri, müşterileri, ileri tarihli takvim/takipleri ve sohbetleri devredip oturumları kapatır. İşten ayrılmış (`Pasif`) `STAFF` hesabı yeniden etkinleştirilemez (`409 OFFBOARDED_STAFF_REACTIVATION_FORBIDDEN`).
- **Profil fotoğrafı (`PEOPLE-001` / PR #643, migration `081_user_avatars`):** Tüm roller için kullanıcı başına 1 adet `256×256` WebP/JPEG (≤200 KB) fotoğraf PostgreSQL `BYTEA` içinde saklanır; istemci EXIF/ICC metadata temizler, sunucu başlık doğrulaması yapar. Aynı organizasyondaki aktif kullanıcılar okuyabilir (`private, no-cache` + `ETag`). Mevcut D4 kuralına göre yalnızca kullanıcı kendisi yükleyebilir, kendisi veya `ADMIN` kaldırabilir; offboarding fotoğrafı siler.
- **Oturum ve giriş güvenliği (`SEC-001`, `MOD-002`, PR #455):** Hash'li opak `HttpOnly` cookie oturumu (`SESSION_TTL_SECONDS` ortam ayarı, varsayılan 28 800 sn / 8 saat), sabit KDF maliyetiyle hesap varlığı gizleme, `Parola Göster/Gizle` + `Caps Lock` uyarısı, `≤720px` ekranda mobil klavye taşmasını önlemek için ilk `autofocus` kapalı. Kurulum operatörü (`/operator`) müşteri oturumlarından tamamen izoledir (2 saat mutlak oturum).
- **Genel Bakış ve saha akışı (`Phase U`, `UI-007`, PR #425/#455, `JOB-007`, `REPORT-001/002`):** Rol bazlı karar merkezi (`scope: staff | management`), iki-kanallı durum etiketleri, derin bağlantılı KPI'lar, `WAITING_APPROVAL` ile takvim doluluğunun serbest kalması ve ceza puanı üretmeyen adil performans/raporlama modeli.
- **Veri hazırlığı** — `/api/users` kullanıcı kimliği, `avatarVersion` ve `lastLoginAt` sunar. `/api/staff` ayrıca profil alanları (`region`, `phone`) ve beş operasyon sayacını içerir.

---

## 2. Onaylanan yeni tasarım yönü (16 Aralık 2026)

### 2.1 Mobil giriş ekranında Dünya Dental logosunun ortalanması

- `≤720px` (mobil görünüm) kırılımında `.login-brand` ve `.dunya-dental-brand--login-hero` yatay olarak ortalanır; bu kırılımdaki mevcut `-0.25rem` `margin-inline-start` ofseti `0` yapılır (masaüstündeki `-0.75rem` ofset değişmez).
- Giriş kartının tek ekrana sığma garantisi (`390×844`), `720px` altında ilk `autofocus` yasağı, `Parola Göster/Gizle` ve `Caps Lock` bildirimi korunur.

### 2.2 Giriş ekranı — "Oturumu açık tut" (`SEC-001` uzantısı)

- **İki kademeli oturum süresi:**
  - Varsayılan (işaretsiz): yapılandırılmış `SESSION_TTL_SECONDS` süresi (varsayılan **8 saat**, 28 800 sn).
  - İşaretli (`rememberMe: true`) — `STAFF`, `MANAGER` ve `ADMIN` için girişten itibaren her zaman **7 gün (604.800 saniye)**. Etkinlik süreyi uzatmaz. Süre dolunca yeniden kimlik doğrulaması gerekir.
  - Yapılandırılmış standart süre 7 günü aşamaz. Bu üst sınır sunucu yapılandırma doğrulamasıyla korunur; böylece işaretsiz oturum hiçbir zaman işaretli oturumdan uzun olmaz.
  - Cookie yine `HttpOnly`, `Secure` (prod), `SameSite=Lax` olarak gönderilir; `localStorage`/`sessionStorage`'da oturum token'ı tutulmaz.
- **Operatör kapsam dışı:** `/operator` (`MOD-002`) 2 saatlik mutlak oturum politikası değişmez.
- **Ayarlar → Güvenlik** aktif oturum sayısını gösterir. “Diğer cihazlardan çıkış yap” mevcut oturumu korur, aynı hesabın diğer tüm oturumlarını iptal eder. Parola değişimi, sıfırlama ve işten ayrılış tüm oturumları sonlandırır.
- **Kimlik doğrulama** — Mevcut e-posta ile giriş, normalizasyon ve benzersizlik, sunucudaki parola doğrulama, ilk girişte zorunlu değişim, hız sınırı ve hesap varlığını gizleyen hata davranışı korunur. Parola yöneticileri, otomatik doldurma ve yapıştırma desteklenir. Hatırlama seçenekleri bu kontrolleri atlayamaz.

### 2.3 Giriş ekranı — "Bu cihazda hatırlanan hesap" ve personel fotoğrafı

- **Kesin güvenlik sınırı (account enumeration yasağı):** E-posta yazıldığında kimlik doğrulaması olmadan sunucudan fotoğraf veya hesap bilgisi çekilmez. `GET /api/users/:userId/avatar` yalnızca aynı organizasyondaki oturumlu aktif kullanıcılara açık kalır (`PEOPLE-001 D3`) ve `AuthService.login` sabit KDF bütçesini korur.
- “Bu cihazda hesabımı hatırla” ayrı, varsayılan kapalı bir seçimdir. Kişisel cihaz uyarısı gösterilir. Başarılı girişten sonra yalnızca e-posta saklanır. Baş harfler cihazda e-postadan türetilir. Parola, token, gerçek ad veya fotoğraf kopyası saklanmaz.
- “Farklı hesapla giriş yap” ve “Bu cihazdan kaldır” kolay erişilir. Hatırlanan hesap tek başına oturum açmaz.
- Hesap hatırlama tercihi oturumdan bağımsızdır. Normal çıkış, süre dolması, başarısız giriş, bağlantı hatası veya tek başına HTTP 401 yanıtı kayıtlı e-postayı silmez.
- “Bu cihazdan kaldır” seçildiğinde, hesap değiştirildiğinde, hatırlama seçeneği kapalıyken başarıyla giriş yapıldığında veya bu cihazda parola başarıyla değiştirildiğinde eski kaydı silin. Yeni hesabı yalnızca başarılı giriş ve açık seçimle kaydedin.
- Gerçek fotoğraf yalnızca doğrulanmış oturumda, örneğin Genel Bakış başlığında gösterilir. Her okumada sunucu doğrulaması gerekir. İşten ayrılış başka bir çevrimdışı tarayıcıdaki veriyi anında silemez. Bu nedenle giriş öncesi fotoğraf kopyası oluşturulmaz. Yerel e-posta için de uzaktan silme garantisi verilmez.

### 2.4 Yönetici personel listesi (`/staff`) ve kullanıcılar listesi (`/users`)

- **Personel listesi (`StaffDirectoryView`):**
  - **Sol kimlik bloğu:** `40px` `UserAvatar` (fotoğrafsız kullanıcılar için `userId` hash'ine sabitlenmiş 4–5 düşük kromalı mineral/nötr tonlu baş harf paleti), ad soyad, varsa `Pasif` rozeti ve alt satırda `Unvan · Bölge · Yönetici`.
  - **Sağ operasyon sinyalleri:** `GET /api/staff` yanıtında zaten gelen `counters` değerlerinden üretilen iki-kanallı kompakt rozetler: nötr `X açık`, nötr `Y onay bekliyor` ve `overdue > 0` ise Delay Amber + uyarı ikonlu `Z geciken`.
  - **Araç çubuğu** — Yetkili liste üzerinde ad/bölge araması ve yönetici/bölge filtresi sayfalamadan önce uygulanır. Filtre değişince ilk sayfaya dönülür. `MANAGER` yalnız aktif personeli, `ADMIN` seçtiği durumdaki personeli görür.
  - **Satır etkileşimi:** Mevcut tek tıklanabilir kart davranışı, klavye odak halkası ve `ServoraListPagination` korunur; mobilde yatay kaydırma olmadan tek sütunlu kart düzeni kullanılır.
- **Kullanıcılar listesi (`UserListView`):** Aynı `36–40px` `UserAvatar` bileşeni eklenerek `/staff` ve `/users` listeleri aynı görsel dile kavuşturulur.

### 2.5 Personel detay ekranı (`/staff/:id` — PR #716 `P-09.4` üzerine)

- **Kimlik başlığı kartı:** Büyük `56–64px` `UserAvatar`, ad soyad, `Aktif / Pasif` iki-kanallı durum rozeti, `Unvan · Bölge · Son giriş (lastLoginAt)`. Sağ aksiyon grubunda:
  - **Mesaj gönder** (yalnızca Mesajlar modülü açık ve kullanıcı yetkiliyse),
  - **Operasyon raporunu aç** (mevcut yetki korunur),
  - **Hesap ayarları** (yalnızca `ADMIN` için `/users/:id` çift yönlü köprüsü; `/users/:id` ekranından da ilgili personel profiline dönüş bağlantısı).
- **Operasyon özeti** — Beş sayaç sunucudan gelir. Her bağlantı aynı personel, kapsam ve dönemle açılır. PL-02 eşdeğerlik testi geçmeden yanıltıcı bağlantı yayımlanmaz.
- **P-09.4 ve UI-GUARD-001 korunumu:** Salt okunur `Profil bilgileri` özeti + `Profili düzenle` (kirli taslak ve sürüm çakışması korumalı), başlangıçta kapalı `Gizli yönetici notları` (yetkisiz kullanıcıya hiç çizilmez), `İş geçmişi` ve `Haftalık raporlar` sekmeli/yapısal akışı korunur.
- **Personel operasyon merkezi** — Kimlik ve iletişim, son giriş, sorumlu müşteriler, planlı ziyaret ve takipler, açık/geciken/onay bekleyen işler, iş geçmişi, haftalık raporlar, performans ve operasyon raporu, yetkili yönetici notları tek profilden erişilir. Özet ve ilgili liste bağlantıları kullanılır. Modül ve rol sınırları korunur, sorgu maliyeti ölçülür.

### 2.6 Profil fotoğrafı yetkisi, kadraj ve uygulama geneli yayılım (`PEOPLE-001` Rev.2)

- **D4 değişikliği** — Kişi kendi fotoğrafını yükleyebilir. Başkası adına yalnız `ADMIN` aynı organizasyondaki aktif kullanıcı için yükleyebilir. `MANAGER` yalnız kendi fotoğrafını yükler. Mevcut kaldırma yetkileri korunur. PL-03B devreye girene kadar sunucuda mevcut D4 geçerlidir.
- **İstemci kadraj kontrolü:** `web/src/settings/avatar-image.ts` şu an yalnızca tam orta kare kırpma (`center-crop`) yapar; dikey portrelerde başın üstü kesilebilmektedir. Harici kütüphane eklemeden mevcut `<canvas>` önizlemesine klavye-erişilebilir yakınlaştırma ve odak kaydırma (ör. üst / orta / alt veya X-Y kaydırıcı) eklenmelidir.
- **Yüzey yayılımı:** `UserAvatar` (`24–32px`) şu ekranlara da eklenir:
  - **Raporlar → Personel (`StaffPerformanceTable`)**
  - **Genel Bakış (`OverviewPage`)** karşılama başlığı ve sorumlu personel satırları
  - **İş Kartı detay / liste** atanan personel satırı (mevcut DTO'da `avatarVersion` yoksa dar read genişletmesiyle)

---

## 3. Aşamalı uygulama sırası (dikey dilimler)

Her dilim ayrı PR, bağımsız inceleme ve son commit üzerinde başarılı Hosted CI gerektirir. Görsel değişikliklerde P-01 eylem sırası, P-04 listeler, P-08 geri bildirim, P-09 detay hiyerarşisi ve UI-GUARD-001 uygulanır. Ortak bileşenleri kullanın. Yedi AppShell görünümünde önce/sonra kanıtı alın. Giriş ekranını ayrıca mobil ve masaüstünde sınayın. UI-003 kapsamında klavye, odak, uzun metin, taşma ve erişilebilirlik durumlarını belgeleyin.

### PL-01 · Mobil giriş logo ortalaması + Personel ve Kullanıcı listeleri tasarımı

- **Kapsam (sadece web, sıfır migration):**
  - `web/src/styles.css`: `≤720px` mobil kırılımda `.login-brand` ve `.dunya-dental-brand--login-hero` yatay ortalanır; `390×844` tek ekran sığma ve `autofocus` kuralı korunur.
  - `web/src/StaffProfiles.tsx` (`StaffDirectoryView`): Mevcut API'den gelen `avatarVersion`, `region` ve `counters` alanları satır/kart tasarımına eklenir; fotoğrafsız personel için düşük kromalı sabit baş harf tonları (`UserAvatar.tsx`) uygulanır. PL-D1 arama ve filtrelerini ekleyin. Ortak avatarın diğer ekranlardaki görünümünü regresyon testine alın.
  - `web/src/UserManagement.tsx` (`UserListView`): Kullanıcı satırlarına `UserAvatar` eklenir.
- **Kabul kriterleri:** `web` build + testler + `UI-003` (320, 390, 768, 1440 px, %200 metin, %400 reflow, reduced motion; Chromium + WebKit). PR #716 ile güncellenen detay ekranı (`StaffProfileEditView`) bu dilimde değiştirilmez.

### PL-02 · Personel detay ekranı kimlik kartı, sayaçlar ve `ADMIN` köprüsü

- **Ön koşul (karşılandı):** PR #716 (`UI-009 P-09.4`) `e309382` ile main’e birleştirildi. PL-02 onun güncel `StaffProfiles.tsx` düzeni üzerine inşa edilir.
- **Kapsam** — Web ve gerektiğinde sunucu okuma filtreleri. Önce mevcut liste sözleşmesini doğrulayın.
  - Üst kimlik kartı: `UserAvatar` (`large`), `Aktif / Pasif` rozeti, `Unvan · Bölge · Son giriş (lastLoginAt)`, aksiyon düğmeleri (`Mesaj gönder` modül yetkisine bağlı, `Operasyon raporunu aç`, `ADMIN` için `/users/:id` `Hesap ayarları` bağlantısı).
  - `/users/:id` ekranına `STAFF` kullanıcılar için ilgili `/staff/:id` profil bağlantısı eklenir.
  - §2.5’teki operasyon merkezini mevcut veri kaynaklarına bağlayın. İş listesinden geri dönüldüğünde seçilen personel, sekme, filtreler ve sayfa korunur.
  - Her sayaçta `assignedTo` ve organizasyon kapsamını koruyun. “Açık işler” yalnız NEW, ACCEPTED ve IN_PROGRESS içerir. Beş durumlu `active` bunun yerine kullanılamaz. Onay ve düzeltme için sırasıyla WAITING_APPROVAL ve REVISION_REQUESTED kullanılır.
  - “Bu ay tamamlandı” için COMPLETED, raporun üretken iş kapsamı ve organizasyon saat dilimindeki `manager_approved_at` ay aralığı uygulanır. Son teslim tarihi filtresi kullanılamaz. Geciken işler sunucudaki aynı gecikme kuralını izler.
  - Aynı veri ve referans anında beş sayaç için toplamı ve tüm sayfalardaki kayıt kimliklerini karşılaştırın. Ay sınırı, farklı personel, pasif profil, haftalık rapor, yetki ve modül kapsamlarını sınayın. Eksik filtreleri sunucuda tamamlayın.
  - `P-09.4` (salt okunur özet + `Profili düzenle` + kapalı gizli notlar) ve `UI-GUARD-001` taslak koruması eksiksiz korunur.
- **Kabul kriterleri:** `web` build + testler + `UI-003` 7 görünüm + rol sınırları (`ADMIN`, `MANAGER`, `STAFF`, pasif personel, uzun metin, kirli taslak).

### PL-03A · Kadraj ve avatar gösterimi

- §2.6’daki klavyeyle kullanılabilir kadraj ve yetkili yüzeyleri mevcut yükleme yetkisiyle uygulayın. Avatar silindiğinde eski görsel tekrar gösterilmemeli. Chromium ve WebKit üzerinde gerçek API ile doğrulayın.

### PL-03B · ADMIN yükleme yetkisi

- `UserDetailView` ve personel detayına yükleme/değiştirme ekleyin. Sunucuda hedef organizasyonu ve aktifliği kilit sonrasında doğrulayın. Yetkisiz ve organizasyonlar arası yüklemeleri reddedin. İlk yükleme bilgilendirmesini koruyun.
- `USER_AVATAR_SET` kaydında `actor_user_id` ile `subject_id` ayrılır. İşten ayrılma ile eşzamanlı yükleme silinen fotoğrafı geri getiremez.
- **Kabul kriterleri:** `server` build + PostgreSQL 17 avatar/yetki/yarış/audit testleri + `web` build/test + Chromium & WebKit gerçek tarayıcı → API kanıtı.

### PL-04 · `SEC-001` Rev.2 — "Oturumu açık tut" (`rememberMe`) ve aktif oturum yönetimi

- **Karar** — PL-D3 tüm uygulama rolleri için kabul edildi. Operatör izolasyonu korunur.
- **Kapsam (server + web; `sessions` tablosu `expires_at` zaten mevcut olduğundan yeni sütun yalnız hareketsizlik takibi veya oturum türü ayrımı istenirse değerlendirilir):**
  - `POST /api/auth/login`: İsteğe bağlı `rememberMe?: boolean` (varsayılan `false`).
    - `false`: yapılandırılmış `SESSION_TTL_SECONDS` (varsayılan 8 saat). Değer 604.800 saniyeyi aşarsa sunucu başlangıçta reddeder; bu sınır test edilir.
    - `true` için üç uygulama rolünde mutlak 7 gün. Cookie `Max-Age` ve sunucu son kullanma zamanı eşleşir. Süre sınırının hemen öncesi ve sınır anı test edilir.
  - `/operator` (`/api/operator`) 2 saatlik mutlak oturum sözleşmesine dokunulmaz (`MOD-002`).
  - Ayarlar → Güvenlik bölümünde §2.2 akışını ortak onay bileşeniyle uygulayın. Mevcut oturumu kimliğiyle hariç tutan sunucu işlemini doğrulayın. İptal edilmiş veya süresi dolmuş oturumları saymayın.
  - `LoginScreen` (`web/src/App.tsx`): Parola alanının altında erişilebilir **"Oturumu açık tut"** onay kutusu (varsayılan işaretsiz, ≥44×44 px hedef).
- **Kabul kriterleri:** `server` build + PostgreSQL 17 oturum süresi, rol üst sınırı, cookie `Max-Age`, diğer oturumları iptal, parola değişimi/offboarding iptali ve operatör izolasyon testleri + `web` build/test + `UI-003` (320, 390, 768, 1440 px).

### PL-05 · Giriş ekranı — "Bu cihazda hatırlanan hesap" (opt-in yerel önizleme)

- **Ön koşul:** `PL-04` tamamlandıktan sonra; güvenlik sınırı (`SEC-001` & `PEOPLE-001 D3`) korunarak.
- **Kapsam (sadece web; sunucuda kimlik doğrulamasız avatar veya hesap sorgusu AÇILMAZ):**
- §2.3’teki her koruma ve silme koşulunu ayrı test edin. Özellikle çıkıştan sonra sayfa yenilendiğinde `/api/auth/me` 401 dönse bile e-posta korunmalı. Seçim kapalıyken başarısız giriş mevcut kaydı korumalı, başarılı giriş silmeli. Hesap değişiminde önceki e-posta yeni kullanıcıya gösterilmemeli.
- **Kabul kriterleri:** `web` build + testler (account enumeration yokluğu, yerel kayıt temizleme, depolama hatasında fail-safe normal giriş formuna düşme, çıkış/farklı kullanıcı geçişi) + `UI-003` masaüstü ve mobil (`390×844` tek ekran sığma + ortalanmış logo).

---

## 4. Ürün sahibinin 16 Aralık 2026 kararları

| ID | Kabul edilen kapsam |
| --- | --- |
| PL-D1 | Yetkili personel listesini istemcide, sayfalamadan önce süz. |
| PL-D2 | Fotoğraf yükleme hakkı kişinin kendisine ve ADMIN’e ait. |
| PL-D3 | Oturumu açık tut seçilirse tüm uygulama kullanıcıları için her zaman 7 gün, aksi halde yapılandırılmış standart süre (varsayılan 8 saat, en fazla 7 gün). Operatör 2 saat. |
| PL-D4 | Ayrı ve kapalı hesap hatırlama seçeneği. Gerçek fotoğraf yalnız doğrulanmış oturumda. |
| PL-D5 | Ayrılan personelin kişisel bilgilerini sil, geçmiş iş bağlantılarını kalıcı koru. |

### PL-D5 · İşten ayrılış ve geçmiş kayıtlar

17 Aralık 2026 · Ürün sahibi altı kararı kabul etti. [U3-A ve PEOPLE-002 ek kararları](../../DECISIONS.md) hedef davranışı, [envanter ve saklama tablosu](2026-12-16-pl-d5-data-inventory.md) uygulama öncesi koşulları tanımlar. #728 envanteri teslim etti. Yeni ayrılış işlemi ve eski hesapların salt okunur etki raporu ayrı değişikliklerle ana dala girdi.

| Karar | Uygulama sınırı |
| --- | --- |
| PL-D5.1 | Ayrılan kişi yeni iş alamaz. Geçmişte sabit kod görünür. Gerçek ad için belgelenmiş gerekçe, geçerli süre ve özel ADMIN yetkisi birlikte gerekir. Gerekçe veya süre bittiğinde kimlik bağı kaldırılır. |
| PL-D5.2 | Açık sorumlulukların devri ve profil temizliği tek işlemde tamamlanır. Parola, oturum, cihaz ve bekleyen gönderimler kullanılamaz. Hata tüm değişiklikleri geri alır. |
| PL-D5.3 | U3-A’nın süresiz adres rezervasyonu değişti. Başarılı ayrılıştan sonra ADMIN adresi yeni bir kimliğe tahsis edebilir. Geri dönen kişi de yeni hesap alır. Eski hesap kapalı kalır. Geçmiş, yetki ve mesajlar aktarılmaz. |
| PL-D5.4 | Müşteri görüşmeleri, iş, satış, teslimat, takvim, onay, haftalık rapor ve performans geçmişi korunur. Mesaj, gizli not, konum ve bildirimler ayrı saklama kurallarına tabidir. |
| PL-D5.5 | Önceden pasif STAFF için önce kişisel veri içermeyen salt okunur etki raporu ve deneme çalışması hazırlanır. Tek seferlik temizlik sonuç incelemesi ve ayrı uygulama onayı gerektirir. |
| PL-D5.6 | Yetkili ADMIN ayrılışı başlatır. Arşiv erişimi ayrıca yetkilendirilir ve kayda alınır. Kurum saklama sorumlusunu belirler. Sistem operatörü yedekleme ve geri yüklemeyi yürütür. |

#### Uygulama ve yetki doğrulaması · 17 Aralık 2026

- #738 ve #739 yeni ayrılışların profil, erişim ve adres rezervasyonu kurallarını uyguladı. [#747](https://github.com/emrahozcelik/servora-med/pull/747) ile okunabilir adres ayrılış sırasında kaldırılıyor. Aynı kurumun yetkili ADMIN kullanıcısı adresi yeni bir kimliğe tahsis edebiliyor. [BR7 kurtarma kaydı](../operations/backup-recovery/br7-restore-cli.md) geri yükleme sırasında bu değişiklikleri doğruluyor.
- [#748](https://github.com/emrahozcelik/servora-med/pull/748) eski pasif hesaplar için [salt okunur etki raporunu](2026-12-16-pl-d5-data-inventory.md#pl-d55-local-impact-report) ekledi. Sentetik verilerle yapılan denemede iş toplamları değişmedi ve hiçbir adres serbest kalmadı. Üretim sorgusu ve tek seferlik temizlik için ayrı onay gerekir.
- PL-D5.6 için [PostgreSQL kabul testleri](../../server/tests/staff-offboarding-postgres.test.ts) aynı kurumun aktif ADMIN kullanıcısını, yetki kaybını ve kurum sınırını denetler. Ayrılış olayında işlemi yapan kişi, zaman ve gerekçe bulunur. Yeni ayrılış sonrasında ADMIN ve MANAGER personel detayı ile performans raporunda aynı sabit kodu görür.
- Gerçek ad eşleştirmesi kapalıdır. Kurum saklama sorumlusunu ve varsa istisnanın gerekçesi ile son tarihini belirlemeden eşleştirme tutulmaz. İstisna istenirse özel ADMIN erişimi, erişim kaydı ve süresi dolan eşleştirmenin kaldırılması ayrıca uygulanıp test edilmelidir. Kurtarma kayıtlarının işletiminden sistem operatörü sorumludur.

**Teslim sırası.** Kararlar ve envanter ilk belge PR’ında yer alır. Yeni ayrılışlar ayrı uygulama PR’ında izole PostgreSQL 17 ve sentetik verilerle sınanır. Geçmiş ve geri yükleme kanıtları envanterdeki kabul koşullarını karşılamalıdır. Önceden ayrılanların etki raporu ayrı incelemeye girer. Yeni modül veya teknik anahtar eklenmez. Üretim sorgusu, toplu temizlik ve dağıtım bu kapsamın dışındadır.

### PL-D6 · Saklama süreleri

18 Aralık 2026 — [S1–S7 karar taslağı](2026-12-18-pl-d6-retention.md) [#763](https://github.com/emrahozcelik/servora-med/pull/763) ile ana dala girdi. Ürün sahibi [yetkilendirme modelini](../../DECISIONS.md#pl-d6--retention-authority-and-archive-access) onayladı. Kurumun belirlediği ADMIN saklama ve istisna kararlarından, sistem operatörü yedekleme ve geri yüklemeden sorumlu. Geçmişte sabit kod gösterilir. Kimseye özel arşiv erişimi verilmez. Kurumun süreleri, istisnaları ve sorumlu atamalarını doğrulaması ve hukuki değerlendirme bekleniyor. Otomatik temizlik etkinleştirilmedi.

## 5. Ajan teslim kaydı ve başvuru belgeleri

16 Aralık 2026 — PL-01 (#720), PL-02 (#722), PL-03A (#726), PL-03B (#728), PL-04 (#729) ve PL-05 (#731) ana dala girdi. #728 ile PL-D5 [veri envanterinin](2026-12-16-pl-d5-data-inventory.md) ilk sürümü teslim edildi.

18 Aralık 2026 — [#755](https://github.com/emrahozcelik/servora-med/pull/755) ile §4’teki PL-D5.6 yetki ve sabit kod testleri ana dala girdi. Bağımsız inceleme `602e8fa2` için GO verdi ve [11 zorunlu kontrol](https://github.com/emrahozcelik/servora-med/actions/runs/50146513258) geçti. Birleşim commit’i `c6427537`.

**PL-05 · AppShell karşılaştırması · 18 Aralık 2026**

- #731 öncesi `d31c2a86` ve birleşim `1b27a2b2` için `vite build` ile derlenen uygulamada `/staff` rotası aynı sentetik verilerle sınandı. Chrome 159 ve WebKit 26.0 üzerinde ADMIN için 320×800, 390×844, 768×1024, 1440×900, %200 metin, 320×225 yeniden akış eşdeğeri ve azaltılmış hareket ayarı kullanıldı.
- Her iki sürümde yatay taşma, hedef alanı, klavyeyle sayfalama ve pasif personel filtresi kontrolleri geçti. ADMIN ve MANAGER ayrıntıdan listeye dönebildi. Tarayıcı başına yedi temel görünüm ve üç ek durum için alınan 20 önce/sonra PNG çiftinin SHA-256 özetleri eşleşti. Kanıt tek rotayla sınırlı. Fiziksel cihaz ve ekran okuyucu kabulü bu karşılaştırmaya dahil değil.

**Açık işler**

- Kurumdan doğrulanmamış saklama süreleri, varsa istisnaların gerekçeleri ve bitiş tarihleri ile sorumlu atamaları bekleniyor. Gerçek ad eşleştirmesi kapalı kalıyor.
- Eski pasif hesaplar için yalnızca sentetik deneme yapıldı. Üretim sorgusu, tek seferlik temizlik ve dağıtım ayrı onay gerektiriyor.

### Bağımsız inceleme kayıtları

- **[PR #731](https://github.com/emrahozcelik/servora-med/pull/731) · PL-05 · 16 Aralık 2026 · GO / ONAYLANDI**
  - `feat/pl-05-remembered-account` dalının `27b7c4d47d10de926e0631f6e31b47b520a65dc8` commit’inde [11 zorunlu kontrol](https://github.com/emrahozcelik/servora-med/actions/runs/49893403107) geçti. Birleşim commit’i `1b27a2b2c8b4c82ee21ae7223fb0b6db768560ca`.
  - İnceleme, açık seçimle başarılı girişten sonra yalnızca e-postanın saklandığını ve baş harflerin cihazda üretildiğini doğruladı. Giriş öncesinde hesap veya fotoğraf sorgusu yapılmıyor.
  - Çıkış, süre sonu ve başarısız giriş kaydı koruyor. Hesap değiştirme, açık kaldırma, seçim kapalıyken başarılı giriş ve cihazda başarılı parola değişimi kaydı temizliyor. Sekmeler arası değişim ve depolama hataları da doğrulandı.
  - Chromium ve WebKit’te 320, 390, 768 ve 1440 px genişliklerde iki giriş görünümü de tek ekrana sığdı. Oturum ve hesap tercihleri birbirinden bağımsız ve varsayılan olarak kapalı.

- **[PR #729](https://github.com/emrahozcelik/servora-med/pull/729) · PL-04 · 16 Aralık 2026 · GO / ONAYLANDI**
  - İlk incelemede Web Push yeniden giriş testinin varsayılan oturum tercihini doğrulamadığı görüldü. `d5c4183d4eec0e5dbf36d6445189a053d69a35a6` ile beklentiye `rememberMe: false` eklendi. [11 zorunlu kontrol](https://github.com/emrahozcelik/servora-med/actions/runs/49887617752) geçti. Birleşim commit’i `d31c2a86c09cdacf17c3c7693c43bd223965db29`.
  - Bağımsız inceleme mutlak oturum sürelerini, operatör izolasyonunu ve eşzamanlı iptalde mevcut oturumun korunmasını doğruladı. Giriş logosu dört genişlikte ortalandı. Oturum seçeneğinden süre metni kaldırıldı.
  - İsteğe bağlı takip konusu olarak Güvenlik ekranında oturum sayısı okunurken dönen 401 yanıtının ortak oturum hatası bileşeniyle gösterilmesi değerlendirilebilir.

- **[PR #728](https://github.com/emrahozcelik/servora-med/pull/728) · PL-03B · 16 Aralık 2026 · GO / ONAYLANDI**
  - `feat/pl-03b-admin-avatar` dalının `0d0a4e59425568fd2b0f30a42f0580d5552c3d0e` commit’inde [11 zorunlu kontrol](https://github.com/emrahozcelik/servora-med/actions/runs/49878381221) geçti. Birleşim commit’i `4740d4a717b46e128afaddf88e05bb9dce99c746`.
  - Bağımsız inceleme ADMIN yetkisini, organizasyon sınırını, kilit sonrası aktiflik kontrolünü, denetim kaydında aktör ve hedef ayrımını, ortak AvatarEditor bileşenini, taslak korumasını ve PL-D5 envanterini doğruladı. PL-D5 veri temizliği ayrı iş olarak kaldı.
  - İki engelleyici olmayan takip konusu var. Personel detayında fotoğraf üst bileşenden gelir. Gecikmeli güncelleme senaryosu, profil taslağı korunarak sınanmalı. Yükleme sırasında `409 USER_INACTIVE` dönerse dosya seçici güncel kullanıcı bilgisi gelene kadar açık kalabilir.

- **[PR #726](https://github.com/emrahozcelik/servora-med/pull/726) · PL-03A · 16 Aralık 2026 · GO / ONAYLANDI**
  - `feat/pl-03a-avatar-crop` dalının `cca60d49d846b2f1a2c58675c99027d539254831` commit’inde [11 zorunlu kontrol](https://github.com/emrahozcelik/servora-med/actions/runs/49871028378) geçti. Birleşim commit’i `97d288e9006c390729c875bb02010a1ac58f2f82`.
  - Bağımsız inceleme klavye ile kadrajı, ön izleme ile gönderilen baytların eşitliğini, gezinme korumasını, dört yüzeyde baş harflere dönüşü ve eski rapor istemcilerinin uyumluluğunu doğruladı.
  - #728 incelemesinde üç önerinin uygulandığı doğrulandı. Ön izleme URL’si korumalı oluşturuluyor, elle merkeze dönüşte sıfırlama düğmesi pasifleşiyor ve atama teklifinin kullanılmayan avatar alanı kaldırıldı.

- **PR #722 (`PEOPLE-002 PL-02` · `feat/pl-02-staff-profile`, head `dad385ebca07f4fa5665b3bc674c980d50e07c11`) — 16 Aralık 2026:**
  - **Durum:** `CHANGES_REQUESTED / CI_WEB_FAILED` (kod, yetki ve PostgreSQL sayaç eşitliği doğru; Hosted CI `web` işi düzeltme gerektiriyor).
  - **Doğrulanan alanlar:** `productiveWorkOnly` (`type <> 'WEEKLY_REPORT'`) ortak SQL koruması ve `openWork` / `completedThisMonth` filtrelerinin `STAFF_SUMMARY_SQL` ile birebir eşitliği (`staff-workload-parity-postgres.test.ts`), `overdue=true` yalnızca `status=active` sınırı (`workspace-query.ts`), `UserDetailView` ↔ `StaffProfileEditView` çift yönlü `ADMIN` bağlantısı, `MessagingPage` sunucu alıcı listesi doğrulaması, `CalendarPage` `STAFF` rol kilidi ile `missingAssignee` koruması ve `StaffJobHistory` / `StaffWeeklyReportHistory` URL konumlarının `UI-GUARD-001` (`samePathname`) ile korunumu.
  - **Engelleyici CI bulgusu:** Hosted CI koşusu `49820719409` içinde `web` işi (`job/153502031347`) `web/tests/filter-sheet.test.tsx` (`uses the workflow presentation labels in compact status filters`) testinde başarısız oldu; `JobStatusOptions()` içine eklenen `openWork` ve `completedThisMonth` seçenekleri beklenen 10 durum yerine 12 seçenek üretiyor.
  - **Engelleyici olmayan cilalar:** `.staff-operations .counter-grid > div:focus-within` için `var(--focus-width) solid var(--focus)` (`:has(:focus-visible)`) ve iç bağlantıda `outline: none` hizalaması; `CalendarPage` üzerindeki `useRegisterPageCreateAction` tetikleyicisine `missingAssignee` devre dışı koşulunun eklenmesi.
  - **Birleştirme sırası:** Önce taban PR #720 `main` dalına birleştirilmeli; ardından PR #722 hedefi `main` olarak güncellenip `filter-sheet.test.tsx` uyuşmazlığı giderilmeli ve son head üzerinde Hosted CI yeniden doğrulanmalıdır.

- **PR #720 (`PEOPLE-002 PL-01` · `feat/pl-01-staff-directory`, head `b81bbabf76e79ef22956e5c2f96fd0fa50302e78`) — 16 Aralık 2026:**
  - **Durum:** `GO / ONAYLANDI` (`MERGEABLE / CLEAN`, Hosted CI koşusu `49815159482` tüm zorunlu kontroller `SUCCESS`, güncel `origin/main` `1a07eaa3` ile çakışmasız).
  - **Doğrulanan alanlar:** Sayfalama öncesi istemci arama/bölge/yönetici filtrelemesi ve yenileme sonrası bayat seçenek mutabakatı (`activeRegion` / `activeManager`), `ADMIN`-only durum filtresi, `UserAvatar` deterministik ton paleti ve `userId` olmayan yüzeylerin korunumu, iki-kanallı `.staff-late` uyarısı, `3px` (`--focus`) klavye odak halkası ve `≤720px` mobil giriş logo ortalaması.

### Dayanak PR’lar

- Giriş ekranı, Genel Bakış ve UI/UX denetimi: #425, #449, #455, #456, #457
- Ayrılan personelin yeniden etkinleştirilememesi (`U3-A`): #441
- Profil fotoğrafı sözleşmesi ve uygulaması (`PEOPLE-001`): #643
- Personel detay hiyerarşisi (`UI-009 P-09`): #716
- Takvim doluluğu ve değişiklik talebi akışları: `DECISIONS.md` `JOB-007`, `JOB-010`, `JOB-014`

### Başvuru belgeleri

- `DECISIONS.md` (`UI-001`–`UI-010`, `SEC-001`, `PROD-001`, `U3-A`, `PEOPLE-001`, `JOB-007`, `REPORT-001/002`, `MOD-002`)
- `DESIGN.md` (`Screen principles and screen types`, `Pattern catalog`)
- `docs/features/staff-avatar.md` (`PEOPLE-001`)
- `docs/features/staff-offboarding-actor-recovery.md` (`OF-09`)
- `docs/superpowers/specs/2026-07-12-users-staff-profiles-design.md` (`Slice 04`)
- `docs/superpowers/specs/2026-07-25-phase-u-servora-workspace-design.md` (`Phase U`)
- `web/src/App.tsx`, `web/src/StaffProfiles.tsx`, `web/src/UserManagement.tsx`, `web/src/overview/OverviewPage.tsx`, `web/src/settings/SettingsPages.tsx`, `web/src/ui/antd/UserAvatar.tsx`
- `server/src/modules/auth/service.ts`, `server/src/modules/auth/handlers.ts`, `server/src/modules/people/repository.ts`
