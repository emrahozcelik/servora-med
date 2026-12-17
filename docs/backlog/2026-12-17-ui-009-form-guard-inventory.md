# UI-009 6d • Form koruması envanteri

17 Aralık 2026, `49ec12a` • [UI-GUARD-001](../features/ui-guard-001/README.md) ve [P-02](../../DESIGN.md#p-02--form-anatomy-and-decision-surfaces)

İnceleme birimi kullanıcı işlemi ve kaybolabilecek taslaktır. İlk sütun
`web/src` altındaki JSX sahibini, sayı o dosyadaki form etiketlerini gösterir.
Aynı form birden fazla işlem için kullanılabilir. Ayrı bir form etiketi
olmayan yazma yüzeyleri aşağıda ayrıca belirtilmiştir.

- **Doğrudan** kayıt, `useUnsavedChanges` veya bunu çağıran `useGuardedForm` üzerinden yapılır.
- **Devir** durumunda çocuk bileşen değişikliği üst sahibine aktarır. Yalnızca
  `useFormChanges` veya bir `pending` bayrağı görmek koruma kanıtı sayılmaz.
- **İstisna** UI-GUARD-001 §5b kapsamındaki kimlik bilgisi veya kısa komuttur.
  **Görünüm** filtre veya rapor parametresidir.
- **İncele** için ortak koruma kaydı veya açık bir muafiyet doğrulanamadı.
  Bir kayıp yaşandığı sonucu çıkarılamaz.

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
| jobs/ManagerRecoveryDrawer | 1 | Müdahale kararı, gerekçe ve ayrıntılar | İncele. submitMainForm ve onBusyChange tek başına taslak koruması sağlamıyor. |
| jobs/MeetingDetails | 1 | Görüşme sonucu ve yeni kişi taslağı | Devir, dirty → onDraftChange → JobDetail.meetingGuard. meetingAttempt belirsiz sonucu da korur. |
| jobs/PastMeetingRecordDrawer | 1 | Geçmiş görüşme zamanı kaydı | İncele. JobDetail.lifecycleAttempt yanıt belirsizliğinde zamanı tutuyor. Gönderim öncesi zaman taslağı için ayrı kayıt görülmedi. |
| jobs/PastStartAcknowledgementDrawer | 1 | Geçmiş başlangıç gerekçesi | Devir, onConfirm ile çağırana döner. DeliveryCreate, SalesMeetingCreate, FollowUpCreatePage ve AssignmentTransferForm üst kaydı var. JobDetail, AssignmentOffer ve ManagerRecoveryDrawer çağrılarında gerekçe metninin kapsamını ayrıca incele. |
| jobs/SaleDeliveryAttemptDrawer | 1 | Satış teslimat denemesi | Doğrudan leaveGuard, belirsiz sonuçta aynı deneme korunur. |
| jobs/SalesMeetingEditForm | 1 | Görüşme düzenleme | Doğrudan useGuardedForm |
| jobs/WeeklyReportDetail | 1 | Haftalık rapor taslağı | Doğrudan reportGuard |
| jobs/WeeklyReportRemovalAction | 1 | Haftalık rapor kaldırma | Kısa komut istisnası |
| reports/report-shell | 1 | Rapor tarih aralığı | Görünüm |
| settings/BackupRecoveryPage | 1 | Yedekleme zamanlaması | Doğrudan scheduleGuard |
| ui/antd/ReasonDialog | 1 | Komut gerekçesi | Kısa komut istisnası. onReasonChange ile üst taslağa aktarılan değerleri ayrıca üst sahip değerlendirebilir. |

## Form etiketi dışındaki örnekler ve takip

- `settings/AvatarEditor` görüntü değişikliğini kendi guard kaydında tutuyor.
- `jobs/CustomerCompletenessAction` içindeki yeni kişi ve `jobs/SaleCorrection`
  içindeki satır düzeltmesi için taslak ile son onay komutunu ayrı sınamak gerekir.
  Bu bileşenlerde doğrudan kayıt görülmedi. Bu liste tüm düğme işlemlerinin sayımı değildir.
- İnceleme sırası önce müdahale kararında yazılmış gerekçe, ardından geçmiş görüşme zamanı
  ve geçmiş başlangıç onayıdır. Her birinde yazmadan önce geri gitme, kaydetme sırasında
  çıkış, yanıt kaybı ve aynı kayda dönüş ayrı denenmelidir. Çekmece kapatma ile
  rota değişikliği farklı olaylardır. Bu envanter koruma politikasını değiştirmez.

## Yeniden doğrulama

`rg --count '<form\b' web/src -g '*.tsx'` ile 41 dosyadaki 51 formu tabloya karşılaştır.
`rg 'useUnsavedChanges\(|useGuardedForm\(|onDraftChange|formRef' web/src` ile
sahip zincirlerini izle. Form sayısı, kayıt sayısı ve yazma işlemi sayısı farklıdır.
Bu çalışma statik envanterdir. İncele satırlarında gerçek tarayıcıda veri kaybı testi yapılmadı.
