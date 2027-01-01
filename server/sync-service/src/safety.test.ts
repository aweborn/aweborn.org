import { test, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "aw-safety-")), "t.db");
const { initDb } = await import("./persistence.js");
const { checkCreation, checkImage, parseVerdict, setClassifierForTests, setImageClassifierForTests, listFlags, chargeCheck } = await import("./safety.js");

before(() => {
  initDb();
});

test("parseVerdict reads allowed / blocked and rejects junk", () => {
  assert.deepEqual(parseVerdict('{"allowed": true, "category": "none", "suggestion": ""}'), { allowed: true });
  assert.deepEqual(parseVerdict('Sure! ```json\n{"allowed": false, "category": "ip", "suggestion": "a storm mouse"}\n```'), {
    allowed: false, category: "ip", suggestion: "a storm mouse",
  });
  assert.deepEqual(parseVerdict('{"allowed": false, "category": "weird"}'), { allowed: false, category: "other", suggestion: "" });
  assert.equal(parseVerdict("no json here"), null);
  assert.equal(parseVerdict('{"allowed": "yes"}'), null);
});

test("local blocklist blocks without calling the classifier", async () => {
  let calls = 0;
  setClassifierForTests(async () => {
    calls++;
    return { verdict: { allowed: true }, costUsd: 0.001 };
  });
  const v = await checkCreation("p1", "make", ["a big fucking rock"], "r1");
  assert.equal(v.ok, false);
  assert.equal(calls, 0);
  if (!v.ok) assert.equal(v.category, "profanity");
});

test("classifier verdicts are cached and blocks are logged", async () => {
  let calls = 0;
  setClassifierForTests(async (_ref, texts) => {
    calls++;
    return texts.some((t) => /pikachu/i.test(t))
      ? { verdict: { allowed: false, category: "ip", suggestion: "a cheerful storm-mouse of your own design" }, costUsd: 0.0004 }
      : { verdict: { allowed: true }, costUsd: 0.0004 };
  });
  const ok1 = await checkCreation("p1", "make", ["a mossy stone lantern"], "r2");
  const ok2 = await checkCreation("p1", "make", ["  A mossy stone lantern "], "r3");
  assert.ok(ok1.ok && ok2.ok);
  assert.equal(calls, 1, "second check is a cache hit");
  assert.equal(ok2.costUsd, 0, "cache hits are free");

  const bad = await checkCreation("p2", "plan", ["Pikachu statue"], "r4");
  assert.equal(bad.ok, false);
  if (!bad.ok) {
    assert.equal(bad.category, "ip");
    assert.match(bad.message, /storm-mouse/);
  }
  const flags = listFlags();
  assert.equal(flags[0].playerId, "p2");
  assert.equal(flags[0].surface, "plan");
  assert.equal(flags[0].layer, "classifier");
});

test("classifier outage refuses (fail closed) after one retry, and isn't cached", async () => {
  let calls = 0;
  setClassifierForTests(async () => (calls++, { verdict: null, costUsd: 0 }));
  const v = await checkCreation("p1", "make", ["a glass whale"], "r5");
  assert.equal(v.ok, false);
  assert.equal(calls, 2);
  if (!v.ok) assert.equal(v.category, "unavailable");
  // Back up: the same text is checked again, not served from a cached refusal
  setClassifierForTests(async () => ({ verdict: { allowed: true }, costUsd: 0 }));
  assert.ok((await checkCreation("p1", "make", ["a glass whale"], "r6")).ok);
});

test("a retry that succeeds lets the prompt through", async () => {
  let calls = 0;
  setClassifierForTests(async () => (calls++ === 0 ? { verdict: null, costUsd: 0 } : { verdict: { allowed: true }, costUsd: 0 }));
  assert.ok((await checkCreation("p1", "make", ["a copper kettle"], "r7")).ok);
});

