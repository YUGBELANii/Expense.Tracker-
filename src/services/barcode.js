const CODE128_B = [
  '11011001100','11001101100','11001100110','10010011000','10010001100','10001001100','10011001000','10011000100','10001100100','11001001000','11001000100','11000100100','10110011100','10011011100','10011001110','10111001100','10011101100','10011100110','11001110010','11001011100','11001001110','11011100100','11001110100','11101101110','11101001100','11100101100','11100100110','11101100100','11100110100','11100110010','11011011000','11011000110','11000110110','10100011000','10001011000','10001000110','10110001000','10001101000','10001100010','11010001000','11000101000','11000100010','10110111000','10110001110','10001101110','10111011000','10111000110','10001110110','11101110110','11010001110','11000101110','11011101000','11011100010','11011101110','11101011000','11101000110','11100010110','11101101000','11101100010','11100011010','11101111010','11001000010','11110001010','10100110000','10100001100','10010110000','10010000110','10000101100','10000100110','10110010000','10110000100','10011010000','10011000010','10000110100','10000110010','11000010010','11001010000','11110111010','11000010100','10001111010','10100111100','10010111100','10010011110','10111100100','10011110100','10011110010','11110100100','11110010100','11110010010','11011011110','11011110110','11110110110','10101111000','10100011110','10001011110','10111101000','10111100010','11110101000','11110100010','10111011110','10111101110','11101011110','11110101110','11010000100','11010010000','11010011100','11000111010'
];

export function normalizeBarcode(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

export function validateBarcode(value) {
  const raw = String(value ?? '').trim();
  if (raw && !/^[\x20-\x7E]+$/.test(raw)) return { valid: false, message: 'Barcode may contain printable letters, numbers, spaces and symbols only.' };
  const barcode = normalizeBarcode(raw);
  if (!barcode) return { valid: true, value: '' };
  if (barcode.length > 80) return { valid: false, message: 'Barcode must be 80 characters or fewer.' };
  return { valid: true, value: barcode };
}

export function generateInternalBarcode(existing = []) {
  const used = new Set(existing.map(item => normalizeBarcode(item)).filter(Boolean));
  let candidate = '';
  do {
    const random = Math.floor(Math.random() * 900000).toString().padStart(6, '0');
    candidate = `INT-${Date.now().toString(36).toUpperCase()}-${random}`;
  } while (used.has(candidate));
  return candidate;
}

export function code128Pattern(value) {
  const text = normalizeBarcode(value);
  const values = Array.from(text).map(char => {
    const code = char.charCodeAt(0);
    if (code < 32 || code > 126) throw new Error('Code 128 supports printable ASCII only.');
    return code - 32;
  });
  let checksum = 104;
  values.forEach((code, index) => { checksum += code * (index + 1); });
  return ['11010010000', ...values.map(code => CODE128_B[code]), CODE128_B[checksum % 103], '11000111010', '11'].join('');
}

export function barcodeSvg(value, options = {}) {
  const pattern = code128Pattern(value);
  const height = options.height || 72;
  const module = options.module || 2;
  const width = pattern.length * module;
  const bars = pattern.split('').map((bit, index) => bit === '1'
    ? `<rect x="${index * module}" y="0" width="${module}" height="${height}"/>`
    : '').join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Barcode ${String(value).replace(/[&<>"']/g, '')}"><rect width="100%" height="100%" fill="white"/>${bars}</svg>`;
}

export function barcodeDataUrl(value, options) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(barcodeSvg(value, options))}`;
}
