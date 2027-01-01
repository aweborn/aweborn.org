/**
 * The shared library of created voices (Alex, 2027-01-01: "Yes, players should get created
 * voices. with the suggested limits"; docs/research/2026-12-created-voices).
 *
 * A voice is asked for by its form's key and the sentence our code wrote from that form
 * (shared/voice-spec.ts; the sync service sends both, and is the only caller). The first ask for
 * a key makes the voice at ElevenLabs and keeps it in our account under a name of ours; every
 * later ask, by any player, gets the same voice. Nothing in the table or at ElevenLabs belongs to
 * a player: there is no player id here at all.
 *
 * The account holds a limited number of saved voices (10 to 660 by plan). VOICE_LIBRARY_MAX
 * (default 25) is how many this library keeps; past it the voice unused longest is deleted and
 * is made again when next asked for. A remade voice may not sound the same (open point in the
 * research note), so keep the cap above the number of forms in real use.
 *
 * After every line, what ElevenLabs' history holds for that voice is deleted (forgetLines).
 * Off unless the sync service asks (its CREATED_VOICES switch) and ELEVENLABS_API_KEY is set.
 */
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { deleteVoice, designConfigured, designVoice, forgetLines, forgetLinesLater, isVoiceRef, keepNamed, liveVoiceDeps, speakInVoice, type VoiceDeps } from "./designed-voice.js";

export const LIBRARY_VOICE_PREFIX = "aweborn-voice ";
const MAX = Math.max(1, parseInt(process.env.VOICE_LIBRARY_MAX ?? "25", 10) || 25);
/** Keys and sentences are built by shared/voice-spec.ts; these bounds only refuse what could not be one. */
const KEY = /^[A-Za-z |+-]{20,200}$/;
const SENTENCE = /^[A-Za-z ,.-]{40,400}$/;

export interface MadeVoiceAsk { key: string; sentence: string }
export const isMadeVoiceAsk = (v: unknown): v is MadeVoiceAsk =>
  !!v && typeof v === "object" && typeof (v as MadeVoiceAsk).key === "string" && KEY.test((v as MadeVoiceAsk).key)
  && typeof (v as MadeVoiceAsk).sentence === "string" && SENTENCE.test((v as MadeVoiceAsk).sentence);

export function initVoiceLibrary(db: DatabaseSync): void {
  db.exec(`CREATE TABLE IF NOT EXISTS made_voices (
    spec_key TEXT PRIMARY KEY, voice_id TEXT NOT NULL, sentence TEXT NOT NULL,
    created_at INTEGER NOT NULL, last_used INTEGER NOT NULL, uses INTEGER NOT NULL DEFAULT 0
  )`);
}

/**
 * The sweep Counsel asked for (AWE-176): every kept voice's history is gone over on a clock, so a
 * line whose delete failed, or that reached the history after the passes that follow a line, does
 * not wait for that voice to speak again. Returns how many entries went.
 */
export async function sweepVoiceLibrary(db: DatabaseSync, deps: VoiceDeps = liveVoiceDeps()): Promise<number> {
  const rows = db.prepare("SELECT voice_id FROM made_voices").all() as { voice_id: string }[];
  let gone = 0;
  for (const r of rows) if (isVoiceRef(r.voice_id)) gone += await forgetLines(r.voice_id, deps);
  return gone;
}
export const SWEEP_MS = 10 * 60_000;
export function startVoiceLibrarySweep(db: DatabaseSync): void {
  if (!designConfigured()) return;
  const t = setInterval(() => { void sweepVoiceLibrary(db).then((n) => { if (n) console.log(`[voices] sweep deleted ${n} history entries`); }).catch(() => {}); }, SWEEP_MS);
  t.unref?.();
}

export const voiceLibraryConfigured = designConfigured;

const making = new Map<string, Promise<string>>();

/** The voice for a form: the one we have, or made now. Two asks for the same new form make one voice. */
export async function voiceFor(db: DatabaseSync, ask: MadeVoiceAsk, deps: VoiceDeps = liveVoiceDeps(), max = MAX): Promise<string> {
  const row = db.prepare("SELECT voice_id FROM made_voices WHERE spec_key = ?").get(ask.key) as { voice_id: string } | undefined;
  if (row) return row.voice_id;
  const running = making.get(ask.key);
  if (running) return running;
  const p = (async () => {
    // Room first: the account refuses a voice past its limit
    const held = db.prepare("SELECT spec_key, voice_id FROM made_voices ORDER BY last_used ASC").all() as { spec_key: string; voice_id: string }[];
    for (const old of held.slice(0, Math.max(0, held.length - max + 1))) {
      // Its lines first: once the voice is gone nothing here would ask for them again
      await forgetLines(old.voice_id, deps);
      await deleteVoice(old.voice_id, deps).catch((err) => console.warn(`[voices] could not delete an old voice: ${(err as Error).message}`));
      db.prepare("DELETE FROM made_voices WHERE spec_key = ?").run(old.spec_key);
    }
    const previews = await designVoice(ask.sentence, "", deps);
    const name = LIBRARY_VOICE_PREFIX + createHash("sha256").update(ask.key).digest("hex").slice(0, 12);
    const voiceId = await keepNamed(previews[0].generatedVoiceId, name, ask.sentence, { aweborn: "library" }, deps);
    const now = Date.now();
    db.prepare("INSERT INTO made_voices (spec_key, voice_id, sentence, created_at, last_used) VALUES (?, ?, ?, ?, ?)").run(ask.key, voiceId, ask.sentence, now, now);
    console.log(`[voices] made ${name} (${held.length + 1 > max ? max : held.length + 1} of ${max} kept)`);
    return voiceId;
  })().finally(() => making.delete(ask.key));
  making.set(ask.key, p);
  return p;
}

/** A character's line in its created voice. The line is deleted from ElevenLabs' history afterwards, without holding up the reply. */
export async function speakMade(db: DatabaseSync, ask: MadeVoiceAsk, text: string, deps: VoiceDeps = liveVoiceDeps(), max = MAX): Promise<{ buf: Buffer; forgotten: Promise<number> }> {
  const voiceId = await voiceFor(db, ask, deps, max);
  if (!isVoiceRef(voiceId)) throw new Error("the voice library holds a bad id");
  let buf: Buffer;
  try {
    buf = await speakInVoice(voiceId, text, deps);
  } catch (err) {
    // The voice is gone at ElevenLabs (deleted by hand, or the account was reset): forget it here so the next line remakes it
    if (/elevenlabs 404\b|voice_not_found/i.test((err as Error).message)) db.prepare("DELETE FROM made_voices WHERE spec_key = ?").run(ask.key);
    throw err;
  }
  db.prepare("UPDATE made_voices SET last_used = ?, uses = uses + 1 WHERE spec_key = ?").run(Date.now(), ask.key);
  forgetLinesLater(voiceId, deps);
  return { buf, forgotten: forgetLines(voiceId, deps) };
}
