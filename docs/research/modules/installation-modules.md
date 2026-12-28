# Kurulum modülleri

**Gözlem:** 2026-12-03 · main `bf62b83`.
**Statü:** Bağlayıcı olmayan bilgi/araştırma referansı. Uygulama, migration, aktivasyon veya production yetkisi vermez. Mevcut kabul edilmiş sözleşmeler geçerlidir.

[registry.ts](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/server/src/modules/installation-modules/registry.ts): OVERVIEW, MESSAGING. MOD-002/003: operatör ayrı kimlik; müşteri ADMIN'i anahtarı yönetmez. Registry kodda sabit, bilinmeyen key fail closed; default-off, env takeover bir defa. MOD-004 Messaging kapalıyken ilgili API, sayaç, push/realtime erişimi kapanır; geçmiş ve audit korunur. Core işlemleri devam eder.

Takvim registry geçişi ayrı; her yeni modül için açık/kapalı/yeniden açılma, yetki, iş devamı, geçmiş ve restore sözleşmesi gerekir.

Kaynak: [DECISIONS.md](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/DECISIONS.md), [operatör pilotu](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/docs/features/operator-module-pilot.md), [Messaging sözleşmesi](https://github.com/emrahozcelik/servora-med/blob/bf62b835c6154182262f0cedec034133f6ab10df/docs/features/messaging-module-registry.md).
