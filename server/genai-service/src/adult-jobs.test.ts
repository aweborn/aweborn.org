// 18+ jobs against the real service (2026-12-23): started as a child process with a fresh data
// folder, no keys (so every maker is a local stub) and the stand-in 18+ maker switched on.
// What this proves: an 18+ job's file is born in the private home, has no public address and no
// hash, is served only from /assets/adult/ with "don't store", and is gone once blocked.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";

const children: ChildProcess[] = [];
after(() => { for (const c of children) c.kill("SIGKILL"); });

const freePort = () => new Promise<number>((resolve) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const { port } = s.address() as { port: number };
    s.close(() => resolve(port));
  });
});

async function start(env: Record<string, string>): Promise<{ at: string; data: string }> {
  const data = mkdtempSync(join(tmpdir(), "aw-genai-"));
  const port = await freePort();
  const child = spawn(process.execPath, ["--no-warnings", "--import", "tsx", "src/index.ts"], {
    env: {
      PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", PORT: String(port), HOST: "127.0.0.1", DATA_DIR: data,
      // No keys of any kind: stubs only, nothing leaves this machine
      OPENROUTER_API_KEY: "", ELEVENLABS_API_KEY: "", MESHY_API_KEY: "", ASSETS_BUCKET: "", ...env,
    },
    stdio: "ignore",
  });
  children.push(child);
  const at = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    if ((await fetch(`${at}/health`).catch(() => null))?.ok) return { at, data };
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("genai-service did not start");
}

