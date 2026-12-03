# RESCUE-005/C — 11 Hardening A (kapanış sonrası)

- Tarih: 2026-12-02. Taban: main `eaf0683`.
- Kaynak: kapanış sonrası bağımsız inceleme bulguları P2-01, P2-02, P3-01;
  bulgular lead tarafından main üzerinde kaynakla yeniden doğrulandı.
- Durum: **taslak; owner kabulü PR incelemesinde.** Kabul edilene kadar bu
  metin [02 §4](02-c2-storage-architecture.md), [03 §2](03-c2-transaction-contract.md)
  ve [JOB-012 onay akışı](../../features/assignment-time-proposal.md) için
  önerilen ektir.
- Yeni migration, tablo, endpoint, worker, yaşam döngüsü durumu veya ekran yok.

## 1. P2-01 — OFFER kaynağı gerçek teklif satırıyla tutarlı olmalı

02 §4'teki referans kontrolü kaynağın aynı kurum ve işte, yeni tekliften önce
açılmış bir teklif olduğunu doğruluyordu; metadata'daki `state` değerinin
satırın kendisiyle uyumu denetlenmiyordu. Okuma tarafı yazana güvenmez
(#562 P1-1), bu yüzden `OFFER` kaynağına iki koşul eklenir. İkisi de saat
değerinden bağımsızdır; PRE-1/PRE-2'nin kabul ettiği saat gerilemesinde
kaynak teklifin `opened_at` değeri meşru olarak `observedAt` sonrasında
olabilir, bu yüzden `opened_at ≤ observedAt` **aranmaz**.

**a) Kanonik öncül.** Kanonik sıra `(opened_at, id)` (`latestAssignmentOfferLateralSql`).

- Zincirsiz kayıtta kaynak, yeni teklifin doğrudan öncülüdür: aynı iş için
  sırası kaynakla yeni teklif arasında kalan başka teklif yoktur. Karar anında
  kilit altında okunan "kanonik son teklif" budur.
- Zincirli kayıtta `continuesOfferId` öncülü yeni teklifin doğrudan öncülüdür
  (kural 2 öncülü kanonik son tekliften alır). Kopyalanan kaynak ise ilk
  halkanın öncülüdür ve tek adımda kanıtlanamaz (K-04, özyineleme yok); okuma
  yalnız kaynağın `continuesOfferId` öncülünden önce açıldığını denetler.

**b) Durum uyumu.** Kaynak teklifin terminal durumları değişmez; cevaplanabilir
bir kaynak ise kanıtı yazan işlemde kapatılır. Bu yüzden satırın bugünkü durumu
karar anındaki etkin durumu belirler:

