import type { UnsuccessfulVisitReasonCode } from './jobs-api';

export const reasonLabels: Record<UnsuccessfulVisitReasonCode, string> = {
  CONTACT_NOT_AVAILABLE: 'İlgili kişi mevcut değil',
  CONTACT_BUSY: 'İlgili kişi meşgul',
  CUSTOMER_UNREACHABLE: 'Müşteriye ulaşılamadı',
  REQUESTED_LATER: 'Daha sonra görüşülmesi istendi',
  OTHER: 'Diğer',
};
export const observations = {
  INTERESTED: 'Olumlu ilgi bildirdi', DECISION_PENDING: 'Karar bekleniyor', NOT_INTERESTED: 'İlgilenmedi',
  NONCOMMERCIAL_COMPLETED: 'Ticari olmayan çalışma tamamlandı', OTHER: 'Diğer',
};
export const intents = {
  CONFIRM_ROUTINE_PLAN: 'Rutin ziyaret planını sürdür',
  REQUEST_FOLLOW_UP: 'Takip planlanmasını istiyorum',
  NO_ADDITIONAL_FOLLOW_UP: 'Bu görüşmeye özel ek takip önermiyorum',
  REQUEST_ROUTINE_END: 'Rutin ziyaret döngüsünün sonlandırılmasını talep ediyorum',
};

export const preferenceReasons: Record<string, string> = {
  CUSTOMER_REQUEST: 'Müşteri talebi', CUSTOMER_UNAVAILABLE: 'Müşteri uygun değil',
  AWAITING_EVALUATION: 'Değerlendirme bekleniyor', STAFF_AVAILABILITY: 'Personelin uygunluğu',
  ROUTE_PLAN: 'Rota planı', EARLIER_ATTENTION: 'Erken görüşme ihtiyacı', OTHER: 'Diğer',
};
