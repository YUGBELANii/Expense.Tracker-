import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sb } from '../lib/supabase';

const read = async query => {
  const { data, error } = await query;
  if (error) throw error;
  return data;
};

const asNumber = value => Number(value || 0);
const requestId = () => (
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`
);

export default function StockAuditSection({
  organizationId,
  isAdmin,
  products = [],
  locations = [],
  balances = [],
  onChanged
}) {
  const [locationId, setLocationId] = useState('');
  const [search, setSearch] = useState('');
  const [counts, setCounts] = useState({});
  const [movements, setMovements] = useState([]);
  const [rackName, setRackName] = useState('');
  const [operation, setOperation] = useState({
    productId: '', locationId: '', mode: 'add', quantity: '', reason: ''
  });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const reconciliationRequest = useRef(null);
  const adjustmentRequest = useRef(null);

  const locationById = useMemo(
    () => Object.fromEntries(locations.map(location => [location.id, location])),
    [locations]
  );
  const balanceByKey = useMemo(() => {
    const result = {};
    balances.forEach(row => {
      result[`${row.product_id}:${row.location_id}`] = asNumber(row.quantity);
    });
    return result;
  }, [balances]);

  useEffect(() => {
    if (!locationId || !locations.some(location => location.id === locationId)) {
      const preferred = locations.find(location => location.name === 'Unassigned') || locations[0];
      setLocationId(preferred?.id || '');
    }
    if (!operation.locationId && locations.length) {
      const preferred = locations.find(location => location.name === 'Unassigned') || locations[0];
      setOperation(current => ({ ...current, locationId: preferred?.id || '' }));
    }
  }, [locations, locationId, operation.locationId]);

  const loadMovements = useCallback(async () => {
    if (!organizationId || !sb) return;
    setLoading(true);
    setError('');
    try {
      const rows = await read(
        sb.from('stock_movements')
          .select('id,product_id,location_id,movement_type,quantity_delta,quantity_before,quantity_after,reason,created_at,products(name,unit),stock_locations(name)')
          .eq('organization_id', organizationId)
          .order('created_at', { ascending: false })
          .limit(100)
      );
      setMovements(rows || []);
    } catch (e) {
      setError('Could not load stock movement history: ' + (e.message || e));
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  useEffect(() => { loadMovements(); }, [loadMovements]);

  const visibleProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return products.filter(product => (
      !term || `${product.name || ''} ${product.category || ''} ${product.barcode || ''}`.toLowerCase().includes(term)
    ));
  }, [products, search]);

  const countedProducts = useMemo(() => products.filter(product => (
    Object.prototype.hasOwnProperty.call(counts, product.id) && counts[product.id] !== ''
  )), [products, counts]);

  const summary = useMemo(() => countedProducts.reduce((result, product) => {
    const system = balanceByKey[`${product.id}:${locationId}`] || 0;
    const physical = Number(counts[product.id]);
    const delta = physical - system;
    result.system += system;
    result.physical += physical;
    result.variance += delta;
    if (delta < 0) result.shortages += 1;
    if (delta > 0) result.overages += 1;
    return result;
  }, { system: 0, physical: 0, variance: 0, shortages: 0, overages: 0 }), [
    countedProducts, counts, balanceByKey, locationId
  ]);

  const selectedLocationTotal = balances
    .filter(row => row.location_id === locationId)
    .reduce((sum, row) => sum + asNumber(row.quantity), 0);

  function changeLocation(nextId) {
    if (Object.values(counts).some(value => value !== '') &&
      !window.confirm('Changing location clears the unsaved count draft. Continue?')) return;
    setCounts({});
    setLocationId(nextId);
    setOperation(current => ({ ...current, locationId: nextId }));
  }

  async function createLocation(event) {
    event.preventDefault();
    const name = rackName.trim();
    if (!name || !organizationId) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const created = await read(
        sb.from('stock_locations')
          .insert({ organization_id: organizationId, name })
          .select('*')
          .single()
      );
      setRackName('');
      setLocationId(created.id);
      setOperation(current => ({ ...current, locationId: created.id }));
      setNotice(`Location “${created.name}” created.`);
      await onChanged?.();
    } catch (e) {
      setError('Could not create location: ' + (e.message || e));
    } finally {
      setSaving(false);
    }
  }

  async function saveManualAdjustment(event) {
    event.preventDefault();
    const quantity = Number(operation.quantity);
    if (!operation.productId || !operation.locationId) {
      setError('Choose a product and location.');
      return;
    }
    if (!Number.isFinite(quantity) || quantity < 0 || (operation.mode === 'add' && quantity <= 0)) {
      setError(operation.mode === 'add' ? 'Enter an amount greater than zero.' : 'Enter a valid non-negative quantity.');
      return;
    }
    if (!operation.reason.trim()) {
      setError('A reason is required for the movement history.');
      return;
    }

    const adjustments = [{
      product_id: operation.productId,
      location_id: operation.locationId,
      mode: operation.mode === 'set' ? 'reconcile' : 'add',
      quantity
    }];
    const payload = { adjustments, reason: operation.reason.trim() };
    if (!adjustmentRequest.current || adjustmentRequest.current.signature !== JSON.stringify(payload)) {
      adjustmentRequest.current = { signature: JSON.stringify(payload), id: requestId() };
    }

    setSaving(true);
    setError('');
    setNotice('');
    try {
      await read(sb.rpc('apply_stock_adjustments', {
        p_organization_id: organizationId,
        p_request_id: adjustmentRequest.current.id,
        p_adjustments: adjustments,
        p_reason: operation.reason.trim()
      }));
      adjustmentRequest.current = null;
      setOperation(current => ({ ...current, quantity: '', reason: '' }));
      setNotice('Stock adjustment saved and recorded in movement history.');
      await Promise.all([onChanged?.(), loadMovements()]);
    } catch (e) {
      setError('Stock adjustment failed: ' + (e.message || e));
    } finally {
      setSaving(false);
    }
  }

  async function applyReconciliation() {
    if (!locationId) {
      setError('Choose a location before entering physical counts.');
      return;
    }
    const adjustments = countedProducts.map(product => ({
      product_id: product.id,
      location_id: locationId,
      mode: 'reconcile',
      quantity: Number(counts[product.id])
    }));
    if (!adjustments.length) {
      setError('Enter at least one physical count. Blank rows are ignored.');
      return;
    }
    if (adjustments.some(item => !Number.isFinite(item.quantity) || item.quantity < 0)) {
      setError('Physical counts must be valid non-negative numbers.');
      return;
    }

    const locationName = locationById[locationId]?.name || 'selected location';
    const reason = 'Physical stock audit reconciliation';
    const payload = { adjustments, reason };
    if (!reconciliationRequest.current || reconciliationRequest.current.signature !== JSON.stringify(payload)) {
      reconciliationRequest.current = { signature: JSON.stringify(payload), id: requestId() };
    }

    const confirmed = window.confirm(
      `Apply ${adjustments.length} physical count(s) for ${locationName}? This changes stock balances and writes movement history. The operation is atomic.`
    );
    if (!confirmed) return;

    setSaving(true);
    setError('');
    setNotice('');
    try {
      await read(sb.rpc('apply_stock_adjustments', {
        p_organization_id: organizationId,
        p_request_id: reconciliationRequest.current.id,
        p_adjustments: adjustments,
        p_reason: reason
      }));
      reconciliationRequest.current = null;
      setCounts({});
      setNotice(`Audit applied for ${adjustments.length} product(s) in ${locationName}.`);
      await Promise.all([onChanged?.(), loadMovements()]);
    } catch (e) {
      setError('Reconciliation failed: ' + (e.message || e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel stock-audit">
      <div className="stock-audit-heading">
        <div>
          <h2 className="sec">Stock audit & reconciliation</h2>
          <p className="hint">Compare recorded stock with physical counts, location by location. Review the variance before applying any changes.</p>
        </div>
        <button className="btn ghost" type="button" onClick={() => { loadMovements(); onChanged?.(); }} disabled={loading || saving}>
          Refresh data
        </button>
      </div>

      {error && <div className="notice bad" role="alert">{error}</div>}
      {notice && <div className="notice ok" role="status">{notice}</div>}

      <section className="stock-audit-location admin-card">
        <div>
          <h3>Stock location</h3>
          <p className="hint">Each audit is scoped to one location. Other locations remain unchanged.</p>
        </div>
        <div className="stock-audit-location-controls">
          <label>Selected location
            <select value={locationId} onChange={event => changeLocation(event.target.value)}>
              <option value="">Choose a location</option>
              {locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
            </select>
          </label>
          {isAdmin && <form onSubmit={createLocation} className="stock-audit-add-location">
            <label>New location / rack
              <input value={rackName} onChange={event => setRackName(event.target.value)} placeholder="e.g. Main Store, Rack A" maxLength={100} />
            </label>
            <button className="btn" type="submit" disabled={saving || !rackName.trim()}>Add location</button>
          </form>}
        </div>
        <div className="stock-audit-location-total">
          <span>Recorded quantity at this location</span>
          <strong>{selectedLocationTotal.toLocaleString('en-IN')}</strong>
        </div>
      </section>

      {isAdmin && <section className="admin-card stock-audit-card">
        <div className="stock-audit-section-heading">
          <div>
            <h3>Physical count worksheet</h3>
            <p className="hint">Enter only the quantities you physically counted. Blank products are excluded from this audit.</p>
          </div>
          <span className="tag">{countedProducts.length} counted</span>
        </div>
        <div className="tools stock-audit-tools">
          <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search product, category or barcode…" aria-label="Search products for stock audit" />
          <button className="btn ghost" type="button" onClick={() => setCounts({})} disabled={!countedProducts.length || saving}>Clear draft</button>
        </div>
        <div className="wrap dt stock-audit-table">
          <table>
            <thead><tr><th>Product</th><th>System quantity</th><th>Physical count</th><th>Variance</th></tr></thead>
            <tbody>
              {visibleProducts.map(product => {
                const system = balanceByKey[`${product.id}:${locationId}`] || 0;
                const raw = counts[product.id] ?? '';
                const variance = raw === '' ? null : Number(raw) - system;
                return <tr key={product.id}>
                  <td>{product.name}<small>{product.category || 'Uncategorised'} · {product.unit}</small></td>
                  <td>{system.toLocaleString('en-IN')}</td>
                  <td><input type="number" min="0" step="any" value={raw} onChange={event => setCounts(current => ({ ...current, [product.id]: event.target.value }))} aria-label={`Physical count for ${product.name}`} /></td>
                  <td className={variance === null ? '' : variance < 0 ? 'neg' : variance > 0 ? 'pos' : ''}>
                    {variance === null ? '—' : `${variance > 0 ? '+' : ''}${variance.toLocaleString('en-IN')} ${product.unit}`}
                  </td>
                </tr>;
              })}
              {!visibleProducts.length && <tr><td colSpan={4} className="empty">No matching products.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="stock-audit-summary" aria-live="polite">
          <div className="tot"><span>Products counted</span><b>{countedProducts.length}</b></div>
          <div className="tot"><span>System quantity</span><b>{summary.system.toLocaleString('en-IN')}</b></div>
          <div className="tot"><span>Physical quantity</span><b>{summary.physical.toLocaleString('en-IN')}</b></div>
          <div className="tot"><span>Net variance</span><b className={summary.variance < 0 ? 'neg' : summary.variance > 0 ? 'pos' : ''}>{summary.variance > 0 ? '+' : ''}{summary.variance.toLocaleString('en-IN')}</b></div>
          <div className="tot"><span>Shortages / overages</span><b>{summary.shortages} / {summary.overages}</b></div>
        </div>
        <div className="row stock-audit-actions">
          <button className="btn" type="button" onClick={applyReconciliation} disabled={saving || !countedProducts.length}>
            {saving ? 'Applying…' : `Review & apply ${countedProducts.length} count(s)`}
          </button>
        </div>
        <p className="hint">Applying counts records each variance in stock movement history. The database operation is atomic; a failed audit does not leave a partial set of adjustments.</p>
      </section>}

      {isAdmin && <section className="admin-card stock-audit-card">
        <h3>Manual stock adjustment</h3>
        <p className="hint">Use this for an individual correction or stock receipt. Every change requires a reason.</p>
        <form className="f" onSubmit={saveManualAdjustment}>
          <div className="grid">
            <label>Product
              <select value={operation.productId} onChange={event => setOperation(current => ({ ...current, productId: event.target.value }))} required>
                <option value="">Choose product</option>
                {products.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}
              </select>
            </label>
            <label>Location
              <select value={operation.locationId} onChange={event => setOperation(current => ({ ...current, locationId: event.target.value }))} required>
                <option value="">Choose location</option>
                {locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}
              </select>
            </label>
            <label>Operation
              <select value={operation.mode} onChange={event => setOperation(current => ({ ...current, mode: event.target.value }))}>
                <option value="add">Add quantity</option>
                <option value="set">Set exact quantity</option>
              </select>
            </label>
            <label>Quantity
              <input type="number" min="0" step="any" value={operation.quantity} onChange={event => setOperation(current => ({ ...current, quantity: event.target.value }))} required />
            </label>
            <label className="full">Reason
              <input value={operation.reason} onChange={event => setOperation(current => ({ ...current, reason: event.target.value }))} maxLength={300} required />
            </label>
          </div>
          <button className="btn" type="submit" disabled={saving || !locations.length}>{saving ? 'Saving…' : 'Save adjustment'}</button>
        </form>
      </section>}

      <section className="admin-card stock-audit-card">
        <div className="stock-audit-section-heading">
          <div>
            <h3>Current stock by location</h3>
            <p className="hint">Balances across every location, including zero-quantity rows for the selected location.</p>
          </div>
        </div>
        <div className="wrap dt">
          <table>
            <thead><tr><th>Product</th><th>Location</th><th>Quantity</th><th>Product total</th></tr></thead>
            <tbody>
              {products.flatMap(product => locations
                .map(location => ({
                  product,
                  location,
                  quantity: balanceByKey[`${product.id}:${location.id}`] || 0
                }))
                .filter(row => row.quantity > 0 || row.location.id === locationId)
                .map(row => <tr key={`${row.product.id}:${row.location.id}`}>
                  <td>{row.product.name}</td>
                  <td>{row.location.name}</td>
                  <td>{row.quantity.toLocaleString('en-IN')} {row.product.unit}</td>
                  <td>{asNumber(row.product.quantity).toLocaleString('en-IN')} {row.product.unit}</td>
                </tr>)
              )}
              {!products.length && <tr><td colSpan={4} className="empty">No products available.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="admin-card stock-audit-card">
        <div className="stock-audit-section-heading">
          <div>
            <h3>Recent stock movements</h3>
            <p className="hint">Latest 100 recorded stock changes for this organization.</p>
          </div>
          {loading && <span className="hint">Refreshing…</span>}
        </div>
        <div className="wrap dt">
          <table>
            <thead><tr><th>Date</th><th>Product</th><th>Location</th><th>Type</th><th>Change</th><th>Before → after</th><th>Reason</th></tr></thead>
            <tbody>
              {movements.map(movement => <tr key={movement.id}>
                <td>{new Date(movement.created_at).toLocaleString('en-IN')}</td>
                <td>{movement.products?.name || 'Product'}</td>
                <td>{movement.stock_locations?.name || 'Location'}</td>
                <td>{movement.movement_type}</td>
                <td className={asNumber(movement.quantity_delta) < 0 ? 'neg' : 'pos'}>
                  {asNumber(movement.quantity_delta) > 0 ? '+' : ''}{movement.quantity_delta}
                </td>
                <td>{movement.quantity_before} → {movement.quantity_after}</td>
                <td>{movement.reason}</td>
              </tr>)}
              {!movements.length && <tr><td colSpan={7} className="empty">No stock movements recorded yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  );
}
