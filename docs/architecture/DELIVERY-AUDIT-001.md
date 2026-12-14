# DELIVERY-AUDIT-001 — Teslimat yaşam döngüsü incelemesi

**Tarih:** 14 Aralık 2026
**Kaynak taban:** `abe7e48` (`origin/main`) + yerel, birleştirilmemiş V3 süreklilik çalışması
**Kapsam:** Araştırma, mimari inceleme ve dokümantasyon. Kısmi teslimat kodu **yazılmadı**. Depo/Stok, lojistik, sevkiyat ve finans bu çalışmada uygulanmadı.
**Yöntem:** Kaynak kodu, migration kataloğu, PostgreSQL 17.11 kısıtları ve izole sentetik veritabanında gerçek denemeler.

---

## 1. Yönetici özeti

Bugün sistem **satılan miktarı** satış kartında, **teslim edildiği beyan edilen miktarı** teslimat kartının kalemlerinde tutar. İkisi de `numeric`; ikisi de miktarın sahibi gibi görünür, fakat hiçbiri bağımsız fiziksel kanıt değildir. Teslimat kalemindeki `delivered_at` ve karttaki `delivery_evidence='DECLARED'` bir **personel/yönetici beyanıdır**; stok hareketi, sevkiyat kaydı veya müşteri imzası değildir.

V3'ün tam teslimat yolu kasıtlı olarak katıdır: satış kalemleri ile teslimat kalemleri **birebir ve miktar olarak eşit** olmak zorundadır ve her kalemin gerçek teslim zamanı girilmelidir. Dolayısıyla "10 adedin 6'sı teslim edildi" bilgisi V3 üzerinden kaydedilemez. Bugün bu bilgi yalnızca serbest metin açıklama olarak kalır; ne kalan miktar hesaplanır, ne yeni iş kartı açılır, ne stok hareketi oluşur.

Deneme zinciri altyapısı (SALE-003.1) vardır: bir satışa en fazla bir kök teslimat, her denemenin en fazla bir halefi ve aktif durumda en fazla bir teslimat kartı olabilir. Ancak V3'ün uygunluk sorgusu **iptal edilmiş veya geçersiz kılınmış önceki denemeleri de sayar**; bu nedenle V3, birden fazla deneme geçmişi olan bir satışta açılamaz. Bu, mevcut zincir ile V3 arasındaki somut uyumsuzluktur.

İade, stok düşümü, kısmi miktar bakiyesi veya ödeme-teslimat mutabakatı için hiçbir tablo, kolon ya da olay sözlüğü yoktur. "Satış yapıldı, ödeme alındı, teslimat yok" durumu mevcuttur ve mevcut V3 korumaları ödemeyi teslim kanıtı olarak kabul etmez.

---

## 2. Bugün sistem ne yapıyor? (senaryo senaryo)

