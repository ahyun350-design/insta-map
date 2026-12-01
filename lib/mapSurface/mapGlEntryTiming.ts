/**
 * MapLibre first-paint timing epoch: map surface entry → first visible pixels.
 * Not app/webview start — admin status "첫표시" uses this clock.
 */

let entryAtMs: number | null = null;

function nowMs(): number {
  try {
    return typeof performance !== "undefined" ? performance.now() : Date.now();
  } catch {
    return Date.now();
  }
}

/** Call when the user enters the map surface that will host MapLibre (tab or expand). */
export function markMapSurfaceEntry(): void {
  entryAtMs = nowMs();
}

/** Elapsed ms since markMapSurfaceEntry(); 0 if never marked. */
export function msSinceMapSurfaceEntry(): number {
  try {
    if (entryAtMs == null) return 0;
    return Math.max(0, Math.round(nowMs() - entryAtMs));
  } catch {
    return 0;
  }
}

export function hasMapSurfaceEntry(): boolean {
  return entryAtMs != null;
}

/** Test helper */
export function resetMapSurfaceEntryForTests(): void {
  entryAtMs = null;
}
