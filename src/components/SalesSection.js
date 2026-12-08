import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sb } from '../lib/supabase';

const money = value => '₹' + Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const uid = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
const cents = value => Math.round((Number(value) + Number.EPSILON) * 100);

function Invoice({ sale, onClose }) {
  const [shareMessage, setShareMessage] = useState('');
  const snapshot = sale.invoice_snapshot || {};
  const business = snapshot.business || {};
  const customer = snapshot.customer || {};
  const items = snapshot.items || [];
  async function shareInvoice() {
    const lines = items.map(item => `${item.name} × ${item.quantity} = ${money(item.line_total)}`);
    const text = [business.name || 'Sales invoice', `Invoice: ${snapshot.invoice_number || sale.invoice_number}`, ...lines, `Total: ${money(snapshot.total_amount)}`, `Payment: ${snapshot.payment_method || sale.payment_method || ''}`].join('\n');
    try {
      if (navigator.share) await navigator.share({ title: snapshot.invoice_number || 'Sales invoice', text });
      else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setShareMessage('Invoice summary copied. You can paste it into WhatsApp or another app.');
      } else setShareMessage('Sharing is not supported in this browser.');
    } catch (error) {
      if (error.name !== 'AbortError') setShareMessage('Could not share this invoice from this browser.');
    }
  }
  return <div className="sales-modal-backdrop" role="presentation" onClick={onClose}>
    <section className="admin-card sales-invoice" role="dialog" aria-modal="true" aria-label="Invoice" onClick={event => event.stopPropagation()}>
      <div className="sales-invoice-actions no-print">
        <button className="btn ghost small" type="button" onClick={shareInvoice}>Share invoice</button>
        <button className="btn ghost small" type="button" onClick={() => window.print()}>Print / Save PDF</button>
        <button className="btn ghost small" type="button" onClick={onClose}>Close</button>
      </div>
      {shareMessage && <p className="hint no-print" role="status">{shareMessage}</p>}
      <div className="sales-invoice-paper">
        <p className="eyebrow">SALES INVOICE / RECEIPT</p>
        <h1>{business.name || 'Business'}</h1>
        {business.address && <p>{business.address}</p>}
        <p>{[business.phone, business.email].filter(Boolean).join(' · ')}</p>
        <hr />
        <div className="sales-invoice-meta"><b>{snapshot.invoice_number || sale.invoice_number}</b><span>{new Date(snapshot.issued_at || sale.created_at).toLocaleString('en-IN')}</span></div>
        {(customer.name || customer.phone) && <p>Customer: {[customer.name, customer.phone].filter(Boolean).join(' · ')}</p>}
        <table><thead><tr><th>Item</th><th>Qty</th><th>Rate</th><th>Amount</th></tr></thead><tbody>
          {items.map((item, index) => <tr key={item.product_id || index}><td>{item.name}<small>{item.unit}</small></td><td>{item.quantity}</td><td>{money(item.unit_price)}</td><td>{money(item.line_total)}</td></tr>)}
        </tbody></table>
        <div className="sales-invoice-totals"><p><span>Subtotal</span><b>{money(snapshot.subtotal)}</b></p>{Number(snapshot.discount_amount)>0&&<p><span>Discount</span><b>-{money(snapshot.discount_amount)}</b></p>}<p className="grand"><span>Total</span><b>{money(snapshot.total_amount)}</b></p></div>
        <p>Payment: {(snapshot.payment_method || sale.payment_method || '').replace('_',' ')}</p>
        <p className="sales-thanks">Thank you for your business.</p>
      </div>
    </section>
  </div>;
}

