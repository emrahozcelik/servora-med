# RESCUE-005/C — 08 Uygulama devri

**Durum — Uygulama devri tamamlandı.** Dilimlerin merge ve kabul kayıtları
[kapanış kaydında](README.md#kapanış-kaydı). Production **HOLD** ve ayrı
sahip kararı gerektirir. Aşağıdaki bölümler uygulama sırasını ve sınırlarını
belgeler.

## 1. Sıra

Sahip kararı ([10](10-owner-decisions-2026-12-01.md) K-08):

```
PRE-1 (R1, ayrı PR) ─► C4-a Geçmiş ─► PRE-2 (R2, ayrı PR) ─► C2 yazma ─► C3 okuma ─► C4-b Yanıt beklenenler
```

C4-a, C2/C3'ten bağımsızdır ve paralel ilerleyebilir; ancak aynı dosyayı iki
dilim aynı anda düzenlemez ve entegrasyon bu sırayla yapılır.

| Dilim | Kapsam | Dosya sahipliği (yaklaşık) | Kapı |
| --- | --- | --- | --- |
| PRE-1 | Tek `acceptedAt` ile JOB-012 monotonluğu ve C1 halef ilişkisinin korunması | `service.ts` acceptAssignmentProposal; testler | [06 §2](06-test-and-acceptance.md) |
| PRE-2 | Offboarding teklifine kilitli son teklif okuma + monotonluk; WITHDRAWN kapsamı | `people/offboarding.ts`; testler | [06 §2](06-test-and-acceptance.md) |
| C2 | Anlık görüntü, `recovery` hesabı, `openAssignmentOffer` parametresi | `service.ts` (patch, reoffer, openAssignmentOffer), `repository.ts`; `DECISIONS.md` JOB-017; `intervention-center.md` §5 + IC-14; `SERVORA_MED_API_DRAFT.md` notu; testler | [03 §6](03-c2-transaction-contract.md) |
| C3 | `GET /interventions/tracking`, ortak aktif-üyelik ifadesi | yeni `intervention-tracking*.ts`, `intervention-queue-repository.ts`, `routes.ts`, `handlers.ts`, `app.ts`; API taslağı; `intervention-center.md` §4–§5; testler | [06 §4](06-test-and-acceptance.md) |
| C4-a | İki sekmeli seçici + Geçmiş görünümü + C1 minimal projeksiyon genişletmesi (C4-D02 kabul, K-07) | `InterventionCenterPage.tsx`, yeni hook/bileşenler, `jobs-api.ts`, CSS, web testleri, kanıt runner'ı; (D02) `intervention-history*.ts`, `intervention-history-postgres.test.ts`, `intervention-history.md`, API taslağı; `intervention-center.md` §4 | [06 §5](06-test-and-acceptance.md) |
| C4-b | Üçüncü sekme "Yanıt beklenenler" | aynı web alanı; `intervention-center.md` §4 | [06 §5](06-test-and-acceptance.md) |

- **C4-a yer tutucu sekme göstermez.** `?view=tracking` C4-b'ye kadar aktif
  görünüme düşer (agent-execution-plan: sahte takip/geçmiş arayüzü yok).
- C2 ve C3 aynı PR'da birleştirilebilir; C3 üretimde C2'den önce açılamaz.
- C4-a, C2/C3'e bağlı değildir. C4-D02 ve §4 kararları C4-a uygulamasına
  işlendi (K-06, K-07).
- **ENG-A (#558):** mimari tasarımı ayrı worktree'de araştırma olarak
  ilerleyebilir. `JobDetail.tsx`, `ManagerRecoveryDrawer` ve
  `InterventionCenterPage.tsx` gibi ortak dosyalarda RESCUE-005/C ile
  eşzamanlı uygulama değişikliği yapılmaz; ilk dokunan dilim merge edilmeden
  diğeri bu dosyalara başlamaz.

## 2. Her dilimde

- Güncel main'den temiz worktree; kaydedilen başlangıç SHA'sı.
- Tek entegrasyon sorumlusu; aynı dosyayı iki ajan düzenlemez.
- Normal hosted CI (`[skip ci]` yok); exact-head kanıtı; merge sonrası main CI.
- Bağımsız kaynak/sözleşme incelemesi; UI dilimlerinde **ayrıca** bağımsız
  görsel inceleme. Bulgular P0–P3, dosya:satır ile.
- PR gövdesi: kapsam/kapsam dışı, sözleşme değişiklikleri, IC matrisi
  (PASS/FAIL/DEFERRED/N/A), UI'da MF-01–14 / R-A / UI-F, komutlar ve sonuçlar,
  sınırlamalar.
- Yeni migration, worker, scheduler, bildirim, yaşam döngüsü durumu veya
  istemci tarafı üyelik hesabı yok.
- Bir parça ertelenirse [06 §7](06-test-and-acceptance.md) erteleme kuralı.

## 3. Production

Her dilimin aktivasyonu ve geri alma kapısı ayrı sahip kararıdır. C2 yazma tarafı
geri alındığında yazılmış `recovery` anahtarları zararsız kalır (okuyan yok).
C2 yayınından sonra takip listesi, yayın öncesi açılmış teklifler kapanana kadar
eksiktir; C4-b'deki kalıcı not bunu açıklar.

## 4. Kararlar

Tasarım kararları verildi: [10](10-owner-decisions-2026-12-01.md) K-01…K-08.
Uygulama PR'ları sahip belgelerini kendi dilimlerinde günceller:
`intervention-center.md` §4/§5 ve IC-14 (C2, C3, C4), `intervention-history.md`
ve API taslağı (C4-a), `DECISIONS.md` JOB-017 (C2). Uygulama ve merge
kapıları kapandı. Production aktivasyonu ve geri alma kararı ayrı kalır.
