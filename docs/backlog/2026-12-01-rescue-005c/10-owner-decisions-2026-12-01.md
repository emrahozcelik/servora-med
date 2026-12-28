# RESCUE-005/C — 10 Ürün sahibi kararları (2026-12-01)

**Kaynak:** Ürün sahibinin #562 head `9f2721c` için verdiği inceleme ve
karar notu (2026-12-01, main `3889874`). Bu kayıt o notun kararlarını
paketin sözleşmelerine bağlar. **#562 revizyonu GO. Kodlama, migration,
merge ve production HOLD.** Sahip notu yalnız tasarım belgelerine, ilgili
kaynak koduna ve yayımlanan ölçüm betiğine dayanır; ölçümler yeniden
çalıştırılmadı.

| ID | Karar | İşlendiği yer |
| --- | --- | --- |
| K-01 | **C2 depolama: V1 için B** (`JOB_ASSIGNMENT_OFFER_OPENED.metadata.recovery`). Gerekçe: migration açmamak ve sınırlı nedensel kanıtı aynı transaction'da yazılan mevcut olayla ilişkilendirmek. B, Connected Workflows için genel amaçlı ilişki deposu **değildir**; RESCUE-006 veya başka modül daha geniş ilişki sorgusu isterse ayrı mimari karar alınır. Ölçümler production performans garantisi değildir; gerçek DTO projeksiyonu, eşzamanlı yük ve soğuk önbellek ölçülmedi (IC-04 C3'te tekrar). | [02](02-c2-storage-architecture.md), [07](07-decisions-and-risks.md), [09](09-c2-storage-comparison.md) |
| K-02 | **C3-S3: yalnız past-start kaynaklı müdahale kapsamda.** Kalıcı episode üretilmez; yeni teklif açıldığı anda kilit altında doğrulanan olgu kanıta yazılır: karar anı (`observedAt`), kaynak iş sürümü (`jobVersion`), önceki planlanan başlangıç (`previousScheduledAt`). C1 değişmez; sahte teklif veya talep yok. | [02 §2](02-c2-storage-architecture.md), [03 §3](03-c2-transaction-contract.md), [04 §2](04-c3-tracking-architecture.md) |
| K-03 | **Kaynak rolleri:** `INTERVENED` (komutun ele aldığı vaka), `CONTEXT` (müdahale sırasında açık olan diğer vaka), `RESOLVED` (aynı transaction'da açıkça sonuçlandırılan vaka). `resolution: null` düzeltme veya nedensel çözüm kanıtı değildir; yalnız `CONTEXT` taşıyan kanıt yazılmaz ve takip üyeliği üretmez. Arayüz `CONTEXT`'i neden-sonuç cümlesine bağlamaz. | [02](02-c2-storage-architecture.md), [03](03-c2-transaction-contract.md), [04](04-c3-tracking-architecture.md), [05 §3](05-c4-ui-ux-architecture.md) |
| K-04 | **Zincir bütünlüğü:** zincir korunur (C2-D09). Yazma anında öncül kaydı okumayla aynı tam doğrulamadan geçmeden zincir kurulmaz; okuma anında yalnız tek adım öncül ve kopyalanan kaynakların doğrudan referansları denetlenir. Özyinelemeli gezinme yok. Eski halkanın sonradan bozulması okumada yakalanmaz ama gösterilen kaynakları değiştiremez; bu sınır kabul edilmiş ve testle sabitlenir. | [02 §4](02-c2-storage-architecture.md), [03 §3](03-c2-transaction-contract.md) |
| K-05 | **R1 ve R2 C2'den önce iki ayrı küçük PR.** R1 testi, monoton zamanın planlanan başlangıcı ve kabul zamanının anlamını bozmadığını ve C1 doğrulanmış halef bağlantısını koruduğunu gösterir. | [06 §2](06-test-and-acceptance.md), [08](08-implementation-handoff.md) |
| K-06 | **C3/C4 kapsam ve UX:** C3-S1 offboarding ve C3-S2 iptal + başka iş V1 dışı; sıralama en yakın kabul deadline'ı önce; aktif kuyruk öncelikli; imzalı 15 dk cursor; ayrı, toplanmayan sayaçlar; mevcut realtime ve zaman sınırı sözleşmesi. Tek rota, URL'de görünüm/filtre, yalnız etkin sekmenin yüklenmesi ve etkin görünüm sayaçları kabul. Sekme adı **"Yanıt beklenenler"**. Mevcut `ManagerRecoveryDrawer` korunur. Çalışmayan yer tutucu sekme yasak. Migration 049 canlı rezervasyonunda aktif kuyruk ile C1 geçmişin farklı anlamı korunur. | [04](04-c3-tracking-architecture.md), [05](05-c4-ui-ux-architecture.md) |
| K-07 | **C4-D02 kabul:** C1'e yetki kontrollü, minimal isim/başlık/müşteri projeksiyonu. Güncel müşteri/personel bilgisi tarihsel olgularla karıştırılmaz; yeni alanlar episode üyeliğini, sayaçları ve cursor sırasını değiştirmez. Geçmiş ekranı (C4-a) C3'ü beklemeden geliştirilebilir. | [05 §4](05-c4-ui-ux-architecture.md), [06 §5](06-test-and-acceptance.md) |
| K-08 | **Uygulama sırası:** PRE-1 → C4-a → PRE-2 → C2 → C3 → C4-b. C4-a bağımsız ilerleyebilir; dosya sahipliği ve entegrasyon sırası korunur. ENG-A (#558) mimari tasarımı ayrı worktree'de araştırma olarak ilerleyebilir; `JobDetail.tsx` gibi ortak dosyalarda eşzamanlı uygulama değişikliğine izin verilmez. | [08](08-implementation-handoff.md) |

## Ek inceleme (2026-12-01, head `e0f0249`)

Sahip incelemesi P0/P1 bulmadı; iki P2 sözleşme düzeltmesi istedi ve
yalnız belgelerde işlendi:

| ID | Düzeltme | İşlendiği yer |
| --- | --- | --- |
| K-09 | `RESOLVED` kaynağı gerçek talep satırıyla eşleşir (kapalı durum, çözüm kodu, `resolved_at = recovery.observedAt`); uyuşmazlık UNKNOWN. `CONTEXT`, talep sonradan kapansa da geçerli kalır. Karar anı `observedAt` bu yüzden `recovery` düzeyine taşındı ve zincirde aynen kopyalanır. Migration 064 alanları yeterli; yeni migration yok. | [02 §2, §4](02-c2-storage-architecture.md), [03 §3](03-c2-transaction-contract.md) |
| K-10 | `CONTEXT` ve zincir davranışı tek tabloda (CTX-1…CTX-5) tanımlandı; sahibi 03 §3a, 01/04/06/07 aynı kopyayı taşır. | [03 §3a](03-c2-transaction-contract.md#3a-bağlam-ve-zincir-sözleşmesi) |

Her dilim için uygulama başlangıcı, merge ve production ayrı açık onay ister.
