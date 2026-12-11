/**
 * CRM access levels (owner / sales / viewer). Pure functions only, shared by the admin pages
 * (browser) and the /api/admin/* endpoints (server). The database enforces the same rules with RLS
 * (supabase/migrations/20261118000000_admin_roles.sql); the UI uses these only to hide controls a
 * level cannot use, and the endpoints use them to refuse a request before touching anything.
 */

export const ADMIN_ROLES = ['owner', 'sales', 'viewer'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ROLE_LABELS: Record<AdminRole, string> = {
  owner: 'Owner',
  sales: 'Sales',
  viewer: 'Viewer',
};

export const ROLE_DESCRIPTIONS: Record<AdminRole, string> = {
  owner: 'Everything, plus managing users and deleting leads.',
  sales: 'All leads and reports; can update leads, email leads and save reports.',
  viewer: 'Read-only: leads (with contact info), reports and email history.',
};

export function isAdminRole(value: unknown): value is AdminRole {
  return typeof value === 'string' && (ADMIN_ROLES as readonly string[]).includes(value);
}

export const canViewLeads = (role: AdminRole | null | undefined): boolean => isAdminRole(role);
export const canEditLeads = (role: AdminRole | null | undefined): boolean => role === 'owner' || role === 'sales';
export const canSendLeadEmail = canEditLeads;
export const canSaveReports = canEditLeads;
export const canDeleteLeads = (role: AdminRole | null | undefined): boolean => role === 'owner';
export const canManageUsers = canDeleteLeads;

export const ADMIN_PASSWORD_MIN = 12;
export const ADMIN_PASSWORD_MAX = 72; // bcrypt ignores bytes beyond 72

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Fail = { ok: false; error: string };

function onlyKeys(input: unknown, allowed: string[]): Record<string, unknown> | Fail {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }
  const extra = Object.keys(input).filter((k) => !allowed.includes(k));
  if (extra.length) return { ok: false, error: `Unexpected field(s): ${extra.join(', ')}.` };
  return input as Record<string, unknown>;
}

const isFail = (v: unknown): v is Fail => !!v && typeof v === 'object' && (v as Fail).ok === false;

export function validateCreateUser(
  input: unknown,
): { ok: true; email: string; password: string; role: AdminRole } | Fail {
  const body = onlyKeys(input, ['email', 'password', 'role']);
  if (isFail(body)) return body;
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!EMAIL.test(email) || email.length > 254) return { ok: false, error: 'A valid email is required.' };
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < ADMIN_PASSWORD_MIN) {
    return { ok: false, error: `Temporary password must be at least ${ADMIN_PASSWORD_MIN} characters.` };
  }
  if (password.length > ADMIN_PASSWORD_MAX) {
    return { ok: false, error: `Temporary password must be at most ${ADMIN_PASSWORD_MAX} characters.` };
  }
  if (!isAdminRole(body.role)) return { ok: false, error: 'Level must be owner, sales or viewer.' };
  return { ok: true, email, password, role: body.role };
}

export function validateRoleChange(input: unknown): { ok: true; userId: string; role: AdminRole } | Fail {
  const body = onlyKeys(input, ['userId', 'role']);
  if (isFail(body)) return body;
  if (typeof body.userId !== 'string' || !UUID.test(body.userId)) return { ok: false, error: 'userId must be a user UUID.' };
  if (!isAdminRole(body.role)) return { ok: false, error: 'Level must be owner, sales or viewer.' };
  return { ok: true, userId: body.userId, role: body.role };
}

export function validateRemoveUser(input: unknown): { ok: true; userId: string } | Fail {
  const body = onlyKeys(input, ['userId']);
  if (isFail(body)) return body;
  if (typeof body.userId !== 'string' || !UUID.test(body.userId)) return { ok: false, error: 'userId must be a user UUID.' };
  return { ok: true, userId: body.userId };
}

/** True when a Postgres/PostgREST error came from the admin_users last-owner trigger. */
export function isLastOwnerError(err: { message?: string } | null | undefined): boolean {
  return !!err && /last owner/i.test(err.message || '');
}
