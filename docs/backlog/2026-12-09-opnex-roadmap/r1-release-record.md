# R1 yayın kaydı (2026-12-10)

Yol haritası: [Faz 1](README.md#faz-1--yayın-ve-ölçüm-temeli) · karar K1 (§2). Bu belge
yayın sonrası temizlenmiş özettir. Host'a özgü ham çıktılar ve ölçüm betikleri repo dışında,
özel operasyon kayıtlarında tutulur.

## Kimlik

| Alan | Değer |
| --- | --- |
| Önceki release | `94e244ba485b3cfa8576605293ebef60e26c0027` (2026-11-27), şema head `075_installation_module_registry_widening` |
| R1 release | `a273411bb6179ac6e90b0bd410e3d560b0281c98` (#654 merge) |
| Exact-main push CI | [run 48401842492](https://github.com/emrahozcelik/servora-med/actions/runs/48401842492): 10/10 başarılı, `release-package` dahil |
| Deploy | [run 48407966683](https://github.com/emrahozcelik/servora-med/actions/runs/48407966683): OPS-DEPLOY-002 tek eylem, `allow_migrations=true`, `production` environment onayı ürün sahibinde |
| Sonuç | `migrations_applied=6 browser_smoke=PASS postdeploy_backup=PASS observation=PASS` |
| Zaman | 2026-12-10 00:20–00:23 TRT, kullanım dışı saat |

## Faz 1 adımları

1. **Canlı durum ölçümü (2026-12-09, salt okunur).** Production `94e244b` ile çalışıyordu. Şemadaki
   001–075, katalogun birebir ön ekiydi; bekleyen set 076–081'di. 080'in sıfır demo önkoşulu
   sağlanıyordu (0/0/0). Platform tarafında legacy tek rol düzeni vardı. Kurulu host araçlarından
   yalnız `deployment-db-guard.mjs` main'den farklıydı.
2. **Guard değişimi ve profil yeniden mühürlemesi (2026-12-09).**
   - [#651](https://github.com/emrahozcelik/servora-med/pull/651) tek seferlik
     `ops/recovery-tools/db-guard-transition` aracını ekledi.
   - Araç bağımsız incelendi ve fail-closed hale getirildi: dokuz kontrat yeniden ölçülüyor, resume
     koruması var.
   - İlk `--check` güvenli biçimde durdu (`HOST_CONTRACT_MISMATCH`). Profildeki `nodeSha256` eskimişti:
     2026-11-23 Node.js güvenlik yaması 22.23.2'yi 22.23.5 ile değiştirmişti. Yeni binary imzalı apt
     indeksi ile doğrulandı.
   - O tarihten beri attempt'e bağlı tüm host yolları, R4 recovery dahil, profil kontrolünde
     güvenli biçimde duruyordu. Attempt'siz normal deploy bundan etkilenmedi.
   - [#654](https://github.com/emrahozcelik/servora-med/pull/654) aynı geçişe Node kontratını
     (yalnız kontrat, dosya kurulmadan) ve wrapper'a Node pin'ini ekledi. Runbook'a
     "Host package updates and the sealed host profile" bölümü eklendi.
   - İkinci `--check` PASS verdi. Uygulama PASS verdi: guard `abf4f3bf…` oldu, dokuz kontratın hepsi
     OK, servis yeniden başlatılmadı.
3. **R1 yayın sözleşmesi ve yayın (2026-12-10).** Ürün sahibi yedi kararı onayladı:
   1. Aday `a273411` ve dispatch'e kadar merge dondurma.
   2. 076–081 migration yetkisi.
   3. PEOPLE-001 / 081 production HOLD'unun kaldırılması.
   4. Bayraksız çıkan özelliklerin kabulü.
   5. RESCUE-004/A için normal deploy yolu.
   6. Gece penceresi; kullanıcı duyurusu gerekmedi.
   7. Dispatch öncesi ön kontrol.

## Dispatch öncesi ön kontrol (salt okunur)

- Main = aday SHA; push CI ve paket mevcut. Bekleyen auto-merge yoktu.
- Şema 001–075 ve sıra katalogla birebir uyumlu.
- 076, 077 ve 079 önkoşul blokları `READ ONLY` transaction içinde geçti. 080 demo sayıları 0/0/0.
- Dokuz kontrat OK, fence deploy'a izin veriyordu, bekleyen attempt yoktu.
- Son zamanlanmış backup başarılıydı, disk alanı yeterliydi, health 200.

## RESCUE-004/A geri alma kapısı

[Runbook](../../operations/rescue-004a-rollback-reconciliation.md) §1'in korktuğu durum, migration
uygulanmamış bir adayın trafiği aldıktan sonra kendiliğinden geri dönmesidir. R1'de aktivasyon ancak
altı migration'ın hepsi uygulandıktan sonra yapılır. Migration uygulanmış bir yayında
`ops/deploy-production.sh` otomatik geri dönüş yapmaz (`MANUAL_REQUIRED_MIGRATIONS_APPLIED`). Bu
nedenle normal OPS-DEPLOY-002 yolu kabul edildi.

Kayıt:
- Aday `JOB_STAFF_RESERVATION_RELEASED_SQL` içeriyor.
- `CALENDAR_ENABLED=true`.

## Production'a çıkanlar

- **Migration'lar:**
  - 076 RESCUE-002 tipli öneri
  - 077 RESCUE-003/B nötr teyit
  - 078 SALE-003.1A temel kolonlar
  - 079 SALE-003.1C teslimat denemesi index'i
  - 080 DEMO-RETIRE şema emekliliği
  - 081 PEOPLE-001 profil fotoğrafı tablosu
- **Bayraksız canlıya çıkanlar:**
  - RESCUE-002…006: Müdahale Merkezi, rapor ve analiz.
  - ENG-A1 görüşme sonucu drawer'ı ve ENG-PRE düzeltmesi.
  - SALE-003.1A/B: salt okunur teslimat sürekliliği.
  - DEMO-RETIRE A+B; liste imleci sürüm 2.
  - PEOPLE-001 profil fotoğrafı.
  - UI-009 P-05/P-01 düzeltmeleri.
  - Platform hazırlığı (#596). Legacy düzende pasif; paket marker taşımıyor.
- **Kapalı kalanlar:**
  - `SALE_DELIVERY_ATTEMPTS_ENABLED` tanımsız; SALE-003.1C yazıcısı kendi aktivasyon kapısında.
  - `CRM_DUPLICATE_COMPARISON_ENABLED` tanımsız.
  - Diğer flag'ler değişmedi.
  - Env dosyasında deploy yalnız `HEALTH_SCHEMA_VERSION` ve `SERVORA_RELEASE_SHA`'yı hizaladı.

## Deploy sonrası doğrulama

- Salt okunur ölçüm:
  - Release `a273411`; şemada 81 migration, en sonuncusu `081_user_avatars`; demo tabloları yok.
  - Env ve çalışan süreçte kimlik değerleri yeni; flag'ler aynı.
  - Dokuz kontrat OK, fence deploy'a izin veriyor.
  - Health 200; ilk 15 dakikada servis loglarında uyarı yok.
- Ürün sahibi elle kontrol etti: giriş ve temel ekranlar normal, hata yok.

## Sınırlar ve açık işler

- 080 sonrası eski binary ve eski guard kullanılamaz. Geri dönüş yolu ileriye dönük düzeltmedir.
- Faz 1.4 başlangıç örneklemi henüz alınmadı. R1 kararlı çalıştıktan sonra ayrı onayla alınacak.
  Faz 1 çıkış koşulu bu nedenle henüz tamam değil.
- CI güvenilirliği maddesi (Faz 1.5) açık.