| Senaryo | Bugünkü davranış | Kanıt |
|---|---|---|
| **Tam teslimat** | V3: her kalemin zamanı + fiziksel teslim teyidi ile `APPLY`; kart `WAITING_APPROVAL`, `delivery_evidence='DECLARED'`, `delivery_evidence_source='SUBMITTED'`. Yönetici `FIELD_VERIFICATION_REQUIRED` olmadan onaylayamaz. | `outcome-service.ts` `applyDelivery()`; `083_outcome_review.sql` `outcome_commit_guard`; `server/tests/outcome-review-postgres.test.ts` T1 |
| **Bir kalemin kısmen teslimi** | V3 reddeder. `applyDelivery` tüm kalemlerin kimliğini ve miktarını eşleştirir; `parseOutcome` `physicalDelivery:true` ister. Kısmi miktar için alan yok. | `outcome-service.ts:233-234`, `outcome-policy.ts:93-100` |
| **Birden fazla üründen bazılarının teslimi** | Aynı reddedilme. Ürün bazında kısmi seçim yok; "hepsi ya da hiçbiri" beyanı. | `saleValid` EXCEPT ALL kontrolü, `outcome-repository.ts:65-68` |
| **Farklı tarihlerde teslimatlar** | Desteklenir: her `job_card_delivery_items` satırının kendi `delivered_at` değeri vardır; V3 bunları tek tek zorunlu kılar. Aralık `[atama anı, gönderim anı]` ile sınırlıdır. | `outcome-service.ts:236-245`; `job_outcome_delivery_lines` |
| **Kısmi teslimattan sonra iptal** | Kısmi teslimat kaydedilemediği için V3'te böyle bir ara durum yoktur. Olağan akışta kalem bazında `delivered_at` işaretlenebilir; iptal sonrası bu işaret ve activity geçmişi kalır, stok hareketi oluşmaz. | `DELIVERY_ITEM_UPDATED` activity; `delivery_evidence` tek yönlü işaret |
| **Personel değişikliği** | `outcome_origin_id` atandıktan sonra `OUTCOME_IDENTITY` guard'ı atanan kişi, müşteri, satış ve kabul alanlarını değiştirmeyi engeller. Bundan önceki normal devir serbesttir; devir sonrası eski beyan yeni kişiye taşınmaz. | `083_outcome_review.sql:289-293` |
| **Yanlış veya mükerrer teslimat kaydı** | Kalem satırı `DELETE` ile silinebilir; DB'de silmeyi yasaklayan trigger yoktur. V3'te `job_outcome_delivery_lines` + `outcome_commit_guard` aynı olay için bir kez yazılır, tekrar makbuzu (`processed_actions`) aynı yanıtı döndürür. `delivery_evidence` marker'ı `WHERE delivery_evidence IS NULL` ile tek yönlüdür. | `078` başlığı, `outcome-service.ts:236-245`, `repository.ts markDeliveryEvidence` |
| **Teslimat sonrası ürün iadesi** | **Yok.** Ne iade tablosu, ne iade miktarı, ne de stok geri yazımı var. İade yalnızca not/activity metni olabilir. | Üretim kodunda iade için tablo, kolon veya komut yok |
| **Satış + ödeme var, teslimat yok** | Geçerli bir durumdur. `saleValid` ödeme/satışı kanıt saymaz; V3 için ayrı gerçek teslimat beyanı gerekir. T2 yolu tam olarak bu durumu yönetir. | `outcome-repository.ts:61-68`; `field-evidence-review.md` T2 |
| **İptal edilmiş teslimattan sonra yeniden teslimat** | Zincir altyapısı izin verir: `job_cards_one_open_or_completed_delivery_per_sale_idx` yalnızca CANCELLED/INVALIDATED olmayanları sayar; yeni deneme `delivery_predecessor_id` ile bağlanır. V3 ise önceki denemenin durumuna bakmadan `NOT EXISTS` uygular ve yeni denemeyi uygun görmez. | `078/079` migration; `outcome-repository.ts:62` |
| **Bir satışın birden fazla denemesi** | Doğrusal zincir: kök en fazla bir, halef en fazla bir, çatal yok. Aktif deneme sayısı en fazla bir. İzole denemede ikinci aktif deneme `SQLSTATE 23505` ile reddedildi (`AUDIT_INDEX_FENCE`). | `pg_indexes` + izole `DO` bloğu |
| **V3'ün deneme zinciriyle uyumu** | **Kısmi uyum.** Zincir veri modeli var; V3 uygunluk sorgusu zinciri tanımıyor. İlk deneme sonrası V3 tekrar açılamaz. | Yukarıdaki iki satır |

---

## 3. Şu anki veri sahipliği

