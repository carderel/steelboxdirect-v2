#!/usr/bin/env node
/**
 * Create the /admin dashboard OWNER in Supabase Auth and give it the 'owner' level. Idempotent.
 *
 * WHY THIS EXISTS: the schema creates no user, and the dashboard reads leads from the browser
 * under RLS. With no user, an unauthenticated select returns [] with NO error, so broken auth
 * looks exactly like "no leads yet". Run this right after the schema is applied.
 *
 * Env (all required):
 *   SUPABASE_URL               e.g. http://127.0.0.1:55421 locally, https://<ref>.supabase.co in cloud
 *   SUPABASE_SERVICE_ROLE_KEY  service role / sb_secret_ key. Server side only, never commit it.
 *   ADMIN_EMAIL
 *   ADMIN_PASSWORD
 *
 * Behaviour:
 *   - user absent  -> created with email_confirm: true (no confirmation mail needed), exit 0
 *   - user present -> password NOT changed, exit 0
 *   - either way   -> public.admin_users row set to role 'owner' (20261118000000_admin_roles.sql).
 *                     Without a row the user can sign in but RLS shows them nothing.
 *   - anything else -> message on stderr, exit 1
 *
 * Other users (Doug as 'sales', a 'viewer') are added by the owner on /admin/users, not here.
 *
 * Usage:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... ADMIN_EMAIL=... ADMIN_PASSWORD=... \
 *     node scripts/supabase-create-admin.mjs
 */
import { createClient } from '@supabase/supabase-js';

const required = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'ADMIN_EMAIL', 'ADMIN_PASSWORD'];
const missing = required.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`Missing env: ${missing.join(', ')}`);
  process.exit(1);
}

const url = process.env.SUPABASE_URL;
const email = process.env.ADMIN_EMAIL.trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;

const client = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const admin = client.auth.admin;

async function ensureOwner(userId) {
  const { error } = await client.from('admin_users').upsert({ user_id: userId, role: 'owner' }, { onConflict: 'user_id' });
  if (error) throw new Error(`could not set the owner level (is 20261118000000_admin_roles.sql applied?): ${error.message}`);
  console.log(`Level for ${email}: owner`);
}

async function findUser(target) {
  // listUsers is paginated; SBD has one or two users, but walk the pages anyway.
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const hit = data.users.find((u) => (u.email || '').toLowerCase() === target);
    if (hit) return hit;
    if (data.users.length < 200) return null;
  }
  return null;
}

try {
  const existing = await findUser(email);
  if (existing) {
    console.log(`Admin already exists: ${email} (id ${existing.id}). Password left unchanged.`);
    await ensureOwner(existing.id);
    process.exit(0);
  }

  const { data, error } = await admin.createUser({ email, password, email_confirm: true });
  if (error) {
    // Race or a list that missed it: treat "already registered" as success, anything else fails.
    if (error.code === 'email_exists' || /already (been )?registered/i.test(error.message)) {
      const again = await findUser(email);
      if (!again) throw error;
      console.log(`Admin already exists: ${email}. Password left unchanged.`);
      await ensureOwner(again.id);
      process.exit(0);
    }
    throw error;
  }
  console.log(`Created admin: ${email} (id ${data.user.id}) at ${url}`);
  await ensureOwner(data.user.id);
} catch (err) {
  console.error(`Failed against ${url}: ${err?.message || err}`);
  process.exit(1);
}
