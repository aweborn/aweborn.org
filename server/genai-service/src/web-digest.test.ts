import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebDigests } from "./web-digest.js";

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const body = Uint8Array.from({ length: 300_000 }, (_, i) => (i * 7) & 0xff);

test("a copy on the box is hashed from the file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "digest-"));
  const path = join(dir, "copy.glb");
  writeFileSync(path, body);
  const d = new WebDigests();
  assert.deepEqual(await d.get({ path }), { sha256: sha(body), bytes: body.length });
  assert.equal(await d.get({ path: join(dir, "missing.glb") }), null);
});

test("a copy on the CDN is fetched once, then remembered for an hour", async () => {
  let calls = 0;
  let now = 1_000_000;
  let served = body;
  const fetcher = (async () => {
    calls++;
    return new Response(served);
  }) as unknown as typeof fetch;
  const d = new WebDigests(fetcher, () => now);
  const url = "https://cdn.test/models/opt/x.glb?c=2";
  const [a, b] = await Promise.all([d.get({ url }), d.get({ url })]);
  assert.deepEqual(a, { sha256: sha(body), bytes: body.length });
  assert.deepEqual(b, a);
  assert.equal(calls, 1, "two askers at once share one fetch");
  await d.get({ url });
  assert.equal(calls, 1);
  // The web copy is rebuilt: the old answer lasts until the hour is up, then the new one is given
  served = body.slice(0, 1000);
  now += 59 * 60 * 1000;
  assert.equal((await d.get({ url }))!.bytes, body.length);
  now += 2 * 60 * 1000;
  assert.deepEqual(await d.get({ url }), { sha256: sha(served), bytes: 1000 });
  assert.equal(calls, 2);
});

test("a copy that can't be read gives no answer, and is tried again soon", async () => {
  let now = 0;
  let ok = false;
  let calls = 0;
  const fetcher = (async () => {
    calls++;
    if (!ok) throw new Error("fetch failed");
    return new Response(body);
  }) as unknown as typeof fetch;
  const d = new WebDigests(fetcher, () => now);
  const url = "https://cdn.test/models/opt/y.glb";
  assert.equal(await d.get({ url }), null);
  assert.equal(await d.get({ url }), null);
  assert.equal(calls, 1, "a failure is remembered for a moment, so a crowd doesn't hammer the CDN");
  ok = true;
  now += 31_000;
  assert.equal((await d.get({ url }))!.sha256, sha(body));
  const notFound = new WebDigests((async () => new Response("no", { status: 404 })) as unknown as typeof fetch);
  assert.equal(await notFound.get({ url }), null);
});