| Soru | Bugünkü cevap | Değerlendirme |
|---|---|---|
| Satılan miktarın sahibi kim? | `job_card_sale_items.quantity` (satış kartı, tip `SALE`). Snapshot alanları ürün adı/SKU/marka/model/birim taşır. | Doğru yer. Satış miktarı değişmez işlem gerçeğidir. |
| Fiilen teslim edilen miktarın sahibi kim? | `job_card_delivery_items.quantity` + `delivered_at` (teslimat kartı) ve V3'te `job_outcome_delivery_lines`. | Yer doğru, **anlam yanlış**: alan "teslim edildi" diyor ama içeriği beyan. Zaman damgası bağımsız kanıt değil. |
| Kalan miktar nasıl hesaplanıyor? | Hesaplanmıyor. Türetilen bir bakiye yok. | Eksik. Geçici hesaplama UI'da yapılmamalı; sahibi sunucu olmalı. |
| Kısmi teslimat aynı iş kartında mı? | Bugün kaydedilemediği için tartışmasız. Olağan akışta kalem bazında işaretleme aynı karttadır. | Ürün kararı. Aynı kartta tutmak zinciri ve denetimi kolaylaştırır. |
| Kalan miktar için yeni iş kartı ne zaman? | Bugün hiçbir zaman. SALE-003.1 yeni denemeyi ancak önceki deneme kapatıldıysa (CANCELLED/INVALIDATED) açıyor. | Kural netleşmeli: önceki kapatılınca mı, yoksa açık kalıp bakiye takip edilerek mi? |
| Fiziksel teslimat kaydı, onay ve stok nasıl ayrılır? | Teslimat beyanı ve onay aynı JobCard içinde. Stok hareketi hiç yok. | Üç kavram ayrılmalı: beyan (teslimat kaydı), iş onayı (APPROVE), stok hareketi (gelecek Depo/Stok olayı). |
| İade ve yeniden teslimat geçmişi nasıl korunur? | Korunmaz; iade diye kayıt yok. Yeniden teslimat `delivery_predecessor_id` ile korunur. | İade teslimatı **silmemeli**; ters yönlü olay olarak zincire eklenmeli. |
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
- **Veri bütünlüğü:** Satış miktarı hiç değişmez. Beyanlar append-only olaylarla izlenir. Zincir tek kö ve tek halef kalır.
- **Operasyonel karmaşıklık:** Düşük. Yeni kart açma otomasyonu yok. Kalan miktarın kimin sorumluluğunda olduğu yöneticinin kararına kalır.
- **Gelecek modül entegrasyonu:** Depo/Stok, `declared_quantity` değil yalnızca kendi hareket kaydını okur; bakiye sorgusu ortak bir servis olabilir.
- **Migration etkisi:** Orta. Yeni kolonlar + V3 proof kapsamına yeni alanların eklenmesi + `outcome_commit_guard` revizyonu gerekir. 084 sonrası yeni bir numara gerekir ve ENG ile sıra koordine edilmelidir.

### Alternatif B — Her teslimat denemesi ayrı iş kartı, bakiye türetilmiş görünüm

Her deneme kendi JobCard'ıdır; kalem miktarları **bu denemede teslim edilen miktar** olarak okunur. Kalan miktar hiç saklanmaz; satış kalemleri ile tüm kapanmış/aktif denemelerin toplamı arasındaki fark, sunucu tarafından her okumada hesaplanır. Yeni deneme için yeni kart açılır; önceki kart kapatılmadan yenisi açılamaz (mevcut index bunu zaten zorunlu kılar).

- **UX:** Kullanıcı teslimat geçmişini kartlar arasında takip eder; tek ekranda kalan miktar görünür ama kaynağı birden fazla karttır.
- **Veri bütünlüğü:** Yüksek. Hiçbir kayıt "kalan"ı saklamadığı için çelişkili bakiye oluşamaz. Mevcut 078/079 zincir kısıtları doğrudan kullanılır.
- **Operasyonel karmaşıklık:** Orta-yüksek. Yeni kart açma, atama, teklif ve takip adımları zincirde çoğalır; V3'ün mevcut `NOT EXISTS` kuralı düzeltilmeden hiçbir denemede açılamaz.
- **Gelecek modül entegrasyonu:** İyi. Her deneme bağımsız bir iş olayıdır; Depo/Stok hareketi deneme kimliğine bağlanabilir.
- **Migration etkisi:** Düşük şema, orta kod. Yeni kolon gerekmez; V3 uygunluk sorgusu ve `saleValid` mantığı değişir, guard'ın kanıt kapsamı genişler.

### Karşılaştırma

| Kriter | A (aynı kart + bakiye) | B (ayrı deneme kartları) |
|---|---|---|
| Kullanıcı deneyimi | Daha az ekran, daha az adım | Geçmiş daha görünür, daha fazla gezinme |
| Veri bütünlüğü | Bakiye alanı eklenirse tutarlılık riski | Türetilmiş bakiye, saklanan çelişki yok |
| Operasyonel karmaşıklık | Düşük | Orta-yüksek |
| Modül entegrasyonu | Beklenen kaynak belirsiz | Deneme kimliği net bağlantı noktası |
| Migration etkisi | Orta (kolon + guard) | Düşük şema, orta kod (V3 uygunluğu) |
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
