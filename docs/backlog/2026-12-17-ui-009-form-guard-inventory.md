# UI-009 6d • Form koruması envanteri

İlk envanter 17 Aralık 2026, `49ec12a` • P2 incelemesi 18 Aralık 2026, taban `f93d771` • [UI-GUARD-001](../features/ui-guard-001/README.md) ve [P-02](../../DESIGN.md#p-02--form-anatomy-and-decision-surfaces)

İnceleme birimi kullanıcı işlemi ve kaybolabilecek taslaktır. İlk sütun
`web/src` altındaki JSX sahibini, sayı o dosyadaki form etiketlerini gösterir.
Aynı form birden fazla işlem için kullanılabilir. Ayrı bir form etiketi
olmayan yazma yüzeyleri aşağıda ayrıca belirtilmiştir.

- **Doğrudan** kayıt, `useUnsavedChanges` veya bunu çağıran `useGuardedForm` üzerinden yapılır.
- **Devir** durumunda çocuk bileşen değişikliği üst sahibine aktarır. Yalnızca
  `useFormChanges` veya bir `pending` bayrağı görmek koruma kanıtı sayılmaz.
- **İstisna** UI-GUARD-001 §5b kapsamındaki kimlik bilgisi veya kısa komuttur.
  **Görünüm** filtre veya rapor parametresidir.

| JSX sahibi | Form | İşlem | Koruma sahibi ve sınırı |
| --- | ---: | --- | --- |
| App | 1 | Oturum açma | İstisna, kimlik bilgisi |
| operator/OperatorLogin | 1 | Operatör girişi | İstisna, kimlik bilgisi |
| PasswordChange | 1 | İlk parola değişikliği | İstisna, kimlik bilgisi |
| settings/SettingsPages | 1 | Parola değişikliği | İstisna, kimlik bilgisi |
| UserManagement | 4 | Kullanıcı ekleme, ad ve rol güncelleme, parola sıfırlama | Ekleme doğrudan leaveGuard. Ad ve rol için ayrı ölçümler tek userGuard kaydına gider. Yalnız sıfırlama kimlik bilgisi istisnasıdır. |
| StaffProfiles | 1 | Personel profili güncelleme | Doğrudan useGuardedForm |
| StaffConfidentialNotes | 1 | Gizli not ekleme | Doğrudan noteGuard |
| people/StaffOffboardingWorkflow | 1 | Ayrılma planı | Doğrudan leaveGuard. Belirsiz sonuç dönüşte saklanan kayıttan uzlaştırılır. |
| CustomerList | 3 | Müşteri ve isteğe bağlı ilk kişi oluşturma, iki arama | Devir, CustomerCreateFlow içindeki formRef ve leaveGuard. İlk kayıt başarılı, kişi başarısız olduğunda yeni temel alınır. İki arama görünüm. |
| CustomerDetail | 1 | Müşteri düzenleme | Doğrudan CustomerEditForm / useGuardedForm |
| CustomerEnrichmentForm | 1 | İletişim bilgisi tamamlama | Doğrudan useGuardedForm |
| ContactManagement | 2 | Kişi ekleme ve düzenleme | Ekleme doğrudan useGuardedForm. Düzenleme editRef ve onEdit üzerinden contactDirty → leaveGuard. |
| ProductList | 1 | Ürün arama | Görünüm |
| ProductForm | 1 | Yeni ürün ve ürün düzenleme | Devir, formRef → ProductCreateScreen veya ProductDetail. İki sahip de kendi leaveGuard kaydını yönetir. |
| calendar/CalendarPage | 1 | Takvim planı | Doğrudan EventForm / leaveGuard. Aynı kayıttaki event sorgusu değişikliği çıkış sayılmaz. |
| GeneralTaskCreate | 1 | Genel görev oluşturma | Doğrudan leaveGuard |
| SalesMeetingCreate | 1 | Görüşme planlama | Doğrudan leaveGuard, geçmiş başlangıç onayı dahil |
| DeliveryCreate | 1 | Ürün teslimi oluşturma | Doğrudan leaveGuard, seçilen ürünler dahil |
| SaleCreate | 2 | Görüşmeden ve bağımsız satış oluşturma | İki ayrı doğrudan leaveGuard, ürün taslakları dahil |
| WeeklyReportCreate | 1 | Tekil ve toplu rapor isteği | Doğrudan leaveGuard |
| JobDetail | 2 | Gerçekleşen teslim zamanı, planlanan zaman | İki doğrudan kayıt, actualTimeEdited ve scheduleEdited. Görüşme sonucu için ayrıca alt bileşen bildirimi alınır. |
| jobs/JobFilters | 2 | Mobil ve masaüstü iş filtreleri | Görünüm |
| jobs/InterventionHistoryView | 1 | Geçmiş filtreleri | Görünüm |
| jobs/AssignmentTransferForm | 1 | Atama ve zaman aktarımı | Doğrudan leaveGuard, gerekçe ve onay panelleri dahil |
| jobs/ChangeRequests | 2 | Öneri yazma ve yönetici kararı | Öneri doğrudan proposalGuard. Yönetici kararı kısa komut istisnası. |
| jobs/DeliveryAssigneeEditForm | 1 | Teslim sorumlusu | Doğrudan useGuardedForm |
| jobs/FollowUpCreatePage | 1 | Takip işi oluşturma | Doğrudan leaveGuard, teslim satırları dahil |
| jobs/GeneralTaskEditForm | 1 | Görev düzenleme | Doğrudan useGuardedForm |
| jobs/JobInvalidationAction | 1 | Geçersiz kılma | Kısa komut istisnası |
| jobs/JobNotes | 1 | İş notu ve fatura numarası | Doğrudan noteGuard |
| jobs/ManagerRecoveryDrawer | 1 | Müdahale kararı, gerekçe ve ayrıntılar | Doğrudan. Karar alanları incelenen sürümle karşılaştırılır. OutcomeReview yalnızca kendi düzenleyicisinde bulunan ek alanları korur. |
| jobs/MeetingDetails | 1 | Görüşme sonucu ve yeni kişi taslağı | Devir, dirty → onDraftChange → JobDetail.meetingGuard. meetingAttempt belirsiz sonucu da korur. |
| jobs/PastMeetingRecordDrawer | 1 | Geçmiş görüşme zamanı kaydı | Doğrudan. Gönderilmemiş saat ve sürmekte olan kayıt korunur. Özgün isteği JobDetail.lifecycleAttempt sakladığında sonuç belirsizliği bildirilir. |
| jobs/PastStartAcknowledgementDrawer | 1 | Geçmiş başlangıç gerekçesi | DeliveryCreate, SalesMeetingCreate ve FollowUpCreatePage kayıt girişimini üst formda koruyup yönlendirmeden önce serbest bırakır. Diğer çağrılarda çekmece kendi neden seçimini ve açıklamasını korur. |
| jobs/SaleDeliveryAttemptDrawer | 1 | Satış teslimat denemesi | Doğrudan leaveGuard, belirsiz sonuçta aynı deneme korunur. |
| jobs/SalesMeetingEditForm | 1 | Görüşme düzenleme | Doğrudan useGuardedForm |
| jobs/WeeklyReportDetail | 1 | Haftalık rapor taslağı | Doğrudan reportGuard |
| jobs/WeeklyReportRemovalAction | 1 | Haftalık rapor kaldırma | Kısa komut istisnası |
| reports/report-shell | 1 | Rapor tarih aralığı | Görünüm |
| settings/BackupRecoveryPage | 1 | Yedekleme zamanlaması | Doğrudan scheduleGuard |
| ui/antd/ReasonDialog | 1 | Komut gerekçesi | Kısa komut istisnası. onReasonChange ile üst taslağa aktarılan değerleri ayrıca üst sahip değerlendirebilir. |

## Form etiketi dışındaki örnekler ve takip

- `settings/AvatarEditor` görüntü değişikliğini kendi guard kaydında tutuyor.
- `jobs/CustomerCompletenessAction` yeni kişi alanlarını korur. Kişi kaydı
  müşteri iletişim taslağını, müşteri kaydı da kişi taslağını temizlemez.
- `jobs/SaleCorrection` satış saati, ilgili kişi, eklenen ürün ve adet taslaklarını
  korur. Bir satır kaydedilince diğer satırların taslakları aynı satır kimliğinde
  kalır. Sonucu bilinmeyen isteğin tekrar denemesi korunur. Kesin çakışmada
  açık yenileme, çakışan satırı sunucudaki değerine döndürür.

## 18 Aralık · P2 doğrulama kapsamı

Ortak UI-GUARD-001 sayfadan ayrılmayı yönetir. Çekmece içindeki Vazgeç
ve kapatma davranışları değişmedi. Taslaklar kalıcı depolamaya yazılmaz.

Beş yüzeyde sentetik verilerle Chromium ve WebKit, 390 ve 1440 px genişlikte
20/20 geçti. Tarayıcıda Geri ile uyarı açıldı, odak Düzenlemeye devam et
düğmesine geldi, kalındığında değer korundu ve ikinci Geri sonrasında
Kaydetmeden ayrıl çalıştı. Sayfa düzeyinde yatay taşma görülmedi.
Kayıt sırasında çıkış, yanıt kaybı, sürüm çakışması ve başarılı oluşturma
sonrası yönlendirme senaryoları ilgili bileşen testlerindedir. Gerçek sunucuda
yanıt kesintisi, fiziksel cihaz ve ekran okuyucu bu ölçüme dahil değildir.

## Yeniden doğrulama

`rg --count '<form\b' web/src -g '*.tsx'` ile 41 dosyadaki 51 formu tabloya karşılaştır.
`rg 'useUnsavedChanges\(|useGuardedForm\(|onDraftChange|formRef' web/src` ile
sahip zincirlerini izle. Form sayısı, kayıt sayısı ve yazma işlemi sayısı farklıdır.
İlk envanter statiktir. P2 tarayıcı doğrulaması yukarıdaki beş yüzeyle sınırlıdır.
