import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sb, isAdminRole } from './lib/supabase';
import { barcodeDataUrl, generateInternalBarcode, normalizeBarcode, validateBarcode } from './services/barcode';
import { BUSINESS_TYPES, CAPABILITY_KEYS, CAPABILITY_LABELS, getBusinessType, normalizeCapabilities } from './businessSetup';
import StockAuditSection from './components/StockAuditSection';
import SalesSection from './components/SalesSection';
import SuperAdminPanel from './SuperAdminPanel';
import './sales.css';

const money = value => '₹' + Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const today = () => new Date().toLocaleDateString('en-CA');
const uid = () => crypto.randomUUID();
const read = async query => { const { data, error } = await query; if (error) throw error; return data; };
// Use the host serving the app so confirmation links never fall back to Supabase's localhost Site URL.
const authRedirectTo = () => window.location.origin;

function BarcodePreview({ value }) {
  if (!value) return <p className="hint">No barcode assigned.</p>;
  const image = barcodeDataUrl(value, { height: 64, module: 2 });
  function printLabel() {
    const popup = window.open('', '_blank', 'noopener,noreferrer,width=420,height=260');
    if (!popup) return;
    popup.document.write(`<html><body style="font-family:sans-serif;text-align:center;padding:24px"><img src="${image}" style="max-width:100%"/><p>${value.replace(/[&<>"']/g, '')}</p></body></html>`);
    popup.document.close();
    window.setTimeout(() => popup.print(), 100);
  }
  return <div className="barcode-preview">
    <img src={image} alt={`Barcode ${value}`} />
    <code>{value}</code>
    <div className="row">
      <a className="btn ghost small" href={image} download={`${value}.svg`}>Download label</a>
      <button className="btn ghost small" type="button" onClick={printLabel}>Print label</button>
    </div>
  </div>;
}

function CameraBarcodeScanner({ onDetected, onClose }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [state, setState] = useState('Starting camera…');
  useEffect(() => {
    let cancelled = false;
    let timer;
    async function start() {
      if (!('BarcodeDetector' in window)) {
        setState('Camera scanning is not supported by this browser. Use a scanner or enter the barcode manually.');
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setState('Camera access is unavailable. Use a scanner or enter the barcode manually.');
        return;
      }
      try {
        const detector = new window.BarcodeDetector();
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (cancelled) { stream.getTracks().forEach(track => track.stop()); return; }
        streamRef.current = stream;
        if (!videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        const scan = async () => {
          if (cancelled) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (cancelled) return;
            if (codes[0]?.rawValue) { onDetected(codes[0].rawValue); return; }
            setState('Point the camera at a barcode.');
          } catch (_e) { if (!cancelled) setState('Could not read this barcode. Try again or enter it manually.'); }
          timer = window.setTimeout(scan, 250);
        };
        scan();
      } catch (error) {
        if (!cancelled) setState(error.name === 'NotAllowedError' ? 'Camera permission was denied. Use a scanner or enter the barcode manually.' : 'Camera could not be started. Use a scanner or enter the barcode manually.');
      }
    }
    start();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      streamRef.current?.getTracks().forEach(track => track.stop());
    };
  }, [onDetected]);
  return <div className="barcode-camera">
    <video ref={videoRef} muted playsInline aria-label="Barcode camera preview" />
    <p className="hint">{state}</p>
    <button className="btn ghost small" type="button" onClick={onClose}>Close scanner</button>
  </div>;
}

function Registration({ darkMode, onToggleTheme, onBack }) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [terms, setTerms] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [verificationEmail, setVerificationEmail] = useState('');
  const [resending, setResending] = useState(false);
  const [resendNotice, setResendNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault(); setError(''); setSuccess('');
    if (password !== confirmPassword) { setError('Passwords do not match.'); return; }
    if (password.length < 8) { setError('Password must be at least 8 characters.'); return; }
    if (!terms) { setError('Please accept the terms to create an account.'); return; }
    setBusy(true);
    try {
      const normalizedEmail = email.trim();
      const { data, error: authError } = await sb.auth.signUp({ email: normalizedEmail, password, options: { data: { full_name: fullName.trim() }, emailRedirectTo: authRedirectTo() } });
      if (authError) throw authError;
      if (data.session) {
        setSuccess('Account created. Continue by creating your organization.');
      } else {
        setVerificationEmail(normalizedEmail);
        setResendNotice('');
      }
    } catch (e) { setError(e.message || 'Registration failed.'); }
    finally { setBusy(false); }
  }

  async function resendVerification() {
    setResending(true); setError(''); setResendNotice('');
    try {
      const { error: resendError } = await sb.auth.resend({
        type: 'signup',
        email: verificationEmail,
        options: { emailRedirectTo: authRedirectTo() }
      });
      if (resendError) throw resendError;
      setResendNotice('A new verification email has been sent. Check your inbox and spam folder.');
    } catch (e) {
      setError(e.message || 'Could not resend the verification email. Please try again later.');
    } finally { setResending(false); }
  }

  return <main className="admin-shell">
    <section className="admin-card login-card">
      <div className="login-heading"><div><h1>Create your account</h1><p className="hint">Start your VyapiOne workspace.</p></div><button type="button" className="theme-toggle" onClick={onToggleTheme} aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}>{darkMode ? '☀️' : '🌙'}</button></div>
      <form className="f" onSubmit={submit}>
        <div className="grid">
          <label className="full">Full name<input value={fullName} onChange={e=>setFullName(e.target.value)} autoComplete="name" required /></label>
          <label className="full">Email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" required /></label>
          <label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete="new-password" minLength="8" required /></label>
          <label>Confirm password<input type="password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} autoComplete="new-password" minLength="8" required /></label>
        </div>
        <label className="check-row"><input type="checkbox" checked={terms} onChange={e=>setTerms(e.target.checked)} required /> <span>I agree to the account terms.</span></label>
        {error&&<p className="err" role="alert">{error}</p>}
        {success&&<p className="notice ok" role="status">{success}</p>}
        <button className="btn" disabled={busy}>{busy?'Creating account…':'Create account'}</button>
        <button className="btn ghost" type="button" onClick={onBack}>Back to sign in</button>
      </form>
    </section>
    {verificationEmail && <div role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setVerificationEmail('');}} style={{position:'fixed',inset:0,zIndex:1000,display:'flex',alignItems:'center',justifyContent:'center',padding:20,background:'rgba(10,20,18,.66)',backdropFilter:'blur(5px)'}}>
      <section role="dialog" aria-modal="true" aria-labelledby="verification-title" style={{width:'min(100%,440px)',padding:28,borderRadius:18,background:'var(--ci-surface, #fff)',color:'var(--ci-text, #172b27)',boxShadow:'0 24px 80px rgba(0,0,0,.28)'}}>
        <div aria-hidden="true" style={{width:52,height:52,display:'grid',placeItems:'center',marginBottom:18,borderRadius:14,background:'rgba(41,155,131,.12)',fontSize:26}}>✉️</div>
        <p className="eyebrow">One last step</p>
        <h2 id="verification-title" style={{margin:'6px 0 10px'}}>Verify your email</h2>
        <p className="hint">We sent a verification link to:</p>
        <p style={{fontWeight:700,overflowWrap:'anywhere',margin:'8px 0 16px'}}>{verificationEmail}</p>
        <p className="hint">Open the link in that email to verify your address. You can sign in after verification. If you do not see it, check your spam folder.</p>
        {resendNotice && <p className="notice ok" role="status">{resendNotice}</p>}
        {error && <p className="err" role="alert">{error}</p>}
        <button className="btn" type="button" onClick={resendVerification} disabled={resending}>{resending?'Sending…':'Resend verification email'}</button>
        <button className="btn ghost" type="button" onClick={()=>{setVerificationEmail('');onBack();}}>I've verified — go to sign in</button>
        <button className="btn ghost" type="button" onClick={()=>setVerificationEmail('')}>I'll do this later</button>
      </section>
    </div>}
  </main>;
}

