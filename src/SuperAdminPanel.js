import React, { useCallback, useEffect, useState } from 'react';
import { sb } from './lib/supabase';
import './SuperAdminPanel.css';

const number = value => Number(value || 0).toLocaleString('en-IN');
const date = value => value ? new Date(value).toLocaleString() : '—';

function Metric({ label, value, detail }) {
  return <article className="sa-metric"><span>{label}</span><strong>{number(value)}</strong><small>{detail}</small></article>;
}

export default function SuperAdminPanel({ user, onSignOut }) {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data, error: rpcError } = await sb.rpc('get_super_admin_overview');
      if (rpcError) throw rpcError;
      setOverview(data);
    } catch (e) {
      setError(e.message || 'Could not load platform overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  return <main className="sa-shell">
    <header className="sa-header">
      <div><p className="sa-eyebrow">VYAPIONE PLATFORM CONTROL</p><h1>Super Admin</h1><p>Global registration and organization overview</p></div>
      <div className="sa-account"><span>{user?.email}</span><button type="button" onClick={onSignOut}>Sign out</button></div>
    </header>
    {error && <div className="sa-error" role="alert">{error}<button type="button" onClick={refresh}>Retry</button></div>}
    {loading && <p className="sa-muted">Loading platform metrics…</p>}
    {overview && <>
      <section className="sa-metrics" aria-label="Platform totals">
        <Metric label="Organizations" value={overview.organizations} detail="Registered workspaces" />
        <Metric label="Businesses configured" value={overview.businesses} detail="Organizations with a business type" />
        <Metric label="Registered users" value={overview.users} detail="All Supabase Auth accounts" />
        <Metric label="Memberships" value={overview.memberships} detail="User-to-organization links" />
      </section>
      <section className="sa-growth">
        <Metric label="New users · 30 days" value={overview.new_users_30d} detail="Based on account creation date" />
        <Metric label="New organizations · 30 days" value={overview.new_organizations_30d} detail="Based on organization creation date" />
      </section>
      <div className="sa-tables">
        <section className="sa-card"><div className="sa-card-heading"><h2>Recent users</h2><span>Latest 10 registrations</span></div>
          <div className="sa-table-wrap"><table><thead><tr><th>Email</th><th>Registered</th></tr></thead><tbody>
            {(overview.recent_users || []).map(item => <tr key={item.id}><td>{item.email || 'No email'}</td><td>{date(item.created_at)}</td></tr>)}
            {!overview.recent_users?.length && <tr><td colSpan="2">No registrations yet.</td></tr>}
          </tbody></table></div>
        </section>
        <section className="sa-card"><div className="sa-card-heading"><h2>Recent organizations</h2><span>Latest 10 workspaces</span></div>
          <div className="sa-table-wrap"><table><thead><tr><th>Organization</th><th>Business type</th><th>Created</th></tr></thead><tbody>
            {(overview.recent_organizations || []).map(item => <tr key={item.id}><td>{item.name}</td><td>{item.business_type || 'Not configured'}</td><td>{date(item.created_at)}</td></tr>)}
            {!overview.recent_organizations?.length && <tr><td colSpan="3">No organizations yet.</td></tr>}
          </tbody></table></div>
        </section>
      </div>
      <p className="sa-footnote">Registration metrics come from Supabase. Visitor and page-view analytics are available in the Vercel project Analytics dashboard.</p>
      <button className="sa-refresh" type="button" onClick={refresh} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh metrics'}</button>
    </>}
    {!overview && !loading && !error && <p className="sa-muted">No overview data returned.</p>}
  </main>;
}
