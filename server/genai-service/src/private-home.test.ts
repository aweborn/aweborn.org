// The private home for 18+ files (library.ts, 2026-12-23): born private, taken private,
// never on a public shelf or path. Disk only here (no bucket); the bucket keys are checked by name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import {
  initLibrary, addMedia, backfill, listLibrary, listUnrated, rateAsset, ratingOf,
  isPrivate, keysOf, localPath, makePrivate, openPrivate, privateDir, removeAsset, purgeAsset, PRIVATE_PREFIX,
} from "./library.js";

function fresh() {
  const dir = mkdtempSync(join(tmpdir(), "aw-private-"));
  const db = new DatabaseSync(":memory:");
  initLibrary(db);
  return { dir, db };
}
/** Write bytes where a maker would: the private home for an 18+ job, beside the public files otherwise. */
function make(dir: string, text: string, ext: string, adult: boolean): string {
  const buf = Buffer.from(text);
  const file = `${createHash("sha256").update(buf).digest("hex")}.${ext}`;
  writeFileSync(join(adult ? privateDir(dir) : dir, file), buf);
  return file;
}
const entry = (file: string, kind = "image") => ({ file, kind, prompt: "a test", provider: "test", jobId: `j-${file.slice(0, 6)}`, ref: `r-${file.slice(0, 6)}`, creator: "p1" });
const privateOf = (db: DatabaseSync, file: string) => (db.prepare("SELECT private FROM library WHERE file = ?").get(file) as { private: number } | undefined)?.private;

test("a file made as 18+ is private from its first row: in the private home, off every shelf, whatever it is rated", async () => {
  const { dir, db } = fresh();
  const file = make(dir, "an 18+ picture", "webp", true);
  await addMedia(db, dir, entry(file), { adult: true });
  assert.equal(privateOf(db, file), 1);
  assert.equal(isPrivate(db, file), true);
  assert.equal(ratingOf(db, file), "unrated");
  assert.ok(existsSync(join(dir, PRIVATE_PREFIX, file)));
  assert.ok(!existsSync(join(dir, file)), "never beside the public files");
  assert.equal(localPath(dir, file, 1), join(dir, PRIVATE_PREFIX, file));
  // The output check finds it, and is told it is an 18+ file
  assert.deepEqual(listUnrated(db, 10).map((a) => [a.file, a.private]), [[file, 1]]);
  // No rating puts it on a shelf, not even a mistaken "everyone" by an admin
  assert.equal(rateAsset(db, file.slice(0, 64), "adult"), "adult");
  assert.deepEqual(listLibrary(db, "", 10, "image"), []);
  rateAsset(db, file.slice(0, 64), "everyone", { admin: true });
  assert.deepEqual(listLibrary(db, "", 10, "image"), []);
  // Its bytes come from the private home
  const got = await openPrivate(dir, file);
  assert.equal(got?.bytes, Buffer.from("an 18+ picture").length);
  got?.stream.destroy();
  assert.equal(await openPrivate(dir, `${"0".repeat(64)}.webp`), null);
});

test("the same bytes, public first and then made as 18+: the one row goes private and the public copy leaves", async () => {
  const { dir, db } = fresh();
  const file = make(dir, "the very same bytes", "wav", false);
  await addMedia(db, dir, entry(file, "sound"));
  rateAsset(db, file.slice(0, 64), "everyone");
  assert.equal(privateOf(db, file), 0);
  assert.deepEqual(listLibrary(db, "", 10, "sound").map((a) => a.file), [file]);
  // An 18+ job makes the same file (a maker writes into the private home)
  make(dir, "the very same bytes", "wav", true);
  await addMedia(db, dir, { ...entry(file, "sound"), jobId: "j-2", ref: "r-2" }, { adult: true });
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM library").get() as { n: number }).n, 1, "stored once");
  assert.equal(privateOf(db, file), 1, "the tag is only ever added");
  assert.ok(!existsSync(join(dir, file)), "the public copy is gone from this box");
  assert.ok(existsSync(join(dir, PRIVATE_PREFIX, file)));
  assert.deepEqual(listLibrary(db, "", 10, "sound"), [], "and from the shelf, though it was once rated everyone");
  // Made yet again as a public file: no public copy comes back
  make(dir, "the very same bytes", "wav", false);
  await addMedia(db, dir, { ...entry(file, "sound"), jobId: "j-3", ref: "r-3" });
  assert.equal(privateOf(db, file), 1);
  assert.ok(!existsSync(join(dir, file)));
  assert.equal(readFileSync(join(dir, PRIVATE_PREFIX, file), "utf8"), "the very same bytes");
});

