# Personel, Giriş Ekranı, Profil Fotoğrafı ve Genel Bakış — Karar Özeti ve Uygulama Yol Haritası

16 Aralık 2026 · OPNEX / SERVORA-MED · PEOPLE · AUTH · UI

**Kapsam ve durum:** Bu belge; GPT arşivi, yerel Claude Code oturumları ve `servora-med` deposundaki mevcut personel, giriş ekranı, profil fotoğrafı (`PEOPLE-001`) ve Genel Bakış kararlarını tek yerde toplar ve ürün sahibinin 16 Aralık 2026 tarihli yeni tasarım yönü için aşamalı uygulama dilimlerini (`PL-01` → `PL-05`) tanımlar.

Bu kayıt çalışma ve tasarım yol haritasıdır. Mevcut kabul edilmiş sözleşmeler geçerlidir. Bu belge tek başına runtime kodu, şema değişikliği, `PEOPLE-001`/`SEC-001` politika değişikliği, merge veya production deploy onayı vermez; her uygulama dilimi kendi PR'ı, karar kaydı (gerektiğinde), testleri, `UI-003` kanıtı ve Hosted CI onayıyla ilerler.

**Başlangıç sürümü:** `origin/main` = `9a1f3c3503287f29f06201bb7f3724c768f49aa1` (PR #715 `UI-GUARD-001 phase 5` dahil).
**Açık PR hizalaması:** Taslak PR #716 (`feat/ui-009-p09-details`, `P-09.4`) hâlihazırda `web/src/StaffProfiles.tsx` detay sıralamasını güncelliyor. Personel detay ekranı geliştirmeleri (`PL-02`), PR #716 ile çakışmadan ve onun `P-09.4` kazanımlarını koruyarak birleştirme sonrasında uygulanmalıdır.

---

## 1. Mevcut kabul edilmiş kararlar (özet)

- **Marka ve rol dili (`PROD-001`, `Slice 04`):** Platform adı **OPNEX**; son kullanıcı arayüzünde kurulumun beyaz etiketli kimliği (**Dünya Dental** — *"İş ve operasyon yönetimi"*) gösterilir. Roller sabittir: `ADMIN` (*Sistem yöneticisi*), `MANAGER` (*Yönetici*), `STAFF` (*Personel*).
- **Kullanıcı ve personel profili ayrımı (`003_people.sql`):** `users` kimlik/oturum tablosudur; `staff_profiles` yalnızca `STAFF` için tek işlemde oluşturulur. İlk girişte `must_change_password = true` geçerlidir.
- **Yaşam döngüsü, offboarding ve geri dönülemezlik (`U3`, `U3-A` / PR #441, `R4A/R4B`, `OF-09`):** İş geçmişi olan personel kalıcı silinemez; offboarding tek işlemde açık işleri, müşterileri, ileri tarihli takvim/takipleri ve sohbetleri devredip oturumları kapatır. İşten ayrılmış (`Pasif`) `STAFF` hesabı yeniden etkinleştirilemez (`409 OFFBOARDED_STAFF_REACTIVATION_FORBIDDEN`).
- **Profil fotoğrafı (`PEOPLE-001` / PR #643, migration `081_user_avatars`):** Tüm roller için kullanıcı başına 1 adet `256×256` WebP/JPEG (≤200 KB) fotoğraf PostgreSQL `BYTEA` içinde saklanır; istemci EXIF/ICC metadata temizler, sunucu başlık doğrulaması yapar. Aynı organizasyondaki aktif kullanıcılar okuyabilir (`private, no-cache` + `ETag`). Mevcut D4 kuralına göre yalnızca kullanıcı kendisi yükleyebilir, kendisi veya `ADMIN` kaldırabilir; offboarding fotoğrafı siler.
- **Oturum ve giriş güvenliği (`SEC-001`, `MOD-002`, PR #455):** Hash'li opak `HttpOnly` cookie oturumu (`SESSION_TTL_SECONDS = 28_800` / 8 saat), sabit KDF maliyetiyle hesap varlığı gizleme, `Parola Göster/Gizle` + `Caps Lock` uyarısı, `≤720px` ekranda mobil klavye taşmasını önlemek için ilk `autofocus` kapalı. Kurulum operatörü (`/operator`) müşteri oturumlarından tamamen izoledir (2 saat mutlak oturum).
- **Genel Bakış ve saha akışı (`Phase U`, `UI-007`, PR #425/#455, `JOB-007`, `REPORT-001/002`):** Rol bazlı karar merkezi (`scope: staff | management`), iki-kanallı durum etiketleri, derin bağlantılı KPI'lar, `WAITING_APPROVAL` ile takvim doluluğunun serbest kalması ve ceza puanı üretmeyen adil performans/raporlama modeli.
- **Veri hazırlığı (`GET /api/staff`, `GET /api/users`):** Sunucu her personel için `avatarVersion`, `lastLoginAt`, `region`, `phone` ve 5 operasyon sayacını (`open`, `waitingApproval`, `revisionRequested`, `completedThisMonth`, `overdue`) hâlihazırda döndürmektedir.

---

## 2. Onaylanan yeni tasarım yönü (16 Aralık 2026)

### 2.1 Mobil giriş ekranında Dünya Dental logosunun ortalanması

- `≤720px` (mobil görünüm) kırılımında `.login-brand` ve `.dunya-dental-brand--login-hero` yatay olarak ortalanır; masaüstü için bırakılan negatif `margin-inline-start` ofseti mobilde sıfırlanır.
- Giriş kartının tek ekrana sığma garantisi (`390×844`), `720px` altında ilk `autofocus` yasağı, `Parola Göster/Gizle` ve `Caps Lock` bildirimi korunur.

### 2.2 Giriş ekranı — "Oturumu açık tut" (`SEC-001` uzantısı)

- **İki kademeli oturum süresi:**
  - Varsayılan (işaretsiz): mevcut **8 saat** (`SESSION_TTL_SECONDS = 28_800`).
  - İşaretli (`rememberMe: true`): `STAFF` ve `MANAGER` için uzun mutlak sınır (**14–30 gün**; önerilen 30 gün, opsiyonel 7 gün hareketsizlik kontrolü); `ADMIN` için daha dar üst sınır (**7 gün**).
  - Cookie yine `HttpOnly`, `Secure` (prod), `SameSite=Lax` olarak gönderilir; `localStorage`/`sessionStorage`'da oturum token'ı tutulmaz.
- **Operatör kapsam dışı:** `/operator` (`MOD-002`) 2 saatlik mutlak oturum politikası değişmez.
- **Zorunlu eşlikçi güvenlik kontrolü:** **Ayarlar → Güvenlik** altına aktif oturum sayısı ve tek tıkla **"Diğer cihazlardan çıkış yap"** (veya *"Tüm cihazlardan çıkış yap"*) eylemi eklenir (`SessionRevocationPort` yeniden kullanılır). Parola değişimi ve offboarding tüm oturumları anında iptal etmeye devam eder.

### 2.3 Giriş ekranı — "Bu cihazda hatırlanan hesap" ve personel fotoğrafı

- **Kesin güvenlik sınırı (account enumeration yasağı):** E-posta yazıldığında kimlik doğrulaması olmadan sunucudan fotoğraf veya hesap bilgisi çekilmez. `GET /api/users/:userId/avatar` yalnızca aynı organizasyondaki oturumlu aktif kullanıcılara açık kalır (`PEOPLE-001 D3`) ve `AuthService.login` sabit KDF bütçesini korur.
- **Opt-in yerel hatırlama modeli:** Yalnızca kullanıcı bu cihazda açıkça onay verdiğinde (ör. *"Bu cihazda beni hatırla"*), oturum token'ı saklamadan yalnızca ad, e-posta ve yerel önbellekli `256×256` profil fotoğrafı tutulur.
- **Yeniden giriş deneyimi:** Sonraki açılışta kullanıcı kendi profil fotoğrafı, adı ve e-postasıyla karşılanır; yalnızca parola girer. Kartın içinde tek tıkla **"Farklı hesapla giriş yap / Bu cihazdan kaldır"** eylemi bulunur ve yerel kayıt anında temizlenebilir.
- **Risksiz tamamlayıcı:** Giriş sonrası açılan **Genel Bakış (`/overview`)** başlığında oturumlu kullanıcının büyük `UserAvatar` bileşeni gösterilebilir.

### 2.4 Yönetici personel listesi (`/staff`) ve kullanıcılar listesi (`/users`)

- **Personel listesi (`StaffDirectoryView`):**
  - **Sol kimlik bloğu:** `40px` `UserAvatar` (fotoğrafsız kullanıcılar için `userId` hash'ine sabitlenmiş 4–5 düşük kromalı mineral/nötr tonlu baş harf paleti), ad soyad, varsa `Pasif` rozeti ve alt satırda `Unvan · Bölge · Yönetici`.
  - **Sağ operasyon sinyalleri:** `GET /api/staff` yanıtında zaten gelen `counters` değerlerinden üretilen iki-kanallı kompakt rozetler: nötr `X açık`, nötr `Y onay bekliyor` ve `overdue > 0` ise Delay Amber + uyarı ikonlu `Z geciken`.
  - **Üst araç çubuğu:** Mevcut `Aktif / Pasif / Tümü` filtresine (`ADMIN` için) ek olarak personel ad/bölge araması ve büyük ekipler için yönetici/bölge süzgeci (sunucu/istemci kapsamı dilimde netleştirilir).
  - **Satır etkileşimi:** Mevcut tek tıklanabilir kart davranışı, klavye odak halkası ve `ServoraListPagination` korunur; mobilde yatay kaydırma olmadan tek sütunlu kart düzeni kullanılır.
- **Kullanıcılar listesi (`UserListView`):** Aynı `36–40px` `UserAvatar` bileşeni eklenerek `/staff` ve `/users` listeleri aynı görsel dile kavuşturulur.

### 2.5 Personel detay ekranı (`/staff/:id` — PR #716 `P-09.4` üzerine)

- **Kimlik başlığı kartı:** Büyük `56–64px` `UserAvatar`, ad soyad, `Aktif / Pasif` iki-kanallı durum rozeti, `Unvan · Bölge · Son giriş (lastLoginAt)`. Sağ aksiyon grubunda:
  - **Mesaj gönder** (yalnızca Mesajlar modülü açık ve kullanıcı yetkiliyse),
  - **Operasyon raporunu aç** (mevcut yetki korunur),
  - **Hesap ayarları** (yalnızca `ADMIN` için `/users/:id` çift yönlü köprüsü; `/users/:id` ekranından da ilgili personel profiline dönüş bağlantısı).
- **Operasyon özeti şeridi (Status-first):** `OwnStaffProfileView` ile tutarlı 5 sunucu sayacı (`Açık işler`, `Onay bekliyor`, `Düzeltme istendi`, `Bu ay tamamlandı`, `Geciken`) tıklanabilir özet kartları olarak; tıklandığında ilgili `/jobs` filtresine gider.
- **P-09.4 ve UI-GUARD-001 korunumu:** Salt okunur `Profil bilgileri` özeti + `Profili düzenle` (kirli taslak ve sürüm çakışması korumalı), başlangıçta kapalı `Gizli yönetici notları` (yetkisiz kullanıcıya hiç çizilmez), `İş geçmişi` ve `Haftalık raporlar` sekmeli/yapısal akışı korunur.
- **Bağlantılı müşteri özeti (opsiyonel ek):** Personelin sorumlu olduğu müşteri sayısı ve `/customers` filtreli bağlantısı (ek sorgu maliyeti ölçülerek değerlendirilir).

### 2.6 Profil fotoğrafı yetkisi, kadraj ve uygulama geneli yayılım (`PEOPLE-001` Rev.2)

- **D4 politika revizyonu önerisi:** `ADMIN` (isteğe bağlı olarak `MANAGER`) kullanıcıların adına profil fotoğrafı yükleyebilmelidir (`PUT /api/users/:userId/avatar`); `USER_AVATAR_SET` denetim kaydında `actor_user_id` ve `subject_id` ayrımı korunur. Bu değişiklik `DECISIONS.md` içinde açık `PEOPLE-001` ek kararı gerektirir.
- **İstemci kadraj kontrolü:** `web/src/settings/avatar-image.ts` şu an yalnızca tam orta kare kırpma (`center-crop`) yapar; dikey portrelerde başın üstü kesilebilmektedir. Harici kütüphane eklemeden mevcut `<canvas>` önizlemesine klavye-erişilebilir yakınlaştırma ve odak kaydırma (ör. üst / orta / alt veya X-Y kaydırıcı) eklenmelidir.
- **Yüzey yayılımı:** `UserAvatar` (`24–32px`) şu ekranlara da eklenir:
  - **Raporlar → Personel (`StaffPerformanceTable`)**
  - **Genel Bakış (`OverviewPage`)** karşılama başlığı ve sorumlu personel satırları
  - **İş Kartı detay / liste** atanan personel satırı (mevcut DTO'da `avatarVersion` yoksa dar read genişletmesiyle)

---

## 3. Aşamalı uygulama sırası (dikey dilimler)

Her dilim tek başına küçük, doğrulanabilir bir PR olarak açılır; bağımsız inceleme ve exact-head Hosted CI geçmeden birleştirilmez.

### PL-01 · Mobil giriş logo ortalaması + Personel ve Kullanıcı listeleri tasarımı

- **Kapsam (sadece web, sıfır migration):**
  - `web/src/styles.css`: `≤720px` mobil kırılımda `.login-brand` ve `.dunya-dental-brand--login-hero` yatay ortalanır; `390×844` tek ekran sığma ve `autofocus` kuralı korunur.
  - `web/src/StaffProfiles.tsx` (`StaffDirectoryView`): Mevcut API'den gelen `avatarVersion`, `region` ve `counters` alanları satır/kart tasarımına eklenir; fotoğrafsız personel için düşük kromalı sabit baş harf tonları (`UserAvatar.tsx`) uygulanır.
  - `web/src/UserManagement.tsx` (`UserListView`): Kullanıcı satırlarına `UserAvatar` eklenir.
- **Kabul kriterleri:** `web` build + testler + `UI-003` (320, 390, 768, 1440 px, %200 metin, %400 reflow, reduced motion; Chromium + WebKit). PR #716'nın odaklandığı detay ekranı (`StaffProfileEditView`) bu dilimde değiştirilmez.

### PL-02 · Personel detay ekranı kimlik kartı, sayaçlar ve `ADMIN` köprüsü

- **Ön koşul:** Taslak PR #716 (`UI-009 P-09.4`) merge edildikten sonra onun güncel `StaffProfiles.tsx` düzeni üzerine inşa edilir.
- **Kapsam (sadece web, sıfır migration):**
  - Üst kimlik kartı: `UserAvatar` (`large`), `Aktif / Pasif` rozeti, `Unvan · Bölge · Son giriş (lastLoginAt)`, aksiyon düğmeleri (`Mesaj gönder` modül yetkisine bağlı, `Operasyon raporunu aç`, `ADMIN` için `/users/:id` `Hesap ayarları` bağlantısı).
  - `/users/:id` ekranına `STAFF` kullanıcılar için ilgili `/staff/:id` profil bağlantısı eklenir.
  - 5 tıklanabilir operasyon özeti kartı (`counters` → `/jobs` filtreli derin bağlantı).
  - `P-09.4` (salt okunur özet + `Profili düzenle` + kapalı gizli notlar) ve `UI-GUARD-001` taslak koruması eksiksiz korunur.
- **Kabul kriterleri:** `web` build + testler + `UI-003` 7 görünüm + rol sınırları (`ADMIN`, `MANAGER`, `STAFF`, pasif personel, uzun metin, kirli taslak).

### PL-03 · `PEOPLE-001` Rev.2 — `ADMIN` fotoğraf yükleme, kadraj ve yüzey yayılımı

- **Ön koşul:** `DECISIONS.md` içinde `PEOPLE-001 D4` güncellemesinin (yönetici/admin yükleme yetkisi) kabul edilmesi.
- **Kapsam (server + web, migration gerekmez):**
  - `PUT /api/users/:userId/avatar`: `ADMIN` (onaylanırsa `MANAGER`) aynı organizasyondaki aktif kullanıcı için yükleme yapabilir; `USER_AVATAR_SET` denetim kaydı `actor_user_id` ve `subject_id`'yi ayrı yazar; satır kilidi ve offboarding yarış koruması korunur.
  - `UserDetailView` (F11) ve `/staff/:id` üzerine `ADMIN` fotoğraf yükleme/değiştirme akışı eklenir.
  - `web/src/settings/avatar-image.ts` + önizleme UI: harici paket eklemeden klavye-erişilebilir kadraj odak ayarı / yakınlaştırma.
  - Avatar yayılımı: `StaffPerformanceTable`, `OverviewPage` ve yetkili iş kartı atanan personel satırları.
- **Kabul kriterleri:** `server` build + PostgreSQL 17 avatar/yetki/yarış/audit testleri + `web` build/test + Chromium & WebKit gerçek tarayıcı → API kanıtı.

### PL-04 · `SEC-001` Rev.2 — "Oturumu açık tut" (`rememberMe`) ve aktif oturum yönetimi

- **Ön koşul:** `DECISIONS.md` içinde `SEC-001` uzantısının (rol bazlı üst sınır ve mutlak süre) kabul edilmesi.
- **Kapsam (server + web; `sessions` tablosu `expires_at` zaten mevcut olduğundan yeni sütun yalnız hareketsizlik takibi veya oturum türü ayrımı istenirse değerlendirilir):**
  - `POST /api/auth/login`: İsteğe bağlı `rememberMe?: boolean` (varsayılan `false`).
    - `false`: mevcut `SESSION_TTL_SECONDS` (8 saat).
    - `true`: `STAFF` / `MANAGER` için uzun mutlak TTL (varsayılan öneri: 30 gün), `ADMIN` için dar üst sınır (7 gün). Cookie `Max-Age` sunucunun hesapladığı TTL ile eşleşir; `HttpOnly`, `Secure` (prod), `SameSite=Lax` korunur.
  - `/operator` (`/api/operator`) 2 saatlik mutlak oturum sözleşmesine dokunulmaz (`MOD-002`).
  - **Ayarlar → Güvenlik (`SettingsPages.tsx`):** Aktif oturum sayısı ve tek tıkla **"Diğer cihazlardan çıkış yap"** (veya mevcut oturum dahil tümünü kapatma) eylemi (`SessionRevocationPort` yeniden kullanılır, `CompactConfirmationAction` / `ConfirmationAction` ile teyitli).
  - `LoginScreen` (`web/src/App.tsx`): Parola alanının altında erişilebilir **"Oturumu açık tut"** onay kutusu (varsayılan işaretsiz, ≥44×44 px hedef).
- **Kabul kriterleri:** `server` build + PostgreSQL 17 oturum süresi, rol üst sınırı, cookie `Max-Age`, diğer oturumları iptal, parola değişimi/offboarding iptali ve operatör izolasyon testleri + `web` build/test + `UI-003` (320, 390, 768, 1440 px).

### PL-05 · Giriş ekranı — "Bu cihazda hatırlanan hesap" (opt-in yerel önizleme)

- **Ön koşul:** `PL-04` tamamlandıktan sonra; güvenlik sınırı (`SEC-001` & `PEOPLE-001 D3`) korunarak.
- **Kapsam (sadece web; sunucuda kimlik doğrulamasız avatar veya hesap sorgusu AÇILMAZ):**
  - Kullanıcı yalnızca kendi cihazında açık onay verdiğinde (`Bu cihazda beni hatırla`), oturum token'ı veya parola saklamadan yalnızca ad, e-posta ve yerel önbelleğe alınmış `256×256` profil görseli tarayıcıda tutulur.
  - Giriş ekranında kayıtlı hesap kartı (profil fotoğrafı + ad + e-posta + *"Farklı hesapla giriş yap / Bu cihazdan kaldır"* bağlantısı) gösterilir; kullanıcı yalnızca parolasını girer.
  - *"Bu cihazdan kaldır"* veya paylaşımlı cihaz uyarısıyla tek tıkla yerel kayıt temizlenir; parola değişimi, 401 veya başka kullanıcıyla girişte eski cihaz kaydı otomatik olarak güncellenir veya temizlenir.
- **Kabul kriterleri:** `web` build + testler (account enumeration yokluğu, yerel kayıt temizleme, depolama hatasında fail-safe normal giriş formuna düşme, çıkış/farklı kullanıcı geçişi) + `UI-003` masaüstü ve mobil (`390×844` tek ekran sığma + ortalanmış logo).

---

## 4. Açık ürün kararları ve onay kapıları

Aşağıdaki noktalar ilgili dilim kodlanmaya başlamadan önce ürün sahibi tarafından kesinleştirilir ve `DECISIONS.md` kaydına işlenir:

| ID | Dilim | Karar sorusu | Önerilen varsayılan |
| --- | --- | --- | --- |
| `PL-D1` | `PL-01` | Personel listesinde ad/bölge araması istemci tarafında mevcut listeyi mi süzer, yoksa sunucu sorgusu mu eklenir? | Mevcut `GET /api/staff` küçük/orta ekip listesini tam döndürdüğü için ilk adımda sunucu değişikliği olmadan istemci süzgeci; büyük kurumlar için ayrı sunucu araması. |
| `PL-D2` | `PL-03` | `PEOPLE-001 D4` revizyonunda başka kullanıcı adına fotoğraf yükleme yetkisi yalnızca `ADMIN`'de mi, yoksa `MANAGER`'a da açık mı olsun? | Yalnızca `ADMIN` (ve kullanıcının kendisi); `MANAGER` yalnız kendi fotoğrafını yükler. |
| `PL-D3` | `PL-04` | "Oturumu açık tut" işaretlendiğinde mutlak süre ve rol sınırı ne olsun? | `STAFF` / `MANAGER`: 30 gün mutlak sınır; `ADMIN`: 7 gün mutlak sınır; işaretsiz: mevcut 8 saat; `/operator`: değişmez (2 saat). |
| `PL-D4` | `PL-05` | "Bu cihazda beni hatırla" (avatarlı yerel hatırlama) ayrı bir onay kutusu mu, yoksa "Oturumu açık tut" ile birlikte mi yönetilsin? | Ortak cihaz güvenliği için ayrı ve varsayılan kapalı opt-in seçeneği (veya yalnızca kişisel cihaz teyidiyle). |

---

## 5. Ajan teslim kaydı ve başvuru belgeleri

**16 Aralık 2026 başlangıç kaydı** — Yol haritası `origin/main` = `9a1f3c3503287f29f06201bb7f3724c768f49aa1` tabanında hazırlandı. Taslak PR #716 (`feat/ui-009-p09-details`, `P-09.4`) açık olduğu için `PL-02` onun birleşmesinden sonraya hizalandı; `PL-01` (mobil login logo ortalaması + `/staff` ve `/users` listeleri) PR #716 ile çakışmadan hemen başlatılabilir.

### Kaynak oturum ve arşiv dayanakları

- **GPT arşivi (`/Users/emrah/Downloads/gpt-arsiv`):** `Giriş Ekranı İncelemesi` (2026-08-10), `Admin Veri Silme Yetkisi` (2026-08-24), `Regresyon Teşhis Promptu` (2026-08-31), `UI UX İnceleme Raporu` (2026-09-21), `Personel Performans Sistemi ve Rapor` (2026-11-03), `UI UX inceleme kontrolü` (2026-11-10), `Rapor Çelişkisini Açıklama` (2026-11-20).
- **Yerel Claude Code oturumları (`~/.claude/projects/`):** `ea1594a0` (giriş ekranı, genel bakış ve tam UI/UX denetimi, PR #425/#449/#455/#456/#457), `233b6d79` (ayrılan personel `U3-A`, PR #441), `14dd7ff6` (`PEOPLE-001` profil fotoğrafı sözleşmesi ve uygulaması, PR #643), `805cdbeb` (`JOB-007` takvim doluluğu serbest bırakma), `10f8682f` (`JOB-010`/`JOB-014` personel değişiklik talebi).

### Başvuru belgeleri

- `DECISIONS.md` (`UI-001`–`UI-010`, `SEC-001`, `PROD-001`, `U3-A`, `PEOPLE-001`, `JOB-007`, `REPORT-001/002`, `MOD-002`)
- `DESIGN.md` (`Screen principles and screen types`, `Pattern catalog`)
- `docs/features/staff-avatar.md` (`PEOPLE-001`)
- `docs/features/staff-offboarding-actor-recovery.md` (`OF-09`)
- `docs/superpowers/specs/2026-07-12-users-staff-profiles-design.md` (`Slice 04`)
- `docs/superpowers/specs/2026-07-25-phase-u-servora-workspace-design.md` (`Phase U`)
- `web/src/App.tsx`, `web/src/StaffProfiles.tsx`, `web/src/UserManagement.tsx`, `web/src/overview/OverviewPage.tsx`, `web/src/settings/SettingsPages.tsx`, `web/src/ui/antd/UserAvatar.tsx`
- `server/src/modules/auth/service.ts`, `server/src/modules/auth/handlers.ts`, `server/src/modules/people/repository.ts`
