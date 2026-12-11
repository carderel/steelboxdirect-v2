import type { APIRoute } from 'astro';
import { createClient } from '@supabase/supabase-js';
import { authorizeAdmin, jsonResponse as json, readServiceConfig, type ServiceClientLike } from '../../../lib/admin-auth';
import {
  isAdminRole,
  isLastOwnerError,
  validateCreateUser,
  validateRemoveUser,
  validateRoleChange,
  type AdminRole,
} from '../../../lib/admin-roles';

/**
 * Owner-only user management for the lead CRM (/admin/users).
 *
 *   GET     list every auth user with its level (null = no access)
 *   POST    { email, password, role }  create a confirmed user with a temporary password
 *   PATCH   { userId, role }           set a user's level
 *   DELETE  { userId }                 remove the user's level, then the auth user
 *
 * Every method requires Authorization: Bearer <access token> of a user whose admin_users.role is
 * 'owner' (401 / 403 otherwise). The service-role key is read server side exactly as
 * send-lead-email reads it and never leaves the server.
 *
 * Nobody changes or removes their OWN account here (400): an owner hands ownership to someone else
 * first. The database's last-owner trigger is the hard stop behind that (409 if it fires).
 */

export const prerender = false;

type Admin = ReturnType<typeof createClient>['auth']['admin'];

function serviceClient(locals: unknown) {
  const cfg = readServiceConfig(locals);
  if (!cfg.supabaseUrl || !cfg.serviceKey) return null;
  return createClient(cfg.supabaseUrl, cfg.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function readJson(request: Request): Promise<{ ok: true; value: unknown } | { ok: false }> {
  try {
    return { ok: true, value: JSON.parse(await request.text()) };
  } catch {
    return { ok: false };
  }
}

async function setup(request: Request, locals: unknown) {
  const supabase = serviceClient(locals);
  if (!supabase) {
    console.error('admin users: Supabase env missing');
    return { ok: false as const, response: json(500, { error: 'Server is not configured for user management.' }) };
  }
  const auth = await authorizeAdmin(request, supabase as unknown as ServiceClientLike, ['owner'], 'admin users');
  if (!auth.ok) return auth;
  return { ok: true as const, supabase, admin: supabase.auth.admin as Admin, caller: auth.caller };
}

export const GET: APIRoute = async ({ request, locals }) => {
  const s = await setup(request, locals);
  if (!s.ok) return s.response;

  const users: { id: string; email: string | null; created_at: string; last_sign_in_at: string | null }[] = [];
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await s.admin.listUsers({ page, perPage: 200 });
    if (error) {
      console.error('admin users: listUsers failed', error.message);
      return json(500, { error: 'Could not list users.' });
    }
    for (const u of data.users) {
      users.push({ id: u.id, email: u.email ?? null, created_at: u.created_at, last_sign_in_at: u.last_sign_in_at ?? null });
    }
    if (data.users.length < 200) break;
  }

  const { data: roles, error: rolesError } = await s.supabase.from('admin_users').select('user_id, role');
  if (rolesError) {
    console.error('admin users: role list failed', rolesError.message);
    return json(500, { error: 'Could not list access levels.' });
  }
  const byId = new Map<string, AdminRole>();
  for (const r of (roles || []) as { user_id: string; role: string }[]) {
    if (isAdminRole(r.role)) byId.set(r.user_id, r.role);
  }

  const list = users
    .map((u) => ({ ...u, role: byId.get(u.id) ?? null, is_self: u.id === s.caller.id }))
    .sort((a, b) => (a.email || '').localeCompare(b.email || ''));
  return json(200, { users: list, me: { id: s.caller.id, role: s.caller.role } });
};

export const POST: APIRoute = async ({ request, locals }) => {
  const s = await setup(request, locals);
  if (!s.ok) return s.response;
  const body = await readJson(request);
  if (!body.ok) return json(400, { error: 'Invalid JSON body.' });
  const v = validateCreateUser(body.value);
  if (!v.ok) return json(400, { error: v.error });

  const { data, error } = await s.admin.createUser({ email: v.email, password: v.password, email_confirm: true });
  if (error || !data?.user) {
    const exists = (error as { code?: string } | null)?.code === 'email_exists' || /already (been )?registered/i.test(error?.message || '');
    if (exists) return json(409, { error: 'A user with that email already exists. Change their level instead.' });
    console.error('admin users: createUser failed', error?.message);
    return json(400, { error: `Could not create the user: ${error?.message || 'unknown error'}` });
  }

  const { error: roleError } = await s.supabase.from('admin_users').insert({ user_id: data.user.id, role: v.role });
  if (roleError) {
    // Do not leave a login with no level behind.
    await s.admin.deleteUser(data.user.id).catch(() => {});
    console.error('admin users: role insert failed', roleError.message);
    return json(500, { error: 'Could not set the access level; the user was not created.' });
  }
  console.log(`admin users: created ${data.user.id} as ${v.role} by ${s.caller.id}`);
  return json(201, { user: { id: data.user.id, email: data.user.email ?? v.email, role: v.role } });
};

export const PATCH: APIRoute = async ({ request, locals }) => {
  const s = await setup(request, locals);
  if (!s.ok) return s.response;
  const body = await readJson(request);
  if (!body.ok) return json(400, { error: 'Invalid JSON body.' });
  const v = validateRoleChange(body.value);
  if (!v.ok) return json(400, { error: v.error });
  if (v.userId === s.caller.id) return json(400, { error: 'You cannot change your own level.' });

  const { data: target, error: targetError } = await s.admin.getUserById(v.userId);
  if (targetError || !target?.user) return json(404, { error: 'User not found.' });

  const { error } = await s.supabase.from('admin_users').upsert({ user_id: v.userId, role: v.role }, { onConflict: 'user_id' });
  if (error) {
    if (isLastOwnerError(error)) return json(409, { error: 'That would leave no owner. Make another user an owner first.' });
    console.error('admin users: role change failed', error.message);
    return json(500, { error: 'Could not change the level.' });
  }
  console.log(`admin users: ${v.userId} set to ${v.role} by ${s.caller.id}`);
  return json(200, { user: { id: v.userId, role: v.role } });
};

export const DELETE: APIRoute = async ({ request, locals }) => {
  const s = await setup(request, locals);
  if (!s.ok) return s.response;
  const body = await readJson(request);
  if (!body.ok) return json(400, { error: 'Invalid JSON body.' });
  const v = validateRemoveUser(body.value);
  if (!v.ok) return json(400, { error: v.error });
  if (v.userId === s.caller.id) return json(400, { error: 'You cannot remove yourself.' });

  // Level first: the last-owner trigger decides atomically, and if the auth delete then fails the
  // account is left with no access at all rather than with its old level.
  const { error: roleError } = await s.supabase.from('admin_users').delete().eq('user_id', v.userId);
  if (roleError) {
    if (isLastOwnerError(roleError)) return json(409, { error: 'That would leave no owner. Make another user an owner first.' });
    console.error('admin users: role delete failed', roleError.message);
    return json(500, { error: 'Could not remove the user.' });
  }
  const { error } = await s.admin.deleteUser(v.userId);
  if (error) {
    const missing = /not found/i.test(error.message || '');
    if (missing) return json(404, { error: 'User not found.' });
    console.error('admin users: deleteUser failed', error.message);
    return json(500, { error: 'Access was removed, but the login could not be deleted. Try again.' });
  }
  console.log(`admin users: removed ${v.userId} by ${s.caller.id}`);
  return json(200, { removed: v.userId });
};
