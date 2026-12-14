import type { JobCard } from './jobs-api';

export const actions = [
  'EXPIRE_HOLD',
  'REQUEST',
  'APPLY',
  'DECLARE',
  'CONFIRM',
  'DIRECT_REPORT',
  'RESULT_REPORTED',
  'REPORT_ELSEWHERE',
  'RETURN',
  'WITHDRAW',
  'REPORT_NOT_DELIVERED',
] as const;
export type Action = (typeof actions)[number];

export function outcomeWording(
  job: JobCard,
  view: { kind: string | null; phase: string | null; lastAction?: string | null; withdrawalKeepsReview?: boolean; actions: Action[] },
  action: Action,
): [title: string, description: string, command: string, reasonLabel: string, preview: string] {
  const delivery = job.type === 'PRODUCT_DELIVERY';
  const prior = view.kind === 'PRIOR_CYCLE';
  const assignee = job.assignee.name;
  const what = delivery ? 'teslimat sonucunu' : prior ? 'önceki görüşmenin bilgilerini' : 'görüşme bilgilerini';
  switch (action) {
    case 'REQUEST':
      return [
        delivery ? 'Teslimat sonucunu personelden iste' : prior ? 'Önceki görüşmeyi sor' : 'Görüşme bilgisi iste',
        assignee + ' ' + what + ' bildirir. İş açık kalır.',
        'Talebi gönder',
        'Talebin gerekçesi',
        delivery
          ? 'Personel tam teslimi kaydedebilir veya eksikliği açıklayabilir. Teslimat ayrıca onaylanır.'
          : 'Personel görüşme bilgilerini iletir. Sonuç girişinden önce beyanı incelemeniz gerekir.',
      ];
    case 'APPLY':
      return delivery
        ? [
            'Evet, tamamını teslim ettim',
            'Her kalemin gerçek teslim zamanını girin.',
            'Yönetici onayına gönder',
            'Teslimat açıklaması',
            'Teslimat yönetici kontrolüne gider. İş onaydan sonra tamamlanır.',
          ]
        : [
            'Görüşme sonucunu gir',
            'Bildirimi ve varsa gelecek planını kontrol edin.',
            'Kaydet ve sonuca geç',
            'Açıklamanız',
            'Görüşme kaydedilir. Sonucu ve varsa bağlı satışı aynı kartta tamamlayın.',
          ];
    case 'DECLARE':
      return [
        prior ? 'Önceki görüşmeyi bildir' : 'Görüşmeyi bildir',
        'Görüşmenin gerçek zamanını ve görüştüğünüz kişiyi girin.',
        'Yöneticiye bildir',
        'Görüşmenin özeti',
        'Yöneticiniz bildiriminizi inceleyecek. Sonuç girişi açıldığında bu karttan devam edebilirsiniz.',
      ];
    case 'DIRECT_REPORT':
      return [
        'Görüşmeyi yaptım',
        'Geçmiş görüşmeyi erteleme talebi açmadan kaydedin.',
        'Bilgileri kaydet ve sonuca geç',
        'Görüşmenin özeti',
        'Görüşme kaydedilir. Başlatma kaydı veya konum oluşturulmaz. Sonucu ve varsa satışı aynı kartta tamamlayın.',
      ];
    case 'CONFIRM':
      return [
        delivery ? 'Teslimat bilgilerini iste' : 'Sonuç girişi için personele gönder',
        'Personel bilgileri tamamlar. İş açık kalır.',
        'Kararı personele gönder',
        'Karar gerekçesi',
        delivery
          ? 'Personel teslimat kalemlerini ve saatlerini bildirir. Bu karar teslimatı onaylamaz.'
          : 'Personel görüşme sonucunu aynı karta girer. Nihai onay ayrıca verilir.',
      ];
    case 'WITHDRAW':
      if (view.withdrawalKeepsReview) return [
        'Yanıt veremediğini bildir',
        'Yöneticiniz önceki bildiriminizi değerlendirecek.',
        'Açıklamayı gönder',
        'Açıklamanız',
        'İş açık kalır. İncelemeyi yöneticiniz sonlandırır.',
      ];
      return view.phase === 'AWAITING_MANAGER'
        ? [
            'Bildirimi geri çek',
            'Nedenini yöneticinize açıklayın.',
            'Açıklamayı gönder',
            'Açıklamanız',
            view.lastAction === 'REPORT_NOT_DELIVERED'
              ? 'Önceki yanıtınız ve geri çekme gerekçeniz yöneticide kalır. İncelemeyi yöneticiniz sonlandırır.'
              : 'İnceleme kapanır. İşin durumu ve geçmişi korunur.',
          ]
        : [
            'Yanıt vermeden kapat',
            'Sonuç kaydı oluşmaz. İş açık kalır.',
            'Açıklamayı gönder',
            'Açıklamanız',
            'İnceleme kapanır. İşin durumu ve geçmişi korunur.',
          ];
    case 'REPORT_NOT_DELIVERED':
      return [
        'Hayır veya emin değilim',
        delivery
          ? 'Eksik, gerçekleşmemiş veya doğrulayamadığınız teslimatı açıklayın.'
          : 'Gerçekleşmemiş veya doğrulayamadığınız görüşmeyi açıklayın.',
        'Açıklamayı yöneticiye gönder',
        'Açıklamanız',
        delivery
          ? 'Teslim kaydı oluşmaz. İş açık kalır. Yöneticiniz açıklamanızı görüp karar verir.'
          : 'Görüşme kaydı oluşmaz. İş açık kalır. Yöneticiniz açıklamanızı görüp karar verir.',
      ];
    case 'RETURN':
      return [
        'İncelemeyi sonlandır',
        'İşi iptal etmeden bilgi talebini kapatın.',
        'İncelemeyi sonlandır',
        'Kapatma gerekçesi',
        'Personelden yanıt beklenmez. İşin durumu korunur.',
      ];
    case 'EXPIRE_HOLD':
      return [
        'Süresi dolan rezervasyonu kaydet',
        'Önceki takip saati kullanılamıyor.',
        'Süre dolumunu kaydet',
        'Gerekçe',
        'Takip için yeni bir karar gerekir. Bu işlem takip kartı oluşturmaz.',
      ];
    case 'RESULT_REPORTED':
      return [
        delivery ? 'Ürünleri daha önce teslim ettim' : 'Görüşmeyi daha önce yaptım',
        'Gerçekleşen işi yöneticinize bildirin.',
        'Yöneticiye bildir',
        'Ne zaman ve ne yaptınız?',
        'Teklif geri çekilir. Yönetici beyanı incelemeden sonuç kaydına geçemezsiniz.',
      ];
    case 'REPORT_ELSEWHERE':
      return [
        'İhtiyaç başka yolla karşılandı',
        'İlgili kaydı ve bu işle bağlantısını açıklayın.',
        'İnceleme için gönder',
        'Hangi kayıtla karşılandı?',
        'Teklif geri çekilir. Yönetici ilişkiyi inceler. Bu kartta sonuç veya teslim kaydı oluşmaz.',
      ];
  }
}
