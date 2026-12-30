import { ApiError, number, string } from '../services/api';

export const sources = ['ROUTINE_ROOT', 'ACTIVE_MEMBER', 'NON_ROUTINE', 'HISTORICAL_MEMBER', 'UNKNOWN_LEGACY'] as const;

export function invalid(): never {
  throw new ApiError(0, 'INVALID_RESPONSE', 'Ziyaret bilgileri doğrulanamadı.');
}

export function uuid(value: unknown) {
  return typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(value) ? value : invalid();
}

export function version(value: unknown) {
  const n = number(value, 'version');
  return Number.isSafeInteger(n) && n > 0 ? n : invalid();
}

export function time(value: unknown) {
  if (value === null) return null;
  const instant = string(value, 'scheduledAt');
  return Number.isFinite(Date.parse(instant)) ? instant : invalid();
}
