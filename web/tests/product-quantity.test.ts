/** @vitest-environment jsdom */
import { expect, it } from 'vitest';
import { parseProductQuantity, quantityInput } from '../src/jobs/product-quantity';

it.each(['', '0', '-1', '1.5', '1.0', '1e2', '1000000000', ' 1', '1a'])(
  'rejects an incomplete or invalid quantity %s', value => {
    expect(parseProductQuantity(value)).toBeNull();
  });

it('allows an empty draft and accepts both integer boundaries', () => {
  const input = Object.assign(document.createElement('input'), quantityInput);
  expect(input.inputMode).toBe('numeric');
  expect(input.step).toBe('1');
  for (const value of ['1', '', '999999999']) {
    input.value = value;
    expect(input.value).toBe(value);
    expect(parseProductQuantity(input.value)).toBe(value ? Number(value) : null);
  }
  expect(input.min).toBe('1');
  expect(input.max).toBe('999999999');
});