const post = (url: string, body: unknown) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function finished(at: string, jobId: string): Promise<{ status: string; asset: string | null; rating: string | null; adult: boolean; error: string | null }> {
  for (let i = 0; i < 100; i++) {
    const j = (await (await fetch(`${at}/jobs/${jobId}`)).json()) as { status: string; asset: string | null; rating: string | null; adult: boolean; error: string | null };
    if (j.status === "complete" || j.status === "failed") return j;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("job did not finish");
}

test("with the stand-in maker on: an 18+ picture and an 18+ sound live only in the private home", async () => {
  const { at, data } = await start({ ADULT_FILE_PROVIDER: "stub" });
  const health = (await (await fetch(`${at}/health`)).json()) as { adult: Record<string, string> };
  assert.deepEqual(Object.keys(health.adult).sort(), ["image", "music", "sound", "voice"]);
  assert.equal(health.adult.image, "adult-stand-in-image");

  // A picture
  const made = (await (await post(`${at}/jobs`, { ref: "t:1", kind: "image", prompt: "a stand-in for an 18+ picture", adult: true })).json()) as { jobId: string };
  const pic = await finished(at, made.jobId);
  assert.equal(pic.status, "complete");
  assert.equal(pic.adult, true);
  assert.equal(pic.rating, "unrated", "waiting for the output check, like any new file");
  const file = pic.asset!;
  assert.match(file, /^[a-f0-9]{64}\.webp$/);
  assert.ok(existsSync(join(data, "assets", "adult", file)), "born in the private home");
  assert.ok(!existsSync(join(data, "assets", file)), "never beside the public files");

  // No public address
  assert.equal((await fetch(`${at}/assets/${file}`, { redirect: "manual" })).status, 404);
  // The private one: the bytes, and "don't store"
  const got = await fetch(`${at}/assets/adult/${file}`);
  assert.equal(got.status, 200);
  assert.equal(got.headers.get("cache-control"), "private, no-store");
  assert.equal(got.headers.get("content-type"), "image/webp");
  const bytes = new Uint8Array(await got.arrayBuffer());
  assert.equal(Buffer.from(bytes.subarray(0, 4)).toString(), "RIFF");
  assert.equal(Buffer.from(bytes.subarray(8, 12)).toString(), "WEBP");
  // Nothing from the internet reaches it (the proxy in front always adds this header)
  assert.equal((await fetch(`${at}/assets/adult/${file}`, { headers: { "X-Forwarded-For": "203.0.113.9" } })).status, 404);

  // Off every shelf, before and after it is rated; the output check's list says it is an 18+ file
  const shelf = async () => ((await (await fetch(`${at}/library?kind=image`)).json()) as { assets: { file: string }[] }).assets.map((a) => a.file);
  assert.deepEqual(await shelf(), []);
  const unrated = ((await (await fetch(`${at}/library/unrated`)).json()) as { assets: { file: string; private: number }[] }).assets;
  assert.deepEqual(unrated.map((a) => [a.file, a.private]), [[file, 1]]);
  const sha = file.slice(0, 64);
  assert.equal(((await (await post(`${at}/library/${sha}/rating`, { rating: "adult" })).json()) as { rating: string }).rating, "adult");
  assert.deepEqual(await shelf(), []);
  assert.equal((await fetch(`${at}/assets/adult/${file}`)).status, 200);
  assert.equal((await fetch(`${at}/assets/${file}`, { redirect: "manual" })).status, 404);

  // The same ask from a world for everyone is a different file with a public address: the two never mix
  const plain = await finished(at, ((await (await post(`${at}/jobs`, { ref: "t:2", kind: "image", prompt: "a stand-in for an 18+ picture" })).json()) as { jobId: string }).jobId);
  assert.equal(plain.adult, false);
  assert.notEqual(plain.asset, file);
  assert.equal((await fetch(`${at}/assets/${plain.asset}`)).status, 200);
  assert.equal((await fetch(`${at}/assets/adult/${plain.asset}`)).status, 404, "a public file isn't in the private home");

  // A sound: private too, and no hash for phones to pass it by
  const snd = await finished(at, ((await (await post(`${at}/jobs`, { ref: "t:3", kind: "sound", prompt: "a stand-in sound", adult: true, params: { seconds: 1 } })).json()) as { jobId: string }).jobId);
  assert.match(snd.asset!, /\.wav$/);
  assert.equal((await fetch(`${at}/assets/${snd.asset}`)).status, 404);
  assert.equal((await fetch(`${at}/assets/${snd.asset}/digest`)).status, 404);
  const wav = await fetch(`${at}/assets/adult/${snd.asset}`);
  assert.equal(wav.status, 200);
  assert.equal(wav.headers.get("content-type"), "audio/wav");
  await wav.arrayBuffer();

  // Blocked by the output check: gone from the private home's door as well
  assert.equal(((await (await post(`${at}/library/${sha}/rating`, { rating: "blocked" })).json()) as { rating: string }).rating, "blocked");
  assert.equal((await fetch(`${at}/assets/adult/${file}`)).status, 410);
  assert.equal((await fetch(`${at}/assets/${file}`)).status, 410);

  // A model can't be asked for as 18+ (its derived files have no private home yet)
  const model = await post(`${at}/jobs`, { ref: "t:4", kind: "model", prompt: "a statue", adult: true });
  assert.equal(model.status, 503);
  assert.equal(((await model.json()) as { error: string }).error, "adult_not_ready");
  // Names that aren't files get nothing
  assert.equal((await fetch(`${at}/assets/adult/..%2Fjobs.db`)).status, 404);
  assert.equal((await fetch(`${at}/assets/adult/${sha}.glb`)).status, 404);
});

test("with no 18+ maker set (the default): an 18+ job is refused, and never falls back to a maker for everyone", async () => {
  const { at } = await start({});
  const health = (await (await fetch(`${at}/health`)).json()) as { adult: Record<string, string> };
  assert.deepEqual(health.adult, {});
  for (const kind of ["image", "sound", "music", "voice", "model"]) {
    const res = await post(`${at}/jobs`, { ref: `t:${kind}`, kind, prompt: "anything", adult: true });
    assert.equal(res.status, 503, kind);
    assert.equal(((await res.json()) as { error: string }).error, "adult_not_ready");
  }
  // The ordinary path is untouched
  const plain = await post(`${at}/jobs`, { ref: "t:plain", kind: "image", prompt: "a sea at dusk" });
  assert.equal(plain.status, 200);
});
