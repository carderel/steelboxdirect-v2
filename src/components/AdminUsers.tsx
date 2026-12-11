import React, { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import AdminNav from './AdminNav';
import { useAdminRole } from './useAdminRole';
import {
  ADMIN_PASSWORD_MIN,
  ADMIN_ROLES,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  canManageUsers,
  type AdminRole,
} from '../lib/admin-roles';

interface UserRow {
  id: string;
  email: string | null;
  role: AdminRole | null;
  created_at: string;
  last_sign_in_at: string | null;
  is_self: boolean;
}

type Notice = { kind: 'ok' | 'err'; text: string } | null;

async function api(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', body?: object) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) {
    window.location.href = '/admin/login';
    throw new Error('Not signed in.');
  }
  const res = await fetch('/api/admin/users', {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || `Request failed (HTTP ${res.status}).`);
  return out;
}

/** Owner-only user management. The page hides itself from other levels; the endpoint enforces it. */
export default function AdminUsers() {
  const { role, email: myEmail, loading: roleLoading } = useAdminRole();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<AdminRole>('sales');

  const isOwner = canManageUsers(role);

  useEffect(() => {
    if (!roleLoading && isOwner) load();
    else if (!roleLoading) setLoading(false);
  }, [roleLoading, isOwner]);

  async function load() {
    try {
      setLoading(true);
      const out = await api('GET');
      setUsers(out.users || []);
    } catch (e: any) {
      setNotice({ kind: 'err', text: e.message });
    } finally {
      setLoading(false);
    }
  }

  async function run(fn: () => Promise<string>) {
    setBusy(true);
    setNotice(null);
    try {
      setNotice({ kind: 'ok', text: await fn() });
      await load();
    } catch (e: any) {
      setNotice({ kind: 'err', text: e.message });
    } finally {
      setBusy(false);
    }
  }

  function create(e: React.FormEvent) {
    e.preventDefault();
    run(async () => {
      await api('POST', { email: newEmail, password: newPassword, role: newRole });
      const done = `Created ${newEmail.trim().toLowerCase()} as ${ROLE_LABELS[newRole]}. Give them the temporary password privately; they can change it with "Forgot password" on the login page.`;
      setNewEmail('');
      setNewPassword('');
      return done;
    });
  }

  function changeRole(u: UserRow, next: AdminRole) {
    if (next === u.role) return;
    run(async () => {
      await api('PATCH', { userId: u.id, role: next });
      return `${u.email} is now ${ROLE_LABELS[next]}.`;
    });
  }

  function remove(u: UserRow) {
    if (!window.confirm(`Remove ${u.email}? They lose access and their login is deleted.`)) return;
    run(async () => {
      await api('DELETE', { userId: u.id });
      return `Removed ${u.email}.`;
    });
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    window.location.href = '/admin/login';
  }

  if (roleLoading || loading) return <div className="admin-loading">Loading users...</div>;

  return (
    <div className="admin-users">
      <header className="admin-header">
        <div className="admin-header-inner">
          <div className="admin-title">
            <h2>Users</h2>
            <AdminNav current="users" role={role} email={myEmail} />
          </div>
          <div className="admin-actions">
            {isOwner && <button onClick={load} className="btn-small" disabled={busy}>Refresh</button>}
            <button onClick={handleLogout} className="btn-small btn-ghost">Logout</button>
          </div>
        </div>
      </header>

      {!isOwner ? (
        <main className="users-main">
          <p className="users-notice err" role="alert">Only the owner can manage users.</p>
        </main>
      ) : (
        <main className="users-main">
          {notice && <p className={`users-notice ${notice.kind}`} role="status">{notice.text}</p>}

          <section className="detail-block">
            <h3>People with access</h3>
            <table className="users-table">
              <thead>
                <tr><th>Email</th><th>Level</th><th>Last sign-in</th><th></th></tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>{u.email}{u.is_self && <span className="users-you"> (you)</span>}</td>
                    <td>
                      {u.is_self ? (
                        <strong>{u.role ? ROLE_LABELS[u.role] : 'No access'}</strong>
                      ) : (
                        <select
                          aria-label={`Level for ${u.email}`}
                          value={u.role || ''}
                          disabled={busy}
                          onChange={(e) => changeRole(u, e.target.value as AdminRole)}
                        >
                          {!u.role && <option value="">No access</option>}
                          {ADMIN_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                        </select>
                      )}
                    </td>
                    <td>{u.last_sign_in_at ? new Date(u.last_sign_in_at).toLocaleString() : 'Never'}</td>
                    <td>
                      {!u.is_self && (
                        <button type="button" className="btn-small btn-danger" disabled={busy} onClick={() => remove(u)}>Remove</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="users-muted">You cannot change or remove your own account. There must always be at least one owner.</p>
          </section>

          <section className="detail-block">
            <h3>Add a user</h3>
            <form className="users-form" onSubmit={create}>
              <div className="form-group">
                <label htmlFor="new-user-email">Email</label>
                <input id="new-user-email" type="email" required value={newEmail} onChange={(e) => setNewEmail(e.target.value)} disabled={busy} autoComplete="off" />
              </div>
              <div className="form-group">
                <label htmlFor="new-user-password">Temporary password</label>
                <input
                  id="new-user-password"
                  type="text"
                  required
                  minLength={ADMIN_PASSWORD_MIN}
                  maxLength={72}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  disabled={busy}
                  autoComplete="new-password"
                />
              </div>
              <div className="form-group">
                <label htmlFor="new-user-role">Level</label>
                <select id="new-user-role" value={newRole} onChange={(e) => setNewRole(e.target.value as AdminRole)} disabled={busy}>
                  {ADMIN_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                </select>
              </div>
              <div className="users-form-actions">
                <button type="submit" className="btn-small" disabled={busy}>{busy ? 'Working...' : 'Create user'}</button>
              </div>
            </form>
            <ul className="users-levels">
              {ADMIN_ROLES.map((r) => <li key={r}><strong>{ROLE_LABELS[r]}:</strong> {ROLE_DESCRIPTIONS[r]}</li>)}
            </ul>
          </section>
        </main>
      )}

      <style>{`
        .admin-users { min-height: calc(100vh - 60px); background: white; }
        .admin-header { border-bottom: 2px solid var(--ink); padding: 16px 24px; background: var(--cream); }
        .admin-header-inner { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; }
        .admin-header h2 { font-family: var(--narrow); text-transform: uppercase; margin: 0; font-size: 20px; }
        .admin-title { display: flex; align-items: baseline; gap: 24px; flex-wrap: wrap; }
        .admin-actions { display: flex; gap: 8px; }
        .admin-nav { display: flex; gap: 16px; }
        .admin-nav a { font-family: var(--mono); font-size: 11px; text-transform: uppercase; letter-spacing: .06em; text-decoration: none; color: var(--ink); border-bottom: 1.5px solid transparent; padding-bottom: 2px; }
        .admin-nav a:hover { border-bottom-color: var(--ink); }
        .admin-nav a[aria-current="page"] { border-bottom-color: var(--ink); font-weight: 700; }

        .users-main { padding: 32px 24px; max-width: 960px; display: flex; flex-direction: column; gap: 32px; }
        .detail-block { border: 1.5px solid var(--ink); padding: 24px; }
        .detail-block h3 { font-family: var(--mono); font-size: 11px; text-transform: uppercase; opacity: .5; margin: 0 0 16px; }

        .users-table { width: 100%; border-collapse: collapse; font-size: 14px; }
        .users-table th { font-family: var(--mono); font-size: 10px; text-transform: uppercase; text-align: left; opacity: .6; padding: 6px 8px; border-bottom: 1.5px solid var(--ink); }
        .users-table td { padding: 10px 8px; border-bottom: 1px solid rgba(11,15,26,.1); vertical-align: middle; word-break: break-word; }
        .users-table select { padding: 6px 8px; border: 1.5px solid var(--ink); font-size: 13px; }
        .users-you { opacity: .6; font-size: 12px; }
        .users-muted { font-size: 12px; opacity: .6; margin: 12px 0 0; }

        .users-form { display: grid; grid-template-columns: 2fr 2fr 1fr; gap: 16px; align-items: end; }
        .users-form-actions { grid-column: 1 / -1; }
        .form-group label { display: block; font-family: var(--mono); font-size: 11px; text-transform: uppercase; margin-bottom: 8px; }
        .form-group select, .form-group input { width: 100%; padding: 10px; border: 1.5px solid var(--ink); font-size: 14px; box-sizing: border-box; }
        .users-levels { margin: 20px 0 0; padding-left: 18px; font-size: 13px; line-height: 1.6; }

        .users-notice { margin: 0; font-size: 14px; padding: 10px 14px; border: 1.5px solid var(--ink); }
        .users-notice.ok { background: rgba(0,128,0,.08); border-color: #1a7f37; color: #1a7f37; }
        .users-notice.err { background: rgba(200,0,0,.06); border-color: #b42318; color: #b42318; }

        .btn-small { padding: 6px 12px; font-size: 12px; background: var(--ink); color: var(--yellow); border: none; font-family: var(--narrow); font-weight: 700; text-transform: uppercase; cursor: pointer; }
        .btn-small:disabled { opacity: .5; cursor: not-allowed; }
        .btn-danger { background: #b42318; color: white; }

        @media (max-width: 720px) {
          .users-form { grid-template-columns: 1fr; }
          .users-table th:nth-child(3), .users-table td:nth-child(3) { display: none; }
        }
      `}</style>
    </div>
  );
}
