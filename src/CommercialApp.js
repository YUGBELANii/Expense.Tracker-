import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { sb, isAdminRole } from './lib/supabase';

const money = value => '₹' + Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const today = () => new Date().toLocaleDateString('en-CA');
const uid = () => crypto.randomUUID();
const read = async query => { const { data, error } = await query; if (error) throw error; return data; };

function Login({ darkMode, onToggleTheme }) {
  const [mode, setMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      if (mode === 'signup') {
        if (password.length < 8) throw new Error('Use a password with at least 8 characters.');
        if (password !== confirmPassword) throw new Error('Passwords do not match.');
        const { data, error: authError } = await sb.auth.signUp({ email: email.trim(), password });
        if (authError) throw authError;
        if (!data.session) setNotice('Account created. Check your email to confirm the address, then sign in.');
        else setNotice('Account created. You can now set up your organization.');
      } else {
        const { error: authError } = await sb.auth.signInWithPassword({ email: email.trim(), password });
        if (authError) throw authError;
      }
    } catch (e) { setError(e.message || 'Authentication failed'); }
    finally { setBusy(false); }
  }

  return <main className="admin-shell"><section className="admin-card login-card">
    <div className="login-heading"><div><h1>Commercial Inventory</h1><p className="hint">{mode === 'signin' ? 'Sign in to your organization workspace.' : 'Create your account to start a workspace.'}</p></div><button type="button" className="theme-toggle" onClick={onToggleTheme} aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}>{darkMode ? "☀️" : "🌙"}</button></div>
    <div className="auth-mode" role="group" aria-label="Authentication mode"><button type="button" className={mode === 'signin' ? 'active' : ''} onClick={() => { setMode('signin'); setError(''); setNotice(''); }}>Sign in</button><button type="button" className={mode === 'signup' ? 'active' : ''} onClick={() => { setMode('signup'); setError(''); setNotice(''); }}>Create account</button></div>
    <form className="f" onSubmit={submit}><div className="grid">
      <label className="full">Email<input type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} required /></label>
      <label className="full">Password<input type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} minLength={8} value={password} onChange={e=>setPassword(e.target.value)} required /></label>
      {mode === 'signup' && <label className="full">Confirm password<input type="password" autoComplete="new-password" minLength={8} value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} required /></label>}
    </div>
    {error && <p className="err" role="alert">{error}</p>}{notice && <p className="notice ok" role="status">{notice}</p>}
    <button className="btn" disabled={busy}>{busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}</button>
    </form>
  </section></main>;
}

function CreateOrganization({ email, onCreated, onSignOut }) {
  const [form, setForm] = useState({ name: '', phone: '', address: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const { data, error: rpcError } = await sb.rpc('create_organization_with_owner', {
        p_name: form.name.trim(),
        p_contact_email: email || null,
        p_contact_phone: form.phone.trim() || null,
        p_address: form.address.trim() || null
      });
      if (rpcError) throw rpcError;
      const created = Array.isArray(data) ? data[0] : data;
      if (!created?.id) throw new Error('Organization was created, but its details could not be returned. Refresh and sign in again.');
      await onCreated();
    } catch (e) { setError(e.message || 'Could not create organization.'); }
    finally { setBusy(false); }
  }
  return <main className="admin-shell"><section className="admin-card setup-card">
    <p className="mode">FIRST-TIME SETUP</p><h1>Create your organization</h1><p className="hint">Your account is ready. Add the business workspace where your products, suppliers and stock will live.</p>
    <form className="f" onSubmit={submit}><div className="grid">
      <label className="full">Business / organization name *<input value={form.name} onChange={e=>setForm({...form,name:e.target.value})} minLength={2} maxLength={120} required /></label>
      <label>Contact phone<input type="tel" value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})} /></label>
      <label className="full">Business address<input value={form.address} onChange={e=>setForm({...form,address:e.target.value})} /></label>
    </div>{error && <p className="err" role="alert">{error}</p>}<button className="btn" disabled={busy}>{busy ? 'Creating…' : 'Create organization'}</button><button type="button" className="btn ghost" onClick={onSignOut}>Sign out</button></form>
  </section></main>;
}

