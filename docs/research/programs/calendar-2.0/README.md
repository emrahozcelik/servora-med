# Takvim 2.0

**Gözlem:** 2026-12-03 · main `005f62d`.
**Statü:** Bağlayıcı olmayan bilgi/araştırma referansı. Uygulama, migration, aktivasyon veya production yetkisi vermez. Mevcut kabul edilmiş sözleşmeler geçerlidir.

SCH-001 ile planlama/doluluk Core'dur; Takvim açıkken manuel kayıtlar katkı sağlar. Kapalıyken bunlar silinmez ve doluluğa katılmaz. JOB-007 ve diğer atama/çakışma kuralları korunur.

## Ürün sahibi yönü (2026-11-25)

Statü: DIRECTION. Karar kaydı uygulayan PR ile yazılır; SCH-001 bu konuları ayrı dilimlere bırakır. Kaynak: [mimari araştırma §5a–§5b](https://github.com/emrahozcelik/servora-med/blob/005f62d93b551b23150b74c6470100ca1a45f0e2/docs/backlog/2026-11-25-core-modules-architecture-research.md#5a-takvim-çekirdek-planlama--takvim-modülü-ürün-sahibi-yön-onayı-2026-11-25).

| Katman | İçerik | Pazarlama yönü |
| --- | --- | --- |
| Planlama (Core) | İş saatleri, personel doluluğu, çakışma kontrolü, atama penceresi, müsait saat araması | Her kurulumda açık, ayrıca satılmaz |
| Takvim (modül) | Takvim ekranı ve görünümleri, manuel kayıtlar, hatırlatıcı worker'ı | Bugünkü takvim; ileride operatör panelinden açılır |
| Takvim 2.0 | Aynı modülün gelişimi | Üst plan veya ek özellik |

Ürün sahibinin dört yanıtı:

1. Müsait saat araması Core'dur (SCH-001 ile uygulandı).
2. Mesai saatleri Core verisidir: organizasyon geneli, UI-002'ye uygun tipli alan. Kapasite ve ekip görünümü modülde kalır.
3. İzin / "müsait değil" bloğu modülde kalır. Temel planda personelin yokluğu işleri engellemez.
4. Modül yeniden açıldığında kapalıyken oluşan çakışmalar tolere edilir ve takvimde işaretlenir; otomatik çözülmez, açmayı engellemez.

Sınıflandırma:

- **Core:** planlanan başlangıç/bitiş; genel göreve isteğe bağlı zaman bloğu (ayrı karar); tek doluluk okuyucusu ve çakışma kontrolleri; doluluk kilitleri; müsait saat araması ve çakışmada en erken boş saat; mesai verisi; son tarih ve saatsiz genel görevler için "Planlanacak" sorgusu.
- **Takvim modülü:** ay/hafta/gün görünümleri, Bugün ajandası, boşluk gösterimi, manuel kayıtlar ve doluluk katkısı, hatırlatıcı worker'ı ve iş hatırlatma senkronu, Overview `upcomingWork`, `calendar.*` bildirimleri.
- **Takvim 2.0 / üst plan:** haftalık saatlik görünüm ve form ile taşıma, ekip/kapasite ekranı, sürükle-bırak, iş başlangıç hatırlatmaları; tekrarlayan kayıtlar, katılımcılı toplantı ve özel kayıt gizliliği (her biri ayrı karar).
- **Ara durum:** "şimdiye taşı ve başlat" ile çakışma açıklaması Core işlemidir; takvim ekranındaki gösterimi modüle, iş detayındaki gösterimi Core'a aittir.

## Açık araştırma ve karar soruları

Onaylı teslim sırası değildir:

- Zaman modeli: genel göreve zaman bloğu; mesai değerleri ve istisnaları; süre esnekliği ve sınırları.
- Personelin günlük/haftalık deneyimi; yönetici kapasite ve çoklu personel planlaması.
- Yönetici tarih değişikliğinde kabulün sıfırlanmasının arayüzde gösterimi (JOB-006).
- Kişisel kayıt türü ve gizliliği.
- Periyodik etkinlikler, dış takvim bağlantıları ve dış kaynaklı kayıtların doluluğa katılımı.
- Öneri tabanlı akıllı planlama.
- Takvimin registry'ye geçişi; worker'ın kapatma/yeniden açma ve veri koruma sözleşmesi.

Haftalık rapor tekrar otomasyonu geri getirilmez. Takvim UI revizyonu mevcut ekran kabulüne bağlıdır.

Kaynak: [DECISIONS.md](https://github.com/emrahozcelik/servora-med/blob/005f62d93b551b23150b74c6470100ca1a45f0e2/DECISIONS.md) JOB-006, JOB-007, SCH-001, JOB-010/011/012; [#510](https://github.com/emrahozcelik/servora-med/pull/510).
