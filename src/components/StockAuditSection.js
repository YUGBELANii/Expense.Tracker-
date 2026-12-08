import React, { useCallback, useEffect, useRef, useState } from 'react';
import { sb } from '../lib/supabase';

const read = async query => { const { data, error } = await query; if (error) throw error; return data; };
const canApprove = role => role === 'owner' || role === 'admin';

export default function StockAuditSection({ organizationId, products = [], locations = [], role }) {
  const [audits, setAudits] = useState([]), [selected, setSelected] = useState(null), [items, setItems] = useState([]);
  const [form, setForm] = useState({ reference: '', locationId: '', blind: false });
  const [counts, setCounts] = useState({}), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const requestRef = useRef(false);
  const loadAudits = useCallback(async () => {
    if (!organizationId) return;
    try { setAudits(await read(sb.from('stock_audits').select('*,stock_locations(name)').eq('organization_id', organizationId).order('created_at', { ascending: false }))); }
    catch (e) { setError(`Could not load stock audits: ${e.message}`); }
  }, [organizationId]);
  useEffect(() => { loadAudits(); }, [loadAudits]);
  useEffect(() => { if (!form.locationId && locations[0]) setForm(f => ({ ...f, locationId: locations[0].id })); }, [locations, form.locationId]);
  const loadItems = useCallback(async audit => {
    setSelected(audit); setCounts({}); setError('');
    try { const rows = await read(sb.rpc('get_stock_audit_items', { p_organization_id: organizationId, p_audit_id: audit.id })); const normalized = (rows || []).map(item => ({ ...item, products: { name: item.product_name, unit: item.unit } })); setItems(normalized); setCounts(Object.fromEntries(normalized.map(item => [item.product_id, item.counted_quantity ?? '']))); }
    catch (e) { setError(`Could not load audit items: ${e.message}`); }
  }, [organizationId]);
  async function invoke(name, args, success) {
    if (requestRef.current) return false;
    requestRef.current = true; setBusy(true); setError(''); setNotice('');
    try { const row = await read(sb.rpc(name, args)); setNotice(success); await loadAudits(); if (row) await loadItems(row); return true; }
    catch (e) { setError(e.message || 'Audit action failed.'); return false; }
    finally { requestRef.current = false; setBusy(false); }
  }
  async function createAudit(event) {
    event.preventDefault();
    const created = await invoke('create_stock_audit', { p_organization_id: organizationId, p_location_id: form.locationId, p_reference: form.reference, p_blind_counting: form.blind, p_product_ids: null }, 'Stock audit created.');
    if (created) setForm(f => ({ ...f, reference: '' }));
  }
  async function saveCounts() {
    const payload = Object.entries(counts).filter(([, value]) => value !== '').map(([product_id, counted_quantity]) => ({ product_id, counted_quantity: Number(counted_quantity) }));
    await invoke('save_stock_audit_counts', { p_organization_id: organizationId, p_audit_id: selected.id, p_counts: payload }, 'Counts saved.');
  }
  if (!sb) return <section className="admin-card"><p className="err">Supabase is not configured.</p></section>;
  return <section className="panel stock-audit-section">
    <div className="admin-card"><p className="eyebrow">Inventory control</p><h2>Stock audits</h2><p className="hint">Count a location, review variances, and reconcile only after approval.</p>
      <form className="grid" onSubmit={createAudit}><label>Reference<input required value={form.reference} onChange={e => setForm({ ...form, reference: e.target.value })} placeholder="e.g. Monthly count" /></label><label>Location<select required value={form.locationId} onChange={e => setForm({ ...form, locationId: e.target.value })}><option value="">Choose location</option>{locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label><label className="checkbox-row"><input type="checkbox" checked={form.blind} onChange={e => setForm({ ...form, blind: e.target.checked })} /> Blind counting</label><button className="btn" disabled={busy || !form.locationId}>Create audit</button></form>
    </div>
    {error && <div className="notice bad">{error}</div>}{notice && <div className="notice ok">{notice}</div>}
    <div className="stock-audit-layout"><div className="admin-card"><h3>Audit history</h3>{audits.length === 0 ? <p className="hint">No audits yet.</p> : audits.map(a => <button key={a.id} type="button" className={`stock-audit-list-item ${selected?.id === a.id ? 'active' : ''}`} onClick={() => loadItems(a)}><span><b>{a.reference}</b><small>{a.stock_locations?.name || 'Location'} · {a.status}</small></span><span>{new Date(a.created_at).toLocaleDateString()}</span></button>)}</div>
      {selected && <div className="admin-card"><div className="stock-audit-heading"><div><h3>{selected.reference}</h3><p className="hint">{selected.stock_locations?.name || 'Location'} · {selected.status}</p></div>{['DRAFT', 'COUNTING', 'REVIEW'].includes(selected.status) && <button className="btn ghost small" disabled={busy} onClick={() => invoke('cancel_stock_audit', { p_organization_id: organizationId, p_audit_id: selected.id, p_reason: 'Cancelled from audit workspace' }, 'Audit cancelled.')}>Cancel</button>}</div>
        <div className="stock-audit-table">{items.map(item => { const blindHidden = selected.blind_counting && ['DRAFT', 'COUNTING'].includes(selected.status) && !canApprove(role); return <div className="stock-audit-row" key={item.id}><span><b>{item.products?.name || 'Product'}</b><small>{item.products?.unit || ''}</small></span>{blindHidden ? <span className="blind-label">Blind count</span> : <span>Expected: {item.expected_quantity ?? '—'}</span>}<span>Variance: {blindHidden ? 'Hidden' : item.counted_quantity == null ? 'Not counted' : item.variance ?? '—'}</span>{['DRAFT', 'COUNTING'].includes(selected.status) && <input aria-label={`Count ${item.products?.name || 'product'}`} type="number" min="0" step="any" value={counts[item.product_id] ?? ''} onChange={e => setCounts(c => ({ ...c, [item.product_id]: e.target.value }))} />}</div>; })}</div>
        <div className="row stock-audit-actions">{['DRAFT', 'COUNTING'].includes(selected.status) && <><button className="btn ghost" disabled={busy} onClick={saveCounts}>Save counts</button><button className="btn" disabled={busy} onClick={() => invoke('submit_stock_audit_for_review', { p_organization_id: organizationId, p_audit_id: selected.id }, 'Audit submitted for review.')}>Submit for review</button></>}{selected.status === 'REVIEW' && canApprove(role) && <button className="btn" disabled={busy} onClick={() => invoke('approve_stock_audit', { p_organization_id: organizationId, p_audit_id: selected.id }, 'Audit approved.')}>Approve audit</button>}{selected.status === 'APPROVED' && canApprove(role) && <button className="btn" disabled={busy} onClick={() => invoke('reconcile_stock_audit', { p_organization_id: organizationId, p_audit_id: selected.id }, 'Stock reconciled.')}>Reconcile stock</button>}</div>
      </div>}
    </div>
  </section>;
}