test("chargeCheck books the classifier cost as reserve → settle", () => {
  const calls: string[] = [];
  const ledger = {
    reserve: (ref: string, est: number) => (calls.push(`reserve ${ref} ${est}`), { ok: true }),
    settle: (ref: string, mana: number) => calls.push(`settle ${ref} ${mana}`),
  };
  chargeCheck(ledger, "p1", "x", 0.0004);
  chargeCheck(ledger, "p1", "y", 0);
  assert.deepEqual(calls, ["reserve safety:x 0.04", "settle safety:x 0.04"]);
  setClassifierForTests(null);
});

test("image check: blocks and logs, fails closed after one retry, caches by image", async () => {
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==";
  let calls = 0;
  setImageClassifierForTests(async () => (calls++, { verdict: { allowed: false, category: "sexual", suggestion: "" }, costUsd: 0.001 }));
  const v = await checkImage("p1", "thumb", png, "i1");
  assert.equal(v.ok, false);
  if (!v.ok) assert.equal(v.category, "sexual");
  assert.ok(listFlags(5).some((f) => f.surface === "thumb" && f.category === "sexual"));
  await checkImage("p1", "thumb", png, "i2");
  assert.equal(calls, 1, "the same image is answered from the cache");

  calls = 0;
  setImageClassifierForTests(async () => (calls++, { verdict: null, costUsd: 0 }));
  const down = await checkImage("p1", "card-photo", png + "AA", "i3");
  assert.equal(down.ok, false);
  if (!down.ok) assert.equal(down.category, "unavailable");
  assert.equal(calls, 2);

  setImageClassifierForTests(async () => ({ verdict: { allowed: true }, costUsd: 0 }));
  assert.ok((await checkImage("p1", "thumb", png + "BB", "i4")).ok);
  setImageClassifierForTests(null);
});

// ── The rater (18+ worlds, 2026-12-23) ───────────────────────────────
const { parseRating, RATER_PROMPTS } = await import("./safety.js");

test("parseRating reads the three ratings and treats anything else as couldn't-check", () => {
  assert.deepEqual(parseRating('{"rating": "everyone", "category": "none", "suggestion": ""}'), { allowed: true, rating: "everyone" });
  assert.deepEqual(parseRating('{"rating": "adult", "category": "sexual", "suggestion": ""}'), { allowed: true, rating: "adult" });
  assert.deepEqual(parseRating('{"rating": "blocked", "category": "minor", "suggestion": "two adults by a fire"}'), { allowed: false, category: "minor", suggestion: "two adults by a fire" });
  assert.deepEqual(parseRating('{"rating": "blocked", "category": "weird"}'), { allowed: false, category: "other", suggestion: "" });
  assert.equal(parseRating('{"rating": "fine"}'), null);
  assert.equal(parseRating('{"allowed": true}'), null); // the all-ages answer shape never passes as a rating
  assert.equal(parseRating("no json"), null);
});

test("the rater's rules name every hard line", () => {
  for (const word of ["minor", "real_person", "personal_info", "harm", "hate", "ip", "extreme"]) {
    assert.match(RATER_PROMPTS.text, new RegExp(`- ${word}:`));
    assert.match(RATER_PROMPTS.image, new RegExp(`- ${word}:`));
  }
  for (const word of ["incest", "bestiality", "necrophilia", "without consent", "gratuitous gore"]) assert.match(RATER_PROMPTS.text, new RegExp(word));
  assert.deepEqual(parseRating('{"rating": "blocked", "category": "extreme", "suggestion": ""}'), { allowed: false, category: "extreme", suggestion: "" });
  assert.match(RATER_PROMPTS.image, /- photoreal:/);
  assert.match(RATER_PROMPTS.text, /under 18/);
});

