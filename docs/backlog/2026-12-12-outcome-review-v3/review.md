# Tasarım incelemesi · 12 Aralık 2026

[Uygulama kararı ve kanıt sınırları](implementation.md) geçerlidir. Ürün sahibi altı kararı kabul etti. İlk tasarımdaki koşullu ifadeler karar öncesine aittir. Yerel uygulama izni yayın yetkisi vermez.

[Ürün sözleşmesi](README.md) · [Kabul planı](acceptance.md)

## Dayanak ve sınır

Ana inceleme, d5ae4c7 tabanındaki JOB kararları, PM uygunluğu, JOB-008 takip üretimi, JOB-010 süre dolumu, 043/044/049/064/065/076/082 şemaları, web okuyucuları ve R4 aktivasyon sözleşmesiyle karşılaştırıldı. Özel operasyon envanteri yalnız vaka örüntülerinin ayrımı için kullanıldı. Gerçek teslimler, geçmiş görüşme ve gelecek randevunun amacı doğrulanmış kabul edilmedi.

Bağımsız Model Fleet eleştirmeni kurgusal bir kiralama örneği üzerinden aynı geçiş, yetki, zaman, uyumluluk ve kurtarma kurallarını dört turda değerlendirdi. İncelemeye özel depo içeriği, açık kart verisi ve operasyon dosyaları verilmedi. Kaynak koda eşleme ve son karar ana incelemeye aittir. Bu yöntem mimari karşı örnekleri sınar. Dördüncü tur E1 süre dolumu ek yolunu inceledi. Önerilen kalıcı zaman aşımı kanıtı, her gönderim için tek karar ve mevcut çocuk bağını koruma şartları fiziksel modele ve kabul planına eklendi. Bu yol ayrı ürün onayı ister. Uygulama, bağımsız kaynak kodu denetimi, güvenlik testi ve gerçek çalışma zamanı kanıtı sonraki aşamalara aittir.

## Bulgular ve karşılıkları

İlk tur uygulamaya hazır bulmadı. İkinci turda başarısız rezervasyon sonrası sıra, zorunlu görevli ayrılışı, onay aktörü ve bağımsız kurtarma kanıtının kaynağı netleştirildi. Üçüncü tur soyut sözleşmede açık tasarım engeli bulmadı. Kurtarma kayıtlarının varlığı ve kapsamı için operasyonel kanıt şartını korudu.

| İlk tur bulgusu | Tasarımda kapanış | Kabul kanıtı |
|---|---|---|
| P1 · Çakışan başvurular | Kart kilidi, ilk geçerli rezervasyon, süre dolumu önceliği ve eski zaman devrinin yasaklanması | Eşzamanlı yanıt, worker ve yönetici, eşitlik ve kazananın başarısızlığı |
| P1 · Eski plana ait yetki | Ayrı iş, 043 revizyonu, inceleme, görevli ve plan nesli kontrolleri | Değerler aynı olsa bile eski revizyon reddi, zorunlu devir |
| P1 · Süresi dolan rezervasyon | Tüketim anında süre denetimi, terminal EXPIRED, yeni nesil | Gecikmiş onay, geri çekme, zorunluluk değişimi ve yarış |
| P1 · Kapanışta yazma | Kalıcı bakım engeli, tüm yazıcıların durması, tek hizmet nesli | Eski PID, açık transaction, yarım kalmış işlem, reboot |
| P1 · Restore tutarlılığı | Bağımsız işlem kanıtıyla mutabakat, eksikte kapalı kalma | Hedefte görünmeyen sonraki başarı ve yedek sonrası belirsiz 24 saatlik kayıp penceresi |
| P1 · Kendi sonucunu onaylama | Aktör ayrımı ve onay anında kaynakların yeniden kontrolü | Rol değişikliği ve geçersizleşmiş kaynak satış |
| P2 · Kanıt ve uyumluluk | İddia ile uygulanan teslimin ayrımı, saat sınırları, G kaydı ve eski sözlük yalıtımı | T1/T2, G, sürümler arası okuma ve kapatma matrisi |

## Doğrulama kapsamı

- `git rev-parse HEAD` ile ilk taban d5ae4c7250d55da0f3b08b3af2cacc5218ce6a18, dal `docs/sonuclandirma-incelemesi-v3`. Hazırlıkta GitHub main karşılaştırması aynı tabanı verdi. Kodlama öncesi yeniden doğrulanır.
- Dokümantasyon kontrolleri için `git diff --cached --check`, dosya listesi, yerel bağlantı ve tablo denetimi uygulandı. Altı yeni belgedeki 48 yerel bağlantı ve 10 tablo kontrol edildi. Geçiş kuralları [fiziksel model](physical-model.md), [yayın sözleşmesi](rollout.md) ve [karar matrisi](decisions.md) arasında karşılaştırıldı.
- Ürün kararları, özellikle E1 alt sınırı ve takip ilişkisi, S1 ve G kapsamı açık onay bekler. Tek hizmet nesli bakım düzeni ve bağımsız kurtarma kanıtı teknik fizibilite gerektirir. Bu inceleme hiçbir çalışma zamanı testini geçmiş saymaz.
