import { barcodeDataUrl, code128Pattern, generateInternalBarcode, normalizeBarcode, validateBarcode } from './barcode';

test('normalizes and validates optional manual barcodes', () => {
  expect(normalizeBarcode('  123   456  ')).toBe('123 456');
  expect(validateBarcode('')).toEqual({ valid: true, value: '' });
  expect(validateBarcode('ABC-123')).toEqual({ valid: true, value: 'ABC-123' });
  expect(validateBarcode('a\n123').valid).toBe(false);
});

test('generates a unique internal barcode without manufacturer prefix claims', () => {
  const first = generateInternalBarcode(['INT-EXISTING-000001']);
  const second = generateInternalBarcode([first]);
  expect(first).toMatch(/^INT-/);
  expect(second).toMatch(/^INT-/);
  expect(second).not.toBe(first);
});

test('renders Code 128 data for printable barcode values', () => {
  const pattern = code128Pattern('INT-ABC-123');
  expect(pattern).toMatch(/^11010010000/);
  expect(pattern).toMatch(/1100011101011$/);
  expect(barcodeDataUrl('INT-ABC-123')).toMatch(/^data:image\/svg\+xml/);
});
