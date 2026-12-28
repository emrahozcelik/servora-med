# Entegrasyon ve olay sınırları

**Gözlem:** 2026-12-03 · main `bf62b83`.
**Statü:** Bağlayıcı olmayan bilgi/araştırma referansı. Uygulama, migration, aktivasyon veya production yetkisi vermez. Mevcut kabul edilmiş sözleşmeler geçerlidir.

SSE, işlem makbuzu, audit ve dayanıklı entegrasyon farklı sözleşmelerdir. Bildirim outbox'ı genel domain event bus değildir.

1. Gerçek üretici/tüketici, kanonik kaynak kimliği, tenant, olay anlamı ve sürüm.
2. Her kurulum/entegrasyon modunda stok ve finans otoritesini belirle; iki bağımsız stok bakiyesi yok.
3. Gerekiyorsa dar dayanıklı entegrasyon: replay/dedupe, ordering, retry, restore, mutabakat; eski örnek olay adları kabul edilmiş ad değildir.
4. Audit/rapor nedenselliği kanıta dayanır. JOB-017/018: aynı iş, yakın zaman veya opened_reason tek başına bağ kurmaz; Unknown korunur.
5. Somut ihtiyaç ve açık karar olmadan genel event bus, global outbox, mikroservis veya genel webhook framework yok.

Kanonik: [DECISIONS.md](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/DECISIONS.md) MOD-001, ARC-001, JOB-017/018.
