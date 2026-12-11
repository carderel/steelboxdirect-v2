import React from 'react';
import { ROLE_LABELS, canManageUsers, type AdminRole } from '../lib/admin-roles';

type Page = 'dashboard' | 'reports' | 'users';

/** Admin page links plus a small "signed in as" level tag. The Users link shows for owners only. */
export default function AdminNav({ current, role, email }: { current: Page; role: AdminRole | null; email?: string | null }) {
  const link = (page: Page, href: string, label: string) => (
    <a href={href} aria-current={current === page ? 'page' : undefined}>{label}</a>
  );
  return (
    <>
      <nav className="admin-nav" aria-label="Admin">
        {link('dashboard', '/admin/dashboard', 'Leads Pipeline')}
        {link('reports', '/admin/reports', 'Reports')}
        {canManageUsers(role) && link('users', '/admin/users', 'Users')}
      </nav>
      <span className="admin-level" title={email ? `Signed in as ${email}` : undefined} data-role={role || 'none'}>
        {role ? ROLE_LABELS[role] : 'No access'}
      </span>
      <style>{`
        .admin-level { font-family: var(--mono); font-size: 10px; text-transform: uppercase; letter-spacing: .06em; padding: 2px 6px; border: 1.5px solid var(--ink); background: white; white-space: nowrap; }
        .admin-level[data-role="none"] { border-color: #b42318; color: #b42318; }
      `}</style>
    </>
  );
}
