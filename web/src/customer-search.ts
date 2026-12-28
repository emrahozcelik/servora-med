import type { CustomerFilters } from './services/crm-api';
import { normalizeListOffset } from './ui/pagination';

export function customerFiltersFromParams(params: URLSearchParams): Partial<CustomerFilters> {
  const status = params.get('status');
  const customerType = params.get('customerType');
  const limitValue = params.get('limit'); const limit = limitValue === null ? NaN : Number(limitValue);
  const offsetValue = params.get('offset'); const offset = offsetValue === null ? NaN : Number(offsetValue);
  return {
    ...(params.get('q') ? { q: params.get('q')! } : {}),
    ...(status === 'prospect' || status === 'active' ? { status } : {}),
    ...(customerType === 'clinic' || customerType === 'hospital' || customerType === 'dealer' || customerType === 'company' || customerType === 'other'
      ? { customerType } : {}),
    ...(params.get('city') ? { city: params.get('city')! } : {}),
    ...(params.get('assignedStaffUserId') ? { assignedStaffUserId: params.get('assignedStaffUserId')! } : {}),
    ...(params.get('unassigned') === 'true' ? { unassigned: true } : {}),
    ...(Number.isFinite(limit) && limit > 0 ? { limit } : {}),
    ...(Number.isSafeInteger(offset) && offset >= 0 ? { offset: normalizeListOffset(offset) } : {}),
  };
}
