# DELIVERY-AUDIT-001 — Teslimat yaşam döngüsü incelemesi

**Tarih:** 14 Aralık 2026

**Güncel kapsam** · [Tek kısmi teslimat iyileştirmesi](DELIVERY-001.md) altında DA-P1-01 ve DA-P1-02 açık. Aşağıdaki bulgular kendi test sürümlerine aittir. [#696](DELIVERY-001-reconciliation.md) yalnız mevcut PM/V3 akışını ve SALE-003 tekrar kontrolünü düzeltir. Geçici mutabakat önerisi iptal edildi. Önceki geniş mimari, yeni iş talimatı oluşturmaz.

**İlk deneyin tarihsel tabanı:** `abe7e48` + yerel, birleştirilmemiş V3 süreklilik çalışması
**Kapsam:** Araştırma, mimari inceleme ve dokümantasyon. Kısmi teslimat kodu **yazılmadı**. Depo/Stok, lojistik, sevkiyat ve finans bu çalışmada uygulanmadı.
**İlk deneyin yöntemi:** Kaynak kodu, migration kataloğu, PostgreSQL 17.11 kısıtları ve izole sentetik veritabanında gerçek denemeler.

**14 Aralık · Bağımsız inceleme** — [Rapor ve manifestli kanıt](https://chatgpt.com/space/page_337779c212648191bd661c39201bfbca). Taban `d9a473ed6d6c6fc8b770f5565c0e507631cb0693`, aday `edeee89f7e60858a0273dbb4bf791227f37b447f`. PostgreSQL 17.12 ve sentetik kurumlarla A, B, D, E iki sürümde, C ve F adayda çalıştırıldı. Servis, HTTP test düzeneği ve veritabanı sorguları ayrı kanıtlardır. Chrome ve Chromium’daki açıklama akışı, API ile yapılan miktar deneylerinden ayrıdır.

**Yeniden kabul başlangıcı** — PR #696 `a6846c613f7379fdaba8224a8cd4439d7b9f858f`, main `6e15c434c56b6454d431cb8b819506c308215e55`. İlk ve bağımsız deneyler bu sürüm için otomatik kabul sağlamaz. [Güncel çalışma kaydı](https://chatgpt.com/space/page_bc9dc2f353348191b1fe5b32833079b4) her koşuyu ilgili commit ile ayırır. [DELIVERY-001 taslağı](DELIVERY-001.md) ürün kararı bekliyor.

---

## 1. Yönetici özeti

Bugün sistem **satılan miktarı** satış kartında, **teslim edildiği beyan edilen miktarı** teslimat kartının kalemlerinde tutar. İkisi de `numeric`; ikisi de miktarın sahibi gibi görünür, fakat hiçbiri bağımsız fiziksel kanıt değildir. Teslimat kalemindeki `delivered_at` ve karttaki `delivery_evidence='DECLARED'` bir **personel/yönetici beyanıdır**; stok hareketi, sevkiyat kaydı veya müşteri imzası değildir.

**DA-P1-01 · Fazla teslimat riski.** Deney A’da tamamlanmış satış ve bağlı kartın her ikisi de 10 adetle başladı. V3’ün tüm kalemleri eşleştiren tam teslim beyanı 6/10 için 409 verdi. Eksik teslim açıklaması ana dalda `WITHDRAW`, adayda `REPORT_NOT_DELIVERED` ve yönetici `RETURN` adımlarıyla geçmişte kaldı. İptalden sonra kanıt sınıfı `NONE`, işlem `OPEN_REPLACEMENT` oldu. Yeniden deneme açıkken yönetici başka personele tekrar 10 planlayabildi (HTTP 201). İkinci kart kullanıcı komutu gerektirdi. Gerçek sevkiyat yapılmadı.

**DA-P1-02 · Açık kalan yükümlülük.** Deney B’de olağan satış onayında açılan 10 adetlik kartı personel kabul edip başlattı. Miktarı 6’ya indirdi, zamanı girip onaya yolladı. Yönetici iş onayı sonrası satış 10, kart 6, durum `COMPLETED`, işaret `DECLARED` kaldı. Kalan 4 için deneme `409 SALE_DELIVERY_OPEN_OR_COMPLETED` verdi. 079 açık veya tamamlanmış kartı tek bir yer olarak sayıyor. İki deneyde de kaynak satış kalemi bazında kalan miktar ve sorumlu izlenmiyor. İki risk de açık.

Deneme zinciri altyapısı (SALE-003.1) vardır: bir satışa en fazla bir kök teslimat, her denemenin en fazla bir halefi ve aktif durumda en fazla bir teslimat kartı olabilir. Ancak V3'ün uygunluk sorgusu **iptal edilmiş veya geçersiz kılınmış önceki denemeleri de sayar**; bu nedenle V3, birden fazla deneme geçmişi olan bir satışta açılamaz. Bu, mevcut zincir ile V3 arasındaki somut uyumsuzluktur.

İade amaçlı kart var. Kaynak kaleme bağlı ters hareket, stok kabulü ve ödeme mutabakatı yok. Bir işin onaylanması satışa bağlı tüm teslim yükümlülüğünün bittiğini kanıtlamaz.

---

## 2. Bugün sistem ne yapıyor? (senaryo senaryo)

| Senaryo | Bugünkü davranış | Kanıt |
|---|---|---|
| **Tam teslimat** | V3: her kalemin zamanı + fiziksel teslim teyidi ile `APPLY`; kart `WAITING_APPROVAL`, `delivery_evidence='DECLARED'`, `delivery_evidence_source='SUBMITTED'`. Teyitsiz onay `FIELD_VERIFICATION_REQUIRED` verir. | `outcome-service.ts` `applyDelivery()`; `083_outcome_review.sql` `outcome_commit_guard`; `server/tests/outcome-review-postgres.test.ts` T1 |
| **Kısmi miktar** | V3 tam beyanı 6/10 için reddeder. Olağan kartın miktarı ise teslim sırasında 6’ya indirilebilir. | Deney A ve B, `service.ts` kalem düzenleme, `outcome-service.ts` tam beyan |
| **Birden fazla üründen bazılarının teslimi** | Aynı reddedilme. Ürün bazında kısmi seçim yok; "hepsi ya da hiçbiri" beyanı. | `saleValid` EXCEPT ALL kontrolü, `outcome-repository.ts:65-68` |
| **Farklı tarihler** | İki ayrı üründen 10 ve 3 adet için iki farklı günün zamanı tek tam beyanda kabul edildi. Aynı satış satırında iki günde 6+4 desteği doğrulanmadı. | C, servis ve PostgreSQL |
| **Kısmi teslimden sonra iptal** | Serbest açıklama korunurken tamamlanmamış teslimatın kanıt sınıfı NONE kalabilir. İptal tek başına sıfır teslimi kanıtlamaz. | A, teslimat deneme geçmişi |
| **Devir ve yeniden planlama** | Açık olumsuz incelemede 409, inceleme sonlandıktan sonra aynı komut 200. Eski personel 403 aldı. Yeni sorumluya etkin bir beyan geçmedi. Uygulanmış V3 kaydının kimliğini ayrıca 083 korur. | F, HTTP ve `assertNoOpenOutcome` |
| **Silme ve tekrar** | Düzenlenebilir satır ve V3 kanıtına bağlı geçmiş satır farklıdır. İkincisinin DELETE denemesi 23503 verdi ve geri alındı. Tam beyanın tekrarında kanıt sayısı ikide kaldı. | C, 083 dış anahtarı ve başarılı işlem makbuzu |
| **İade** | `RETURN` amaçlı 2 adetlik ayrı iş açıldı, başlatıldı ve onaylandı. Kaynak satış bağı boştu. Satış satırıyla mutabakat veya stok girişi oluştuğu sonucu çıkarılamaz. | E, `job-cards/types.ts` ve `reports/repository.ts` |
| **Satış ve ödeme** | Sentetik “Sale paid” açıklaması teslim yerine geçmedi. Finansal işlem veya gerçek tahsilat sınanmadı. | A, T2 başlangıç verisi |
| **İptal edilmiş teslimattan sonra yeniden teslimat** | Zincir altyapısı izin verir: `job_cards_one_open_or_completed_delivery_per_sale_idx` yalnızca CANCELLED/INVALIDATED olmayanları sayar; yeni deneme `delivery_predecessor_id` ile bağlanır. V3 ise önceki denemenin durumuna bakmadan `NOT EXISTS` uygular ve yeni denemeyi uygun görmez. | `078/079` migration; `outcome-repository.ts:62` |
| **Bir satışın birden fazla denemesi** | Doğrusal zincir: kök en fazla bir, halef en fazla bir, çatal yok. Aktif deneme sayısı en fazla bir. İzole denemede ikinci aktif deneme `SQLSTATE 23505` ile reddedildi (`AUDIT_INDEX_FENCE`). | `pg_indexes` + izole `DO` bloğu |
| **V3 ve deneme zinciri** | İlk kartta REQUEST vardı. CANCELLED veya INVALIDATED önceki kartla ayrı başlangıç verisinde eylem yoktu ve komut 409 verdi. Yeniden deneme izni V3 izni sağlamaz. | D, `outcome-repository.ts` uygunluk sorgusu |

---

## 3. Şu anki veri sahipliği

| Soru | Bugünkü cevap | Değerlendirme |
|---|---|---|
| Satılan miktarın sahibi kim? | `job_card_sale_items.quantity` (satış kartı, tip `SALE`). Snapshot alanları ürün adı/SKU/marka/model/birim taşır. | Doğru yer. Satış miktarı değişmez işlem gerçeğidir. |
| Fiilen teslim edilen miktarın sahibi kim? | `job_card_delivery_items.quantity` + `delivered_at` (teslimat kartı) ve V3'te `job_outcome_delivery_lines`. | Yer doğru, **anlam yanlış**: alan "teslim edildi" diyor ama içeriği beyan. Zaman damgası bağımsız kanıt değil. |
| Kalan miktar nasıl hesaplanıyor? | Hesaplanmıyor. Türetilen bir bakiye yok. | Eksik. Geçici hesaplama UI'da yapılmamalı; sahibi sunucu olmalı. |
| Kısmi teslim aynı kartta mı? | Olağan işte kalem miktarı değişebilir. Bağımsız kısmi gerçekleşme ve kalan kaydı yoktur. | Yeni kart veya aynı işte devam etme kararı açıktır. |
| Kalan miktar için yeni iş kartı ne zaman? | Bugün hiçbir zaman. SALE-003.1 yeni denemeyi ancak önceki deneme kapatıldıysa (CANCELLED/INVALIDATED) açıyor. | Kural netleşmeli: önceki kapatılınca mı, yoksa açık kalıp bakiye takip edilerek mi? |
| Fiziksel teslimat kaydı, onay ve stok nasıl ayrılır? | Teslimat beyanı ve onay aynı JobCard içinde. Stok hareketi hiç yok. | Üç kavram ayrılmalı: beyan (teslimat kaydı), iş onayı (APPROVE), stok hareketi (gelecek Depo/Stok olayı). |
| İade ve yeniden deneme | RETURN amacı iade işini, `delivery_predecessor_id` önceki denemeyi belirtir. | İade edilen kaynak gerçekleşme ve yükümlülük etkisi ayrıca belirlenmelidir. |
| Gelecek Depo/Stok modülü kayıtları nasıl kullanır? | Tüketilebileceği güvenilir bir "fiilen teslim edildi" kaydı yok. | Depo/Stok yalnızca kendi hareket kaydını kanıt saymalı; V3 beyanlarını hareket olarak okumamalı. |
| Tarihsel beyanlar yanlış yorumlanmadan nasıl korunur? | `delivery_evidence='DECLARED'` + `LEGACY_DERIVED/UNVERIFIABLE` ayrımı var, fakat tek yönlü. | Ayrım korunmalı; geçmiş `DECLARED` satırları asla `STOCK_MOVEMENT` olarak etiketlenmemeli. |

---

## 4. Kavramsal model önerisi (karar değil)

```
SALE (satış kartı)
  └── job_card_sale_items              → satılan miktar (değişmez iş gerçeği)
        │
        └── PRODUCT_DELIVERY kartı      → teslimat denemesi (JobCard yaşam döngüsü)
              └── job_card_delivery_items
                    ├── declared_quantity  → personelin bildirdiği miktar
                    ├── verified_quantity  → yalnızca bağımsız kanıt varsa
                    └── delivered_at       → bildirilen/teyit edilen zaman (ayrı alanlar)

  kalan = satılan - Σ(verified_quantity veya declared_quantity; hangi kural kabul edilirse)
```

Üç ayrım kritiktir:

1. **Beyan** (`DECLARED`) ile **doğrulanmış** (`VERIFIED`) miktar aynı kolonda tutulmaz.
2. **İş kartı onayı** (`APPROVE`) fiziksel gerçeği doğrulamaz; yalnızca işin kapanmasına karar verir.
3. **Stok hareketi** yalnızca Depo/Stok modülünün kendi işlem kaydından doğar; V3'ten beslenmez.

---

## 5. Mimari alternatifler

### Alternatif A — Bakiye aynı teslimat kartında, deneme zinciri korunur

Satılan miktar satışta kalır. Teslimat kartındaki her kalem `declared_quantity` ve `delivered_at` taşır. Kalan miktar sunucuda, satış kalemi ile teslimat kalemleri arasındaki farktan türetilir. Yeni deneme yalnızca önceki deneme kapatıldığında açılır ve `delivery_predecessor_id` ile bağlanır. V3'ün "tüm kalemler" kuralı, "bu denemede bildirilen tüm kalemler" olarak yorumlanır; kalan miktar için otomatik kart açılmaz.

- **UX:** Tek kart, tek form. Personel gerçekleşen miktarı girer, kalan miktar kartta okunur.
- **Veri bütünlüğü:** Satış miktarı hiç değişmez. Beyanlar append-only olaylarla izlenir. Zincir tek kök ve tek halef kalır.
- **Operasyonel karmaşıklık:** Düşük. Yeni kart açma otomasyonu yok. Kalan miktarın kimin sorumluluğunda olduğu yöneticinin kararına kalır.
- **Gelecek modül entegrasyonu:** Depo/Stok, `declared_quantity` değil yalnızca kendi hareket kaydını okur; bakiye sorgusu ortak bir servis olabilir.
- **Migration etkisi:** Orta. Yeni kolonlar + V3 proof kapsamına yeni alanların eklenmesi + `outcome_commit_guard` revizyonu gerekir. 084 sonrası yeni bir numara gerekir ve ENG ile sıra koordine edilmelidir.

### Alternatif B — Her teslimat denemesi ayrı iş kartı, bakiye türetilmiş görünüm

Her tahsis kendi JobCard’ına bağlanır. Yalnızca kabul edilen gerçekleşmeler açık yükümlülüğü azaltır. Yeni iş için önceki tahsisin çözülmesi gerekir. Plan toplamı fiziksel gerçekleşme sayılamaz.

- **UX:** Kullanıcı teslimat geçmişini kartlar arasında takip eder; tek ekranda kalan miktar görünür ama kaynağı birden fazla karttır.
- **Veri bütünlüğü** satış kalemi kimliği ve sunucuda atomik tahsis kontrolü gerektirir. 079 aynı satıştaki farklı iş bölümlerini ayıracak şekilde yeniden tasarlanmalıdır.
- **Operasyonel karmaşıklık:** Orta-yüksek. Yeni kart açma, atama, teklif ve takip adımları zincirde çoğalır; V3'ün mevcut `NOT EXISTS` kuralı düzeltilmeden sonraki denemelerde açılamaz.
- **Gelecek modül entegrasyonu:** İyi. Her deneme bağımsız bir iş olayıdır; Depo/Stok hareketi deneme kimliğine bağlanabilir.
- **Migration etkisi yüksek.** Kaynak bağları, tahsis, gerçekleşme ve zincir kısıtları ile V3 uygunluğu birlikte değişir.

### Karşılaştırma

| Kriter | A (aynı kart + bakiye) | B (ayrı deneme kartları) |
|---|---|---|
| Kullanıcı deneyimi | Daha az ekran, daha az adım | Geçmiş daha görünür, daha fazla gezinme |
| Veri bütünlüğü | Bakiye alanı eklenirse tutarlılık riski | Türetilmiş bakiye, saklanan çelişki yok |
| Operasyonel karmaşıklık | Düşük | Orta-yüksek |
| Modül entegrasyonu | Beklenen kaynak belirsiz | Deneme kimliği net bağlantı noktası |
| Migration etkisi | Orta (kolon + guard) | Yüksek (079, kaynak kimliği, tahsis, V3) |
| Ana risk | "Beyan" ile "doğrulama" yine karışabilir | Zincir büyür, V3 her denemede kapanır |

**Öneri (karar değil):** Kısmi teslimatın *kaydı* için A, *sorumluluğun* bölünmesi için B daha uygundur. Ürün sahibi önce "kalan miktar için yeni iş kartı açılacak mı?" sorusunu yanıtlamalı; bu yanıt iki alternatiften birini seçer. Seçim yapılmadan kod yazılmamalıdır.

---

## 6. Ürün sahibine sorulması gereken karar soruları

1. Kısmi teslimat aynı iş kartında mı kaydedilecek, yoksa kalan miktar için yeni bir JobCard mı açılacak?
2. Yeni deneme, önceki deneme CANCELLED/INVALIDATED olmadan açılabilir mi, yoksa mevcut "önce kapat" kuralı korunmalı mı?
3. "Teslim edilen miktar" alanı personel beyanı mı, yoksa yönetici teyidiyle doğrulanmış miktar mı olacak? İkisi ayrı alanlar mı?
4. Kalan miktar saklanacak mı, yoksa her okumada türetilecek mi? Saklanacaksa kim yazabilir?
5. Kısmi teslimat sonrası mevcut V3 "tüm kalemler, eşit miktar" kuralı nasıl değişecek: "bu denemedeki tüm kalemler" mi, yoksa "kalem başına kısmi miktar" mı?
6. İade nasıl kaydedilecek: ters miktarlı yeni bir olay mı, yoksa ayrı iade kartı mı? İade stok hareketi sayılacak mı?
7. V3'ün önceki denemeleri dikkate alma kuralı: önceki deneme sayılmaz mı (yeni deneme mümkün), yoksa tüm zincir kanıt olarak mı okunur?
8. Depo/Stok gelene kadar `delivered_at` alanı ne olarak adlandırılmalı ki gelecekte otomatik stok hareketi sanılmasın?
9. Ödeme alınmış ama teslim edilmemiş satışlar için ayrı bir uyarı ya da rapor ihtiyacı var mı? (Mevcut sistem bunu sessizce tutuyor.)
10. Personel değişikliği sonrası önceki beyan hangi koşulda yeni atanan kişiye devredilebilir? (Bugün devredilmez ve bu bilinçli bir korumadır.)

---

## 7. Sınırlar ve açık riskler

- Bu rapor **kod değişikliği içermez**. Kısmi teslimat uygulaması HOLD durumundadır.
- İzole testlerde gerçek müşteri, personel veya production verisi kullanılmadı.
- Depo/Stok, lojistik, sevkiyat ve finansal hareket doğrulaması yapılmadı; ilgili altyapı yoktur.
- Eski veri için geriye dönük bakiye hesabı yapılmadı; tarihsel `DECLARED` kayıtları olduğu gibi kalmalıdır.
- SALE-003.1 `SALE_DELIVERY_ATTEMPTS_ENABLED` bayrağının production durumu bu çalışmada değiştirilmedi.
