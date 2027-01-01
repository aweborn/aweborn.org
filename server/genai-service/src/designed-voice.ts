/**
 * Voices made from words, for the NPC bench on the operator's page (2026-12-30, Alex: "Can we
 * create voices instead of choosing from a drop-down? I want it to be created through the prompt").
 *
 * ElevenLabs Voice Design, called directly (ELEVENLABS_API_KEY, the key sounds and music use):
 *   design  POST /v1/text-to-voice/design   words → a few previews (audio + generated_voice_id)
 *   keep    POST /v1/text-to-voice          a preview → a voice in the account (voice_id)
 *   speak   POST /v1/text-to-speech/:id     a line in that voice
 *   drop    DELETE /v1/voices/:id           only a voice this bench made (checked by its name)
 *   forget  GET /v1/history?voice_id=, DELETE /v1/history/:id   the lines spoken in a voice of ours
 * Read from elevenlabs.io/docs/api-reference on 2026-12-30 and run once on the live page that
 * evening: design, keep, speak and drop all answered 200.
 *
 * Unlike the premade palette through OpenRouter (media.ts), this path is not under OpenRouter's
 * zero-data-retention rule: the description and the lines go to ElevenLabs under its own terms,
 * and a kept voice is stored in the ElevenLabs account until it is dropped. That is why it is on
 * the operator's bench only. Before players get designed voices: Privacy, a per-mind voice record,
 * the account's voice-slot limit, and the rule below.
 *
 * Rule on the bench: a designed voice is an adult's voice and nobody real's (voiceAllowed, asked
 * of the text model, failing closed), because one bench voice may speak 18+ lines.
 */
import { chat, llmConfigured, type LlmRequest, type LlmResult } from "./llm.js";

const ELEVEN = "https://api.elevenlabs.io/v1";
const key = (): string => process.env.ELEVENLABS_API_KEY ?? "";
export const designConfigured = (): boolean => !!key();

const DESIGN_MODEL = process.env.VOICE_DESIGN_MODEL || "eleven_ttv_v4";
/** Speaks a kept voice. v4 Turbo takes [audio tags] as the game's lines use; if the account refuses it, the next is tried. */
const SPEAK_MODELS = (process.env.DESIGNED_VOICE_MODELS || "eleven_v4_turbo,eleven_v4,eleven_v3").split(",").map((s) => s.trim()).filter(Boolean);
const CHECK_MODEL = process.env.REWRITE_MODEL ?? "deepseek/deepseek-v4.1-flash";
/** Every voice this bench keeps is named like this, and only such a voice is ever deleted. */
export const BENCH_VOICE_PREFIX = "aweborn-bench ";
/** The field of a history entry, other than its text, that holds this exact voice id; undefined when none does. */
function namesVoice(entry: Record<string, unknown>, voiceId: string): string | undefined {
  for (const [k, v] of Object.entries(entry)) {
    if (k === "text" || v == null) continue;
    const found = (JSON.stringify(v) ?? "").split(/[^A-Za-z0-9]+/).includes(voiceId);
    if (found) return k;
  }
  return undefined;
}
export const VOICE_WORDS_MAX = 500;
const VOICE_ID = /^[A-Za-z0-9]{8,64}$/;
export const isVoiceRef = (v: unknown): v is string => typeof v === "string" && VOICE_ID.test(v);

type Fetch = typeof fetch;
export interface VoiceDeps { fetch: Fetch; chat: (req: LlmRequest, signal?: AbortSignal) => Promise<LlmResult>; configured: () => boolean }
export const liveVoiceDeps = (): VoiceDeps => ({ fetch, chat, configured: llmConfigured });

/** ElevenLabs error body → a short reason ({ detail: { message } } or { detail: string }). */
function reason(status: number, text: string): string {
  try {
    const d = (JSON.parse(text) as { detail?: unknown }).detail;
    const m = typeof d === "string" ? d : (d as { message?: unknown } | undefined)?.message;
    if (typeof m === "string") return `${status} ${m}`.slice(0, 200);
  } catch { /* not JSON */ }
  return `${status} ${text}`.trim().slice(0, 200);
}

