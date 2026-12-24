/**
 * 18+ files, client side (server: sync-service `adult-files.ts`, `creations.ts → handleAdultAssets`).
 *
 * A picture or a sound made as 18+ has no public address. The server marks the placed object
 * `adult`, and this module turns that into the one address that serves it:
 *
 *   <sync>/assets/adult/<file>?p=<pass>
 *
 * The pass is a short-lived random token the server hands to a player its adult gate allows
 * (the 18+ switch, plus a place or an age check: `GET /api/player/adult-pass`). One pass opens
 * every 18+ file, so a world full of pictures asks for it once. The server asks the gate again
 * on every file, so turning the switch off shuts them at once whatever pass is still around.
 *
 * Nothing here keeps a copy: the files come marked "private, no-store", the service worker
 * leaves `/assets/adult/` alone (public/sw.js), and phones pass nothing between them in an
 * 18+ world (peerAssets.ts).
 */
import { AUTH_URL } from "./player";

/** Ask again this long before a pass runs out, so a file request never carries a dead one. */
const MARGIN_MS = 45_000;
/** After a refusal, don't ask again for this long (a world's worth of pictures would each ask). */
const REFUSED_MS = 20_000;

let current: { pass: string; expiresAt: number } | null = null;
let asking: Promise<string | null> | null = null;
let refusedUntil = 0;

/** Files this device knows are 18+ before the server's mark on the object arrives (its own makings). */
const known = new Set<string>();

/** A finished making came back as an 18+ file (CreatePanel): load it through the gate from the first frame. */
export function noteAdultFile(file: string): void {
  known.add(file);
}

/** Is this placed object's file an 18+ file? The server's mark, or this device's own making. */
export function isAdultFile(obj: { asset?: string; adult?: boolean }): boolean {
  return obj.adult === true || (!!obj.asset && known.has(obj.asset));
}

/** A live pass for 18+ files, or null when the adult gate doesn't allow this player from here. */
export function adultPass(): Promise<string | null> {
  const now = Date.now();
  if (current && current.expiresAt - now > MARGIN_MS) return Promise.resolve(current.pass);
  if (now < refusedUntil) return Promise.resolve(null);
  asking ??= fetch(`${AUTH_URL}/api/player/adult-pass`, { credentials: "include" })
    .then(async (res) => {
      const body = res.ok ? ((await res.json().catch(() => null)) as { pass?: unknown; expiresAt?: unknown } | null) : null;
      if (typeof body?.pass !== "string" || typeof body.expiresAt !== "number") {
        current = null;
        refusedUntil = Date.now() + REFUSED_MS;
        return null;
      }
      current = { pass: body.pass, expiresAt: body.expiresAt };
      return current.pass;
    })
    .catch(() => null)
    .finally(() => {
      asking = null;
    });
  return asking;
}

/** The switch went off, or the player changed: whatever pass this device holds is dropped. */
export function forgetAdultPass(): void {
  current = null;
  refusedUntil = 0;
}

/**
 * Where a placed object's file is loaded from. An everyone file: its public address, at once.
 * An 18+ file: through the gate, or null when this player isn't allowed (nothing is asked for).
 */
export async function fileUrl(obj: { asset?: string; adult?: boolean }): Promise<string | null> {
  if (!obj.asset) return null;
  if (!isAdultFile(obj)) return `${AUTH_URL}/assets/${obj.asset}`;
  const pass = await adultPass();
  return pass ? `${AUTH_URL}/assets/adult/${obj.asset}?p=${encodeURIComponent(pass)}` : null;
}