function Login({ darkMode, onToggleTheme, onRegister }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [needsConfirmation, setNeedsConfirmation] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice(''); setNeedsConfirmation(false);
    try {
      const { error: authError } = await sb.auth.signInWithPassword({ email: email.trim(), password });
      if (authError) {
        if (/email not confirmed/i.test(authError.message || '')) setNeedsConfirmation(true);
        throw authError;
      }
    } catch (e) {
      setError(/email not confirmed/i.test(e.message || '')
        ? 'Your email address is not verified yet. Check your inbox or resend the confirmation email below.'
        : (e.message || 'Sign in failed'));
    } finally { setBusy(false); }
  }

  async function resendConfirmation() {
    if (!email.trim()) { setError('Enter your email address first.'); return; }
    setResending(true); setError(''); setNotice('');
    try {
      const { error: resendError } = await sb.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: authRedirectTo() } });
      if (resendError) throw resendError;
      setNotice('Confirmation email requested. Check your inbox and spam folder, then open the latest verification link.');
    } catch (e) {
      setError(e.message || 'Could not resend the confirmation email. Try again later.');
    } finally { setResending(false); }
  }

  return <main className="admin-shell"><section className="admin-card login-card"><div className="login-heading"><div><h1>VyapiOne</h1><p className="hint">Sign in to your organization workspace.</p></div><button type="button" className="theme-toggle" onClick={onToggleTheme} aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}>{darkMode ? "☀️" : "🌙"}</button></div><form className="f" onSubmit={submit}><div className="grid"><label className="full">Email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" required /></label><label className="full">Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete="current-password" required /></label></div>{error && <p className="err" role="alert">{error}</p>}{notice && <p className="notice ok" role="status">{notice}</p>}<button className="btn" disabled={busy}>{busy?'Signing in…':'Sign in'}</button>{needsConfirmation && <button className="btn ghost" type="button" onClick={resendConfirmation} disabled={resending}>{resending?'Sending…':'Resend confirmation email'}</button>}<button className="btn ghost" type="button" onClick={onRegister}>Create a new account</button></form></section></main>;
}

function OrganizationCreate({ darkMode, onToggleTheme, onCreated }) {
  const [form, setForm] = useState({ name:'', email:'', phone:'', address:'' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      const { data, error: createError } = await sb.rpc('create_organization_with_owner', { p_name: form.name, p_contact_email: form.email || null, p_contact_phone: form.phone || null, p_address: form.address || null });
      if (createError) throw createError;
      onCreated(data);
    } catch (e) { setError(e.message || 'Organization could not be created. Apply the onboarding migration and try again.'); }
    finally { setBusy(false); }
  }
  return <main className="admin-shell"><section className="admin-card login-card"><div className="login-heading"><div><p className="eyebrow">First step</p><h1>Create your organization</h1><p className="hint">Your organization keeps inventory, suppliers and settings isolated.</p></div><button type="button" className="theme-toggle" onClick={onToggleTheme} aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}>{darkMode ? '☀️' : '🌙'}</button></div><form className="f" onSubmit={submit}><div className="grid"><label className="full">Organization name<input value={form.name} onChange={e=>setForm({...form,name:e.target.value})} minLength="2" required /></label><label>Contact email<input type="email" value={form.email} onChange={e=>setForm({...form,email:e.target.value})} /></label><label>Phone<input value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})} /></label><label className="full">Address<textarea value={form.address} onChange={e=>setForm({...form,address:e.target.value})} rows="3" /></label></div>{error&&<p className="err">{error}</p>}<button className="btn" disabled={busy}>{busy?'Creating organization…':'Create organization'}</button></form></section></main>;
}

