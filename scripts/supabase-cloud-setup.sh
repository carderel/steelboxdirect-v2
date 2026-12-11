#!/usr/bin/env bash
# =============================================================================================
# Steel Box Direct: stand up the lead CRM on a NEW cloud Supabase project in one run.
# Runbook (read it first): docs/supabase-setup.md
#
#   Cloud:      SUPABASE_PROJECT_REF=abcdefghijklmnopqrst \
#               SUPABASE_DB_PASSWORD='...' \
#               ADMIN_EMAIL='...' ADMIN_PASSWORD='...' \
#               bash scripts/supabase-cloud-setup.sh
#
#   Rehearsal:  ADMIN_EMAIL=... ADMIN_PASSWORD=... bash scripts/supabase-cloud-setup.sh --local-rehearsal
#               (runs every step that does not need the cloud against the local stack)
#
# Needs: `npx supabase@3.2.0 login` done once (or SUPABASE_ACCESS_TOKEN exported), node, curl.
# Does:  link -> db push (both migrations) -> fetch API keys -> create admin -> verify -> print
#        the remaining manual steps. It NEVER touches Cloudflare or GitHub; it prints those.
# Keys:  written to supabase/.temp/cloud-keys.env (chmod 600, gitignored by supabase/.gitignore).
#        Nothing secret is echoed to the terminal.
# =============================================================================================
set -euo pipefail

SUPABASE_CLI_VERSION="3.2.0"   # pinned; also used in docs/supabase-setup.md
REPO="carderel/steelboxdirect-v2"
SITE="https://steelboxdirect.com"

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
KEYS_FILE="$ROOT/supabase/.temp/cloud-keys.env"
MODE="cloud"
[ "${1:-}" = "--local-rehearsal" ] && MODE="local"

say()  { printf '\n\033[1m== %s\033[0m\n' "$*"; }
ok()   { printf '   OK   %s\n' "$*"; }
die()  { printf '\n   FAIL %s\n' "$*" >&2; exit 1; }

need() { for v in "$@"; do [ -n "${!v:-}" ] || die "missing env var: $v (see docs/supabase-setup.md)"; done; }

# The repo-root .env has a stray line the Supabase CLI refuses to parse (the app tolerates it).
# So the CLI runs from a throwaway directory whose supabase/ is a symlink to the real one.
# Migrations, config.toml and .temp/ (link state) are all read and written in the real folder.
WORKDIR="$(mktemp -d)"
trap 'rm -rf "$WORKDIR"' EXIT
ln -s "$ROOT/supabase" "$WORKDIR/supabase"
sb() { (cd "$WORKDIR" && npx -y "supabase@${SUPABASE_CLI_VERSION}" "$@"); }

need ADMIN_EMAIL ADMIN_PASSWORD
[ "${#ADMIN_PASSWORD}" -ge 12 ] || die "ADMIN_PASSWORD must be at least 12 characters"
mkdir -p "$ROOT/supabase/.temp"