test("a public file later rated adult is taken private: its copies move, model or media", async () => {
  const { dir, db } = fresh();
  const pic = make(dir, "a picture someone re-rated", "webp", false);
  await addMedia(db, dir, entry(pic));
  assert.equal(await makePrivate(db, dir, pic.slice(0, 64)), true);
  assert.equal(privateOf(db, pic), 1);
  assert.ok(existsSync(join(dir, PRIVATE_PREFIX, pic)) && !existsSync(join(dir, pic)));
  assert.equal(await makePrivate(db, dir, pic.slice(0, 64)), true, "safe to run again");
  assert.equal(await makePrivate(db, dir, "0".repeat(64)), false);
  // A model has a thumbnail beside it
  const glb = make(dir, "a model", "glb", false);
  const sha = glb.slice(0, 64);
  writeFileSync(join(dir, `${sha}.png`), "thumb");
  db.prepare(`INSERT INTO library (sha, file, kind, prompt, provider, bytes, created_at) VALUES (?, ?, 'model', 'm', 'test', 1, 1)`).run(sha, glb);
  await makePrivate(db, dir, sha);
  assert.ok(existsSync(join(dir, PRIVATE_PREFIX, glb)) && existsSync(join(dir, PRIVATE_PREFIX, `${sha}.png`)));
  assert.ok(!existsSync(join(dir, glb)) && !existsSync(join(dir, `${sha}.png`)));
  assert.equal(isPrivate(db, `${sha}.png`), true, "its thumbnail is private with it");
});

test("bucket keys: public files under models/ and media/, private ones only under adult/", () => {
  const sha = "f".repeat(64);
  assert.deepEqual(keysOf({ file: `${sha}.webp`, kind: "image" }, sha), [`media/${sha}.webp`]);
  assert.deepEqual(keysOf({ file: `${sha}.webp`, kind: "image", private: 1 }, sha), [`adult/${sha}.webp`]);
  assert.deepEqual(keysOf({ file: `${sha}.glb`, kind: "model" }, sha), [`models/${sha}.glb`, `models/opt/${sha}.glb`, `models/${sha}.png`]);
  assert.deepEqual(keysOf({ file: `${sha}.glb`, kind: "model", private: 1 }, sha), [`adult/${sha}.glb`, `adult/opt/${sha}.glb`, `adult/${sha}.png`]);
  for (const k of keysOf({ file: `${sha}.mp3`, kind: "music", private: 1 }, sha)) assert.ok(!/^(models|media)\//.test(k));
});

test("a restart never loses the tag: an 18+ job not yet catalogued is catalogued private", async () => {
  const { dir, db } = fresh();
  db.exec("CREATE TABLE jobs (id TEXT, ref TEXT, kind TEXT, prompt TEXT, provider TEXT, asset TEXT, status TEXT, adult INTEGER NOT NULL DEFAULT 0)");
  const adult = make(dir, "made as 18+ just before a crash", "webp", true);
  const plain = make(dir, "an ordinary picture", "webp", false);
  const add = db.prepare("INSERT INTO jobs (id, ref, kind, prompt, provider, asset, status, adult) VALUES (?, ?, 'image', 'p', 'test', ?, 'complete', ?)");
  add.run("j1", "r1", adult, 1);
  add.run("j2", "r2", plain, 0);
  await backfill(db, dir, dir);
  assert.equal(privateOf(db, adult), 1);
  assert.equal(privateOf(db, plain), 0);
  assert.ok(Number((db.prepare("SELECT bytes FROM library WHERE file = ?").get(adult) as { bytes: number }).bytes) > 0, "found in the private home");
  // A jobs table from before the column (older data): nothing is 18+, nothing breaks
  const old = fresh();
  old.db.exec("CREATE TABLE jobs (id TEXT, ref TEXT, kind TEXT, prompt TEXT, provider TEXT, asset TEXT, status TEXT)");
  old.db.prepare("INSERT INTO jobs VALUES ('j', 'r', 'image', 'p', 'test', ?, 'complete')").run(make(old.dir, "old", "webp", false));
  await backfill(old.db, old.dir, old.dir);
  assert.equal((old.db.prepare("SELECT COUNT(*) AS n FROM library WHERE private = 1").get() as { n: number }).n, 0);
});

test("deleting a maker's removed 18+ file deletes it from the private home", async () => {
  const { dir, db } = fresh();
  db.exec("CREATE TABLE jobs (id TEXT, asset TEXT)");
  const file = make(dir, "to be forgotten", "webp", true);
  await addMedia(db, dir, entry(file), { adult: true });
  removeAsset(db, file.slice(0, 64), "test");
  assert.equal(await purgeAsset(db, dir, file.slice(0, 64)), true);
  assert.ok(!existsSync(join(dir, PRIVATE_PREFIX, file)));
  assert.equal(ratingOf(db, file), null);
});
