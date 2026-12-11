# PM açık P3 kayıtları (11 Aralık 2026)

**Durum:** backlog. Ürün sahibi kararıyla (11 Aralık 2026) bu kayıtlar için yeni
bir UI düzeltme turu açılmadı ve PM kapsamı genişletilmedi. Bir kayıt ancak ayrı
onayla, kendi dilimi içinde ele alınır. Hiçbiri PM yayınını engellemez.

Kaynaklar:

- [#662](https://github.com/emrahozcelik/servora-med/pull/662) görsel ve
  bağımsız incelemeleri;
- [PM bütünleşik kabulü](../evidence/pm-integrated-acceptance/README.md)
  ([#665](https://github.com/emrahozcelik/servora-med/pull/665)).

| # | Tür | Kayıt | Kaynak | Önerilen küçük düzeltme |
| --- | --- | --- | --- | --- |
| PM-P3-1 | UI | Tablet (768 px) genişliğinde `JobDecisionPanel` içinde "İşi başlat" ve "Geçmiş görüşmeyi kaydet" sağa, altındaki ipucu metni sola yaslı. Sebep: genel `.review-buttons { justify-content: flex-end; }` kuralı. | #662 görsel incelemesi; kanıt `docs/evidence/pm-past-meeting/candidate/a-flag-on-tablet-entry.png` | Yalnız ipucu olan durumda `.review-buttons` sola hizalanır. Bayrak kapalı görünüm değişmez. |
| PM-P3-2 | Metin | Yönetici "Görüşme gerçekleşti" önizlemesinin "İşlem sonucu" kutusunda aynı cümle üç kez geçiyor. Metin mevcut `ManagerRecoveryDrawer` önizleme şablonundan geliyor. | #662 görsel incelemesi; `b-flag-on-*-selected/pending` PNG'leri | Tekrarlanan maddeyi sadeleştirmek. |
| PM-P3-3 | UI, PM öncesi | PM öncesinden kalan durumlar, PM'den bağımsız: (a) %200 metinde sağ sütunun özet tablosuyla çakışması; (b) telefonda onay diyaloğu başlığının sabit üst çubuğun arkasında kalması; (c) masaüstünde `compact-button` yüksekliği 43,59 px. | #662 görsel incelemesi; baseline PNG'lerde de var | Kendi UI-009 dilimlerinde ele alınır. |
| PM-P3-4 | Test | Birim testi eksikleri: (1) erişim kaybından sonra gecikmiş eski bir GET'in 403 dönmesi durumunda yeniden denetimin atlanması; (2) terminal odak etkisinin bağlı bir öğe veya yeniden denenebilir hata varken odağı almaması; (3) canlı güncelleme zincirindeki hata yolunda `main.job-detail` öğesine odak. Davranış kodla ve dolaylı testlerle doğrulandı. | #662 bağımsız incelemesi (`39e5072`) | `web/tests/pm-staff-record.test.tsx` içine üç hedefli test. |
| PM-P3-5 | Kanıt | `docs/evidence/pm-past-meeting/README.md` içinde `styles.css` satır numarası eskimiş. | #662 bağımsız incelemesi (`23cbbb7`) | Satır numarası yerine seçici adını yazmak. |
| PM-P3-6 | UI | "Geçmiş görüşmeyi kaydet" çekmecesi yeniden açılınca tarih alanı ilk karede önceki taslağı yaklaşık 50 ms gösteriyor, sonra temizleniyor. Sebep: sıfırlama `useEffect([open])` ile boyamadan sonra yapılıyor. Form durumu tutarlı: boş gönderim "zorunludur" hatası verir. | PM-ACCEPT Koşu B, bağımsız inceleme | Sıfırlamayı kapanışta veya layout etkisinde yapmak. |
| PM-P3-7 | Test adı | `server/tests/pm-record-past-meeting-postgres.test.ts` "rule 3" testinin başlığı tüm retler için 409 diyor. Assert'ler doğru: yönetici ve başka atanan için 403 `FORBIDDEN`, açık teklif için 409. | PM-ACCEPT ACCESS düzeltmesi | Yalnız test başlığını düzeltmek. |
