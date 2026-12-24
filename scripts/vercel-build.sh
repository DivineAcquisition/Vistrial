#!/bin/sh
# Vercel build: push Convex functions, then build Next.js against that deployment.
#
# The Convex CLI only reads CONVEX_DEPLOY_KEY. Production keeps its key in
# CONVEX_PROD_DEPLOY_KEY, which is also exposed to previews, so it is used only
# when Vercel is building production. Previews must never deploy to prod.
set -eu

# The team's development site (docs/engineering-os/development-site.md): one preview branch whose settings name the
# shared development deployment. It only draws what is there. It never pushes functions or copies secrets, and no
# production build can take this path.
if [ "${VERCEL_ENV:-}" = "preview" ] && [ "${ENGINEERING_OS:-}" = "development" ] && [ -n "${ENGINEERING_OS_DEPLOYMENT:-}" ]; then
  case "${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:-}" in
    pk_test_*) ;;
    *)
      echo "The development site needs the development sign-in key (pk_test_)." >&2
      exit 1
      ;;
  esac
  echo "Development site: building against $ENGINEERING_OS_DEPLOYMENT, without deploying to it."
  NEXT_PUBLIC_CONVEX_URL="$ENGINEERING_OS_DEPLOYMENT" exec npm run build
fi

if [ "${VERCEL_ENV:-}" = "production" ] && [ -z "${CONVEX_DEPLOY_KEY:-}" ]; then
  CONVEX_DEPLOY_KEY="${CONVEX_PROD_DEPLOY_KEY:-}"
fi

if [ -z "${CONVEX_DEPLOY_KEY:-}" ]; then
  echo "No Convex deploy key for VERCEL_ENV=${VERCEL_ENV:-unset}." >&2
  echo "Set CONVEX_DEPLOY_KEY (or CONVEX_PROD_DEPLOY_KEY for production) in Vercel." >&2
  exit 1
fi

if [ "${VERCEL_ENV:-}" = "production" ]; then
  case "$CONVEX_DEPLOY_KEY" in
    prod:*) ;;
    *)
      echo "The production build has a Convex deploy key that is not a prod: key." >&2
      exit 1
      ;;
  esac
fi

export CONVEX_DEPLOY_KEY

# Form secrets live in Vercel only. Copy them to the Convex deployment this build
# targets, so the two sides always agree. Values go over stdin, not argv.
for name in PUBLIC_FORM_SECRET RESEND_API_KEY FORM_ALERT_TO; do
  value="$(printenv "$name" || true)"
  if [ -n "$value" ]; then
    if printf '%s' "$value" | npx convex env set "$name" >/dev/null 2>&1; then
      echo "Synced $name to Convex."
    else
      echo "Could not sync $name to Convex." >&2
    fi
  else
    echo "$name is not set in Vercel; skipping." >&2
  fi
done

exec npx convex deploy --cmd 'npm run build' --cmd-url-env-var-name NEXT_PUBLIC_CONVEX_URL