export default function SalesSection({ organizationId, products, onSaleCompleted }) {
  const [cart, setCart] = useState([]);
  const [search, setSearch] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [discount, setDiscount] = useState('0');
  const [sales, setSales] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [invoice, setInvoice] = useState(null);
  const requestId = useRef(null);
  const productById = useMemo(() => new Map(products.map(product => [product.id, product])), [products]);

  const filteredProducts = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return products.filter(product => Number(product.quantity) > 0 &&
      (!term || `${product.name || ''} ${product.category || ''} ${product.barcode || ''}`.toLocaleLowerCase().includes(term)));
  }, [products, search]);

  const subtotalCents = useMemo(() => cart.reduce((sum, item) => sum + cents(item.quantity * item.sell_price), 0), [cart]);
  const subtotal = subtotalCents / 100;
  const discountValue = Number(discount || 0);
  const validDiscount = Number.isFinite(discountValue) && discountValue >= 0 && cents(discountValue) <= subtotalCents;
  const total = Math.max(0, subtotal - (Number.isFinite(discountValue) ? discountValue : 0));

  const loadSales = useCallback(async () => {
    const { data, error: queryError } = await sb.from('sales')
      .select('id,invoice_number,status,payment_method,subtotal,discount_amount,total_amount,created_at,invoice_snapshot')
      .eq('organization_id', organizationId).order('created_at', { ascending: false }).limit(100);
    if (queryError) throw queryError;
    setSales(data || []);
  }, [organizationId]);

  useEffect(() => {
    let active = true;
    sb.from('sales').select('id,invoice_number,status,payment_method,subtotal,discount_amount,total_amount,created_at,invoice_snapshot')
      .eq('organization_id', organizationId).order('created_at', { ascending: false }).limit(100)
      .then(({ data, error: queryError }) => {
        if (!active) return;
        if (queryError) setError('Could not load sales: ' + queryError.message);
        else setSales(data || []);
      });
    return () => { active = false; };
  }, [organizationId]);

  function addToCart(product) {
    requestId.current = null;
    setError(''); setMessage('');
    setCart(current => {
      const existing = current.find(item => item.id === product.id);
      if (existing) return current.map(item => item.id === product.id
        ? { ...item, quantity: Math.min(Number(product.quantity), item.quantity + 1) } : item);
      return [...current, { id: product.id, name: product.name, unit: product.unit, sell_price: Number(product.sell_price), stock: Number(product.quantity), quantity: 1 }];
    });
  }

  function updateQuantity(productId, value) {
    requestId.current = null;
    if (value === '') {
      setCart(current => current.map(item => item.id === productId ? { ...item, quantityInput: '' } : item));
      return;
    }
    const quantity = Number(value);
    if (!Number.isFinite(quantity) || quantity <= 0) return;
    setCart(current => current.map(item => item.id === productId
      ? { ...item, quantity: Math.min(item.stock, quantity), quantityInput: undefined } : item));
  }

  function removeFromCart(productId) {
    setCart(current => current.filter(item => item.id !== productId));
    requestId.current = null;
  }

  async function completeSale(event) {
    event.preventDefault();
    setError(''); setMessage('');
    if (!cart.length) { setError('Add at least one product to the cart.'); return; }
    if (cart.some(item => { const latest = productById.get(item.id); const available = latest ? Number(latest.quantity) : item.stock; return !Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0 || Number(item.quantity) > available; })) {
      setError('Check each cart quantity. It must be greater than zero and cannot exceed available stock.'); return;
    }
    if (!validDiscount) { setError('Enter a valid discount that does not exceed the subtotal.'); return; }
    setBusy(true);
    const id = requestId.current || (requestId.current = uid());
    let completedSale = null;
    try {
      const { data, error: rpcError } = await sb.rpc('create_counter_sale', {
        p_organization_id: organizationId,
        p_request_id: id,
        p_items: cart.map(item => ({ product_id: item.id, quantity: item.quantity })),
        p_payment_method: paymentMethod,
        p_customer_name: customerName.trim() || null,
        p_customer_phone: customerPhone.trim() || null,
        p_discount_amount: discountValue
      });
      if (rpcError) throw rpcError;
      completedSale = Array.isArray(data) ? data[0] : data;
      requestId.current = null;
      setMessage(`Sale saved · ${completedSale.invoice_number}`);
      setCart([]); setCustomerName(''); setCustomerPhone(''); setDiscount('0');
    } catch (saleError) {
      setError('Sale was not completed: ' + saleError.message);
      setBusy(false);
      return;
    }

    // A successful sale must never be reported as failed because a follow-up refresh failed.
    try { await Promise.all([loadSales(), onSaleCompleted?.()]); }
    catch (refreshError) { setError('Sale was saved, but the workspace refresh failed. Refresh the page to see the latest stock and sales. ' + refreshError.message); }
    if (completedSale?.sale_id) {
      const { data, error: invoiceError } = await sb.from('sales')
        .select('id,invoice_number,payment_method,total_amount,created_at,invoice_snapshot')
        .eq('organization_id', organizationId).eq('id', completedSale.sale_id).single();
      if (!invoiceError) setInvoice(data);
      else setMessage(`Sale saved · ${completedSale.invoice_number}. Invoice details could not be opened; use Sales history to retry.`);
    }
    setBusy(false);
  }

  async function showInvoice(saleId) {
    const { data, error: queryError } = await sb.from('sales')
      .select('id,invoice_number,payment_method,total_amount,created_at,invoice_snapshot')
      .eq('organization_id', organizationId).eq('id', saleId).single();
    if (queryError) { setError('Could not open invoice: ' + queryError.message); return; }
    setInvoice(data);
  }

  return <section className="panel sales-section">
    <div className="sales-layout">
      <div className="sales-catalogue">
        <div className="admin-card sales-toolbar"><div><p className="eyebrow">Point of sale</p><h2>New counter sale</h2><p className="hint">Choose products from your existing inventory. Stock updates only after the sale is confirmed.</p></div><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search name, category or barcode" aria-label="Search sale products" /></div>
        <div className="sales-product-grid" aria-label="Available products">
          {filteredProducts.map(product => <button className="sales-product-card" type="button" key={product.id} onClick={() => addToCart(product)} disabled={busy}>
            <span className="sales-product-name">{product.name}</span><span className="sales-product-price">{money(product.sell_price)}</span><small>{product.quantity} {product.unit} available</small>
          </button>)}
          {!filteredProducts.length && <p className="empty">No products with available stock match this search.</p>}
        </div>
      </div>
      <form className="admin-card f sales-cart" onSubmit={completeSale}>
        <div><p className="eyebrow">Current transaction</p><h2>Cart <span className="sales-cart-count">{cart.length}</span></h2></div>
        <div className="sales-cart-lines">
          {cart.map(item => {
            const latest = productById.get(item.id);
            const available = latest ? Number(latest.quantity) : item.stock;
            return <div className="sales-cart-line" key={item.id}>
              <div><b>{item.name}</b><small>{money(item.sell_price)} / {item.unit} · {available} available</small></div>
              <input aria-label={`Quantity for ${item.name}`} type="number" min="0.001" step="0.001" max={Math.min(item.stock, available)} value={item.quantityInput ?? item.quantity} onChange={event => updateQuantity(item.id, event.target.value)} onBlur={() => setCart(current => current.map(row => row.id === item.id ? { ...row, quantityInput: undefined } : row))} />
              <button type="button" className="btn ghost small" onClick={() => removeFromCart(item.id)} disabled={busy}>Remove</button>
            </div>;
          })}
          {!cart.length && <p className="empty">Your cart is empty. Add products to begin.</p>}
        </div>
        <div className="grid sales-customer-fields">
          <label>Customer name (optional)<input value={customerName} onChange={event => setCustomerName(event.target.value)} maxLength="120" autoComplete="name" /></label>
          <label>Phone (optional)<input type="tel" value={customerPhone} onChange={event => setCustomerPhone(event.target.value)} maxLength="30" autoComplete="tel" /></label>
          <label>Payment method<select value={paymentMethod} onChange={event => setPaymentMethod(event.target.value)}><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option><option value="bank_transfer">Bank transfer</option><option value="other">Other</option></select></label>
          <label>Discount (₹)<input type="number" min="0" step="0.01" max={subtotal} value={discount} onChange={event => setDiscount(event.target.value)} /></label>
        </div>
        <div className="sales-totals"><p><span>Subtotal</span><b>{money(subtotal)}</b></p><p><span>Discount</span><b>-{money(discountValue)}</b></p><p className="grand"><span>Total</span><b>{money(total)}</b></p></div>
        {error && <p className="err" role="alert">{error}</p>}{message && <p className="notice ok" role="status">{message}</p>}
        <button className="btn" type="submit" disabled={busy || !cart.length || !validDiscount}>{busy ? 'Processing sale…' : 'Complete sale & create invoice'}</button>
      </form>
    </div>
    <div className="admin-card sales-history">
      <div className="sales-history-heading"><div><p className="eyebrow">Recent activity</p><h2>Sales history</h2></div><button className="btn ghost small" type="button" onClick={() => loadSales().catch(e => setError('Could not refresh sales: ' + e.message))}>Refresh</button></div>
      <div className="wrap dt"><table><thead><tr><th>Invoice</th><th>Date</th><th>Payment</th><th>Total</th><th>Receipt</th></tr></thead><tbody>
        {sales.map(sale => <tr key={sale.id}><td><b>{sale.invoice_number}</b></td><td>{new Date(sale.created_at).toLocaleString('en-IN')}</td><td>{(sale.payment_method || '').replace('_',' ')}</td><td>{money(sale.total_amount)}</td><td><button className="btn ghost small" type="button" onClick={() => showInvoice(sale.id)}>View invoice</button></td></tr>)}
      </tbody></table></div>
      {!sales.length && <p className="empty">No sales recorded yet.</p>}
    </div>
    {invoice && <Invoice sale={invoice} onClose={() => setInvoice(null)} />}
  </section>;
}
