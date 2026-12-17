/** Keep the draft as typed, including an empty field. Parse only at submission. */
export const quantityInput = {
  type: 'number', inputMode: 'numeric', min: 1, max: 999_999_999, step: 1,
} as const;

export function parseProductQuantity(value: string): number | null {
  if (!/^[1-9]\d{0,8}$/.test(value)) return null;
  return Number(value);
}
