# Geçmiş gerçekleşme ve saha kanıtı güvenliği

12 Aralık 2026 · Kaynak incelemesi ve dar kapsamlı karar önerisi. Aşağıdaki ek onay koşulları henüz uygulanmadı. Canlı saha verisi ve ölçüm sorgusu kullanılmadı.

## Bulgu ve sınır

**P1 — Bugün bir yönetici, geçmiş gerçekleşmeyi personele ait beyan dışında bir dayanak sunmadan onaylayabiliyor.** Bu durum personelin tek başına onay verebildiği anlamına gelmez. Mevcut yetki ayrımı korunuyor. Yerel on vakalık HTTP kabulünde normal onay penceresinde yalnız genel notla kapanış gerçekleşti. Bu, eksik kontrolün bugünkü davranış kanıtıdır. Yeni güvenlik kabulü için aynı son adımın reddedilmesi gerekecek.

- [Normal START ve PM](../../../server/src/modules/job-cards/service.ts#L6882) ile [konum karşılaştırması](../../../server/src/modules/job-cards/service.ts#L10207) farklı olaylara bağlıdır. Normal START konumu iş akışını bloke etmez. Gönderimde yakalanmış nokta ancak aynı işte kullanılabilir bir START referansı varsa onunla karşılaştırılır. Karşılaştırma müşteri adresini doğrulamaz. Karşılaştırma yokluğu eşleşme sayılmaz. Yaklaşık adres, cihaz doğruluğu ve kayıt zamanı korunur.
- [PM](../../../server/src/modules/job-cards/handlers.ts#L219) fiilî zamanı alır. Başlatma veya geçmiş konum eklemez. [Mevcut görünüm](../../../web/src/jobs/MeetingDetails.tsx#L129) kayıt zamanını gösterebilir. Bu bilgi bağımsız doğrulama değildir.
- [V3 beyanı](../../../server/src/modules/job-cards/outcome-service.ts#L183) görüşme kanalını, muhatabı ve gerekçeyi personelden alır. Bugünkü birleşik gösterim metninden yetki veya güvenilir kanal türetilmemeli. [Teslimat](../../../server/src/modules/job-cards/outcome-service.ts#L239) beyan ile doğrudan onay bekler. Burada olağan gönderim konumu da oluşmaz.
- [APPROVE izin listesi](../../../server/src/modules/job-cards/handlers.ts#L227), [bağlı satış](../../../server/src/modules/job-cards/service.ts#L7169) ve [tekli geçiş](../../../server/src/modules/job-cards/service.ts#L8371) genel onay girdilerini işler. Ret gerekçesi, yönetici talebi, CONFIRM, MEETING_HELD, genel not, randevuyu bırakma gerekçesi ve ödeme geçmiş gerçekleşmeyi bağımsız kanıtlamaz.
- Gizlenmiş düğme ve eski sözlüğe yeni alan eklemek bu açığı kapatmaz. **P2 — Onay ekranında kaynak, olay zamanı, güncel gönderim noktası ve tekrarlanan başvurular birlikte ayırt edilemiyor.**

## Hangi olgu doğrulanacak?

| Yol | Mevcut uygunluk korunur | Onay için doğrulanacak bağımsız olgu |
|---|---|---|
| PM | Kabul edilmiş gecikmiş görüşme ve mevcut talep veya yönetici beyanı | Aynı müşteriyle o tarihte görüşme yapıldığı. Beyanı veren yöneticinin beyanını yeniden yazması yetmez. |
| T1 | Ret, kaynak satış ve fiilî teslim kalemleri | Alıcı teyidi veya teslim belgesiyle gerçek alıcı, zaman, ürün ve miktarlar. Eksik kalem kabul edilmez. |
| T2 | Satış ve ödeme teslimden ayrı | Fiziksel teslim doğrulanana kadar onay yok. Bağlı satış korunur. Teslim yapılmadıysa mevcut planlama veya iade kullanılır. |
| E1 | Kesintisiz eski kabul kanıtı, sıfırlama sınırı ve gelecekteki randevu kararı | Eski görüşme bağımsız doğrulanır. Gelecek plan bu doğrulamayı karşılamaz. Süresi dolmuş rezervasyon eski kararla açılamaz. |
| S1 | Hiç kabul edilmeyen, reddedilen veya süresi dolan teklif | İş, müşteri, zaman ve kanal için bağımsız temas kanıtı. Ret notu tek başına yetersizdir. |
| G1–G6 | Güncel kabul döngüsünün mevcut gecikme sınırı ve PM önceliği | DIRECT_REPORT için de aynı dayanak gerekir. Uydurma erteleme talebi aranmaz. |

Aynı kaynak kuralları erken bildirimden veya sonradan düzeltilen beyandan gelen sonuca da uygulanır. Zamanında normal başlatma seçeneği korunur. İstisna, konum izni reddedilince önerilen bir alternatif olmaz. Konum alınamayan normal bir işi otomatik olarak istisnaya dönüştürmeyiz.

Yüz yüze görüşmede yerinde temas teyidi veya tarihli müşteri belgesi aranır. Telefon veya çevrim içi görüşmede karşı taraf teyidi ya da görüşme ile eşleşen bağımsız çağrı veya katılım kaydı kullanılabilir. Toplantı daveti ve arama girişimi gerçekleşmeyi göstermez. Kanal değiştirerek ek kontrol kaldırılamaz. Mevcut kayıtta kanal yoksa “Kanal kaydedilmemiş” gösterilir. Kanal tahmin edilmez. Bu durumda yalnız açık müşteri teyidi gibi kanaldan bağımsız gerçek doğrulama kabul edilir.

## Tek kontrol noktası

1. Sunucu etkin kurum, rol ve işlem yetkisini doğrular. Kartı ve varsa bağlı iki katılımcıyı mevcut sırayla kilitler. PM için `retrospective_recorded_at` ve özgün PM olayı, V3 için `outcome_origin_id` ve aynı kurumdaki değişmez olay zinciri esas alınır. Yalnız boş START, istemcinin bildirdiği tür veya bayrak değeri yeterli değildir. Çelişkili köken güvenli biçimde durur. İkili onayda satış tarafından giriş de görüşmenin kökenini denetler.
2. Yöneticinin onay penceresinde **Geçmiş gerçekleşme · Başlangıç konumu yok** uyarısı ve ayrı bölümlerde gerçek START/SUBMIT kayıtları, personel beyanı, ilk ve son düzeltilmiş zamanlar, kanal, ret ve gecikme geçmişi, bağımsız doğrulama gösterilir. “Gönderim anındaki konum geçmiş ziyareti doğrulamaz” açıklaması korunur. Herhangi bir konum uyarısı bastırılmaz. Görüşme bilgisi, satış ve teslim ayrı kalır.
3. Tekli ve ikili APPROVE için tek ortak sunucu kuralı eklenir. İşlemi yapan yönetici aktif ve beyan sahibinden farklı olmalıdır. Ayrı `fieldVerification` alanı yöntem, yetkili kaynaktaki referans, teyidin zamanı ve neyin doğrulandığını içerir. Yönetici ve sistem kayıt zamanı sunucudan gelir. Ön seçili yöntem, yalnız kutucuk, genel not, kişinin kendi beyanının kopyası veya serbest URL kabul edilmez.
4. İç referans varsa sunucu aynı kurum, müşteri, iş, kaynak kişi, tarih, doğru kalem ve kayıt sürümünü denetler. Dış teyitte yönetici mevcut güvenilir müşteri kanalından bizzat kontrol yapar ve kurum içi izlenebilir teyit kaydı referansı girer. Personelin yazdığı telefon veya mesaj güvenilir kaynak sayılmaz. Harici kanıt otomatik doğrulanmış etiketi almaz. Hakiki teyidi destekleyen erişilebilir kayıt yoksa onay kapalı kalır. İade ve revizyon mevcut izinlerle devam eder. Yeni dosya deposu, GPS sağlayıcısı veya müşteri entegrasyonu önerilmiyor.
5. Yetkili yönetici görünümünde aynı personelin son 30 gün içindeki farklı kartları, yol ve durum kırılımı ile listelenir. Önerilen eşik ikinci ayrı kartta uyarıdır. Reddedilmiş, iade edilmiş ve bekleyen beyanlar onaylı olanlardan ayrılır. Salt yönetici talebi sayılmaz. Aynı kartta tekrar, ikili satış, revizyon ve replay sayıyı artırmaz. Gelecekte yalnız yetkili kurum verisiyle hesaplanır. Başka kurum, izinsiz kart, ham konum ve iletişim bilgisi sızdırılmaz. Otomatik disiplin, puan veya rapor değişikliği yoktur.
6. Doğrulama özeti iş sürümü, köken, son düzeltme, gönderim, bağlı satış, varsa plan nesli ve kanıt sürümüne bağlanır. 049 komut özeti dayanağı da kapsar. Tekil değişmez kayıt, gerçekleştiren ve onaylayan kimlikleri, yöntem, referans, teyit zamanı, kayıt zamanı, karar ve faaliyet aynı transaction içinde saklanır. Kaynaklara FK, ekleme dışındaki değişikliklere ACL/guard, tamamlanmada ertelenmiş bütünlük denetimi ve BR7 geri yükleme testi gerekir. Ek migration numarası ayrılmadı. Açık işler tarih kesimi olmadan kapsanır. Eski tamamlanmış işler geriye dönük teyitli gösterilmez.
7. Önce yetkili birebir replay, ardından yeni işlemde güncel uygunluk doğrulanır. Aynı niyette farklı dayanak çakışır. Revizyon, geri çekme, devir, yeniden gönderim veya kaynak değişikliği eski kararı geçersiz kılar. Eksik dayanak eski istemci dahil açıklayıcı 409 ile durur. Bozuk alan 400, yetkisiz işlem mevcut 403/404, sürüm çakışması 409. Bayrağı kapatmak geçmiş kayıtta bu korumayı kaldırmaz. PM, JOB-008, JOB-010, SALE-002/003, normal GPS ve raporlama kuralları korunur.

**Sınır** — Sunucu yönetici teyidini denetlenebilir kılar. Harici gerçeğin doğruluğunu tek başına sağlayamaz. Personel ve yöneticinin birlikte gerçeğe aykırı beyanda bulunmasına karşı kaynak teyidi ve yetkili örneklem incelemesi gerekir. İkinci yönetici zorunluluğu varsayılmadı.

## Security acceptance scenarios · proposed, unexecuted

For every denial, compare PostgreSQL 17 state for job, origin, sale, follow-up, offer, location, history and lateness. No completed receipt, business effects, notification, duplicate sale, fabricated START or GPS point may survive. Preserve legitimate failure records under 049.

| ID | Scenario | Required result |
|---|---|---|
| K01 | Send ordinary note-only APPROVE through real HTTP against PM, T1, T2, E1, S1 and each of G1–G6. | Eleven independent denials. Preserve WAITING_APPROVAL and identify the missing evidence. |
| K02 | Try a copied reference from another tenant, staff account or replaced assignee. | Deny without leaking a card, location or repetition count. |
| K03 | The declarant uses a second session, a changed role or a revoked account. | Recheck current permissions and actor identity under lock. No self-approval. |
| K04 | Inject backdated START, GPS, a verified bit, a manager attestation or a server timestamp into PM or V3. | Reject unknown fields with no invented evidence. |
| K05 | A current SUBMIT capture is offered as proof of an earlier visit. | Preserve the original time, require independent verification and return no comparison without a reference. |
| K06 | Geolocation disabled, unavailable, denied or unreliable on a normal and a historical card. | Preserve #347 and all warnings. No new historical eligibility or exemption. |
| K07 | T1 has missing quantities, other items or an unrelated recipient. T2 has only payment, sale or rejection notes. | No delivery approval. Preserve all linked records. |
| K08 | Substitute an uncontrolled phone number, invitation, unanswered call, missing channel or unrelated contact record. | No inference of an encounter. No channel-based exemption. |
| K09 | E1 uses a future appointment as proof or replays an expired plan. | Require separate evidence for the prior meeting and a current valid decision for the next appointment. |
| K10 | An old tab, a direct request and a coordinated sale try approval without the new fields. | Same policy on every route. Safe refresh error on old clients. Atomic pair. |
| K11 | Feature disable and re-enable around an existing historical submission. | Origin persists. New approvals require verification. Exact authorized committed replays stay valid. |
| K12 | Empty, copied, unresolvable, cross-tenant or future-dated evidence. | Reject without fetching arbitrary URLs or disclosing private references. |
| K13 | Correction, withdrawal, resubmission, transfer or changed document after opening the dialog. | Reject stale proof. Preserve first declaration. Require a fresh decision. |
| K14 | Two simultaneous approvals and retries with equal or changed evidence. | One success, one verification record. Exact replay, conflict on changed contents. |
| K15 | Inject a late database failure and try direct completion as runtime. | Full rollback. Enforce ACL and deferred checks. Verify the evidence graph on BR7 restore. |
| K16 | Second distinct exception, revision, replay, paired sale, different employee and tenant. | Count distinct authorized cards once. Preserve standard reports and lateness. |

Require corresponding positive evidence for each route, revision and replay. T2 must first remain unresolved, then succeed with actual physical delivery evidence. Only APPROVE may create a mandatory JOB-008 follow-up. Compare GPS and unavailable-location baselines, channel, rejection, report and lateness behavior. Verify all seven AppShell modes, keyboard focus, errors and open mixed-version tabs. Keep V3 activation on hold until the policy and these tests are accepted.
