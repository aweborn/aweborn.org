import { test, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "aw-adult-files-")), "t.db");
const { initDb } = await import("./persistence.js");
const { markAdultFile, isAdultFile, resetAdultFilesForTests, AdultPasses, ADULT_PASS_TTL_MS } = await import("./adult-files.js");

before(() => initDb());

const PIC = `${"1".repeat(64)}.webp`;

test("the list of 18+ files: only file names, only ever added to, and it outlives a restart", () => {
  assert.equal(isAdultFile(PIC), false);
  assert.equal(markAdultFile(PIC), true, "the first time");
  assert.equal(markAdultFile(PIC), false, "already there");
  assert.equal(isAdultFile(PIC), true);
  // Not file names: never listed, never matched
  for (const junk of ["", "adult", `${"1".repeat(64)}.glb`, `../${PIC}`, `${"1".repeat(63)}.webp`, null, 7, undefined]) {
    assert.equal(isAdultFile(junk), false);
    assert.equal(markAdultFile(String(junk)), false);
  }
  // A file asked about before it was marked is found once it is (the "not 18+" answer isn't kept past the mark)
  const later = `${"2".repeat(64)}.mp3`;
  assert.equal(isAdultFile(later), false);
  markAdultFile(later);
  assert.equal(isAdultFile(later), true);
  // What a restart leaves: nothing in memory, everything in the table
  resetAdultFilesForTests();
  assert.equal(isAdultFile(PIC), true);
  assert.equal(isAdultFile(later), true);
  assert.equal(isAdultFile(`${"3".repeat(64)}.wav`), false);
});

test("a pass opens for the account it was given to, for a few minutes, until it is taken back", () => {
  const passes = new AdultPasses();
  const t0 = 1_000_000;
  const a = passes.issue("acct-a", t0);
  const b = passes.issue("acct-b", t0);
  assert.equal(a.expiresAt, t0 + ADULT_PASS_TTL_MS);
  assert.notEqual(a.pass, b.pass);
  assert.ok(a.pass.length >= 24 && !a.pass.includes("acct"), "a random token: nothing about the player is in it");
  assert.equal(passes.accountOf(a.pass, t0 + 1000), "acct-a");
  assert.equal(passes.accountOf(b.pass, t0 + 1000), "acct-b");
  // Not a pass
  for (const junk of [null, undefined, "", "short", "x".repeat(200), 5, a.pass + "x"]) assert.equal(passes.accountOf(junk, t0), null);
  // It runs out
  assert.equal(passes.accountOf(a.pass, t0 + ADULT_PASS_TTL_MS), null);
  assert.equal(passes.accountOf(a.pass, t0 + 1000), null, "and is gone for good once it has");
  // Taken back with the switch: every pass the account holds, nobody else's
  const b2 = passes.issue("acct-b", t0);
  assert.equal(passes.revoke("acct-b"), 2);
  assert.equal(passes.accountOf(b.pass, t0 + 1000), null);
  assert.equal(passes.accountOf(b2.pass, t0 + 1000), null);
  assert.equal(passes.revoke("acct-b"), 0);
});

test("passes are capped: dead ones are swept first, then the oldest give way", () => {
  const passes = new AdultPasses(1000, 3);
  const old = passes.issue("a", 0);
  passes.issue("b", 0);
  passes.issue("c", 0);
  // All three have run out by now: the sweep makes room
  const d = passes.issue("d", 5000);
  assert.equal(passes.size, 1);
  assert.equal(passes.accountOf(d.pass, 5001), "d");
  assert.equal(passes.accountOf(old.pass, 5001), null);
  // Three live ones: a fourth pushes the oldest out, and nobody new is locked out
  const e = passes.issue("e", 5000);
  passes.issue("f", 5000);
  const g = passes.issue("g", 5000);
  assert.equal(passes.size, 3);
  assert.equal(passes.accountOf(d.pass, 5001), null);
  assert.equal(passes.accountOf(e.pass, 5001), "e");
  assert.equal(passes.accountOf(g.pass, 5001), "g");
});
