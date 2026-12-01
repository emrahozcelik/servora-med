# RESCUE-005/C — 08 Uygulama devri

**Durum:** Plan. Her dilim için uygulama, merge ve production ayrı açık onay
bekler (HOLD). Bu belge sırayı ve sınırları tanımlar; yeni yetki vermez.

## 1. Sıra

```
PRE-1 (R1)  ─┐
PRE-2 (R2)  ─┼─► C2 yazma ─► C3 okuma ─► C4-b Yanıt beklenenler (3. sekme)
             │
C4-D02 ve §4 kararları ─► C4-a Geçmiş (2 sekme: Müdahale gerekenler | Geçmiş)
```

| Dilim | Kapsam | Dosya sahipliği (yaklaşık) | Kapı |
| --- | --- | --- | --- |
| PRE-1 | Tek `acceptedAt` ile JOB-012 monotonluğu ve C1 halef ilişkisinin korunması | `service.ts` acceptAssignmentProposal; testler | [06 §2](06-test-and-acceptance.md) |
| PRE-2 | Offboarding teklifine kilitli son teklif okuma + monotonluk; WITHDRAWN kapsamı | `people/offboarding.ts`; testler | [06 §2](06-test-and-acceptance.md) |
| C2 | Anlık görüntü, `recovery` hesabı, `openAssignmentOffer` parametresi | `service.ts` (patch, reoffer, openAssignmentOffer), `repository.ts`; `DECISIONS.md` JOB-017; `intervention-center.md` §5 + IC-14; `SERVORA_MED_API_DRAFT.md` notu; testler | [03 §6](03-c2-transaction-contract.md) |
| C3 | `GET /interventions/tracking`, ortak aktif-üyelik ifadesi | yeni `intervention-tracking*.ts`, `intervention-queue-repository.ts`, `routes.ts`, `handlers.ts`, `app.ts`; API taslağı; `intervention-center.md` §4–§5; testler | [06 §4](06-test-and-acceptance.md) |
| C4-a | İki sekmeli seçici + Geçmiş görünümü; C4-D02 kabul edilirse C1 projeksiyon genişletmesi | `InterventionCenterPage.tsx`, yeni hook/bileşenler, `jobs-api.ts`, CSS, web testleri, kanıt runner'ı; (D02) `intervention-history*.ts`, `intervention-history-postgres.test.ts`, `intervention-history.md`, API taslağı; `intervention-center.md` §4 | [06 §5](06-test-and-acceptance.md) |
| C4-b | Üçüncü sekme "Yanıt beklenenler" | aynı web alanı; `intervention-center.md` §4 | [06 §5](06-test-and-acceptance.md) |

- **C4-a yer tutucu sekme göstermez.** `?view=tracking` C4-b'ye kadar aktif
  görünüme düşer (agent-execution-plan: sahte takip/geçmiş arayüzü yok).
- C2 ve C3 aynı PR'da birleştirilebilir; C3 üretimde C2'den önce açılamaz.
- C4-a, C2/C3'e bağlı değildir. C4-D02 ve C4-a'yı etkileyen §4 kararları
  ile ayrı uygulama onayını bekler. C4-b başlamadan takip sekmesinin adı ve
  görünüm koşulları da onaylanır.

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

## 4. Açık kararlar

1. **C2:** [09](09-c2-storage-comparison.md) üzerindeki B/B′ kararı, zincir,
   PRE, §5 ve takip kapsamına ait sahip kaydını bağla.
2. **C3-S3:** Yalnız past-start kaynaklı müdahale. V1 önerisi hariç tutmak.
3. **C4-D02:** C1 geçmiş projeksiyonuna isim, başlık ve müşteri eklenmesi
   ([05 §4](05-c4-ui-ux-architecture.md)). Kabul edilmiş C1 sözleşmesini değiştirir.
4. **`intervention-center.md` §4 değişiklikleri:** sekme adı "Takip edilenler" →
   "Yanıt beklenenler"; özet "Sonuçlanan" → "Geçmiş: N kayıt"; üç sayaçlı tek
   satır yerine etkin görünümün sayaçları ve lazy yükleme ([05 §1](05-c4-ui-ux-architecture.md)).
