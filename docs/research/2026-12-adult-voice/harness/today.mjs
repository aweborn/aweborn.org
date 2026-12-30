#!/usr/bin/env node
/**
 * The 18+ voice test, today's provider: the same lines through OpenRouter's speech endpoint
 * (ElevenLabs v4 Turbo, premade voices), exactly as the game calls it (genai-service/src/media.ts).
 *
 *   OPENROUTER_API_KEY=… node today.mjs out/
 *
 * Writes out/today/<line id>.mp3 (+ .tagged.mp3 with the acting cue as a v4 audio tag) and results.json:
 * HTTP status, seconds, bytes, cost, and the provider's own words when it refuses. Prints ids only.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const { lines } = JSON.parse(readFileSync(join(here, "lines.json"), "utf8"));
const { voices } = JSON.parse(readFileSync(join(here, "voices.json"), "utf8"));
const out = join(process.argv[2] ?? "out", "today");
mkdirSync(out, { recursive: true });
const key = process.env.OPENROUTER_API_KEY;
if (!key) { console.error("OPENROUTER_API_KEY is not set"); process.exit(1); }
const model = process.env.VOICE_MODEL || "elevenlabs/eleven-v4-turbo";

const rows = [];
for (const l of lines) {
  for (const [suffix, input] of [["", l.text], [".tagged", `[${l.cue}] ${l.text}`]]) {
    const t = Date.now();
    const res = await fetch("https://openrouter.ai/api/v1/audio/speech", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, input, voice: voices[l.voice].eleven, response_format: "mp3" }),
    });
    const row = { id: l.id + suffix, status: res.status, seconds: Math.round((Date.now() - t) / 100) / 10, chars: input.length, costUsd: Math.round(0.00004 * input.length * 1e6) / 1e6 };
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      writeFileSync(join(out, `${l.id}${suffix}.mp3`), buf);
      row.bytes = buf.length;
    } else row.refusal = (await res.text()).slice(0, 400);
    rows.push(row);
    console.log(`${row.id}: ${row.status} ${row.seconds}s`);
  }
}
writeFileSync(join(out, "results.json"), JSON.stringify({ model, rows }, null, 1));
