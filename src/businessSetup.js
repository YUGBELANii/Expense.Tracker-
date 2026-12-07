export const CAPABILITY_KEYS = [
  'barcode',
  'units',
  'batchTracking',
  'expiryTracking',
  'serialNumbers',
  'warranty',
  'variants'
];

const defaults = (overrides = {}) => ({
  barcode: true,
  units: true,
  batchTracking: false,
  expiryTracking: false,
  serialNumbers: false,
  warranty: false,
  variants: false,
  ...overrides
});

export const BUSINESS_TYPES = [
  { id: 'grocery', name: 'Grocery / General Store', description: 'Everyday goods, measured items and shelf-life inventory.', capabilities: defaults({ batchTracking: true, expiryTracking: true }) },
  { id: 'electronics', name: 'Electronics', description: 'Devices and accessories with serial and warranty tracking.', capabilities: defaults({ serialNumbers: true, warranty: true }) },
  { id: 'clothing', name: 'Clothing / Readymades', description: 'Apparel catalogues with optional size, color and style variants.', capabilities: defaults({ variants: true }) },
  { id: 'hardware', name: 'Hardware / Building Materials', description: 'Tools, materials and measured goods for projects.', capabilities: defaults({ variants: true }) },
  { id: 'pharmacy', name: 'Pharmacy', description: 'Regulated products where batches and expiry dates matter.', capabilities: defaults({ batchTracking: true, expiryTracking: true }) },
  { id: 'cosmetics', name: 'Cosmetics', description: 'Beauty products with barcode and shelf-life workflows.', capabilities: defaults({ batchTracking: true, expiryTracking: true, variants: true }) },
  { id: 'stationery', name: 'Stationery / Books', description: 'Books, supplies and general catalogue inventory.', capabilities: defaults({ variants: true }) },
  { id: 'furniture', name: 'Furniture', description: 'Large goods with optional variants and warranty support.', capabilities: defaults({ warranty: true, variants: true }) },
  { id: 'custom', name: 'Other / Custom Retail', description: 'Start with a flexible baseline and tailor capabilities to your workflow.', capabilities: defaults() }
];

export const CAPABILITY_LABELS = {
  barcode: 'Barcode scanning',
  units: 'Units and measurements',
  batchTracking: 'Batch tracking',
  expiryTracking: 'Expiry tracking',
  serialNumbers: 'Serial number tracking',
  warranty: 'Warranty tracking',
  variants: 'Product variants'
};

export function getBusinessType(id) {
  return BUSINESS_TYPES.find(type => type.id === id) || null;
}

export function normalizeCapabilities(value, fallback = defaults()) {
  const source = value && typeof value === 'object' ? value : {};
  return CAPABILITY_KEYS.reduce((result, key) => {
    result[key] = typeof source[key] === 'boolean' ? source[key] : Boolean(fallback[key]);
    return result;
  }, {});
}
