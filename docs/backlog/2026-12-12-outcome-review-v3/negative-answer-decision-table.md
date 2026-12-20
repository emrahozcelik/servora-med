# Olumsuz teslimat yanıtı · durum, rol ve sonraki adım karar tablosu

V3-FIX-02 için uygulanan sözleşme. `AWAITING_MANAGER` fazı korunur; yeni olay `REPORT_NOT_DELIVERED` açık bir olumsuz sonuç bildirimidir ve `WITHDRAW` (beyan geri çekme) ile karıştırılmaz. İncelemeyi kapatmak ile işi çözmek ayrıdır.

## Olay ve durum geçişleri

| Başlangıç | Oyuncu | Olay | Yeni inceleme fazı | Kapalı mı? | İş kartı | Teslim kaydı |
|---|---|---|---|---|---|---|
| — | MANAGER/ADMIN | `REQUEST` | `AWAITING_STAFF` | Hayır | `NEW` (değişmez) | Yok |
| — | MANAGER/ADMIN | `CONFIRM` | `AWAITING_STAFF` | Hayır | `NEW` (değişmez) | Yok |
| `AWAITING_STAFF` | Atanmış STAFF | `APPLY` (tam teslim) | `APPLIED` | Evet | `WAITING_APPROVAL` | `DECLARED/SUBMITTED` |
| `AWAITING_STAFF` | Atanmış STAFF | `REPORT_NOT_DELIVERED` | `AWAITING_MANAGER` | **Hayır** | `NEW` (değişmez) | **Yok** |
| `AWAITING_MANAGER` | MANAGER/ADMIN (teslimat) | `CONFIRM` | `AWAITING_STAFF` | Hayır | `NEW` (değişmez) | Yok — yalnızca yeniden bilgi isteği |
| `AWAITING_MANAGER` | MANAGER/ADMIN | `RETURN` | `RETURNED` | Evet | `NEW` (değişmez) | Yok |
| `AWAITING_MANAGER` | Atanmış STAFF | `WITHDRAW` | `WITHDRAWN` | Evet | `NEW` (değişmez) | Yok |
| `AWAITING_MANAGER` | MANAGER/ADMIN | `CONFIRM` (görüşme) | **Yasak** | — | — | — |

Bu tabloda `CONFIRM` yalnızca teslimat kartlarında ve **yalnızca** olumsuz yanıttan sonra yeniden bilgi istemek için açılır. Görüşme kartlarında olumlu beyanı onaylayan `CONFIRM`, olumsuz yanıtın üzerinde hiçbir zaman açılmaz; sunucu izin listesi bunu zorunlu kılar ve PostgreSQL testi `negative meeting answer never opens the positive CONFIRM decision` bunu kanıtlar.

## Rol izinleri

| Eylem | Atanmış STAFF | Diğer STAFF | MANAGER/ADMIN | Başka kurum | Devre dışı modül |
|---|---|---|---|---|---|
| Review okuma | Evet | 403 | Evet | 403/404 | Okuma sürer |
| `REQUEST` | Hayır | Hayır | Evet | Hayır | Hayır |
| `APPLY` | Evet | Hayır | Hayır | Hayır | Hayır |
| `REPORT_NOT_DELIVERED` | Evet | Hayır | Hayır | Hayır | Hayır |
| `WITHDRAW` (AWAITING_MANAGER) | Evet | Hayır | Hayır | Hayır | Evet |
| `WITHDRAW` (AWAITING_STAFF) | Yalnızca modül kapalıyken | Hayır | Hayır | Hayır | Evet |
| `CONFIRM` | Hayır | Hayır | Koşullu (yukarı) | Hayır | Hayır |
| `RETURN` | Hayır | Hayır | Evet | Hayır | Evet |
| Nihai `APPROVE` | Hayır | Hayır | Evet | Hayır | Etkilenmez |

Modül kapatıldığında mevcut kayıtlar okunabilir; iade ve geri çekme korunur. Yeni talep veya yeni beyan oluşturulamaz.

## Yöneticiye gösterilecek sonraki adım

| Durum | Görünen mesaj | Birincil eylem |
|---|---|---|
| `AWAITING_STAFF` (yönetici) | "Personel yanıtı bekleniyor" | Bekle / incelemeyi sonlandır |
| `AWAITING_MANAGER` + olumsuz yanıt | "Kararınız bekleniyor" + "Personel teslimatın tamamlanmadığını bildirdi" + "Personel açıklaması" | Teslimat: "Teslimat bilgilerini iste" veya "İncelemeyi sonlandır"; görüşme: "İncelemeyi sonlandır" |
| `AWAITING_MANAGER` + olumlu beyan | "Kararınız bekleniyor" | "Sonuç girişi için personele gönder" |
| `RETURNED` / `WITHDRAWN` | Panel kapanır; olay geçmişi korunur | Olağan görev kararları |

`RETURN` sonrası eski olumsuz yanıt bekleyen kuyruktan düşer; `job_outcome_events` içindeki kayıt silinmez. Yönetici daha sonra olağan iptal, yeniden planlama veya devir kararını aynı kart üzerinde verebilir. Bu kararlar V3 dışındaki JobCard yetkilerine aittir ve bu çalışmada değiştirilmemiştir.
