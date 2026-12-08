import React, { useCallback, useEffect, useState } from 'react';
import { sb } from './lib/supabase';
import './SuperAdminPanel.css';

const number = value => Number(value || 0).toLocaleString('en-IN');
const date = value => value ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';

function Metric({ label, value, detail, icon, accent }) {
  return <article className={`sa-metric ${accent || ''}`}>
    <div className="sa-metric-top"><span>{label}</span><span className="sa-metric-icon" aria-hidden="true">{icon}</span></div>
    <strong>{number(value)}</strong>
    <small>{detail}</small>
  </article>;
}

function EmptyRow({ columns, children }) {
  return <tr><td colSpan={columns} className="sa-empty">{children}</td></tr>;
}

export default function SuperAdminPanel({ user, onSignOut }) {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data, error: rpcError } = await sb.rpc('get_super_admin_overview');
      if (rpcError) throw rpcError;
      setOverview(data);
      setLastUpdated(new Date());
    } catch (e) {
      setError(e.message || 'Could not load platform overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const recentUsers = overview?.recent_users || [];
  const recentOrganizations = overview?.recent_organizations || [];

  return <main className="sa-shell">
    <div className="sa-container">
      <header className="sa-header">
        <div className="sa-brand-row">
          <div className="sa-brand-mark" aria-hidden="true">V</div>
          <div><span className="sa-eyebrow">VYAPIONE / PLATFORM</span><h1>Overview</h1></div>
        </div>
        <div className="sa-header-actions">
          <div className="sa-admin-identity"><span className="sa-avatar">{(user?.email || 'A').slice(0, 1).toUpperCase()}</span><span><strong>Super Admin</strong><small>{user?.email}</small></span></div>
          <button className="sa-signout" type="button" onClick={onSignOut}>Sign out <span aria-hidden="true">↗</span></button>
        </div>
      </header>

      <section className="sa-welcome">
        <div><span className="sa-live-dot" /> PLATFORM SNAPSHOT <span className="sa-snapshot-time">{lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : 'Live overview'}</span>
          <h2>Your platform, at a glance.</h2><p>Monitor registrations, organizations and workspace activity across VyapiOne.</p>
        </div>
        <button className="sa-refresh" type="button" onClick={refresh} disabled={loading}><span className={loading ? 'sa-refresh-icon is-loading' : 'sa-refresh-icon'} aria-hidden="true">↻</span>{loading ? 'Refreshing' : 'Refresh data'}</button>
      </section>

      {error && <div className="sa-error" role="alert"><span>{error}</span><button type="button" onClick={refresh}>Try again</button></div>}
      {loading && !overview && <div className="sa-loading"><span className="sa-spinner" />Loading platform data…</div>}

      {overview && <>
        <section className="sa-section">
          <div className="sa-section-heading"><div><span className="sa-section-kicker">PLATFORM SCALE</span><h2>Core metrics</h2></div><span className="sa-section-note">All-time totals</span></div>
          <div className="sa-metrics">
            <Metric label="Organizations" value={overview.organizations} detail="Registered workspaces" icon="▦" accent="sa-accent-teal" />
            <Metric label="Configured businesses" value={overview.businesses} detail="Business profiles completed" icon="⌂" accent="sa-accent-blue" />
            <Metric label="Registered users" value={overview.users} detail="All platform accounts" icon="♙" accent="sa-accent-violet" />
            <Metric label="Memberships" value={overview.memberships} detail="Workspace relationships" icon="⇄" accent="sa-accent-amber" />
          </div>
        </section>

        <section className="sa-growth-section">
          <div className="sa-section-heading"><div><span className="sa-section-kicker">RECENT ACTIVITY</span><h2>Growth in the last 30 days</h2></div><span className="sa-period-pill">30 DAYS</span></div>
          <div className="sa-growth">
            <article className="sa-growth-card"><div className="sa-growth-icon">↗</div><div><span>New users</span><strong>{number(overview.new_users_30d)}</strong><small>New account registrations</small></div><div className="sa-growth-track"><i style={{ width: `${Math.min(100, Number(overview.users) ? Number(overview.new_users_30d) / Number(overview.users) * 100 : 0)}%` }} /></div></article>
            <article className="sa-growth-card sa-growth-org"><div className="sa-growth-icon">＋</div><div><span>New organizations</span><strong>{number(overview.new_organizations_30d)}</strong><small>New workspaces created</small></div><div className="sa-growth-track"><i style={{ width: `${Math.min(100, Number(overview.organizations) ? Number(overview.new_organizations_30d) / Number(overview.organizations) * 100 : 0)}%` }} /></div></article>
          </div>
        </section>

        <section className="sa-section sa-activity-section">
          <div className="sa-section-heading"><div><span className="sa-section-kicker">LATEST RECORDS</span><h2>Platform activity</h2></div><span className="sa-section-note">Most recent 10 entries</span></div>
          <div className="sa-tables">
            <section className="sa-card"><div className="sa-card-heading"><div><span className="sa-card-icon">♙</span><h3>Recent users</h3></div><span className="sa-count">{recentUsers.length} records</span></div>
              <div className="sa-table-wrap"><table><thead><tr><th>Account</th><th>Joined</th></tr></thead><tbody>
                {recentUsers.map(item => <tr key={item.id}><td><span className="sa-user-cell"><span className="sa-table-avatar">{(item.email || '?').slice(0,1).toUpperCase()}</span><span>{item.email || 'No email'}</span></span></td><td>{date(item.created_at)}</td></tr>)}
                {!recentUsers.length && <EmptyRow columns={2}>No registrations yet.</EmptyRow>}
              </tbody></table></div>
            </section>
            <section className="sa-card"><div className="sa-card-heading"><div><span className="sa-card-icon">▦</span><h3>Recent organizations</h3></div><span className="sa-count">{recentOrganizations.length} records</span></div>
              <div className="sa-table-wrap"><table><thead><tr><th>Workspace</th><th>Business type</th><th>Created</th></tr></thead><tbody>
                {recentOrganizations.map(item => <tr key={item.id}><td><strong className="sa-org-name">{item.name}</strong></td><td><span className="sa-type-pill">{item.business_type || 'Not configured'}</span></td><td>{date(item.created_at)}</td></tr>)}
                {!recentOrganizations.length && <EmptyRow columns={3}>No organizations yet.</EmptyRow>}
              </tbody></table></div>
            </section>
          </div>
        </section>
        <footer className="sa-footer"><span><i /> Platform data secured by Supabase</span><span>Traffic analytics are available in Vercel Analytics</span></footer>
      </>}
      {!overview && !loading && !error && <div className="sa-empty-state">No overview data returned.</div>}
    </div>
  </main>;
}
