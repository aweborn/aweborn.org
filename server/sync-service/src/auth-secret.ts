/**
 * Replacing BETTER_AUTH_SECRET without signing anyone out.
 *
 * Better Auth signs the session cookie with one secret and has no fallback, so
 * a plain swap refuses every cookie, and an anonymous player (whose cookie is
 * their only way in) is gone for good. While BETTER_AUTH_SECRET_PREVIOUS is
 * set, a session cookie signed with the old secret is accepted once more and
 * signed again with the new one, here and in the browser.
 *
 * Why the old secret is safe to keep for this, even if someone else has it: the cookie holds
 * a random session token that must still exist in the database. A signature
 * alone gets nobody in. Nothing else (email tokens, OAuth state) accepts the
 * old secret. If `session.cookieCache` is ever turned on, this still holds:
 * only the session token cookie is translated.
 *
 * Rotate with `infra/set-secret.sh rotate-auth` (CONFIG.md).
 */

import { createHmac, timingSafeEqual } from "node:crypto";

const sign = (value: string, secret: string) => createHmac("sha256", secret).update(value).digest("base64");

function signedWith(value: string, signature: string, secret: string): boolean {
  const want = Buffer.from(sign(value, secret));
  const got = Buffer.from(signature);
  return want.length === got.length && timingSafeEqual(want, got);
}

/**
 * The Cookie header with an old-secret `name` cookie signed again, plus that
 * cookie's new value; or null when there is nothing to change.
 */
export function resignSessionCookie(
  header: string | undefined, name: string, secret: string, previous: string,
): { header: string; value: string } | null {
  if (!header || !previous || previous === secret) return null;
  let value: string | null = null;
  const parts = header.split(";").map((part) => {
    const eq = part.indexOf("=");
    if (eq < 0 || part.slice(0, eq).trim() !== name) return part;
    let raw: string;
    try {
      raw = decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      return part;
    }
    const dot = raw.lastIndexOf(".");
    if (dot < 1) return part;
    const token = raw.slice(0, dot);
    if (!signedWith(token, raw.slice(dot + 1), previous)) return part;
    value = encodeURIComponent(`${token}.${sign(token, secret)}`);
    return `${part.slice(0, eq)}=${value}`;
  });
  return value === null ? null : { header: parts.join(";"), value };
}