async function eleven(deps: VoiceDeps, method: string, path: string, body?: unknown, accept = "application/json"): Promise<Response> {
  const res = await deps.fetch(`${ELEVEN}${path}`, {
    method,
    headers: { "xi-api-key": key(), Accept: accept, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw new Error(`elevenlabs ${reason(res.status, await res.text().catch(() => ""))}`);
  return res;
}

export const VOICE_CHECK_SYSTEM = `A written description will be used to create a synthetic voice for a character in a game for adults.
Answer BLOCKED if the voice is a child's or a teenager's, or is meant to sound childlike or under 18 in any way, or if it imitates a real, identifiable person (by name or as "sounds like ..."). A small creature, a robot or a monster is fine when nothing says it is a child.
Otherwise answer OK. One word.`;

/** May this description become a voice? Fails closed. */
export async function voiceAllowed(description: string, deps: VoiceDeps = liveVoiceDeps()): Promise<boolean> {
  if (!deps.configured()) return false;
  try {
    const out = await deps.chat({ model: CHECK_MODEL, adult: true, noReasoning: true, maxTokens: 8, temperature: 0, messages: [{ role: "system", content: VOICE_CHECK_SYSTEM }, { role: "user", content: description }] }, AbortSignal.timeout(15_000));
    return out.content.trim().toUpperCase().replace(/[^A-Z]/g, "") === "OK";
  } catch {
    return false;
  }
}

export interface VoicePreview { generatedVoiceId: string; mp3: Buffer }

/** Words → previews. `line` is what they say when it is long enough (the API wants 100 to 1000 characters); otherwise ElevenLabs writes a fitting text. */
export async function designVoice(description: string, line: string, deps: VoiceDeps = liveVoiceDeps()): Promise<VoicePreview[]> {
  const own = line.length >= 100 && line.length <= 1000;
  const res = await eleven(deps, "POST", "/text-to-voice/design?output_format=mp3_44100_128", {
    voice_description: description, model_id: DESIGN_MODEL, ...(own ? { text: line } : { auto_generate_text: true }),
  });
  const body = (await res.json()) as { previews?: { audio_base_64?: unknown; generated_voice_id?: unknown }[] };
  const previews = (body.previews ?? []).flatMap((p): VoicePreview[] =>
    typeof p.audio_base_64 === "string" && isVoiceRef(p.generated_voice_id) ? [{ generatedVoiceId: p.generated_voice_id, mp3: Buffer.from(p.audio_base_64, "base64") }] : []);
  if (!previews.length) throw new Error("elevenlabs returned no preview");
  return previews.slice(0, 4);
}

/** A preview → a voice kept in the account. Returns its voice_id. */
export async function keepVoice(generatedVoiceId: string, name: string, description: string, deps: VoiceDeps = liveVoiceDeps()): Promise<string> {
  const res = await eleven(deps, "POST", "/text-to-voice", {
    voice_name: (BENCH_VOICE_PREFIX + name).slice(0, 80), voice_description: description, generated_voice_id: generatedVoiceId, labels: { aweborn: "bench" },
  });
  const id = ((await res.json()) as { voice_id?: unknown }).voice_id;
  if (!isVoiceRef(id)) throw new Error("elevenlabs kept the voice but gave no id");
  return id;
}

async function isBenchVoice(voiceId: string, deps: VoiceDeps): Promise<boolean> {
  const res = await eleven(deps, "GET", `/voices/${voiceId}`);
  const name = ((await res.json()) as { name?: unknown }).name;
  return typeof name === "string" && name.startsWith(BENCH_VOICE_PREFIX);
}

/** A line in a kept voice. Only a voice this bench made is spoken, so the page cannot be pointed at any other voice in the account. */
const known = new Set<string>();
export async function speakDesigned(voiceId: string, text: string, deps: VoiceDeps = liveVoiceDeps()): Promise<Buffer> {
  if (!known.has(voiceId)) {
    if (!(await isBenchVoice(voiceId, deps))) throw new Error("that is not a voice this page made");
    known.add(voiceId);
  }
  return speakInVoice(voiceId, text, deps);
}

/** A line in a voice of ours, whoever checked that it is ours (the bench above, or the voice library's own record). */
export async function speakInVoice(voiceId: string, text: string, deps: VoiceDeps = liveVoiceDeps()): Promise<Buffer> {
  let last: unknown;
  for (const model of SPEAK_MODELS) {
    try {
      const res = await eleven(deps, "POST", `/text-to-speech/${voiceId}?output_format=mp3_44100_128`, { text, model_id: model }, "audio/mpeg");
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > 10 * 1024 * 1024) throw new Error("audio too large");
      return buf;
    } catch (err) {
      last = err;
      // Only a refusal of the model itself moves on to the next model
      if (!(err instanceof Error) || !/elevenlabs (400|403|404|422)\b.*model/i.test(err.message)) throw err;
    }
  }
  throw last instanceof Error ? last : new Error("no speech model took the voice");
}

/**
 * Delete what ElevenLabs' history holds of the lines spoken in one of our voices (limit 3 of the
 * created-voices decision: a line is deleted from our history once it is spoken). Their zero
 * retention page says logs and 30-day backups may outlast this; Privacy says so. Returns how many
 * entries went. Never throws: `forgetLinesReport` says why when none did, and the next line tries again.
 */
export async function forgetLines(voiceId: string, deps: VoiceDeps = liveVoiceDeps()): Promise<number> {
  return (await forgetLinesReport(voiceId, deps)).gone;
}

/** What one pass over a voice's history saw. `otherVoice` and `badId` count entries left alone; `keys` names the fields of the first entry (never its text). */
export type ForgetReport = { gone: number; listed: number; ours: number; otherVoice?: number; idKind?: string; where?: string; badId?: number; keys?: string; error?: string };

/** forgetLines with what it saw: entries listed, entries of this voice, entries deleted, and the error if the list or a delete failed. */
export async function forgetLinesReport(voiceId: string, deps: VoiceDeps = liveVoiceDeps()): Promise<ForgetReport> {
  const r: ForgetReport = { gone: 0, listed: 0, ours: 0 };
  try {
    const res = await eleven(deps, "GET", `/history?page_size=100&voice_id=${voiceId}`);
    const items = ((await res.json()) as { history?: { history_item_id?: unknown; voice_id?: unknown; [k: string]: unknown }[] }).history ?? [];
    r.listed = items.length;
    if (items[0] && typeof items[0] === "object") r.keys = Object.keys(items[0]).sort().join(",").slice(0, 400);
    for (const it of items) {
      // The filter is theirs; check it ourselves so nothing spoken in another voice is touched
      // Seen live 2027-01-01: an entry listed for a created voice has voice_id and voice_name null
      // (the newer speech models file a line as a dialogue). So an entry is ours when its voice_id is
      // ours, or when it has no voice_id and names our voice id somewhere outside its text.
      const where = it.voice_id === voiceId ? "voice_id" : it.voice_id == null ? namesVoice(it, voiceId) : undefined;
      if (!where) {
        r.otherVoice = (r.otherVoice ?? 0) + 1;
        r.idKind ??= it.voice_id === null ? "null" : typeof it.voice_id;
        continue;
      }
      r.where ??= where;
      if (typeof it.history_item_id !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(it.history_item_id)) { r.badId = (r.badId ?? 0) + 1; continue; }
      r.ours++;
      await eleven(deps, "DELETE", `/history/${it.history_item_id}`).then(() => { r.gone++; }, (err: unknown) => { r.error = (err as Error).message.slice(0, 160); });
    }
  } catch (err) {
    r.error = (err as Error).message.slice(0, 160);
  }
  return r;
}

/**
 * A spoken line reaches ElevenLabs' history a little after the sound comes back (seen live
 * 2027-01-01: nothing listed right after the first line, that line listed after the second).
 * So the pass right after a line misses that line; these later passes catch it, and the last
 * line of a conversation with it. Timers do not keep the process alive.
 */
export const FORGET_AGAIN_MS = [15_000, 90_000];
export function forgetLinesLater(voiceId: string, deps: VoiceDeps = liveVoiceDeps(), delays: number[] = FORGET_AGAIN_MS): void {
  for (const ms of delays) {
    const t = setTimeout(() => {
      void forgetLinesReport(voiceId, deps).then((r) => { if (r.error) console.warn(`[voices] later history pass failed: ${r.error}`); });
    }, ms);
    t.unref?.();
  }
}

/** Keep a preview as a voice under a name of ours (the voice library). */
export async function keepNamed(generatedVoiceId: string, voiceName: string, description: string, labels: Record<string, string>, deps: VoiceDeps = liveVoiceDeps()): Promise<string> {
  const res = await eleven(deps, "POST", "/text-to-voice", { voice_name: voiceName.slice(0, 80), voice_description: description, generated_voice_id: generatedVoiceId, labels });
  const id = ((await res.json()) as { voice_id?: unknown }).voice_id;
  if (!isVoiceRef(id)) throw new Error("elevenlabs kept the voice but gave no id");
  return id;
}

/** Delete a voice by id. The caller must know it is ours (the voice library deletes only ids from its own table). */
export async function deleteVoice(voiceId: string, deps: VoiceDeps = liveVoiceDeps()): Promise<void> {
  await eleven(deps, "DELETE", `/voices/${voiceId}`);
}

/** Delete a voice this bench made. Refuses any other voice in the account. */
export async function dropVoice(voiceId: string, deps: VoiceDeps = liveVoiceDeps()): Promise<ForgetReport> {
  if (!(await isBenchVoice(voiceId, deps))) throw new Error("that is not a voice this page made");
  // Its lines first: once the voice is gone nothing here would ask for them again
  const forgot = await forgetLinesReport(voiceId, deps);
  await eleven(deps, "DELETE", `/voices/${voiceId}`);
  known.delete(voiceId);
  return forgot;
}
