#!/usr/bin/env node
/**
 * LOCAL ONLY: verify the CRM access levels (20261118000000_admin_roles.sql) end to end.
 *
 * Creates throwaway users (sales, viewer, no level) and one fixture lead per level, then checks
 * select / update / delete / saved reports / role self-edit through PostgREST (real RLS) and the
 * send-email and users endpoints on the running dev server (EMAIL_DRY_RUN=true). Removes every user,
 * lead and saved report it created, even on failure. Real leads are only counted, never changed, and
 * no lead data is printed.
 *
 * Needs: local stack running, `npm run dev` on localhost:4321, .env.development.local with the local
 * keys. Refuses any non-local Supabase URL.
 *
 *   OWNER_EMAIL=admin@steelboxdirect.local OWNER_PASSWORD='<local password>' \
 *     node scripts/verify-local-roles.mjs
 */
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(
  readFileSync('.env.development.local', 'utf8').split('\n')
    .filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
);
const URL = env.PUBLIC_SUPABASE_URL;
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(URL)) throw new Error('not local');
const ANON = env.PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;
const APP = 'http://localhost:4321';
const OWNER_EMAIL = process.env.OWNER_EMAIL || 'admin@steelboxdirect.local';
const OWNER_PW = process.env.OWNER_PASSWORD;
if (!OWNER_PW) throw new Error('Set OWNER_PASSWORD (the local owner login).');

const svc = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
const PW = 'rbac-test-password-' + Math.random().toString(36).slice(2);
const TEST = { sales: 'rbac-sales@example.test', viewer: 'rbac-viewer@example.test', none: 'rbac-norole@example.test' };
const created = [];
const results = [];
const rec = (who, what, expected, actual) => {
  const pass = String(expected) === String(actual);
  results.push({ who, what, expected, actual, pass });
};

async function signIn(email, password) {
  const c = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`sign in ${email}: ${error.message}`);
  return { c, token: data.session.access_token, id: data.user.id };
}