function BusinessSetup({ organization, onComplete, onSignOut }) {
  const [businessType, setBusinessType] = useState(organization?.business_type || 'grocery');
  const [capabilities, setCapabilities] = useState(() => ({ inventory: true, suppliers: true, purchasing: true, stock_control: true, ...(organization?.capabilities || {}) }));
  const [contactEmail, setContactEmail] = useState(organization?.contact_email || '');
  const [contactPhone, setContactPhone] = useState(organization?.contact_phone || '');
  const [address, setAddress] = useState(organization?.address || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const options = [
    ['inventory', 'Product inventory', 'Catalogues, pricing and barcodes'],
    ['suppliers', 'Supplier directory', 'Supplier contacts and records'],
    ['purchasing', 'Purchase records', 'Purchase batches and invoice history'],
    ['stock_control', 'Stock control', 'Locations, adjustments and movement tracking']
  ];
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const { error: updateError } = await sb.from('organizations').update({
        business_type: businessType,
        capabilities,
        contact_email: contactEmail.trim() || null,
        contact_phone: contactPhone.trim() || null,
        address: address.trim() || null,
        business_setup_completed: true
      }).eq('id', organization.id);
      if (updateError) throw updateError;
      await onComplete();
    } catch (e) { setError(e.message || 'Could not save business setup.'); }
    finally { setBusy(false); }
  }
  return <main className="admin-shell"><section className="admin-card setup-card">
    <p className="mode">WORKSPACE CONFIGURATION</p><h1>Set up your business</h1><p className="hint">Choose the business category and the modules this organization needs. You can change these settings later.</p>
    <form className="f" onSubmit={submit}><div className="grid">
      <label className="full">Business type<select value={businessType} onChange={e=>setBusinessType(e.target.value)} required>
        <option value="grocery">Grocery / general store</option><option value="electronics">Electronics</option><option value="clothing">Clothing</option><option value="hardware">Hardware</option><option value="pharmacy">Pharmacy</option><option value="cosmetics">Cosmetics</option><option value="stationery">Stationery</option><option value="furniture">Furniture</option><option value="custom">Other / custom</option>
      </select></label>
      <label>Contact email<input type="email" value={contactEmail} onChange={e=>setContactEmail(e.target.value)} /></label>
      <label>Contact phone<input type="tel" value={contactPhone} onChange={e=>setContactPhone(e.target.value)} /></label>
      <label className="full">Business address<input value={address} onChange={e=>setAddress(e.target.value)} /></label>
    </div>
    <fieldset className="capability-list"><legend>Enable modules</legend>{options.map(([key,label,description])=><label className="capability-option" key={key}><input type="checkbox" checked={Boolean(capabilities[key])} onChange={e=>setCapabilities(current=>({...current,[key]:e.target.checked}))} /><span><b>{label}</b><small>{description}</small></span></label>)}</fieldset>
    {error && <p className="err" role="alert">{error}</p>}<button className="btn" disabled={busy}>{busy ? 'Saving setup…' : 'Save and open workspace'}</button><button type="button" className="btn ghost" onClick={onSignOut}>Sign out</button></form>
  </section></main>;
}

