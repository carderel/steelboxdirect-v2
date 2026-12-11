/**
 * CRM ACCESS LEVELS
 * =================
 *
 * Pins the role rules (src/lib/admin-roles.ts) and the owner-only /api/admin/users endpoint:
 * 401 without a valid session, 403 for sales, viewer and users with no level; input validation;
 * nobody edits or removes their own account; a last-owner trigger error becomes a 409; a failed
 * level insert rolls back the new login. Supabase is mocked; the real RLS matrix is verified against
 * the local database (see docs/supabase-setup.md, "Access levels").
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  ADMIN_ROLES,
  canDeleteLeads,
  canEditLeads,
  canManageUsers,
  canSaveReports,
  canSendLeadEmail,
  canViewLeads,
  isAdminRole,
  isLastOwnerError,
  validateCreateUser,
  validateRemoveUser,
  validateRoleChange,
} from './admin-roles';

const getUserMock = vi.fn();
const roleLookupMock = vi.fn();
const roleListMock = vi.fn();
const roleInsertMock = vi.fn();
const roleUpsertMock = vi.fn();
const roleDeleteMock = vi.fn();
const listUsersMock = vi.fn();
const createUserMock = vi.fn();
const deleteUserMock = vi.fn();
const getUserByIdMock = vi.fn();

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: {
      getUser: getUserMock,
      admin: {
        listUsers: listUsersMock,
        createUser: createUserMock,
        deleteUser: deleteUserMock,
        getUserById: getUserByIdMock,
      },
    },
    from: (table: string) => {
      if (table !== 'admin_users') throw new Error(`unexpected table ${table}`);
      return {
        select: (cols: string) =>
          cols === 'role'
            ? { eq: (_c: string, id: string) => ({ maybeSingle: () => roleLookupMock(id) }) }
            : roleListMock(),
        insert: (row: object) => roleInsertMock(row),
        upsert: (row: object, opts: object) => roleUpsertMock(row, opts),
        delete: () => ({ eq: (_c: string, id: string) => roleDeleteMock(id) }),
      };
    },
  }),
}));

process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';

const { GET, POST, PATCH, DELETE } = await import('../pages/api/admin/users');

const OWNER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';
const NEW_ID = '33333333-3333-4333-8333-333333333333';

let callerRole: string | null = 'owner';

async function call(handler: any, method: string, body?: unknown, auth: string | null = 'Bearer good-token') {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth) headers.Authorization = auth;
  const res = await handler({
    request: new Request('http://localhost/api/admin/users', {
      method,
      headers,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    }),
    locals: {},
  });
  return { status: res.status as number, json: await res.json() };
}

beforeEach(() => {
  callerRole = 'owner';
  getUserMock.mockReset().mockImplementation(async (token: string) =>
    token === 'good-token'
      ? { data: { user: { id: OWNER_ID, email: 'owner@example.com' } }, error: null }
      : { data: { user: null }, error: { message: 'invalid JWT' } },
  );
  roleLookupMock.mockReset().mockImplementation(async () => ({ data: callerRole ? { role: callerRole } : null, error: null }));
  roleListMock.mockReset().mockResolvedValue({
    data: [{ user_id: OWNER_ID, role: 'owner' }, { user_id: OTHER_ID, role: 'sales' }],
    error: null,
  });
  roleInsertMock.mockReset().mockResolvedValue({ error: null });
  roleUpsertMock.mockReset().mockResolvedValue({ error: null });
  roleDeleteMock.mockReset().mockResolvedValue({ error: null });
  listUsersMock.mockReset().mockResolvedValue({
    data: {
      users: [
        { id: OTHER_ID, email: 'doug@example.com', created_at: '2026-11-18T00:00:00Z', last_sign_in_at: null },
        { id: OWNER_ID, email: 'owner@example.com', created_at: '2026-11-01T00:00:00Z', last_sign_in_at: '2026-11-18T00:00:00Z' },
        { id: NEW_ID, email: 'stray@example.com', created_at: '2026-11-18T00:00:00Z', last_sign_in_at: null },
      ],
    },
    error: null,
  });
  createUserMock.mockReset().mockResolvedValue({ data: { user: { id: NEW_ID, email: 'new@example.com' } }, error: null });
  deleteUserMock.mockReset().mockResolvedValue({ data: {}, error: null });
  getUserByIdMock.mockReset().mockResolvedValue({ data: { user: { id: OTHER_ID } }, error: null });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('role rules', () => {
  it('has exactly three levels', () => {
    expect([...ADMIN_ROLES]).toEqual(['owner', 'sales', 'viewer']);
    expect(isAdminRole('admin')).toBe(false);
    expect(isAdminRole(null)).toBe(false);
  });

  it.each([
    // role,     view,  edit,  email, save,  delete, users
    ['owner', true, true, true, true, true, true],
    ['sales', true, true, true, true, false, false],
    ['viewer', true, false, false, false, false, false],
    [null, false, false, false, false, false, false],
  ] as const)('%s', (role, view, edit, email, save, del, users) => {
    expect(canViewLeads(role)).toBe(view);
    expect(canEditLeads(role)).toBe(edit);
    expect(canSendLeadEmail(role)).toBe(email);
    expect(canSaveReports(role)).toBe(save);
    expect(canDeleteLeads(role)).toBe(del);
    expect(canManageUsers(role)).toBe(users);
  });

  it('validates create input', () => {
    expect(validateCreateUser({ email: ' Doug@Example.com ', password: 'x'.repeat(12), role: 'sales' })).toEqual({
      ok: true, email: 'doug@example.com', password: 'x'.repeat(12), role: 'sales',
    });
    expect(validateCreateUser({ email: 'nope', password: 'x'.repeat(12), role: 'sales' }).ok).toBe(false);
    expect(validateCreateUser({ email: 'a@b.co', password: 'short', role: 'sales' }).ok).toBe(false);
    expect(validateCreateUser({ email: 'a@b.co', password: 'x'.repeat(73), role: 'sales' }).ok).toBe(false);
    expect(validateCreateUser({ email: 'a@b.co', password: 'x'.repeat(12), role: 'admin' }).ok).toBe(false);
    expect(validateCreateUser({ email: 'a@b.co', password: 'x'.repeat(12), role: 'sales', extra: 1 }).ok).toBe(false);
    expect(validateCreateUser([]).ok).toBe(false);
  });

  it('validates role change and remove input', () => {
    expect(validateRoleChange({ userId: OTHER_ID, role: 'viewer' }).ok).toBe(true);
    expect(validateRoleChange({ userId: 'x', role: 'viewer' }).ok).toBe(false);
    expect(validateRoleChange({ userId: OTHER_ID, role: 'god' }).ok).toBe(false);
    expect(validateRemoveUser({ userId: OTHER_ID }).ok).toBe(true);
    expect(validateRemoveUser({ userId: OTHER_ID, role: 'x' }).ok).toBe(false);
  });

  it('recognises the last-owner trigger error', () => {
    expect(isLastOwnerError({ message: 'Cannot remove or demote the last owner' })).toBe(true);
    expect(isLastOwnerError({ message: 'duplicate key' })).toBe(false);
    expect(isLastOwnerError(null)).toBe(false);
  });
});

describe('/api/admin/users access', () => {
  const cases: [string, any, string, unknown][] = [
    ['GET', GET, 'GET', undefined],
    ['POST', POST, 'POST', { email: 'new@example.com', password: 'x'.repeat(12), role: 'sales' }],
    ['PATCH', PATCH, 'PATCH', { userId: OTHER_ID, role: 'viewer' }],
    ['DELETE', DELETE, 'DELETE', { userId: OTHER_ID }],
  ];

  it.each(cases)('%s: 401 without a token', async (_n, h, m, b) => {
    expect((await call(h, m, b, null)).status).toBe(401);
    expect(roleLookupMock).not.toHaveBeenCalled();
  });

  it.each(cases)('%s: 401 with a rejected token', async (_n, h, m, b) => {
    expect((await call(h, m, b, 'Bearer forged')).status).toBe(401);
  });

  it.each(cases.flatMap((c) => ['sales', 'viewer', null].map((r) => [...c, r] as const)))(
    '%s: 403 for %s caller level %s',
    async (_n, h, m, b, role) => {
      callerRole = role;
      const r = await call(h, m, b);
      expect(r.status).toBe(403);
      expect(listUsersMock).not.toHaveBeenCalled();
      expect(createUserMock).not.toHaveBeenCalled();
      expect(roleInsertMock).not.toHaveBeenCalled();
      expect(roleUpsertMock).not.toHaveBeenCalled();
      expect(roleDeleteMock).not.toHaveBeenCalled();
      expect(deleteUserMock).not.toHaveBeenCalled();
    },
  );
});

describe('/api/admin/users as owner', () => {
  it('GET lists every auth user with its level (null when none), sorted by email', async () => {
    const r = await call(GET, 'GET');
    expect(r.status).toBe(200);
    expect(r.json.users.map((u: any) => [u.email, u.role, u.is_self])).toEqual([
      ['doug@example.com', 'sales', false],
      ['owner@example.com', 'owner', true],
      ['stray@example.com', null, false],
    ]);
    expect(r.json.me).toEqual({ id: OWNER_ID, role: 'owner' });
  });

  it('POST creates a confirmed user and the level row', async () => {
    const r = await call(POST, 'POST', { email: 'New@Example.com', password: 'temp-password-1', role: 'sales' });
    expect(r.status).toBe(201);
    expect(createUserMock).toHaveBeenCalledWith({ email: 'new@example.com', password: 'temp-password-1', email_confirm: true });
    expect(roleInsertMock).toHaveBeenCalledWith({ user_id: NEW_ID, role: 'sales' });
    expect(JSON.stringify(r.json)).not.toContain('temp-password-1');
  });

  it('POST 409 when the email already exists', async () => {
    createUserMock.mockResolvedValue({ data: { user: null }, error: { code: 'email_exists', message: 'already registered' } });
    expect((await call(POST, 'POST', { email: 'a@b.co', password: 'x'.repeat(12), role: 'viewer' })).status).toBe(409);
    expect(roleInsertMock).not.toHaveBeenCalled();
  });

  it('POST rolls back the login when the level insert fails', async () => {
    roleInsertMock.mockResolvedValue({ error: { message: 'boom' } });
    const r = await call(POST, 'POST', { email: 'a@b.co', password: 'x'.repeat(12), role: 'viewer' });
    expect(r.status).toBe(500);
    expect(deleteUserMock).toHaveBeenCalledWith(NEW_ID);
  });

  it('POST 400 on bad input', async () => {
    expect((await call(POST, 'POST', { email: 'a@b.co', password: 'short', role: 'viewer' })).status).toBe(400);
    expect((await call(POST, 'POST', '{bad')).status).toBe(400);
    expect(createUserMock).not.toHaveBeenCalled();
  });

  it('PATCH sets the level with an upsert', async () => {
    const r = await call(PATCH, 'PATCH', { userId: OTHER_ID, role: 'viewer' });
    expect(r.status).toBe(200);
    expect(roleUpsertMock).toHaveBeenCalledWith({ user_id: OTHER_ID, role: 'viewer' }, { onConflict: 'user_id' });
  });

  it('PATCH 400 on your own account', async () => {
    expect((await call(PATCH, 'PATCH', { userId: OWNER_ID, role: 'sales' })).status).toBe(400);
    expect(roleUpsertMock).not.toHaveBeenCalled();
  });

  it('PATCH 404 for an unknown user', async () => {
    getUserByIdMock.mockResolvedValue({ data: { user: null }, error: { message: 'User not found' } });
    expect((await call(PATCH, 'PATCH', { userId: OTHER_ID, role: 'sales' })).status).toBe(404);
    expect(roleUpsertMock).not.toHaveBeenCalled();
  });

  it('PATCH 409 when the database refuses to demote the last owner', async () => {
    roleUpsertMock.mockResolvedValue({ error: { message: 'Cannot remove or demote the last owner' } });
    expect((await call(PATCH, 'PATCH', { userId: OTHER_ID, role: 'sales' })).status).toBe(409);
  });

  it('DELETE removes the level first, then the login', async () => {
    const r = await call(DELETE, 'DELETE', { userId: OTHER_ID });
    expect(r.status).toBe(200);
    expect(roleDeleteMock).toHaveBeenCalledWith(OTHER_ID);
    expect(deleteUserMock).toHaveBeenCalledWith(OTHER_ID);
    expect(roleDeleteMock.mock.invocationCallOrder[0]).toBeLessThan(deleteUserMock.mock.invocationCallOrder[0]);
  });

  it('DELETE 400 on yourself, nothing removed', async () => {
    expect((await call(DELETE, 'DELETE', { userId: OWNER_ID })).status).toBe(400);
    expect(roleDeleteMock).not.toHaveBeenCalled();
    expect(deleteUserMock).not.toHaveBeenCalled();
  });

  it('DELETE 409 on the last owner, login kept', async () => {
    roleDeleteMock.mockResolvedValue({ error: { message: 'Cannot remove or demote the last owner' } });
    expect((await call(DELETE, 'DELETE', { userId: OTHER_ID })).status).toBe(409);
    expect(deleteUserMock).not.toHaveBeenCalled();
  });
});
