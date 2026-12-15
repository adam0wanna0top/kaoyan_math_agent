#!/bin/sh
# Copy the static web build of the PI-Desktop renderer into the iPad app.
# Build it first:  (cd apps/desktop && pnpm exec vite build --config vite.web.config.ts)
set -e
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
rm -rf "$ROOT/apps/ipad/KaoyanMath/web"
cp -R "$ROOT/apps/desktop/dist-web" "$ROOT/apps/ipad/KaoyanMath/web"