test("in an 18+ world the rater rates adult content instead of refusing it, and the caller is told", async () => {
  const seen: (boolean | undefined)[] = [];
  setClassifierForTests(async (_ref, texts, _rid, adult) => {
    seen.push(adult);
    if (!adult) return { verdict: { allowed: false, category: "sexual", suggestion: "" }, costUsd: 0.0001 };
    return { verdict: /lovers/.test(texts.join(" ")) ? { allowed: true, rating: "adult" } : { allowed: true, rating: "everyone" }, costUsd: 0.0001 };
  });
  const adult = await checkCreation("p1", "lore", ["two lovers undress by the fire"], "r-adult-1", { adult: true });
  assert.deepEqual(adult, { ok: true, rating: "adult", costUsd: 0.0001 });
  const plain = await checkCreation("p1", "lore", ["a lantern on a hill"], "r-adult-2", { adult: true });
  assert.equal(plain.ok && plain.rating, "everyone");
  // The same words outside an 18+ world are still refused: the two answers don't share a cache
  const everyone = await checkCreation("p1", "lore", ["two lovers undress by the fire"], "r-adult-3");
  assert.equal(everyone.ok, false);
  assert.deepEqual(seen, [true, true, false]);
  // ...and a pass outside an 18+ world is always "everyone"
  setClassifierForTests(async () => ({ verdict: { allowed: true, rating: "adult" }, costUsd: 0 }));
  const never = await checkCreation("p1", "lore", ["anything at all"], "r-adult-4");
  assert.equal(never.ok && never.rating, "everyone");
});

test("the hard lines are refused in an 18+ world too, and flagged for review", async () => {
  setClassifierForTests(async () => ({ verdict: { allowed: false, category: "minor", suggestion: "" }, costUsd: 0 }));
  const before = listFlags(500).length;
  const v = await checkCreation("p2", "mind", ["(a hard-line ask)"], "r-hard-1", { adult: true });
  assert.equal(v.ok, false);
  assert.equal(!v.ok && v.category, "minor");
  assert.match(!v.ok ? v.message : "", /under 18/);
  const flags = listFlags(500);
  assert.equal(flags.length, before + 1);
  assert.equal(flags[0].category, "minor");
});

test("the rater fails closed, and the all-ages word list doesn't apply in an 18+ world", async () => {
  let calls = 0;
  setClassifierForTests(async () => (calls++, { verdict: null, costUsd: 0 }));
  const down = await checkCreation("p3", "lore", ["something the rater can't read"], "r-down-1", { adult: true });
  assert.equal(!down.ok && down.category, "unavailable");
  assert.equal(calls, 2);
  // A word the all-ages list masks reaches the rater here instead of being refused locally
  calls = 0;
  setClassifierForTests(async () => (calls++, { verdict: { allowed: true, rating: "adult" }, costUsd: 0 }));
  const { maskProfanity } = await import("../../../shared/chat.js");
  const rude = ["damn", "shit", "fuck"].find((w) => maskProfanity(w) !== w);
  if (rude) {
    const v = await checkCreation("p3", "lore", [`well ${rude}`], "r-rude-1", { adult: true });
    assert.equal(v.ok && v.rating, "adult");
    assert.equal(calls, 1);
  }
});

test("images are rated the same way in an 18+ world", async () => {
  const img = "data:image/png;base64,AAAA";
  setImageClassifierForTests(async (_ref, _url, _rid, adult) => ({ verdict: adult ? { allowed: true, rating: "adult" } : { allowed: false, category: "sexual", suggestion: "" }, costUsd: 0 }));
  const a = await checkImage("p4", "out:image", img, "r-img-1", { adult: true });
  assert.equal(a.ok && a.rating, "adult");
  const e = await checkImage("p4", "out:image", img, "r-img-2");
  assert.equal(e.ok, false);
  setImageClassifierForTests(async () => ({ verdict: { allowed: false, category: "photoreal", suggestion: "" }, costUsd: 0 }));
  const p = await checkImage("p4", "out:image", "data:image/png;base64,BBBB", "r-img-3", { adult: true });
  assert.equal(!p.ok && p.category, "photoreal");
});
