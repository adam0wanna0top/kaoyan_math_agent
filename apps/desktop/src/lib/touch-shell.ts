/**
 * True when this renderer runs inside the iPad app (the web bridge in
 * `web-bridge/install.ts` sets `window.piDesktop.touchShell`). Desktop-only
 * affordances — global shortcuts, the plugin launcher — are hidden there.
 */
export function isTouchShell(): boolean {
  if (typeof window === "undefined") return false;
  return (window as unknown as { piDesktop?: { touchShell?: unknown } }).piDesktop?.touchShell === true;
}
