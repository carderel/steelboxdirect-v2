/**
 * Server-side caller check for /api/admin/* endpoints. Import from server code only: it is handed
 * the SERVICE-ROLE client (which bypasses RLS), so it must never be bundled into a page script.
 *
 *  - no / malformed Authorization header, or a token Supabase rejects  -> 401
 *  - a valid user with no admin_users row, or a level not in `allowed`   -> 403
 */
import { isAdminRole, type AdminRole } from './admin-roles';

export interface AdminCaller {
  id: string;
  email: string | null;
  role: AdminRole;
}

// Structural type so tests can pass a small mock instead of a real SupabaseClient.
export interface ServiceClientLike {
  auth: { getUser: (token: string) => Promise<{ data: { user: { id: string; email?: string | null } | null }; error: unknown }> };
  from: (table: string) => any;
}

export function jsonResponse(status: number, payload: object): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

export async function lookupRole(supabase: ServiceClientLike, userId: string): Promise<AdminRole | null> {
  const { data, error } = await supabase.from('admin_users').select('role').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(`role lookup failed: ${error.message || error}`);
  return isAdminRole(data?.role) ? data.role : null;
}

export async function authorizeAdmin(
  request: Request,
  supabase: ServiceClientLike,
  allowed: readonly AdminRole[],
  label = 'admin',
): Promise<{ ok: true; caller: AdminCaller } | { ok: false; response: Response }> {
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') || '')?.[1]?.trim();
  if (!token) return { ok: false, response: jsonResponse(401, { error: 'Not signed in.' }) };

  let user: { id: string; email?: string | null } | null = null;
  try {
    const { data, error } = await supabase.auth.getUser(token);
    if (!error && data?.user) user = data.user;
  } catch (e) {
    console.error(`${label}: getUser threw`, (e as Error)?.message || e);
  }
  if (!user) return { ok: false, response: jsonResponse(401, { error: 'Session is invalid or expired. Sign in again.' }) };

  let role: AdminRole | null;
  try {
    role = await lookupRole(supabase, user.id);
  } catch (e) {
    console.error(`${label}:`, (e as Error)?.message || e);
    return { ok: false, response: jsonResponse(500, { error: 'Could not check your access level.' }) };
  }
  if (!role) return { ok: false, response: jsonResponse(403, { error: 'Your account has no access level. Ask the owner.' }) };
  if (!allowed.includes(role)) {
    return { ok: false, response: jsonResponse(403, { error: `Your access level (${role}) cannot do this.` }) };
  }
  return { ok: true, caller: { id: user.id, email: user.email ?? null, role } };
}

type Env = Record<string, string | undefined>;

/** Supabase URL + service key, read the same way send-lead-email always has. */
export function readServiceConfig(locals: unknown): { supabaseUrl?: string; serviceKey?: string } {
  const rt: Env = ((locals as { runtime?: { env?: Env } } | undefined)?.runtime?.env) || {};
  const pe: Env = typeof process !== 'undefined' && process.env ? (process.env as Env) : {};
  return {
    supabaseUrl: import.meta.env.PUBLIC_SUPABASE_URL || import.meta.env.SUPABASE_URL || rt.PUBLIC_SUPABASE_URL || rt.SUPABASE_URL || pe.SUPABASE_URL,
    serviceKey: import.meta.env.SUPABASE_SERVICE_ROLE_KEY || rt.SUPABASE_SERVICE_ROLE_KEY || pe.SUPABASE_SERVICE_ROLE_KEY,
  };
}