# ---------------------------------------------------------------------------------------------
if [ "$MODE" = "cloud" ]; then
  need SUPABASE_PROJECT_REF SUPABASE_DB_PASSWORD
  REF="$SUPABASE_PROJECT_REF"
  [[ "$REF" =~ ^[a-z]{20}$ ]] || die "SUPABASE_PROJECT_REF should be the 20-letter ref from the project URL"
  API_URL="https://${REF}.supabase.co"

  say "1/6 Check the new project resolves (a deleted project has NO DNS record)"
  resolved="$(dig +short "${REF}.supabase.co" @8.8.8.8 2>/dev/null || true)"
  [ -n "$resolved" ] || die "${REF}.supabase.co does not resolve. Wrong ref, or the project is still provisioning."
  ok "${REF}.supabase.co resolves"

  say "2/6 Link"
  sb link --project-ref "$REF" --yes
  ok "linked to $REF"

  say "3/6 Push migrations (dry run first, then for real)"
  sb db push --remote --password "$SUPABASE_DB_PASSWORD" --dry-run
  sb db push --remote --password "$SUPABASE_DB_PASSWORD" --yes
  ok "migrations applied (schema + 2026-09-21 addendum)"

  say "4/6 Fetch API keys into $KEYS_FILE"
  if [ -n "${SUPABASE_PUBLISHABLE_KEY:-}" ] && [ -n "${SUPABASE_SECRET_KEY:-}" ]; then
    PUB="$SUPABASE_PUBLISHABLE_KEY"; SEC="$SUPABASE_SECRET_KEY"
    ok "using keys supplied in env"
  else
    keys_json="$(sb projects api-keys --remote="$REF" --reveal -o json)"
    # Prefer the new sb_publishable_/sb_secret_ keys (what production used on 2026-09-21); fall back
    # to the legacy anon/service_role JWTs. Tolerates the list being wrapped in an object.
    read -r PUB SEC < <(printf '%s' "$keys_json" | node -e '
      const raw = JSON.parse(require("fs").readFileSync(0, "utf8"));
      const list = Array.isArray(raw) ? raw : (Object.values(raw).find(Array.isArray) || []);
      const key = (k) => k.api_key || k.apiKey || k.key || "";
      const pick = (...tests) => { for (const t of tests) { const k = list.find(t); if (k && key(k)) return key(k); } return ""; };
      const pub = pick(k => k.type === "publishable", k => k.name === "anon");
      const sec = pick(k => k.type === "secret", k => k.name === "service_role");
      if (!pub || !sec) { console.error("could not find publishable+secret keys in api-keys output"); process.exit(1); }
      console.log(pub + " " + sec);') || true
    [ -n "${PUB:-}" ] && [ -n "${SEC:-}" ] || die "could not read keys. Export SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY from the dashboard (Settings > API Keys) and rerun."
    ok "keys fetched"
  fi
else
  say "LOCAL REHEARSAL (no cloud calls; the stack must be running: npx supabase@${SUPABASE_CLI_VERSION} start)"
  REF="local"
  status_env="$(sb status -o env 2>/dev/null)" || die "local stack not running"
  API_URL="$(printf '%s\n' "$status_env" | sed -n 's/^API_URL="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p')"
  PUB="$(printf '%s\n' "$status_env" | sed -n 's/^PUBLISHABLE_KEY="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p')"
  SEC="$(printf '%s\n' "$status_env" | sed -n 's/^SECRET_KEY="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p')"
  [ -n "$API_URL" ] && [ -n "$PUB" ] && [ -n "$SEC" ] || die "could not read local status"
  say "1-3/6 Migrations: local db push (no-op when db reset already applied them)"
  sb db push --yes
  KEYS_FILE="$ROOT/supabase/.temp/local-keys.env"
fi

umask 077
cat > "$KEYS_FILE" <<EOF
# Written by scripts/supabase-cloud-setup.sh ($MODE) on $(date -u +%Y-%m-%dT%H:%M:%SZ). NEVER COMMIT.
PUBLIC_SUPABASE_URL=$API_URL
PUBLIC_SUPABASE_ANON_KEY=$PUB
SUPABASE_SERVICE_ROLE_KEY=$SEC
EOF
chmod 600 "$KEYS_FILE"
ok "keys written to $KEYS_FILE (mode 600)"

# ---------------------------------------------------------------------------------------------
say "5/6 Admin user"
SUPABASE_URL="$API_URL" SUPABASE_SERVICE_ROLE_KEY="$SEC" \
  node "$ROOT/scripts/supabase-create-admin.mjs"

# ---------------------------------------------------------------------------------------------
say "6/6 Verify"
fail=0
check() { # name, expected http code, expected body regex, curl args...
  local name="$1" want_code="$2" want_body="$3"; shift 3
  local out code body
  out="$(curl -sS -w '\n%{http_code}' "$@")" || { printf '   FAIL %s (curl error)\n' "$name"; fail=1; return; }
  code="${out##*$'\n'}"; body="${out%$'\n'*}"
  if [ "$code" = "$want_code" ] && [[ "$body" =~ $want_body ]]; then ok "$name (HTTP $code)"
  else printf '   FAIL %s: HTTP %s %s\n' "$name" "$code" "${body:0:200}"; fail=1; fi
}
check "anon read of leads returns [] (RLS) and keepalive query works" 200 '^\[\]$' \
  "$API_URL/rest/v1/leads?select=id&limit=1" -H "apikey: $PUB"
check "anon blocked from lead_status_history" 401 '42501' \
  "$API_URL/rest/v1/lead_status_history" -H "apikey: $PUB"
check "lead_summary view is gone (addendum FIX 3)" 404 'lead_summary' \
  "$API_URL/rest/v1/lead_summary" -H "apikey: $PUB"
check "anon blocked from admin_users (roles)" 401 '42501' \
  "$API_URL/rest/v1/admin_users" -H "apikey: $PUB"
check "at least one owner exists (create-admin set it)" 200 '"role":"owner"' \
  "$API_URL/rest/v1/admin_users?select=role&role=eq.owner&limit=1" -H "apikey: $SEC" -H "Authorization: Bearer $SEC"
# Addendum FIX 1 (wind_water_tight) and FIX 2 (trigger) are NOT checked here on purpose: on an empty
# table any read-only probe passes whether or not they landed. Step E's real lead is that test.

# Signups MUST be off. Since 20261118000000_admin_roles.sql a signed-up user with no admin_users row
# sees nothing, but there is no reason to let strangers create logins. Read-only check, creates nothing.
signup="$(curl -sS "$API_URL/auth/v1/settings" -H "apikey: $PUB" | node -pe 'JSON.parse(require("fs").readFileSync(0)).disable_signup')"
if [ "$signup" = "true" ]; then ok "public signups are disabled"
else printf '   FAIL public signups are ENABLED. Strangers could create logins (they get no access level, but turn it off).\n        Dashboard > Authentication > Sign In / Providers > turn OFF "Allow new users to sign up", then rerun.\n'; fail=1; fi

[ "$MODE" = "local" ] && { [ "$fail" = 0 ] && say "Local rehearsal passed." || die "local rehearsal had failures"; exit 0; }

# ---------------------------------------------------------------------------------------------
cat <<EOF

=============================================================================================
 DATABASE READY on $API_URL$( [ "$fail" = 0 ] && echo "" || echo "   (BUT A CHECK ABOVE FAILED, fix it first)")
 Remaining steps. Keys are in: $KEYS_FILE
=============================================================================================

 A. Supabase dashboard, Authentication > URL Configuration
      Site URL:      $SITE
      Redirect URLs: $SITE/admin/reset
    (/admin/login sends password reset links there.)

 B. Cloudflare Pages > steelboxdirect project > Settings > Variables and Secrets > Production.
    Same three names as the 2026-09-21 restore; overwrite the old values:
      PUBLIC_SUPABASE_URL        = $API_URL
      PUBLIC_SUPABASE_ANON_KEY   = (PUBLIC_SUPABASE_ANON_KEY in the keys file)
      SUPABASE_SERVICE_ROLE_KEY  = (SUPABASE_SERVICE_ROLE_KEY in the keys file)  type: Secret
    PUBLIC_* values are baked in at BUILD time, so they only take effect after step D.

 C. Rotate the two GitHub secrets the keep-alive uses (gh must be on carderel):
      gh auth switch --user carderel
      set -a; . "$KEYS_FILE"; set +a
      gh secret set SUPABASE_URL      -R $REPO --body "\$PUBLIC_SUPABASE_URL"
      gh secret set SUPABASE_ANON_KEY -R $REPO --body "\$PUBLIC_SUPABASE_ANON_KEY"
      gh workflow run "Supabase keep-alive" -R $REPO
      gh run list --workflow "Supabase keep-alive" -R $REPO --limit 1   # must be success

 D. Redeploy: Cloudflare Pages > Deployments > latest production > Retry deployment
    (or push any commit). Wait for it to finish.

 E. Production test lead. Doug gets a real seller email, so tell him first.
      curl -sS -X POST $SITE/api/submit-quote -H 'Content-Type: application/json' \\
        -H 'Origin: $SITE' --data '{"name":"TEST - ignore (CRM restore)","email":"crm-restore-test@example.com","phone":"513-555-0100","size_preference":"20ft","condition_preference":"wind_water_tight","primary_use":"Storage","delivery_zip":"45202","site_access":"easy","timeline":"1_3_months","quantity":"1","receive_method":"delivery"}'
    The response MUST contain "saved":true. "success":true alone proves nothing.

 F. Log in at $SITE/admin/login as $ADMIN_EMAIL and confirm the TEST lead is listed.
    Then delete it:
      set -a; . "$KEYS_FILE"; set +a
      curl -sS -X DELETE "\$PUBLIC_SUPABASE_URL/rest/v1/leads?email=eq.crm-restore-test@example.com" \\
        -H "apikey: \$SUPABASE_SERVICE_ROLE_KEY" -H "Authorization: Bearer \$SUPABASE_SERVICE_ROLE_KEY"

 G. Add Doug: $SITE/admin/users (owner only) > Add a user > his email, a temporary password
    (12+ characters), Level = Sales. Give him the password privately; he can change it with
    "Forgot password" on the login page. $ADMIN_EMAIL is already the owner.
=============================================================================================
EOF
exit "$fail"
