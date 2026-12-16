#!/bin/sh
# Assemble KaoyanMath/nodejs-project: what the embedded Node runs on iPad.
#
#   mobile-main.mjs, *-shim.mjs          the mobile host (apps/ipad/mobile-host)
#   desktop-main/                        PI-Desktop's built main process (apps/desktop/out/main)
#   resources/agent-runtime/             agent-runtime sidecar bundle
#   resources/{gen-ui,skills,models.dev} desktop resources the main process reads
#   resources/bin/pi-desktop-host-core   marker; host-core itself is linked into the app
#
# Build the inputs first:
#   pnpm --filter "@pi-desktop/desktop^..." build
#   (cd apps/desktop && pnpm exec electron-vite build)
#   pnpm --filter @pi-desktop/agent-runtime bundle
set -e
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
OUT="$ROOT/apps/ipad/KaoyanMath/nodejs-project"
MAIN="$ROOT/apps/desktop/out/main"
SIDECAR="$ROOT/packages/agent-runtime/dist-bundle"
for need in "$MAIN/index.js" "$SIDECAR/sidecar.js"; do
  [ -f "$need" ] || { echo "missing $need (see the build steps at the top of this script)" >&2; exit 1; }
done

rm -rf "$OUT"
mkdir -p "$OUT/resources/bin"
cp "$ROOT/apps/ipad/mobile-host/mobile-main.mjs" "$ROOT/apps/ipad/mobile-host/electron-shim.mjs" "$ROOT/apps/ipad/mobile-host/updater-shim.mjs" "$OUT/"
printf '{ "private": true, "type": "module" }\n' > "$OUT/package.json"
cp -R "$MAIN" "$OUT/desktop-main"
cp -R "$SIDECAR" "$OUT/resources/agent-runtime"
for dir in gen-ui skills models.dev; do
  cp -R "$ROOT/apps/desktop/resources/$dir" "$OUT/resources/$dir"
done
printf 'host-core runs in-process (host-core-ffi)\n' > "$OUT/resources/bin/pi-desktop-host-core"
du -sh "$OUT"