| Metadata `state` | Kaynak satırda beklenen |
| --- | --- |
| `DECLINED` | `state = 'DECLINED'` |
| `RELEASED` | `state = 'RELEASED'` |
| `EXPIRED` | `state = 'EXPIRED'` (kalıcı; kapanış zamanı serbest), **veya** `state = 'WITHDRAWN'`, `close_reason IN ('REASSIGNED','RESCHEDULED')`, `closed_at = observedAt` ve `acceptance_due_at ≤ observedAt` (PATCH'in geri çektiği effective expiry) |
| `OPEN_URGENT` | `state = 'WITHDRAWN'`, `close_reason IN ('REASSIGNED','RESCHEDULED')`, `closed_at = observedAt`, `urgent_reason IS NOT NULL`, `acceptance_due_at > observedAt` |
| `WITHDRAWN_PLANNED_WINDOW_PASSED` | `state = 'WITHDRAWN'`, `close_reason = 'PLANNED_WINDOW_PASSED'` |

`closed_at = observedAt` geri çekmenin kanıtı yazan komutun kendi
`requestTime` değeriyle yapıldığını gösterir; zincirde `observedAt` ilk
halkadan kopyalandığı için eşitlik zincirli kayıtta da geçerlidir. Kalıcı
`EXPIRED` için kapanış zamanı serbesttir; süre dolumu başka bir yoldan ve
gerilemiş saatten önce kalıcı yazılmış olabilir.

Uymayan kayıt UNKNOWN'dır ve takibe alınmaz. C3 aynı ifadeyi kullandığı için
ek değişiklik gerekmez.

## 2. P2-02 — Etkin durum PostgreSQL hassasiyetiyle

03 §2 `offerEffectiveState` değerini kilit altındaki anlık görüntünün bir
olgusu olarak tanımlar. Uygulama bu değeri JavaScript'te, milisaniyeye
kesilmiş `acceptance_due_at` ile hesaplıyordu; kuyruk yüklemi ise mikrosaniye
karşılaştırır. Milisaniye altı bir son zamanda iki hesap ayrışabilir (yazıcılar
bugün yalnız milisaniye yazdığı için gizli risk).

- `offerEffectiveState` anlık görüntü sorgusunda, `offerCase` ile aynı
  `requestTime` parametresi ve aynı SQL karşılaştırmasıyla hesaplanır. JS
  tarafı bu değeri yalnız taşır.
- REOFFER'ın "zamanında OPEN teklif" reddi aynı anlık görüntüdeki SQL
  karşılaştırmasını kullanır. Anlık görüntü bu nedenle reddin **önüne** alınır;
  salt okumadır ve reddedilen istekte hiçbir şey yazılmaz.
- C3 cursor ve `nextRefreshAt` mikrosaniye sözleşmesi değişmez; değerler
  milisaniyeye yuvarlanmaz.

Kapsam dışı (ayrı bulgu gerekir): personel yanıtlarının zamanında kontrolü
(`service.ts` lifecycle yolu) aynı JS karşılaştırmasını kullanır; RESCUE-005/C
kanıtını etkilemez.

## 3. P3-01 — JOB-012 sıralama zamanı cevaptan önce olamaz

PRE-1, onaylanan teklifin `proposal_accepted_at` ve yeni ACCEPTED teklifin
`opened_at = closed_at` değeri için tek bir sıralama anı kullanır:
`max(requestTime, answeredOffer.opened_at + 1 ms)`. Saat gerilediğinde bu an,
personelin cevabından (`answeredOffer.closed_at`) önce kalabilir ve C1 geçmişi
önerinin, yapılmadan önce onaylandığını gösterir.

Karar önerisi: sıralama anı
`max(requestTime, answeredOffer.closed_at, answeredOffer.opened_at + 1 ms)`
olur. Saat ilerliyorsa değer `requestTime` kalır. İşin gerçek iş anları
(`accepted_at`, zaman revizyonu, erken başlangıç iptali, öneri süresi) yine
`requestTime` kullanır. C1 ardıl bağlantısı (`s.opened_at =
p.proposal_accepted_at`) ve kanonik son teklif garantisi korunur.

## 4. Kabul testleri

Her biri düzeltmeden önce başarısız, sonra başarılı olmalı:

- P2-01: geçerli UUID ama yanlış `state` (gerçek `ACCEPTED`/`RELEASED`
  satırı için `DECLINED`); kaynakla yeni teklif arasında başka teklif;
  `OPEN_URGENT` için `closed_at ≠ observedAt`, acil olmayan veya süresi dolmuş
  kaynak; geri çekilmiş `EXPIRED` için süresi dolmamış kaynak. Pozitifler:
  mevcut DECLINED/RELEASED/kalıcı EXPIRED/effective EXPIRED/OPEN_URGENT/
  PLANNED_WINDOW_PASSED ve zincir testleri değişmeden geçer; gerilemiş saatte
  yazılan kanıt geçerli kalır.
- P2-02: `acceptance_due_at` değeri milisaniye altı olan acil OPEN teklif,
  `requestTime` ile aynı milisaniyede: kanıt `OPEN_URGENT` yazar ve geçerlidir.
  Aynı durumdaki normal OPEN teklif için REOFFER `ASSIGNMENT_OFFER_ALREADY_OPEN`
  döner ve hiçbir şey yazmaz.
- P3-01: PRE-1 gerilemiş saat testinde `proposal_accepted_at ≥
  answeredOffer.closed_at`; yeni teklif kanonik son teklif ve ardıl bağlantı
  korunur.