export default function App() {
  const [darkMode,setDarkMode]=useState(()=>{
    try {
      const saved = localStorage.getItem('commercial-theme');
      if (saved === 'dark' || saved === 'light') return saved === 'dark';
    } catch {}
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches || false;
  });
  const toggleTheme=()=>setDarkMode(value=>!value);
  useEffect(()=>{
    const theme = darkMode ? 'dark' : 'light';
    document.documentElement.dataset.theme=theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', darkMode ? '#101713' : '#153b36');
    try{localStorage.setItem('commercial-theme',theme);}catch{}
  },[darkMode]);
  const [session,setSession]=useState(null), [authReady,setAuthReady]=useState(false);
  const [superAdminStatus,setSuperAdminStatus]=useState('checking');
  const [membership,setMembership]=useState(null), [org,setOrg]=useState(null);
  const [membershipReady,setMembershipReady]=useState(false), [registrationOpen,setRegistrationOpen]=useState(false);
  const [membershipError,setMembershipError]=useState('');
  const [membershipAttempt,setMembershipAttempt]=useState(0);
  const [businessSetup,setBusinessSetup]=useState({ businessType:'', completed:false, capabilities:{}, available:true });
  const [tab,setTab]=useState('products'), [products,setProducts]=useState([]), [suppliers,setSuppliers]=useState([]);
  const [locations,setLocations]=useState([]), [purchases,setPurchases]=useState([]);
  const [loading,setLoading]=useState(false), [error,setError]=useState(''), [notice,setNotice]=useState('');
  const [product,setProduct]=useState({id:null,name:'',category:'',unit:'piece',pack_size:'',quantity:'0',preferred_supplier_id:'',buy_price:'',sell_price:'',mrp:'',barcode:'',low_stock_threshold:''});
  const [productSearch,setProductSearch]=useState('');
  const [barcodeMessage,setBarcodeMessage]=useState('');
  const [barcodeBusy,setBarcodeBusy]=useState(false);
  const [cameraOpen,setCameraOpen]=useState(false);
  const scannerBufferRef=useRef({ value:'', startedAt:0, timer:null });
  const purchaseRequestIdRef=useRef(null);
  const [supplier,setSupplier]=useState({name:'',phone:'',email:'',contact_person:'',address:'',gstin:''});
  const [purchase,setPurchase]=useState({product_id:'',supplier_id:'',quantity:'',buy_price:'',purchase_date:today(),invoice_no:'',batch_number:'',manufacturing_date:'',expiry_date:'',note:''});
  const [supplierAssignment,setSupplierAssignment]=useState({product_id:'',supplier_id:''});
  const [adjustment,setAdjustment]=useState({product_id:'',quantity:''});
  const [setupDraftType,setSetupDraftType]=useState('');
  const [setupDraftCapabilities,setSetupDraftCapabilities]=useState({});
  const [profileDraft,setProfileDraft]=useState({ name:'', contact_email:'', contact_phone:'', address:'' });
  const [profileBusy,setProfileBusy]=useState(false);

  useEffect(()=>{
    if(!sb){setAuthReady(true);return;}
    sb.auth.getSession().then(({data})=>{setSession(data.session);setAuthReady(true);});
    const {data:sub}=sb.auth.onAuthStateChange((_event,next)=>setSession(next));
    return ()=>sub.subscription.unsubscribe();
  },[]);
  useEffect(()=>{
    let cancelled=false;
    if(!session?.user){setSuperAdminStatus('no');return ()=>{cancelled=true;};}
    setSuperAdminStatus('checking');
    sb.rpc('get_super_admin_overview').then(({data,error})=>{
      if(cancelled)return;
      setSuperAdminStatus(!error && data ? 'yes' : 'no');
    }).catch(()=>{if(!cancelled)setSuperAdminStatus('no');});
    return ()=>{cancelled=true;};
  },[session]);
  useEffect(()=>{
    if(!window.va)return;
    let route='/login';
    if(!session) route=registrationOpen?'/register':'/login';
    else if(superAdminStatus==='yes') route='/super-admin';
    else if(!membershipReady) route='/workspace/loading';
    else if(!membership) route='/organization/create';
    else route='/workspace/'+tab;
    window.va('pageview',{route,path:window.location.pathname+route});
  },[session,registrationOpen,superAdminStatus,membershipReady,membership,tab]);
  useEffect(()=>{
    let cancelled=false;
    const timeout=(promise,label)=>Promise.race([
      promise,
      new Promise((_,reject)=>window.setTimeout(()=>reject(new Error(label+' timed out. Check your connection and retry.')),12000))
    ]);
    async function loadMembership(){
      setMembership(null);setOrg(null);setMembershipReady(false);setMembershipError('');
      if(!session?.user){setMembershipReady(true);return;}
      try{
        let rows;
        try {
          rows=await timeout(read(sb.from('organization_members').select('organization_id,role,organizations(id,name,contact_email,contact_phone,address,business_type,business_setup_completed,capabilities)').eq('user_id',session.user.id)),'Organization access');
        } catch (extendedError) {
          if (/timed out/i.test(extendedError.message)) throw extendedError;
          rows=await timeout(read(sb.from('organization_members').select('organization_id,role,organizations(id,name,contact_email,contact_phone,address)').eq('user_id',session.user.id)),'Organization access');
          if (!cancelled) setBusinessSetup({ businessType:'', completed:false, capabilities:{}, available:false, error:extendedError.message });
        }
        if(cancelled)return;
        const row=rows?.[0];
        if(row){
          setMembership(row);setOrg(row.organizations);
          const organization = row.organizations || {};
          setProfileDraft({ name:organization.name || '', contact_email:organization.contact_email || '', contact_phone:organization.contact_phone || '', address:organization.address || '' });
          setBusinessSetup({
            businessType: organization.business_type || '',
            completed: organization.business_setup_completed === true,
            capabilities: normalizeCapabilities(organization.capabilities, getBusinessType(organization.business_type)?.capabilities),
            available: organization.business_type !== undefined
          });
          setSetupDraftType(organization.business_type || '');
          setSetupDraftCapabilities(normalizeCapabilities(organization.capabilities, getBusinessType(organization.business_type)?.capabilities));
          if (organization.business_setup_completed !== true) setTab('settings');
        }
        setMembershipReady(true);
      }catch(e){if(!cancelled){setMembershipError(e.message||'Could not load organization access.');setMembershipReady(true);}}
    }
    loadMembership();return ()=>{cancelled=true;};
  },[session,membershipAttempt]);

  const load=useCallback(async()=>{
    if(!membership?.organization_id)return;
    setLoading(true);setError('');
    const orgId=membership.organization_id;
    try{
      const [p,s,l,pu]=await Promise.all([
        read(sb.from('products').select('*').eq('organization_id',orgId).order('name')),
        read(sb.from('suppliers').select('*').eq('organization_id',orgId).order('name')),
        read(sb.from('stock_locations').select('*').eq('organization_id',orgId).order('name')),
        read(sb.from('purchase_batches').select('*,products(name,unit),suppliers(name)').eq('organization_id',orgId).order('purchase_date',{ascending:false}).limit(200))
      ]);
      setProducts(p||[]);setSuppliers(s||[]);setLocations(l||[]);setPurchases(pu||[]);
      setSupplierAssignment(current=>{const selected=p?.find(item=>item.id===current.product_id)||p?.[0];const sameProduct=selected?.id===current.product_id;return {...current,product_id:selected?.id||'',supplier_id:sameProduct?current.supplier_id:(selected?.preferred_supplier_id||'')};});
    }catch(e){setError('Could not load workspace data: '+e.message);}
    finally{setLoading(false);}
  },[membership]);

  function chooseBusinessType(typeId) {
    const type = getBusinessType(typeId);
    if (!type) return;
    setSetupDraftType(typeId);
    setSetupDraftCapabilities(normalizeCapabilities(type.capabilities, type.capabilities));
  }

  async function saveBusinessSetup(event) {
    event.preventDefault();
    if (!isAdmin || !membership?.organization_id || !setupDraftType) return;
    const type = getBusinessType(setupDraftType);
    if (!type) return;
    setError(''); setNotice(''); setLoading(true);
    try {
      const capabilities = normalizeCapabilities(setupDraftCapabilities, type.capabilities);
      await read(sb.from('organizations').update({ business_type: setupDraftType, business_setup_completed: true, capabilities }).eq('id', membership.organization_id));
      setBusinessSetup({ businessType: setupDraftType, completed: true, capabilities, available: true });
      setOrg(current => ({ ...current, business_type: setupDraftType, business_setup_completed: true, capabilities }));
      setNotice('Business setup saved. Your product workflow now follows these capabilities.');
    } catch (e) {
      setError('Business setup could not be saved: ' + e.message);
    } finally { setLoading(false); }
  }
  async function saveBusinessProfile(event) {
    event.preventDefault();
    if (!isAdmin || !membership?.organization_id) return;
    const name = profileDraft.name.trim();
    if (name.length < 2) { setError('Business name must contain at least 2 characters.'); return; }
    setError(''); setNotice(''); setProfileBusy(true);
    try {
      const payload = {
        name,
        contact_email: profileDraft.contact_email.trim() || null,
        contact_phone: profileDraft.contact_phone.trim() || null,
        address: profileDraft.address.trim() || null
      };
      await read(sb.from('organizations').update(payload).eq('id', membership.organization_id));
      setOrg(current => ({ ...current, ...payload }));
      setProfileDraft({ name, contact_email: payload.contact_email || '', contact_phone: payload.contact_phone || '', address: payload.address || '' });
      setNotice('Business profile updated.');
    } catch (e) {
      setError('Business profile could not be saved: ' + e.message);
    } finally { setProfileBusy(false); }
  }
  useEffect(()=>{load();},[load]);

  const applyScannedBarcode = useCallback(value => {
    const result = validateBarcode(value);
    if (!result.valid) { setBarcodeMessage(result.message); return; }
    setProduct(current => ({ ...current, barcode: result.value }));
    const match = products.find(item => normalizeBarcode(item.barcode) === result.value);
    if (match) {
      setProductSearch(result.value);
      setBarcodeMessage(`Identified product: ${match.name}.`);
    } else {
      setBarcodeMessage(result.value ? `Unknown barcode: ${result.value}. You can assign it to this product or enter another barcode.` : 'No barcode detected.');
    }
    setCameraOpen(false);
  }, [products]);

  useEffect(() => {
    const scanner = scannerBufferRef.current;
    function onKeyDown(event) {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      const now = Date.now();
      if (event.key === 'Enter') {
        if (scanner.value.length >= 3 && now - scanner.startedAt < 1500) {
          event.preventDefault();
          applyScannedBarcode(scanner.value);
        }
        scanner.value = ''; scanner.startedAt = 0;
        return;
      }
      if (typeof event.key !== 'string' || event.key.length !== 1) return;
      if (!scanner.value || now - scanner.startedAt > 1500) {
        scanner.value = event.key; scanner.startedAt = now;
      } else {
        scanner.value += event.key;
      }
      window.clearTimeout(scanner.timer);
      scanner.timer = window.setTimeout(() => { scanner.value = ''; scanner.startedAt = 0; }, 1600);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => { window.removeEventListener('keydown', onKeyDown); window.clearTimeout(scanner.timer); };
  }, [applyScannedBarcode]);

  async function addProduct(e){
    e.preventDefault();setError('');setNotice('');
    const barcodeResult=validateBarcode(product.barcode);
    if(!barcodeResult.valid){setError(barcodeResult.message);return;}
    const openingQuantity=Number(product.quantity||0);
    if(!Number.isFinite(openingQuantity)||openingQuantity<0){setError('Opening stock must be zero or greater.');return;}
    setBarcodeBusy(true);
    try{
      const barcode=barcodeResult.value||null;
      if(barcode){
        const matches=await read(sb.from('products').select('id,name').eq('organization_id',membership.organization_id).eq('barcode',barcode).limit(2));
        const duplicate=matches?.find(row=>row.id!==product.id);
        if(duplicate){setError(`Barcode already belongs to ${duplicate.name||'another product'} in this organization.`);return;}
      }
      const payload={...product,organization_id:membership.organization_id,name:product.name.trim(),category:product.category.trim()||null,unit:product.unit.trim()||'piece',pack_size:product.pack_size.trim()||null,buy_price:Number(product.buy_price),sell_price:Number(product.sell_price),mrp:product.mrp===''?null:Number(product.mrp),low_stock_threshold:product.low_stock_threshold===''?null:Number(product.low_stock_threshold),preferred_supplier_id:product.preferred_supplier_id||null,barcode};
      delete payload.id;delete payload.quantity;
      let saved;
      if(product.id){
        await read(sb.from('products').update(payload).eq('id',product.id).eq('organization_id',membership.organization_id));
        saved={id:product.id};
      }else{
        saved=await read(sb.from('products').insert({...payload,quantity:0}).select('id').single());
      }
      const inventoryLocation=locations.find(location=>location.is_system&&location.name==='Inventory');
      if(!inventoryLocation)throw new Error('Inventory setup is missing. Refresh the workspace or contact an administrator.');
      await read(sb.rpc('apply_stock_adjustments',{p_organization_id:membership.organization_id,p_request_id:uid(),p_adjustments:[{product_id:saved.id,location_id:inventoryLocation.id,mode:'set',quantity:openingQuantity}],p_reason:product.id?'Product quantity updated':'Opening stock'}));
      setProduct({id:null,name:'',category:'',unit:'piece',pack_size:'',quantity:'0',preferred_supplier_id:'',buy_price:'',sell_price:'',mrp:'',barcode:'',low_stock_threshold:''});
      setBarcodeMessage('');setNotice(product.id?'Product updated.':'Product created.');await load();
    }catch(e2){
      setError(e2.code==='23505'?'That barcode is already used by another product in this organization.':'Product could not be saved: '+e2.message);
      await load();
    } finally { setBarcodeBusy(false); }
  }

  function editProduct(item) {
    setProduct({id:item.id,name:item.name||'',category:item.category||'',unit:item.unit||'piece',pack_size:item.pack_size||'',quantity:String(item.quantity??0),preferred_supplier_id:item.preferred_supplier_id||'',buy_price:item.buy_price??'',sell_price:item.sell_price??'',mrp:item.mrp??'',barcode:item.barcode||'',low_stock_threshold:item.low_stock_threshold??''});
    setTab('products');setBarcodeMessage('');window.scrollTo({top:0,behavior:'smooth'});
  }

  function generateBarcode() {
    if(product.barcode && !window.confirm('Replace the existing barcode with a new internal barcode?')) return;
    setProduct(current => ({ ...current, barcode:generateInternalBarcode(products.map(item=>item.barcode)) }));
    setBarcodeMessage('Generated an internal Code 128 barcode. Save the product to keep it.');
  }

  const visibleProducts=useMemo(()=>{
    const term=productSearch.trim().toLowerCase();
    if(!term)return products;
    return products.filter(item=>`${item.name||''} ${item.category||''} ${item.barcode||''}`.toLowerCase().includes(term));
  },[products,productSearch]);
  async function addSupplier(e){
    e.preventDefault();setError('');setNotice('');
    try{await read(sb.from('suppliers').insert({...supplier,organization_id:membership.organization_id,active:true}));setSupplier({name:'',phone:'',email:'',contact_person:'',address:'',gstin:''});setNotice('Supplier created.');await load();}
    catch(e2){setError('Supplier could not be saved: '+e2.message);}
  }
  async function assignSupplierToProduct(e){
    e.preventDefault();setError('');setNotice('');
    if(!supplierAssignment.product_id){setError('Choose a product first.');return;}
    try{
      await read(sb.from('products').update({preferred_supplier_id:supplierAssignment.supplier_id||null}).eq('id',supplierAssignment.product_id).eq('organization_id',membership.organization_id));
      setNotice(supplierAssignment.supplier_id?'Preferred supplier assigned to product.':'Preferred supplier removed from product.');
      await load();
    }catch(e2){setError('Supplier assignment failed: '+e2.message);}
  }
  async function savePurchase(e){
    e.preventDefault();setError('');setNotice('');
    if(!purchase.product_id||!purchase.quantity||Number(purchase.quantity)<=0){setError('Choose a product and enter a quantity greater than zero.');return;}
    try{
      const requestId=purchaseRequestIdRef.current||(purchaseRequestIdRef.current=uid());
      await read(sb.rpc('record_purchase',{p_organization_id:membership.organization_id,p_request_id:requestId,p_product_id:purchase.product_id,p_quantity:Number(purchase.quantity),p_buy_price:purchase.buy_price===''?null:Number(purchase.buy_price),p_supplier_id:purchase.supplier_id||null,p_purchase_date:purchase.purchase_date,p_invoice_no:purchase.invoice_no||null,p_batch_number:purchase.batch_number||null,p_manufacturing_date:purchase.manufacturing_date||null,p_expiry_date:purchase.expiry_date||null,p_note:purchase.note||null}));
      purchaseRequestIdRef.current=null;
      setNotice('Purchase history saved. Current stock quantity was not changed.');
      setPurchase({...purchase,quantity:'',invoice_no:'',batch_number:'',note:''});await load();
    }catch(e2){setError('Purchase history could not be saved: '+e2.message);}
  }
  async function saveStock(e){
    e.preventDefault();setError('');setNotice('');
    const quantity=Number(adjustment.quantity);
    if(!adjustment.product_id||adjustment.quantity===''||!Number.isFinite(quantity)||quantity<0){setError('Choose a product and enter a valid stock quantity.');return;}
    try{
      const inventoryLocation=locations.find(location=>location.is_system&&location.name==='Inventory');
      if(!inventoryLocation)throw new Error('Inventory setup is missing. Refresh the workspace or contact an administrator.');
      await read(sb.rpc('apply_stock_adjustments',{p_organization_id:membership.organization_id,p_request_id:uid(),p_adjustments:[{product_id:adjustment.product_id,location_id:inventoryLocation.id,mode:'set',quantity}],p_reason:'Manual stock quantity update'}));
      setNotice('Stock quantity updated.');setAdjustment({product_id:adjustment.product_id,quantity:''});await load();
    }catch(e2){setError('Stock quantity could not be updated: '+e2.message);}
  }
  const stockValue=useMemo(()=>products.reduce((n,p)=>n+Number(p.quantity||0)*Number(p.buy_price||0),0),[products]);
  const lowStock=products.filter(p=>Number(p.quantity||0)<=Number(p.low_stock_threshold??5));
  const isAdmin=isAdminRole(membership?.role);
  const barcodeEnabled=!businessSetup.available || businessSetup.capabilities.barcode !== false;
  const unitsEnabled=!businessSetup.available || businessSetup.capabilities.units !== false;
  const [sidebarOpen,setSidebarOpen]=useState(false);

  if(!authReady)return <main><p>Loading authentication…</p></main>;
  if(!sb)return <main><section className="admin-card"><h1>Supabase configuration missing</h1><p>Set REACT_APP_SUPABASE_URL and REACT_APP_SUPABASE_PUBLISHABLE_KEY in your environment.</p></section></main>;
  if(session && superAdminStatus==='checking')return <main className="access-loading"><p>Checking platform permissions…</p></main>;
  if(session && superAdminStatus==='yes')return <SuperAdminPanel user={session.user} onSignOut={()=>sb.auth.signOut()}/>;
  if(!session)return registrationOpen ? <Registration darkMode={darkMode} onToggleTheme={toggleTheme} onBack={()=>setRegistrationOpen(false)}/> : <Login darkMode={darkMode} onToggleTheme={toggleTheme} onRegister={()=>setRegistrationOpen(true)}/>;
  if(!membershipReady)return <main className="access-loading"><div className="access-skeleton" aria-hidden="true"><i/><i/><i/></div><p>Connecting to your workspace…</p><small>Checking your organization membership</small></main>;
  if(membershipError)return <main className="access-loading"><section className="admin-card"><h1>We couldn't load your workspace</h1><p>{membershipError}</p><p className="hint">Your data has not been changed. Check your connection and try again.</p><button className="btn" type="button" onClick={()=>setMembershipAttempt(value=>value+1)}>Retry connection</button><button className="btn ghost" type="button" onClick={()=>sb.auth.signOut()}>Sign out</button></section></main>;
  if(!membership)return <OrganizationCreate darkMode={darkMode} onToggleTheme={toggleTheme} onCreated={organization=>{setOrg(organization);setProfileDraft({name:organization.name || '',contact_email:organization.contact_email || '',contact_phone:organization.contact_phone || '',address:organization.address || ''});setMembership({organization_id:organization.id,role:'owner'});setBusinessSetup({businessType:'',completed:false,capabilities:{},available:organization.business_type!==undefined});setTab('settings');}}/>;

  const canMakeSales=['owner','admin','staff'].includes(membership.role);
  const tabs=[['products','Products','Catalogue and opening stock','▦'],['suppliers','Suppliers','Supplier directory','♧'],['purchases','Purchase history','Invoices and supplier costs','↗'],['stock','Stock control','Quantity and units','◫'],['audits','Stock audits','Count and reconcile','✓'],...(canMakeSales?[['sales','Sales & billing','Counter sales and invoices','₹']]:[]),['settings','Business settings','Profile & setup','⚙']];
  const selectTab = next => { setTab(next); setSidebarOpen(false); };
  const activeTab = tabs.find(item=>item[0]===tab) || tabs[0];
  return <div className="commercial-shell">
    <div className={`sidebar-backdrop ${sidebarOpen?'open':''}`} aria-hidden="true" onClick={()=>setSidebarOpen(false)} />
    <aside className={`commercial-sidebar ${sidebarOpen?'open':''}`} aria-label="Primary navigation">
      <div className="brand-lockup"><img className="brand-logo" src="/vyapione-logo.svg" alt="" /><span><b>VyapiOne</b><small>Your business. One place.</small></span></div>
      <div className="workspace-switcher"><span className="workspace-dot" /> <span><small>Workspace</small><b>{org?.name||'Inventory'}</b></span></div>
      <p className="nav-label">Workspace</p>
      <nav className="workspace-nav">{tabs.map(([id,label,description,icon])=><button key={id} className={tab===id?'active':''} onClick={()=>selectTab(id)} aria-current={tab===id?'page':undefined}><span className="nav-symbol" aria-hidden="true">{icon}</span><span><b>{label}</b><small>{description}</small></span></button>)}</nav>
      <div className="sidebar-footer"><span className="avatar">{(session.user.email||'U').slice(0,1).toUpperCase()}</span><span><b>{session.user.email}</b><small>{membership.role}</small></span><button className="icon-button" type="button" onClick={()=>sb.auth.signOut()} aria-label="Sign out">↪</button></div>
    </aside>
    <main className="commercial-app">
      <div className="mobile-topbar"><button className="icon-button" type="button" onClick={()=>setSidebarOpen(true)} aria-label="Open navigation">☰</button><span className="mobile-title">VyapiOne</span><button className="icon-button" type="button" onClick={toggleTheme} aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}>{darkMode ? "☀️" : "🌙"}</button></div>
    <header className="page-header"><div><p className="eyebrow">{activeTab[1]} / {activeTab[2]}</p><h1>{activeTab[1]}</h1><p className="hint">Manage your organization’s {activeTab[1].toLowerCase()} in one place.</p></div><div className="header-actions"><button type="button" className="theme-toggle" onClick={toggleTheme} aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}>{darkMode ? "☀️" : "🌙"} <span>{darkMode ? "Light" : "Dark"}</span></button><button className="btn ghost" onClick={()=>sb.auth.signOut()}>Sign out</button></div></header>
    <section className="totals"><div className="tot"><span>Products</span><b>{products.length}</b></div><div className="tot"><span>Stock valuation (buy price)</span><b>{money(stockValue)}</b></div><div className="tot profit"><span>Low-stock items</span><b>{lowStock.length}</b></div><div className="tot"><span>Suppliers</span><b>{suppliers.length}</b></div></section>
    {error&&<div className="notice bad">{error}</div>}{notice&&<div className="notice ok">{notice}</div>}{loading&&<p className="hint">Refreshing workspace…</p>}
    {tab==='audits'&&<StockAuditSection organizationId={membership.organization_id} products={products} locations={locations} role={membership.role}/>}
    {tab==='sales'&&<SalesSection organizationId={membership.organization_id} organization={org} products={products} onSaleCompleted={load}/>}
    {tab==='settings'&&<section className="panel business-setup-panel">
      <div className="admin-card setup-intro"><p className="eyebrow">Organization settings</p><h2>Business profile</h2><p className="hint">Manage the business identity and contact details shared across this workspace.</p></div>
      <form className="admin-card f" onSubmit={saveBusinessProfile}>
        <h2>Business information</h2>
        <div className="grid">
          <label className="full">Business name *<input value={profileDraft.name} onChange={event=>setProfileDraft(current=>({...current,name:event.target.value}))} minLength="2" maxLength="120" required disabled={!isAdmin}/></label>
          <label>Business email<input type="email" value={profileDraft.contact_email} onChange={event=>setProfileDraft(current=>({...current,contact_email:event.target.value}))} maxLength="254" placeholder="contact@business.com" disabled={!isAdmin}/></label>
          <label>Business phone<input type="tel" value={profileDraft.contact_phone} onChange={event=>setProfileDraft(current=>({...current,contact_phone:event.target.value}))} maxLength="30" placeholder="Contact number" disabled={!isAdmin}/></label>
          <label className="full">Business address<textarea rows="3" value={profileDraft.address} onChange={event=>setProfileDraft(current=>({...current,address:event.target.value}))} maxLength="500" placeholder="Shop / office address" disabled={!isAdmin}/></label>
        </div>
        {isAdmin?<button className="btn" type="submit" disabled={profileBusy || loading}>{profileBusy?'Saving profile…':'Save business profile'}</button>:<p className="hint">Only organization owners and admins can edit business information.</p>}
      </form>
      <div className="admin-card setup-intro"><p className="eyebrow">Inventory configuration</p><h2>Business type & capabilities</h2><p className="hint">Choose one primary business type, then tailor the inventory capabilities your team uses. Existing products remain unchanged.</p></div>
      {!businessSetup.available&&<div className="notice">Business setup is ready for this workspace after the organization migration is applied. Until then, the existing inventory workflows remain available.</div>}
      {businessSetup.available&&<form className="admin-card f" onSubmit={saveBusinessSetup}>
        <h2>{businessSetup.completed?'Selected business type':'Choose your business type'}</h2>
        {!businessSetup.completed?<div className="business-type-grid">{BUSINESS_TYPES.map(type=><button key={type.id} type="button" className={`business-type-card ${setupDraftType===type.id?'selected':''}`} onClick={()=>chooseBusinessType(type.id)} aria-pressed={setupDraftType===type.id}><b>{type.name}</b><span>{type.description}</span></button>)}</div>:<div className="selected-business-type"><b>{getBusinessType(businessSetup.businessType)?.name || 'Custom retail'}</b><span>{getBusinessType(businessSetup.businessType)?.description || 'Configured organization workflow'}</span><small>Business type changes are intentionally locked after setup. Contact an owner for a migration assessment.</small></div>}
        <div className="capability-section"><h3>Enabled capabilities</h3><p className="hint">These settings control which supported fields and workflows appear in the product experience.</p><div className="capability-grid">{CAPABILITY_KEYS.map(key=><label key={key} className="capability-option"><input type="checkbox" checked={Boolean(setupDraftCapabilities[key])} onChange={event=>setSetupDraftCapabilities(current=>({...current,[key]:event.target.checked}))} /><span><b>{CAPABILITY_LABELS[key]}</b><small>{key==='barcode'?'Scan and search products by barcode.':key==='units'?'Track quantities using the product unit.':key==='batchTracking'?'Keep purchase batch references with inventory.':key==='expiryTracking'?'Capture expiry information where supported.':key==='serialNumbers'?'Reserve serial-level tracking for supported storage.':key==='warranty'?'Expose warranty workflow when persistence is available.':'Support product-level variants when configured.'}</small></span></label>)}</div></div>
        {isAdmin?<button className="btn" type="submit" disabled={!setupDraftType || loading}>{loading?'Saving…':businessSetup.completed?'Save capabilities':'Confirm business setup'}</button>:<p className="hint">Only organization owners and admins can change setup.</p>}
      </form>}
    </section>}
    {tab==='products'&&<section className="panel">
      {isAdmin&&<form className="admin-card f" onSubmit={addProduct} onKeyDown={e=>{if(e.key==='Enter'&&e.target.tagName!=='TEXTAREA'&&e.target.type!=='submit')e.preventDefault();}}>
        <h2>{product.id?'Edit product':'Add product'}</h2>
        <div className="product-form-section">
          <h3>Product information</h3>
          <div className="grid">
            <label className="full">Product name *<input value={product.name} onChange={e=>setProduct({...product,name:e.target.value})} placeholder="Enter product name" required/></label>
            <label>Category<input value={product.category} onChange={e=>setProduct({...product,category:e.target.value})} placeholder="e.g. Beverages"/></label>
            {unitsEnabled&&<label>Stock unit<select value={product.unit} onChange={e=>setProduct({...product,unit:e.target.value})}><option value="piece">Piece</option><option value="kg">Kilogram (kg)</option><option value="g">Gram (g)</option><option value="litre">Litre (L)</option><option value="ml">Millilitre (ml)</option><option value="pack">Pack</option><option value="box">Box</option><option value="bottle">Bottle</option><option value="dozen">Dozen</option>{product.unit&&!['piece','kg','g','litre','ml','pack','box','bottle','dozen'].includes(product.unit.trim().toLowerCase())&&<option value={product.unit}>{'Existing value: '+product.unit+' (review)'}</option>}</select></label>}
            <label>Pack size / unit weight<input value={product.pack_size} onChange={e=>setProduct({...product,pack_size:e.target.value})} placeholder="e.g. 500 g, 1 kg, 250 ml"/></label>
            <label>Preferred supplier<select value={product.preferred_supplier_id} onChange={e=>setProduct({...product,preferred_supplier_id:e.target.value})}><option value="">No preferred supplier</option>{suppliers.filter(item=>item.active||item.id===product.preferred_supplier_id).map(item=><option key={item.id} value={item.id}>{item.name}{item.active?'':' (archived)'}</option>)}</select></label>
          </div>
        </div>
        {barcodeEnabled&&<div className="product-form-section">
          <h3>Barcode</h3>
          <div className="grid">
            <label className="full">Barcode (optional)<input value={product.barcode} onChange={e=>{setProduct({...product,barcode:e.target.value});setBarcodeMessage('');}} placeholder="Scan or enter barcode" autoComplete="off"/></label>
            <div className="row barcode-actions full">
              <button className="btn ghost small" type="button" onClick={()=>{setBarcodeMessage('');setCameraOpen(true);}}>Scan with camera</button>
              <button className="btn ghost small" type="button" onClick={generateBarcode}>Generate internal Code 128</button>
            </div>
            {barcodeMessage&&<p className="hint full">{barcodeMessage}</p>}
            {cameraOpen&&<div className="full"><CameraBarcodeScanner onDetected={applyScannedBarcode} onClose={()=>setCameraOpen(false)}/></div>}
          </div>
        </div>}
        <div className="product-form-section">
          <h3>Pricing</h3>
          <div className="grid">
            <label>Purchase price (₹) *<input type="number" min="0" step="any" value={product.buy_price} onChange={e=>setProduct({...product,buy_price:e.target.value})} placeholder="0.00" required/></label>
            <label>Selling price (₹) *<input type="number" min="0" step="any" value={product.sell_price} onChange={e=>setProduct({...product,sell_price:e.target.value})} placeholder="0.00" required/></label>
            <label>Printed MRP (₹)<input type="number" min="0" step="any" value={product.mrp} onChange={e=>setProduct({...product,mrp:e.target.value})} placeholder="0.00"/></label>
          </div>
        </div>
        <div className="product-form-section">
          <h3>Stock settings</h3>
          <div className="grid">
            <label>{product.id?'Current stock quantity':'Opening stock quantity'}<input type="number" min="0" step="any" value={product.quantity} onChange={e=>setProduct({...product,quantity:e.target.value})} placeholder="0" required/></label>
            <label>Low-stock alert threshold<input type="number" min="0" step="any" value={product.low_stock_threshold} onChange={e=>setProduct({...product,low_stock_threshold:e.target.value})} placeholder="Optional"/></label>
          </div>
        </div>
        {barcodeEnabled&&product.barcode && <BarcodePreview value={product.barcode} />}
        <div className="row"><button className="btn" disabled={barcodeBusy}>{barcodeBusy?'Saving…':product.id?'Update product':'Add product'}</button>{product.id&&<button className="btn ghost" type="button" onClick={()=>setProduct({id:null,name:'',category:'',unit:'piece',pack_size:'',quantity:'0',preferred_supplier_id:'',buy_price:'',sell_price:'',mrp:'',barcode:'',low_stock_threshold:''})}>Cancel edit</button>}</div>
      </form>}
      <h2 className="sec">Product catalogue</h2>
      <div className="tools"><input type="search" value={productSearch} onChange={e=>setProductSearch(e.target.value)} placeholder="Search product, category or barcode" aria-label="Search products"/><button className="btn ghost small" type="button" onClick={load}>Refresh</button></div>
      <div className="product-catalogue">
         <div className="wrap dt product-table-wrap"><table className="product-table"><thead><tr><th>Product</th><th>Category</th><th>Preferred supplier</th><th>Barcode</th><th>Buy</th><th>Sell</th><th>Quantity</th><th>Actions</th></tr></thead><tbody>{visibleProducts.map(p=><tr key={p.id}><td data-label="Product"><b>{p.name}</b></td><td data-label="Category">{p.category||'—'}</td><td data-label="Preferred supplier">{suppliers.find(item=>item.id===p.preferred_supplier_id)?.name||'—'}</td><td data-label="Barcode">{p.barcode?<details><summary>{p.barcode}</summary><BarcodePreview value={p.barcode}/></details>:'—'}</td><td data-label="Buy">{money(p.buy_price)}</td><td data-label="Sell">{money(p.sell_price)}</td><td data-label="Quantity">{p.quantity} {p.unit}</td><td data-label="Actions">{isAdmin&&<button className="btn ghost small" type="button" onClick={()=>editProduct(p)}>Edit</button>}</td></tr>)}</tbody></table></div>
         <div className="product-mobile-list">{visibleProducts.map(p=><article className="product-mobile-card" key={p.id}>
           <div className="product-mobile-heading"><div><h3>{p.name}</h3>{p.category&&<span>{p.category}</span>}</div>{isAdmin&&<button className="btn ghost small" type="button" onClick={()=>editProduct(p)}>Edit</button>}</div>
           <div className="product-mobile-stock"><strong>{p.quantity??0}</strong><span>{p.unit||'piece'} in stock</span>{p.pack_size&&<small>Pack: {p.pack_size}</small>}</div>
           <div className="product-mobile-meta">{suppliers.find(item=>item.id===p.preferred_supplier_id)?.name&&<span><b>Supplier</b>{suppliers.find(item=>item.id===p.preferred_supplier_id).name}</span>}{p.buy_price!=null&&<span><b>Buy</b>{money(p.buy_price)}</span>}{p.sell_price!=null&&<span><b>Sell</b>{money(p.sell_price)}</span>}{p.barcode&&<span><b>Barcode</b><code>{p.barcode}</code></span>}</div>
         </article>)}</div>
         {!visibleProducts.length&&<p className="empty">{productSearch?'No matching products.':'No products yet. Add your first product above.'}</p>}
       </div>
    </section>}
    {tab==='suppliers'&&<section className="panel">
      {isAdmin&&<form className="admin-card f" onSubmit={addSupplier}><h2>Add supplier</h2><div className="grid"><label>Name *<input value={supplier.name} onChange={e=>setSupplier({...supplier,name:e.target.value})} required/></label><label>Phone<input value={supplier.phone} onChange={e=>setSupplier({...supplier,phone:e.target.value})}/></label><details className="advanced-fields"><summary>Contact and tax details</summary><div className="grid advanced-grid"><label>Email<input type="email" value={supplier.email} onChange={e=>setSupplier({...supplier,email:e.target.value})}/></label><label>Contact person<input value={supplier.contact_person} onChange={e=>setSupplier({...supplier,contact_person:e.target.value})}/></label><label className="full">Address<input value={supplier.address} onChange={e=>setSupplier({...supplier,address:e.target.value})}/></label><label>GSTIN<input value={supplier.gstin} onChange={e=>setSupplier({...supplier,gstin:e.target.value})}/></label></div></details></div><button className="btn">Add supplier</button></form>}
      {isAdmin&&<form className="admin-card f supplier-assignment-form" onSubmit={assignSupplierToProduct}><p className="eyebrow">Product relationships</p><h2>Assign preferred supplier</h2><p className="hint">Choose the usual supplier for each product. You can still record a different supplier on an individual purchase.</p><div className="grid"><label>Product<select value={supplierAssignment.product_id} onChange={e=>{const p=products.find(item=>item.id===e.target.value);setSupplierAssignment({product_id:e.target.value,supplier_id:p?.preferred_supplier_id||''});}} required><option value="">Choose product</option>{products.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>Preferred supplier<select value={supplierAssignment.supplier_id} onChange={e=>setSupplierAssignment({...supplierAssignment,supplier_id:e.target.value})}><option value="">No preferred supplier</option>{suppliers.filter(item=>item.active||item.id===supplierAssignment.supplier_id).map(item=><option key={item.id} value={item.id}>{item.name}{item.active?'':' (archived)'}</option>)}</select></label></div><button className="btn">Save supplier assignment</button></form>}
      <h2 className="sec">Supplier directory</h2><div className="supplier-desktop-table wrap dt"><table><thead><tr><th>Supplier</th><th>Phone</th><th>Products assigned</th><th>Status</th></tr></thead><tbody>{suppliers.map(item=><tr key={item.id}><td><b>{item.name}</b><div className="hint">{item.email||item.contact_person||'—'}</div></td><td>{item.phone||'—'}</td><td>{products.filter(p=>p.preferred_supplier_id===item.id).map(p=>p.name).join(', ')||'—'}</td><td>{item.active?'Active':'Archived'}</td></tr>)}</tbody></table></div><div className="supplier-mobile-list">{suppliers.map(item=><article className="supplier-mobile-card" key={item.id}><h3>{item.name}</h3><p>{item.email||item.contact_person||item.phone||'Supplier contact not added'}</p><div className="supplier-mobile-meta"><span><b>Phone</b>{item.phone||'—'}</span><span><b>Status</b>{item.active?'Active':'Archived'}</span><span><b>Assigned products</b>{products.filter(p=>p.preferred_supplier_id===item.id).map(p=>p.name).join(', ')||'None'}</span></div></article>)}{!suppliers.length&&<p className="empty">No suppliers added yet.</p>}</div>
    </section>}
    {tab==='purchases'&&<section className="panel">
      {isAdmin&&<form className="admin-card f purchase-history-form" onSubmit={savePurchase}><p className="eyebrow">Records and traceability</p><h2>Record a purchase</h2><p className="hint">Keep the supplier, invoice, cost and batch details for reference. This record does not change current stock quantity.</p><div className="grid"><label className="full">Product<select value={purchase.product_id} onChange={e=>{const selected=products.find(p=>p.id===e.target.value);setPurchase({...purchase,product_id:e.target.value,supplier_id:selected?.preferred_supplier_id||''});}} required><option value="">Choose product</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Supplier<select value={purchase.supplier_id} onChange={e=>setPurchase({...purchase,supplier_id:e.target.value})}><option value="">Supplier not specified</option>{suppliers.filter(item=>item.active||item.id===purchase.supplier_id).map(item=><option key={item.id} value={item.id}>{item.name}{item.active?'':' (archived)'}</option>)}</select></label><label>Purchased quantity<input type="number" min="0.001" step="any" value={purchase.quantity} onChange={e=>setPurchase({...purchase,quantity:e.target.value})} placeholder="e.g. 24" required/></label><label>Purchase cost per unit (₹)<input type="number" min="0" step="any" value={purchase.buy_price} onChange={e=>setPurchase({...purchase,buy_price:e.target.value})} placeholder="Optional"/></label><label>Purchase date<input type="date" value={purchase.purchase_date} onChange={e=>setPurchase({...purchase,purchase_date:e.target.value})}/></label><div className="full receive-stock-extra"><h3>Invoice and batch details (optional)</h3><div className="grid"><label>Invoice / bill reference<input value={purchase.invoice_no} onChange={e=>setPurchase({...purchase,invoice_no:e.target.value})} placeholder="Invoice number"/></label><label>Batch number<input value={purchase.batch_number} onChange={e=>setPurchase({...purchase,batch_number:e.target.value})}/></label><label>Manufacturing date<input type="date" value={purchase.manufacturing_date} onChange={e=>setPurchase({...purchase,manufacturing_date:e.target.value})}/></label><label>Expiry date<input type="date" value={purchase.expiry_date} onChange={e=>setPurchase({...purchase,expiry_date:e.target.value})}/></label><label className="full">Note<input value={purchase.note} onChange={e=>setPurchase({...purchase,note:e.target.value})}/></label></div></div></div><button className="btn">Save purchase record</button></form>}
      <h2 className="sec">Purchase and supplier history</h2><div className="wrap dt"><table><thead><tr><th>Date</th><th>Product</th><th>Supplier</th><th>Qty</th><th>Buy price</th><th>Invoice</th><th>Expiry</th></tr></thead><tbody>{purchases.map(p=><tr key={p.id}><td>{p.purchase_date}</td><td>{p.products?.name}</td><td>{p.suppliers?.name||'—'}</td><td>{p.quantity} {p.products?.unit}</td><td>{p.buy_price==null?'—':money(p.buy_price)}</td><td>{p.invoice_no||'—'}</td><td>{p.expiry_date||'—'}</td></tr>)}</tbody></table></div>
    </section>}
    {tab==='stock'&&<section className="panel">
      {isAdmin&&<form className="admin-card f stock-quantity-form" onSubmit={saveStock}><p className="eyebrow">Current inventory</p><h2>Update product quantity</h2><p className="hint">Set the quantity you physically have. The product unit and pack weight are shown to avoid counting mistakes.</p><div className="grid"><label className="full">Product<select value={adjustment.product_id} onChange={e=>setAdjustment({product_id:e.target.value,quantity:''})} required><option value="">Choose product</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>{adjustment.product_id&&(()=>{const selected=products.find(p=>p.id===adjustment.product_id);return <><label>Current stock<input value={(selected?.quantity??0)+' '+(selected?.unit||'')} readOnly/></label><label>New quantity ({selected?.unit||'units'})<input type="number" min="0" step="any" value={adjustment.quantity} onChange={e=>setAdjustment({...adjustment,quantity:e.target.value})} placeholder="Enter counted quantity" required/></label><p className="hint full">{selected?.pack_size?('Pack / unit weight: '+selected.pack_size):'No pack weight recorded for this product.'}</p></>;})()}</div><button className="btn" disabled={!adjustment.product_id||adjustment.quantity===''}>Save quantity</button></form>}
      <h2 className="sec">Current stock</h2><div className="stock-desktop-table wrap dt"><table><thead><tr><th>Product</th><th>Quantity</th><th>Unit</th><th>Pack / weight</th><th>Low-stock alert</th></tr></thead><tbody>{products.map(item=><tr key={item.id}><td><b>{item.name}</b></td><td>{item.quantity}</td><td>{item.unit}</td><td>{item.pack_size||'—'}</td><td>{item.low_stock_threshold??'Not set'}</td></tr>)}</tbody></table></div><div className="stock-mobile-list">{products.map(item=><article className="stock-mobile-card" key={item.id}><h3>{item.name}</h3><div className="stock-mobile-meta"><span><b>Quantity</b><strong className="stock-quantity-value">{item.quantity} {item.unit}</strong></span><span><b>Pack / weight</b>{item.pack_size||'—'}</span><span><b>Low-stock alert</b>{item.low_stock_threshold??'Not set'}</span></div></article>)}{!products.length&&<p className="empty">No products in stock yet.</p>}</div>
    </section>}
    <footer className="hint" style={{marginTop:24}}>Data is isolated by organization and protected by Supabase Row Level Security.</footer>
    </main>
  </div>;
}