export default function App() {
  const [darkMode,setDarkMode]=useState(()=>{try{return localStorage.getItem('commercial-theme')==='dark';}catch{return false;}});
  const toggleTheme=()=>setDarkMode(value=>!value);
  useEffect(()=>{document.documentElement.dataset.theme=darkMode?'dark':'light';try{localStorage.setItem('commercial-theme',darkMode?'dark':'light');}catch{}},[darkMode]);
  const [session,setSession]=useState(null), [authReady,setAuthReady]=useState(false);
  const [membership,setMembership]=useState(null), [org,setOrg]=useState(null), [membershipReady,setMembershipReady]=useState(false);
  const [tab,setTab]=useState('products'), [products,setProducts]=useState([]), [suppliers,setSuppliers]=useState([]);
  const [locations,setLocations]=useState([]), [balances,setBalances]=useState([]), [purchases,setPurchases]=useState([]);
  const [loading,setLoading]=useState(false), [error,setError]=useState(''), [notice,setNotice]=useState('');
  const [product,setProduct]=useState({name:'',category:'',unit:'piece',buy_price:'',sell_price:'',mrp:'',barcode:'',low_stock_threshold:''});
  const [supplier,setSupplier]=useState({name:'',phone:'',email:'',contact_person:'',address:'',gstin:''});
  const [purchase,setPurchase]=useState({product_id:'',supplier_id:'',quantity:'',buy_price:'',purchase_date:today(),invoice_no:'',batch_number:'',manufacturing_date:'',expiry_date:'',note:''});
  const [adjustment,setAdjustment]=useState({product_id:'',location_id:'',mode:'add',quantity:'',reason:''});

  useEffect(()=>{
    if(!sb){setAuthReady(true);return;}
    sb.auth.getSession().then(({data})=>{setSession(data.session);setAuthReady(true);});
    const {data:sub}=sb.auth.onAuthStateChange((_event,next)=>setSession(next));
    return ()=>sub.subscription.unsubscribe();
  },[]);
  useEffect(()=>{
    let cancelled=false;
    async function loadMembership(){
      setMembership(null);setOrg(null);setMembershipReady(false);
      if(!session?.user){setMembershipReady(true);return;}
      try{
        const rows=await read(sb.from('organization_members').select('organization_id,role,organizations(id,name,business_setup_completed,business_type,capabilities,contact_email,contact_phone,address)').eq('user_id',session.user.id));
        if(cancelled)return;
        const row=rows?.[0];
        if(row){setMembership(row);setOrg(row.organizations);}
        setMembershipReady(true);
      }catch(e){if(!cancelled){setError('Could not load organization access: '+e.message);setMembershipReady(true);}}
    }
    loadMembership();return ()=>{cancelled=true;};
  },[session]);

  const load=useCallback(async()=>{
    if(!membership?.organization_id)return;
    setLoading(true);setError('');
    const orgId=membership.organization_id;
    try{
      const [p,s,l,b,pu]=await Promise.all([
        read(sb.from('products').select('*').eq('organization_id',orgId).order('name')),
        read(sb.from('suppliers').select('*').eq('organization_id',orgId).order('name')),
        read(sb.from('stock_locations').select('*').eq('organization_id',orgId).order('name')),
        read(sb.from('stock_balances').select('product_id,location_id,quantity').eq('organization_id',orgId)),
        read(sb.from('purchase_batches').select('*,products(name,unit),suppliers(name)').eq('organization_id',orgId).order('purchase_date',{ascending:false}).limit(200))
      ]);
      setProducts(p||[]);setSuppliers(s||[]);setLocations(l||[]);setBalances(b||[]);setPurchases(pu||[]);
      setAdjustment(a=>({...a,location_id:a.location_id||l?.[0]?.id||''}));
    }catch(e){setError('Could not load workspace data: '+e.message);}
    finally{setLoading(false);}
  },[membership]);
  useEffect(()=>{load();},[load]);

  async function addProduct(e){
    e.preventDefault();setError('');setNotice('');
    try{
      const payload={...product,organization_id:membership.organization_id,name:product.name.trim(),category:product.category.trim()||null,buy_price:Number(product.buy_price),sell_price:Number(product.sell_price),mrp:product.mrp===''?null:Number(product.mrp),low_stock_threshold:product.low_stock_threshold===''?null:Number(product.low_stock_threshold)};
      await read(sb.from('products').insert(payload));
      setProduct({name:'',category:'',unit:'piece',buy_price:'',sell_price:'',mrp:'',barcode:'',low_stock_threshold:''});setNotice('Product created.');await load();
    }catch(e2){setError('Product could not be saved: '+e2.message);}
  }
  async function addSupplier(e){
    e.preventDefault();setError('');setNotice('');
    try{await read(sb.from('suppliers').insert({...supplier,organization_id:membership.organization_id,active:true}));setSupplier({name:'',phone:'',email:'',contact_person:'',address:'',gstin:''});setNotice('Supplier created.');await load();}
    catch(e2){setError('Supplier could not be saved: '+e2.message);}
  }
  async function savePurchase(e){
    e.preventDefault();setError('');setNotice('');
    try{
      const args={p_organization_id:membership.organization_id,p_request_id:uid(),p_product_id:purchase.product_id,p_quantity:Number(purchase.quantity),p_buy_price:purchase.buy_price===''?null:Number(purchase.buy_price),p_supplier_id:purchase.supplier_id||null,p_purchase_date:purchase.purchase_date,p_invoice_no:purchase.invoice_no||null,p_batch_number:purchase.batch_number||null,p_manufacturing_date:purchase.manufacturing_date||null,p_expiry_date:purchase.expiry_date||null,p_note:purchase.note||null};
      await read(sb.rpc('record_purchase',args));setNotice('Purchase recorded. It does not automatically change stock.');setPurchase({...purchase,quantity:'',invoice_no:'',batch_number:'',note:''});await load();
    }catch(e2){setError('Purchase could not be recorded: '+e2.message);}
  }
  async function saveStock(e){
    e.preventDefault();setError('');setNotice('');
    try{
      let locationId=adjustment.location_id;
      if(!locationId){const row=await read(sb.from('stock_locations').insert({organization_id:membership.organization_id,name:'Unassigned',is_system:true}).select().single());locationId=row.id;setLocations([row]);}
      const adjustments=[{product_id:adjustment.product_id,location_id:locationId,mode:adjustment.mode,quantity:Number(adjustment.quantity)}];
      await read(sb.rpc('apply_stock_adjustments',{p_organization_id:membership.organization_id,p_request_id:uid(),p_adjustments:adjustments,p_reason:adjustment.reason.trim()}));
      setNotice('Stock updated and movement recorded.');setAdjustment({...adjustment,quantity:'',reason:''});await load();
    }catch(e2){setError('Stock adjustment failed: '+e2.message);}
  }
  const stockValue=useMemo(()=>products.reduce((n,p)=>n+Number(p.quantity||0)*Number(p.buy_price||0),0),[products]);
  const lowStock=products.filter(p=>Number(p.quantity||0)<=Number(p.low_stock_threshold??5));
  const isAdmin=isAdminRole(membership?.role);

  if(!authReady)return <main><p>Loading authentication…</p></main>;
  if(!sb)return <main><section className="admin-card"><h1>Supabase configuration missing</h1><p>Set REACT_APP_SUPABASE_URL and REACT_APP_SUPABASE_PUBLISHABLE_KEY in your environment.</p></section></main>;
  if(!session)return <Login darkMode={darkMode} onToggleTheme={toggleTheme}/>;
  if(!membershipReady)return <main className="admin-shell"><p className="hint">Checking organization access…</p></main>;
  if(!membership)return <CreateOrganization email={session.user.email} onCreated={async()=>{const rows=await read(sb.from('organization_members').select('organization_id,role,organizations(id,name,business_setup_completed,business_type,capabilities,contact_email,contact_phone,address)').eq('user_id',session.user.id));const row=rows?.[0];if(!row)throw new Error('Organization membership was not found after creation.');setMembership(row);setOrg(row.organizations);}} onSignOut={()=>sb.auth.signOut()} />;
  if(!org?.business_setup_completed && !isAdminRole(membership.role))return <main className="admin-shell"><section className="admin-card setup-card"><h1>Business setup pending</h1><p className="hint">An organization owner or admin needs to finish the business setup before this workspace can be used.</p><button className="btn ghost" onClick={()=>sb.auth.signOut()}>Sign out</button></section></main>;
  if(!org?.business_setup_completed && isAdminRole(membership.role))return <BusinessSetup organization={org} onComplete={async()=>{const rows=await read(sb.from('organizations').select('id,name,business_setup_completed,business_type,capabilities,contact_email,contact_phone,address').eq('id',membership.organization_id).single());setOrg(rows);}} onSignOut={()=>sb.auth.signOut()} />;

  const tabs=[['products','Products',null],['suppliers','Suppliers','suppliers'],['purchases','Purchases','purchasing'],['stock','Stock control','stock_control']].filter(([, , capability])=>!capability || org?.capabilities?.[capability] !== false);
  const activeTab=tabs.some(([id])=>id===tab)?tab:'products';
  return <main className="commercial-app">
    <header className="page-header"><div><p className="mode">COMMERCIAL WORKSPACE · {membership.role.toUpperCase()}</p><h1>{org?.name||'Inventory'}</h1><p className="hint">{session.user.email}</p></div><div className="header-actions"><button type="button" className="theme-toggle" onClick={toggleTheme} aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}>{darkMode ? "☀️" : "🌙"} <span>{darkMode ? "Light" : "Dark"}</span></button><button className="btn ghost" onClick={()=>sb.auth.signOut()}>Sign out</button></div></header>
    <section className="totals"><div className="tot"><span>Products</span><b>{products.length}</b></div><div className="tot"><span>Stock valuation (buy price)</span><b>{money(stockValue)}</b></div><div className="tot profit"><span>Low-stock items</span><b>{lowStock.length}</b></div><div className="tot"><span>Suppliers</span><b>{suppliers.length}</b></div></section>
    <nav className="tabs" aria-label="Inventory sections">{tabs.map(([id,label])=><button key={id} className={'tab '+(activeTab===id?'on':'')} onClick={()=>setTab(id)}>{label}</button>)}</nav>
    {error&&<div className="notice bad">{error}</div>}{notice&&<div className="notice ok">{notice}</div>}{loading&&<p className="hint">Refreshing workspace…</p>}
    {activeTab==='products'&&<section className="panel">
      {isAdmin&&<form className="admin-card f" onSubmit={addProduct}><h2>Add product</h2><div className="grid"><label>Name *<input value={product.name} onChange={e=>setProduct({...product,name:e.target.value})} required/></label><details className="advanced-fields"><summary>More product details</summary><div className="grid advanced-grid"><label>Category<input value={product.category} onChange={e=>setProduct({...product,category:e.target.value})}/></label><label>Unit<input value={product.unit} onChange={e=>setProduct({...product,unit:e.target.value})}/></label><label>Barcode<input value={product.barcode} onChange={e=>setProduct({...product,barcode:e.target.value})}/></label><label>Buy price ₹<input type="number" min="0" step="any" value={product.buy_price} onChange={e=>setProduct({...product,buy_price:e.target.value})} required/></label><label>Sell price ₹<input type="number" min="0" step="any" value={product.sell_price} onChange={e=>setProduct({...product,sell_price:e.target.value})} required/></label><label>MRP ₹<input type="number" min="0" step="any" value={product.mrp} onChange={e=>setProduct({...product,mrp:e.target.value})}/></label><label>Low-stock threshold<input type="number" min="0" step="any" value={product.low_stock_threshold} onChange={e=>setProduct({...product,low_stock_threshold:e.target.value})}/></label></div></details></div><button className="btn">Add product</button></form>}
      <h2 className="sec">Product catalogue</h2><div className="wrap dt"><table><thead><tr><th>Product</th><th>Category</th><th>Barcode</th><th>Buy</th><th>Sell</th><th>Quantity</th></tr></thead><tbody>{products.map(p=><tr key={p.id}><td>{p.name}</td><td>{p.category||'—'}</td><td>{p.barcode||'—'}</td><td>{money(p.buy_price)}</td><td>{money(p.sell_price)}</td><td>{p.quantity} {p.unit}</td></tr>)}</tbody></table>{!products.length&&<p className="empty">No products yet. Add your first product above.</p>}</div>
    </section>}
    {activeTab==='suppliers'&&<section className="panel">
      {isAdmin&&<form className="admin-card f" onSubmit={addSupplier}><h2>Add supplier</h2><div className="grid"><label>Name *<input value={supplier.name} onChange={e=>setSupplier({...supplier,name:e.target.value})} required/></label><label>Phone<input value={supplier.phone} onChange={e=>setSupplier({...supplier,phone:e.target.value})}/></label><details className="advanced-fields"><summary>Contact and tax details</summary><div className="grid advanced-grid"><label>Email<input type="email" value={supplier.email} onChange={e=>setSupplier({...supplier,email:e.target.value})}/></label><label>Contact person<input value={supplier.contact_person} onChange={e=>setSupplier({...supplier,contact_person:e.target.value})}/></label><label className="full">Address<input value={supplier.address} onChange={e=>setSupplier({...supplier,address:e.target.value})}/></label><label>GSTIN<input value={supplier.gstin} onChange={e=>setSupplier({...supplier,gstin:e.target.value})}/></label></div></details></div><button className="btn">Add supplier</button></form>}
      <h2 className="sec">Supplier directory</h2><div className="wrap dt"><table><thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Contact</th><th>Status</th></tr></thead><tbody>{suppliers.map(s=><tr key={s.id}><td>{s.name}</td><td>{s.phone||'—'}</td><td>{s.email||'—'}</td><td>{s.contact_person||'—'}</td><td>{s.active?'Active':'Archived'}</td></tr>)}</tbody></table></div>
    </section>}
    {activeTab==='purchases'&&<section className="panel">
      {isAdmin&&<form className="admin-card f" onSubmit={savePurchase}><h2>Record purchase</h2><div className="grid"><label className="full">Product<select value={purchase.product_id} onChange={e=>setPurchase({...purchase,product_id:e.target.value})} required><option value="">Choose product</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Supplier<select value={purchase.supplier_id} onChange={e=>setPurchase({...purchase,supplier_id:e.target.value})}><option value="">No supplier</option>{suppliers.filter(s=>s.active).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label>Quantity<input type="number" min="0.001" step="any" value={purchase.quantity} onChange={e=>setPurchase({...purchase,quantity:e.target.value})} required/></label><label>Buy price per unit<input type="number" min="0" step="any" value={purchase.buy_price} onChange={e=>setPurchase({...purchase,buy_price:e.target.value})}/></label><label>Purchase date<input type="date" value={purchase.purchase_date} onChange={e=>setPurchase({...purchase,purchase_date:e.target.value})}/></label><details className="advanced-fields"><summary>Batch, invoice and expiry details</summary><div className="grid advanced-grid"><label>Invoice no.<input value={purchase.invoice_no} onChange={e=>setPurchase({...purchase,invoice_no:e.target.value})}/></label><label>Batch number<input value={purchase.batch_number} onChange={e=>setPurchase({...purchase,batch_number:e.target.value})}/></label><label>Manufacturing date<input type="date" value={purchase.manufacturing_date} onChange={e=>setPurchase({...purchase,manufacturing_date:e.target.value})}/></label><label>Expiry date<input type="date" value={purchase.expiry_date} onChange={e=>setPurchase({...purchase,expiry_date:e.target.value})}/></label><label className="full">Note<input value={purchase.note} onChange={e=>setPurchase({...purchase,note:e.target.value})}/></label></div></details></div><button className="btn">Save purchase</button><p className="hint">Purchase records do not automatically increase stock. Record received quantities in Stock control.</p></form>}
      <h2 className="sec">Purchase history</h2><div className="wrap dt"><table><thead><tr><th>Date</th><th>Product</th><th>Supplier</th><th>Qty</th><th>Buy price</th><th>Invoice</th><th>Expiry</th></tr></thead><tbody>{purchases.map(p=><tr key={p.id}><td>{p.purchase_date}</td><td>{p.products?.name}</td><td>{p.suppliers?.name||'—'}</td><td>{p.quantity} {p.products?.unit}</td><td>{p.buy_price==null?'—':money(p.buy_price)}</td><td>{p.invoice_no||'—'}</td><td>{p.expiry_date||'—'}</td></tr>)}</tbody></table></div>
    </section>}
    {activeTab==='stock'&&<section className="panel">
      {isAdmin&&<form className="admin-card f" onSubmit={saveStock}><h2>Adjust stock</h2><div className="grid"><label>Product<select value={adjustment.product_id} onChange={e=>setAdjustment({...adjustment,product_id:e.target.value})} required><option value="">Choose product</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Location<select value={adjustment.location_id} onChange={e=>setAdjustment({...adjustment,location_id:e.target.value})}><option value="">Create Unassigned automatically</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label><label>Operation<select value={adjustment.mode} onChange={e=>setAdjustment({...adjustment,mode:e.target.value})}><option value="add">Add quantity</option><option value="set">Set exact quantity</option><option value="reconcile">Reconcile physical count</option></select></label><label>Quantity<input type="number" min="0" step="any" value={adjustment.quantity} onChange={e=>setAdjustment({...adjustment,quantity:e.target.value})} required/></label><label className="full">Reason<input value={adjustment.reason} onChange={e=>setAdjustment({...adjustment,reason:e.target.value})} required/></label></div><button className="btn">Save stock adjustment</button></form>}
      <h2 className="sec">Stock by location</h2><div className="wrap dt"><table><thead><tr><th>Product</th><th>Location</th><th>Quantity</th></tr></thead><tbody>{balances.map((b,i)=><tr key={i}><td>{products.find(p=>p.id===b.product_id)?.name||'Product'}</td><td>{locations.find(l=>l.id===b.location_id)?.name||'Location'}</td><td>{b.quantity}</td></tr>)}</tbody></table></div>
    </section>}
    <footer className="hint" style={{marginTop:24}}>Data is isolated by organization and protected by Supabase Row Level Security.</footer>
  </main>;
}
