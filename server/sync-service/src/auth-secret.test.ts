/** Replacing BETTER_AUTH_SECRET: anonymous players keep their session, and a leaked secret opens nothing. */
import { test } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { initAuth, renewSessionCookie, getRawSession, type Auth } from "./auth.js";

const OLD = "old-secret-old-secret-old-secret-old-1";
const NEW = "new-secret-new-secret-new-secret-new-2";

async function boot(db: Database.Database, secret: string, previous?: string): Promise<Auth> {
  process.env.BETTER_AUTH_SECRET = secret;
  if (previous) process.env.BETTER_AUTH_SECRET_PREVIOUS = previous;
  else delete process.env.BETTER_AUTH_SECRET_PREVIOUS;
  return (await initAuth(db))!;
}
const who = (auth: Auth, cookie: string) => getRawSession(auth, new Headers({ cookie }));

async function newPlayer(auth: Auth) {
  const res = await auth.api.signInAnonymous({ asResponse: true });
  const cookie = res.headers.getSetCookie().find((c) => c.includes("session_token="))!.split(";")[0];
  return { cookie, session: (await who(auth, cookie))! };
}

test("an anonymous player survives a new secret, and the browser gets a cookie that no longer needs the old one", async () => {
  const db = new Database(":memory:");
  const { cookie, session } = await newPlayer(await boot(db, OLD));
  assert.ok(session.playerId);

  const plain = await boot(db, NEW);
  assert.equal(await who(plain, cookie), null, "without the old secret the player is locked out");

  const auth = await boot(db, NEW, OLD);
  const headers: { cookie?: string } = { cookie: `aw_tz=300; ${cookie}` };
  const setCookie = await renewSessionCookie(auth, headers);
  assert.deepEqual(await who(auth, headers.cookie!), session);
  assert.match(headers.cookie!, /^aw_tz=300; /);
  assert.match(setCookie!, /HttpOnly/i);
  assert.match(setCookie!, /Max-Age=31536000/);

  const after = await boot(db, NEW);
  assert.deepEqual(await who(after, setCookie!.split(";")[0]), session);
});

test("someone holding only the old secret gets in nowhere", async () => {
  const db = new Database(":memory:");
  const { cookie } = await newPlayer(await boot(db, OLD));
  const { createHmac } = await import("node:crypto");
  const auth = await boot(db, NEW, OLD);
  const name = cookie.slice(0, cookie.indexOf("="));
  const guess = "a".repeat(32);
  const forged = { cookie: `${name}=${encodeURIComponent(`${guess}.${createHmac("sha256", OLD).update(guess).digest("base64")}`)}` };
  await renewSessionCookie(auth, forged);
  assert.equal(await who(auth, forged.cookie), null);
});

test("cookies signed with the new secret, a bad signature, or nothing at all are left alone", async () => {
  const db = new Database(":memory:");
  const auth = await boot(db, NEW, OLD);
  const { cookie } = await newPlayer(auth);
  for (const c of [cookie, `${cookie.split("=")[0]}=token.bad`, `${cookie.split("=")[0]}=%E0%A4%A`, "aw_tz=300", undefined]) {
    const headers = { cookie: c };
    assert.equal(await renewSessionCookie(auth, headers), null);
    assert.equal(headers.cookie, c);
  }
});
