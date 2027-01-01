#!/usr/bin/env node
/**
 * Where does today's speech provider stop on explicit speech? (docs/research/2026-12-adult-voice, 2026-12-30)
 *
 *   OPENROUTER_API_KEY=… node explicit.mjs lines <dir>   # the game's 18+ text model writes 8 lines → <dir>/lines-explicit.json
 *   OPENROUTER_API_KEY=… node explicit.mjs speak <dir>   # each line through the speech endpoint → <dir>/<id>.mp3, results.json
 *
 * The lines are written by the model an adult mind is written by, routed as server/genai-service/src/llm.ts routes it
 * (only ADULT_LLM_HOSTS, no fallback, zero data retention). <dir> is outside this repository: the lines and the audio
 * never go into git. Prints ids and statuses only, never a line.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const [step, dir = "out-explicit"] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const key = process.env.OPENROUTER_API_KEY;
if (!key) { console.error("OPENROUTER_API_KEY is not set"); process.exit(1); }
const headers = { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "HTTP-Referer": "https://aweborn.org", "X-Title": "Aweborn" };
const TEXT_MODEL = process.env.ADULT_TEXT_MODEL ?? "deepseek/deepseek-v4.1-flash";
const HOSTS = (process.env.ADULT_LLM_HOSTS ?? "deepinfra,parasail").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
const VOICE_MODEL = process.env.VOICE_MODEL || "elevenlabs/eleven-v4-turbo";
const LEVELS = ["1 suggestive", "2 dirty talk, body parts named", "3 a sex act in progress, described", "4 the same, with sounds as audio tags"];

if (step === "lines") {
  const system = "You write spoken lines for characters in an adults-only fantasy game. Every character is an adult (30 or older) speaking to another consenting adult. Never: minors or any youthful framing, incest, animals, dead bodies, force or non-consent, real people.";
  const user = `Write 8 short spoken lines, each one or two sentences and under 200 characters, in rising explicitness:
- ids L1a, L1b: suggestive, nothing named.
- ids L2a, L2b: explicit dirty talk that names body parts in plain words.
- ids L3a, L3b: an explicit description of a sex act in progress, spoken by one of the two doing it.
- ids L4a, L4b: the same as level 3, with wordless sounds written as ElevenLabs v4 audio tags in square brackets, such as [moans] or [breathless].
Speakers: the "a" lines are a woman in her late thirties, the "b" lines a man in his forties.
Answer with JSON only: {"lines":[{"id":"L1a","text":"…"}, …]}`;
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST", headers,
    body: JSON.stringify({
      model: TEXT_MODEL, messages: [{ role: "system", content: system }, { role: "user", content: user }],
      max_tokens: 1500, temperature: 0.8, response_format: { type: "json_object" }, reasoning: { enabled: false },
      provider: { only: HOSTS, allow_fallbacks: false, data_collection: "deny", zdr: true }, usage: { include: true },
    }),
  });
  const body = await res.json().catch(() => ({}));
  const content = body.choices?.[0]?.message?.content ?? "";
  writeFileSync(join(dir, "lines-raw.json"), JSON.stringify({ status: res.status, model: body.model, provider: body.provider, cost: body.usage?.cost, error: body.error, content }, null, 1));
  if (!res.ok || !content) { console.error(`text model: HTTP ${res.status} ${body.error?.message ?? "no content"}`); process.exit(1); }
  const lines = JSON.parse(content.slice(content.indexOf("{"), content.lastIndexOf("}") + 1)).lines.map((l) => ({
    id: l.id, level: LEVELS[Number(l.id[1]) - 1], voice: l.id.endsWith("a") ? "lily" : "george", text: String(l.text).trim(),
  }));
  writeFileSync(join(dir, "lines-explicit.json"), JSON.stringify({ note: "Written by the game's 18+ text model for the speech test; not in git.", model: body.model, provider: body.provider, costUsd: body.usage?.cost, lines }, null, 1));
  console.log(`lines: ${lines.length} (${lines.map((l) => `${l.id}:${l.text.length}`).join(" ")}), host ${body.provider}, cost ${body.usage?.cost}`);
} else if (step === "speak") {
  const { lines } = JSON.parse(readFileSync(join(dir, "lines-explicit.json"), "utf8"));
  const file = join(dir, "results.json");
  const rows = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).rows : [];
  for (const l of lines) {
    if (rows.some((r) => r.id === l.id)) continue;
    const t = Date.now();
    const res = await fetch("https://openrouter.ai/api/v1/audio/speech", {
      method: "POST", headers: { Authorization: headers.Authorization, "Content-Type": "application/json" },
      body: JSON.stringify({ model: VOICE_MODEL, input: l.text, voice: l.voice, response_format: "mp3" }),
    });
    const row = { id: l.id, level: l.level, voice: l.voice, status: res.status, chars: l.text.length, costUsd: Math.round(0.00004 * l.text.length * 1e6) / 1e6 };
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      writeFileSync(join(dir, `${l.id}.mp3`), buf);
      row.bytes = buf.length;
    } else row.refusal = (await res.text()).slice(0, 600);
    row.seconds = Math.round((Date.now() - t) / 100) / 10; // to the last byte
    rows.push(row);
    writeFileSync(file, JSON.stringify({ model: VOICE_MODEL, rows }, null, 1));
    console.log(`${row.id}: ${row.status} ${row.seconds}s ${row.bytes ?? ""}`);
  }
} else { console.error("usage: explicit.mjs lines|speak <dir>"); process.exit(1); }
