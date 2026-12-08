import { BUSINESS_TYPES, CAPABILITY_KEYS, getBusinessType, normalizeCapabilities } from './businessSetup';

test('defines one stable configuration for every supported business type', () => {
  expect(BUSINESS_TYPES).toHaveLength(9);
  expect(new Set(BUSINESS_TYPES.map(type => type.id)).size).toBe(9);
  expect(getBusinessType('grocery').capabilities.expiryTracking).toBe(true);
  expect(getBusinessType('electronics').capabilities.serialNumbers).toBe(true);
  expect(getBusinessType('clothing').capabilities.variants).toBe(true);
});

test('normalizes capability customization without accepting unknown values', () => {
  const result = normalizeCapabilities({ barcode: false, warranty: true, unexpected: true });
  expect(Object.keys(result).sort()).toEqual([...CAPABILITY_KEYS].sort());
  expect(result.barcode).toBe(false);
  expect(result.warranty).toBe(true);
  expect(result.unexpected).toBeUndefined();
});
