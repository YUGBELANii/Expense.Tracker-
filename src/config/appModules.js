// Navigation is grouped by product capability so business-specific tools stay optional.
export const ledgerModules = [
  {
    title: 'Inventory',
    items: [
      { to: '/', label: 'Stock Ledger', icon: '📦', end: true }
    ]
  },
  {
    title: 'Optional tools',
    items: [
      { to: '/delivery', label: 'Delivery', icon: '🚚', end: false }
    ]
  }
];

export const adminModuleGroups = [
  {
    title: 'Store management',
    items: [
      { to: '/admin/products', label: 'Products', icon: '📋' },
      { to: '/admin/stock', label: 'Stock Management', icon: '📦' },
      { to: '/admin/purchases', label: 'Purchases', icon: '🧾' },
      { to: '/admin/suppliers', label: 'Suppliers', icon: '🏭' },
      { to: '/admin/restock', label: 'Restock', icon: '🔔' }
    ]
  },
  {
    title: 'Product information',
    items: [
      { to: '/admin/price-comparison', label: 'Price Comparison', icon: '⚖️' },
      { to: '/admin/brandAssignment', label: 'Brand Assignment', icon: '🏷️' },
      { to: '/admin/shelfLife', label: 'Shelf Life & Batches', icon: '⏳' },
      { to: '/admin/manufacturers', label: 'Manufacturers', icon: '🏢' }
    ]
  },
  {
    title: 'Optional delivery tools',
    items: [
      { to: '/admin/partners', label: 'Delivery Partners', icon: '👥' },
      { to: '/admin/salary', label: 'Delivery Rates & Salary', icon: '💰' },
      { to: '/admin/payments', label: 'Partner Payments', icon: '💳' },
      { to: '/admin/history', label: 'Delivery Records', icon: '📜' }
    ]
  }
];