async function api(path, method, token, body) {
  const res = await fetch(APP + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = {};
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
}

let leadIds = [];
try {
  // --- fixtures
  for (const [role, email] of Object.entries(TEST)) {
    const { data, error } = await svc.auth.admin.createUser({ email, password: PW, email_confirm: true });
    if (error) throw error;
    created.push(data.user.id);
    if (role !== 'none') {
      const { error: e2 } = await svc.from('admin_users').insert({ user_id: data.user.id, role });
      if (e2) throw e2;
    }
  }
  const realCount = (await svc.from('leads').select('id', { count: 'exact', head: true })).count;
  const mkLead = async (tag) => {
    const { data, error } = await svc.from('leads').insert({
      name: `RBAC Test ${tag}`, email: `rbac-lead-${tag}@example.test`, phone: '5550000000',
      size_preference: '20ft', condition_preference: 'wind_water_tight', primary_use: 'storage',
      delivery_zip: '45202', site_access: 'easy', timeline: 'asap',
    }).select('id').single();
    if (error) throw error;
    leadIds.push(data.id);
    return data.id;
  };

  const sessions = {
    owner: await signIn(OWNER_EMAIL, OWNER_PW),
    sales: await signIn(TEST.sales, PW),
    viewer: await signIn(TEST.viewer, PW),
    none: await signIn(TEST.none, PW),
  };
  const anon = createClient(URL, ANON, { auth: { persistSession: false } });

  const expect = {
    owner: { read: true, update: true, del: true, email: 200, saveRpt: true, users: 200 },
    sales: { read: true, update: true, del: false, email: 200, saveRpt: true, users: 403 },
    viewer: { read: true, update: false, del: false, email: 403, saveRpt: false, users: 403 },
    none: { read: false, update: false, del: false, email: 403, saveRpt: false, users: 403 },
  };

  for (const who of ['sales', 'viewer', 'none', 'owner']) {
    const { c, token, id } = sessions[who];
    const e = expect[who];
    const lead = await mkLead(who);
    const total = (await svc.from('leads').select('id', { count: 'exact', head: true })).count;

    // SELECT leads
    const sel = await c.from('leads').select('id');
    rec(who, 'select leads (rows)', e.read ? total : 0, sel.error ? `err ${sel.error.code}` : sel.data.length);
    const contact = await c.from('leads').select('email,phone').eq('id', lead).maybeSingle();
    rec(who, 'sees contact email+phone of fixture', e.read, !!(contact.data && contact.data.email && contact.data.phone));
    // history + email history + saved reports readable
    const hist = await c.from('lead_status_history').select('id', { count: 'exact', head: true });
    rec(who, 'select lead_status_history allowed (no error)', true, !hist.error);
    const em = await c.from('lead_emails').select('id');
    rec(who, 'select lead_emails ok', true, !em.error);

    // UPDATE lead (status + notes + lost_reason) on the fixture only
    const up = await c.from('leads').update({ status: 'lost', lost_reason: 'spam', seller_notes: `rbac ${who}` }).eq('id', lead).select('id');
    rec(who, 'update fixture lead (rows changed)', e.update ? 1 : 0, up.error ? `err ${up.error.code}` : up.data.length);
    const after = (await svc.from('leads').select('seller_notes').eq('id', lead).single()).data.seller_notes;
    rec(who, 'update persisted', e.update, after === `rbac ${who}`);
    if (e.update) {
      const h = await c.from('lead_status_history').select('id').eq('lead_id', lead);
      rec(who, 'status change logged + visible in history', 1, h.data?.length ?? `err`);
    }

    // Email insert directly via REST: denied for every level (service-role-only by design)
    const ins = await c.from('lead_emails').insert({ lead_id: lead, to_email: 'x@example.test', subject: 's', body: 'b', status: 'sent' });
    rec(who, 'direct REST insert into lead_emails denied', true, !!ins.error);
    // Email via the endpoint (dry run on the dev server)
    const send = await api('/api/admin/send-lead-email', 'POST', token, { leadId: lead, subject: 'RBAC test', body: 'RBAC test body' });
    rec(who, 'send-lead-email endpoint HTTP', e.email, send.status);
    if (e.email === 200) rec(who, 'send-lead-email dry_run logged', 'dry_run', send.json.status);

    // saved_reports insert / update / delete
    const rname = `RBAC ${who} ${Date.now()}`;
    const si = await c.from('saved_reports').insert({ name: rname, config: { a: 1 } }).select('id');
    rec(who, 'saved_reports insert', e.saveRpt, !si.error && si.data.length === 1);
    let rid = si.data?.[0]?.id;
    if (!rid) {
      rid = (await svc.from('saved_reports').insert({ name: rname, config: { a: 1 } }).select('id').single()).data.id;
    }
    const su = await c.from('saved_reports').update({ config: { a: 2 } }).eq('id', rid).select('id');
    rec(who, 'saved_reports update', e.saveRpt, !su.error && su.data.length === 1);
    const sd = await c.from('saved_reports').delete().eq('id', rid).select('id');
    rec(who, 'saved_reports delete', e.saveRpt, !sd.error && sd.data.length === 1);
    await svc.from('saved_reports').delete().eq('id', rid);
    const sr = await c.from('saved_reports').select('id');
    rec(who, 'saved_reports select ok', true, !sr.error);

    // admin_users: own row only (owner sees all); cannot change own role
    const au = await c.from('admin_users').select('user_id, role');
    const auCount = (await svc.from('admin_users').select('user_id', { count: 'exact', head: true })).count;
    rec(who, 'admin_users rows visible', who === 'owner' ? auCount : who === 'none' ? 0 : 1, au.error ? 'err' : au.data.length);
    const selfUp = await c.from('admin_users').update({ role: 'owner' }).eq('user_id', id).select('user_id');
    rec(who, 'self-promote via REST denied', true, !!selfUp.error || selfUp.data.length === 0);
    const selfIns = await c.from('admin_users').insert({ user_id: id, role: 'owner' });
    rec(who, 'self-insert role via REST denied', true, !!selfIns.error);
    const rpc = await c.rpc('current_role_level');
    rec(who, 'current_role_level()', who === 'none' ? null : who, rpc.error ? `err ${rpc.error.code}` : rpc.data);

    // users endpoint
    const ug = await api('/api/admin/users', 'GET', token);
    rec(who, 'GET /api/admin/users', e.users, ug.status);

    // DELETE lead (fixture). Run last for this role.
    const del = await c.from('leads').delete().eq('id', lead).select('id');
    rec(who, 'delete fixture lead (rows)', e.del ? 1 : 0, del.error ? `err ${del.error.code}` : del.data.length);
    const still = (await svc.from('leads').select('id').eq('id', lead).maybeSingle()).data;
    rec(who, 'fixture lead still exists after delete attempt', !e.del, !!still);
    if (e.del) {
      const orphan = await svc.from('lead_status_history').select('id').eq('lead_id', lead);
      const orphanE = await svc.from('lead_emails').select('id').eq('lead_id', lead);
      rec(who, 'owner delete cascaded history + emails', '0/0', `${orphan.data.length}/${orphanE.data.length}`);
    }
  }

  // anon
  const an = await anon.from('leads').select('id').limit(1);
  rec('anon', 'select leads (keep-alive shape) -> []', '200 []', an.error ? `err ${an.error.code}` : `200 ${JSON.stringify(an.data)}`);
  const anAu = await anon.from('admin_users').select('user_id');
  rec('anon', 'admin_users denied', true, !!anAu.error);
  const anRpc = await anon.rpc('current_role_level');
  rec('anon', 'current_role_level() not executable', true, !!anRpc.error);

  // Owner endpoint flows: create viewer via endpoint, re-level, self-edit refusals, last-owner, remove.
  const ownerTok = sessions.owner.token;
  const mk = await api('/api/admin/users', 'POST', ownerTok, { email: 'rbac-created@example.test', password: PW, role: 'viewer' });
  rec('owner', 'POST /api/admin/users create viewer', 201, mk.status);
  const newId = mk.json?.user?.id;
  if (newId) created.push(newId);
  const lvl = await api('/api/admin/users', 'PATCH', ownerTok, { userId: newId, role: 'sales' });
  rec('owner', 'PATCH re-level viewer->sales', 200, lvl.status);
  const selfP = await api('/api/admin/users', 'PATCH', ownerTok, { userId: sessions.owner.id, role: 'sales' });
  rec('owner', 'PATCH own level refused', 400, selfP.status);
  const selfD = await api('/api/admin/users', 'DELETE', ownerTok, { userId: sessions.owner.id });
  rec('owner', 'DELETE self refused', 400, selfD.status);
  const dup = await api('/api/admin/users', 'POST', ownerTok, { email: TEST.sales, password: PW, role: 'viewer' });
  rec('owner', 'POST duplicate email', 409, dup.status);
  const salesPatch = await api('/api/admin/users', 'PATCH', sessions.sales.token, { userId: sessions.viewer.id, role: 'owner' });
  rec('sales', 'PATCH /api/admin/users', 403, salesPatch.status);
  const salesPost = await api('/api/admin/users', 'POST', sessions.sales.token, { email: 'x-rbac@example.test', password: PW, role: 'owner' });
  rec('sales', 'POST /api/admin/users', 403, salesPost.status);

  // Last-owner guard (DB level, service role bypasses RLS but not triggers).
  const demote = await svc.from('admin_users').update({ role: 'sales' }).eq('user_id', sessions.owner.id);
  rec('db', 'demote last owner refused by trigger', true, !!demote.error && /last owner/i.test(demote.error.message));
  const delOwner = await svc.from('admin_users').delete().eq('user_id', sessions.owner.id);
  rec('db', 'delete last owner row refused by trigger', true, !!delOwner.error && /last owner/i.test(delOwner.error.message));
  // With a second owner, demoting the first works; then restore.
  await svc.from('admin_users').update({ role: 'owner' }).eq('user_id', newId);
  const demote2 = await svc.from('admin_users').update({ role: 'sales' }).eq('user_id', sessions.owner.id);
  rec('db', 'demote owner allowed when another owner exists', true, !demote2.error);
  const restore = await svc.from('admin_users').update({ role: 'owner' }).eq('user_id', sessions.owner.id);
  rec('db', 'restore admin to owner', true, !restore.error);
  const viaApi = await api('/api/admin/users', 'DELETE', ownerTok, { userId: newId });
  rec('owner', 'DELETE created user via endpoint (second owner)', 200, viaApi.status);
  if (viaApi.status === 200) created.splice(created.indexOf(newId), 1);
  const gone = await svc.auth.admin.getUserById(newId);
  rec('owner', 'removed user login deleted', true, !gone.data?.user);
} catch (e) {
  console.error('ABORTED:', e.message);
  results.push({ who: '-', what: 'run aborted', expected: 'complete', actual: e.message, pass: false });
} finally {
  for (const id of leadIds) await svc.from('leads').delete().eq('id', id);
  for (const id of created) {
    await svc.from('admin_users').delete().eq('user_id', id);
    await svc.auth.admin.deleteUser(id);
  }
  await svc.from('saved_reports').delete().like('name', 'RBAC %');
}

for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} | ${r.who.padEnd(6)} | ${r.what} | expected ${r.expected} | got ${r.actual}`);
const passed = results.filter((r) => r.pass).length;
console.log(`\n${passed}/${results.length} passed`);
process.exit(passed === results.length && results.length > 0 ? 0 : 1);
