#!/usr/bin/env bash
# Post-deployment verification. Usage: deploy/scripts/verify-deployment.sh https://natureblends.in
# Optional env: EXPECT_SHA (waits until /api/health reports this version), TIMEOUT (seconds, default 900)
set -uo pipefail
SITE="${1:?usage: verify-deployment.sh <https://site>}"
TIMEOUT="${TIMEOUT:-900}"
fail=0
pass() { printf '  \033[32mPASS\033[0m %s\n' "$1"; }
bad()  { printf '  \033[31mFAIL\033[0m %s\n' "$1"; fail=1; }

if [ -n "${EXPECT_SHA:-}" ]; then
  echo "Waiting up to ${TIMEOUT}s for ${SITE} to report version ${EXPECT_SHA:0:7}…"
  end=$((SECONDS + TIMEOUT))
  until curl -fsS "$SITE/api/health" | grep -q "${EXPECT_SHA:0:7}"; do
    [ $SECONDS -ge $end ] && { echo "Timed out waiting for the new version (set APP_VERSION from the build or check Hostinger build logs)."; break; }
    sleep 15
  done
fi

echo "Verifying $SITE"
code=$(curl -s -o /dev/null -w '%{http_code}' "$SITE/api/health"); [ "$code" = 200 ] && pass "liveness /api/health" || bad "liveness /api/health ($code)"
if [ "$code" = 503 ]; then
  echo "  HINT: a 503 right after a Hostinger deploy usually means the platform skipped 'Stopping processes from the"
  echo "        previous version'. hPanel → Websites → $(echo "$SITE" | sed -E 's#https?://##') → Node.js → Restart, then re-run this check."
fi
body=$(curl -s "$SITE/api/health/ready"); echo "$body" | grep -q '"status":"ok"' && pass "readiness (database, migrations, storage)" || bad "readiness: $body"
host=$(echo "$SITE" | sed -E 's#https?://([^/]+).*#\1#')
if [[ "$SITE" == https://* ]]; then
  exp=$(echo | openssl s_client -servername "$host" -connect "$host:443" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)
  [ -n "$exp" ] && pass "TLS certificate valid until $exp" || bad "TLS certificate could not be read"
  hsts=$(curl -sI "$SITE/" | grep -i strict-transport-security); [ -n "$hsts" ] && pass "HSTS header present" || bad "HSTS header missing"
  redirect=$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' "http://$host/"); [[ "$redirect" == 30* ]] && pass "HTTP → HTTPS redirect ($redirect)" || bad "HTTP does not redirect to HTTPS ($redirect)"
fi
curl -fs "$SITE/" | grep -q '<div id="root">' && pass "homepage HTML served" || bad "homepage HTML"
n=$(curl -fs "$SITE/api/products?pageSize=48" | grep -o '"slug"' | wc -l); [ "$n" -ge 1 ] && pass "catalogue API returns $n products" || bad "catalogue API"
curl -fs "$SITE/product/hanging-car-diffuser" | grep -q 'application/ld+json' && pass "product page has structured data" || bad "product page SEO head"
img=$(curl -s -o /dev/null -w '%{http_code} %{content_type}' "$SITE/uploads/products/nandini-sacred-dhoop-sq600.webp"); [[ "$img" == "200 image/webp"* ]] && pass "product images served from persistent storage" || bad "product image ($img)"
curl -fs "$SITE/sitemap.xml" | grep -q '<urlset' && pass "sitemap.xml" || bad "sitemap.xml"
robots=$(curl -fs "$SITE/robots.txt")
if echo "$robots" | grep -qx 'Disallow: /'; then pass "robots.txt (staging: whole site noindex)"
elif echo "$robots" | grep -q 'Disallow: /admin'; then pass "robots.txt"
else bad "robots.txt"; fi
code=$(curl -s -o /dev/null -w '%{http_code}' "$SITE/api/admin/products"); [ "$code" = 401 ] && pass "admin API rejects anonymous access" || bad "admin API returned $code to an anonymous request"
exit $fail
