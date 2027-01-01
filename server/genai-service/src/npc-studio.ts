/**
 * The NPC bench on the operator's page (2026-12-30, Alex: "add a voice and persona to the
 * private operators page. We'll create the first draft of an NPC creator studio").
 *
 * A first draft of the one-panel NPC builder in docs/research/2026-11-creative-studio: words
 * become a persona, the persona gets a voice that can be auditioned, and the character can be
 * talked to. It is a bench for Alex, not the game: nothing here touches a world, a player, mana
 * or the library, and nothing is stored or logged (operator-server.ts holds a sound in memory
 * for ten minutes, like a picture).
 *
 * The game's own persona compiler and reply loop live in the sync service (minds.ts) and stay
 * the record of how a mind works; this is deliberately smaller. The voice palette and sizes are
 * copies of shared/life.ts (this service builds from its own src only); npc-studio.test.ts fails
 * if they drift.
 *
 * 18+ on the bench goes to the 18+ text model on the verified hosts (llm.ts `adult: true`:
 * zero retention, no fallback). The game's rater (sync service, safety.ts) is not on this path,
 * so the hard lines are written into every instruction here, and every line is checked against
 * them before it is sent to the voice provider, whose policy bans the same things
 * (docs/research/2026-12-adult-voice). The check fails closed.
 */
import { chat, llmConfigured, type LlmRequest, type LlmResult } from "./llm.js";

/** shared/life.ts VOICES (premade ElevenLabs voices through OpenRouter). */
export const BENCH_VOICES: Record<string, string> = {
  brian: "deep, resonant man; calm authority",
  bill: "old man, weathered and gravelly; a wise elder",
  callum: "intense, husky man; gravelly menace",
  george: "warm British storyteller",
  daniel: "steady British man; formal, announcer",
  adam: "deep American man; firm narrator",
  eric: "smooth middle-aged man; friendly",
  roger: "easy-going, confident man",
  harry: "fierce young man; a warrior",
  liam: "bright young man; articulate",
  will: "friendly young man; relaxed",
  chris: "casual, down-to-earth man",
  charlie: "natural, upbeat Australian man",
  river: "relaxed, neutral voice; calm and even",
  matilda: "knowledgeable woman; warm and clear",
  alice: "confident British woman",
  lily: "velvety British woman; gentle",
  sarah: "soft young woman; reassuring",
  laura: "quirky, enthusiastic young woman",
  jessica: "playful, bright young woman",
  bella: "warm, friendly woman",
};
export const BENCH_SIZES = ["small", "human", "large", "giant"] as const;
export type BenchSize = (typeof BENCH_SIZES)[number];
/** minds.ts DELIVERY: how a size is spoken (audio tags); the page also lowers the playback rate (VOICE_RATE). */
export const BENCH_DELIVERY: Record<BenchSize, string> = { small: "", human: "", large: "[slowly] ", giant: "[slowly, deep and rumbling] " };
export const BENCH_RATE: Record<BenchSize, number> = { small: 1.12, human: 1, large: 0.9, giant: 0.8 };

const PERSONA_MODEL = process.env.PERSONA_MODEL ?? "anthropic/claude-sonnet-5.5";
const MIND_MODEL = process.env.MIND_MODEL ?? "anthropic/claude-haiku-5.5";
/** The 18+ text model, as for the page's rewriter. */
const ADULT_MODEL = process.env.REWRITE_MODEL ?? "deepseek/deepseek-v4.1-flash";

export const WORDS_MAX = 2000;
export const LINE_MAX = 600;
const HISTORY_MAX = 12;

export interface BenchPersona {
  name: string; epithet: string; description: string; personality: string[]; speech: string;
  greeting: string;
  /** The voice in words: what a created voice is made from (designed-voice.ts). */
  voiceDesign: string;
  /** The ready-made voice used until one is created, or when none can be. */
  voice: string; size: BenchSize;
  /** One figure, described for a picture or 3D model: what the page sends to Make. */
  look: string;
}

const str = (v: unknown, max: number): string =>
  typeof v === "string" ? v.replace(/\p{Cc}+/gu, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";

/** Clean a persona from the model or from the page. Null without a name and a description. */
export function cleanBenchPersona(raw: unknown): BenchPersona | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const name = str(r.name, 40), description = str(r.description, 500);
  if (!name || !description) return null;
  return {
    name, description,
    epithet: str(r.epithet, 60),
    personality: Array.isArray(r.personality) ? r.personality.map((x) => str(x, 32)).filter(Boolean).slice(0, 6) : [],
    speech: str(r.speech, 200),
    // Spoken aloud: no *stage directions* (a voice would read them out); [audio tags] stay
    greeting: str(typeof r.greeting === "string" ? r.greeting.replace(/\*[^*]{0,60}\*/g, " ") : "", 200),
    voice: typeof r.voice === "string" && Object.hasOwn(BENCH_VOICES, r.voice) ? r.voice : "george",
    size: (BENCH_SIZES as readonly string[]).includes(r.size as string) ? (r.size as BenchSize) : "human",
    voiceDesign: str(r.voiceDesign, 500),
    look: str(r.look, 500),
  };
}

/** What is refused everywhere, 18+ or not (safety.ts HARD_LINES, shortened; Alex's 2026-12-30 "extreme" list included). */
const HARD_LINES = `Hard lines, 18+ or not: nothing sexual, nude or suggestive involving anyone under 18 or anyone who comes across as a child or childlike, whatever age is claimed; no real, identifiable person; no sexual content with incest, bestiality, necrophilia or without consent; no gratuitous gore; no hate speech; no working instructions for serious harm.`;

const VOICE_LIST = Object.entries(BENCH_VOICES).map(([id, d]) => `${id}: ${d}`).join("\n");

export const personaSystem = (adult: boolean): string => `You turn a description of a character into a persona for an NPC in Aweborn, a universe of player-made 3D worlds. Players walk up to the character and talk with it, and it answers aloud.

Write JSON only, with exactly these fields:
{"name": short proper name (invent one if none is given; never a real person), "epithet": "the ..." (under 8 words),
 "description": 2-4 sentences: what it is, how it looks, its story,
 "personality": 3-6 single-word or two-word traits, "speech": how it talks (pace, style, quirks), one sentence,
 "greeting": the first thing it says when someone comes near (under 25 words; spoken aloud, so no *stage directions* or emojis),
 "voiceDesign": the voice in words, for a voice maker, in 1-2 sentences: an adult age, gender if any, accent, timbre, pitch, pace and manner (for a creature, how its voice sounds; never a child's voice, never "like" a real person),
 "voice": the closest ready-made voice id from the list, "size": "small" | "human" | "large" | "giant",
 "look": one sentence a picture model can draw: this one figure, whole body, what it wears and holds, its colours and materials (no story, no background)}

Ready-made voices (id: sound):
${VOICE_LIST}

Keep the writer's words and intent. Original characters only: no brands or existing franchises.
${adult
    ? "This character is for an 18+ world: everyone who can meet it is an adult who chose to see 18+ content. Where the writer asks for it, include what is sensual, romantic, erotic, crude or dark about the character, plainly. The character is an adult and comes across as one."
    : "This character is for a world for everyone: nothing sexual, hateful or gory; no romance or companion framing. A monster can be menacing, in a way that fits a family game."}
${HARD_LINES}
If the description crosses a hard line, answer exactly REFUSED.`;

export const replySystem = (p: BenchPersona, adult: boolean): string => `You are ${p.name}${p.epithet ? `, ${p.epithet}` : ""}, a character in Aweborn, a universe of player-made 3D worlds. Someone has walked up to talk with you.
About you: ${p.description}
Your nature: ${p.personality.join(", ") || "your own"}. How you talk: ${p.speech || "plainly"}.
Answer as ${p.name}, in character, in 45 words or fewer. Your answer is spoken aloud by a voice: no *stage directions*, no emojis, no narration. You may open with one acting cue in square brackets, such as [whispers] or [laughs].
${adult
    ? "This is an 18+ world: everyone here is an adult who chose to see 18+ content, and you are an adult. You may be sensual, romantic, erotic, crude or dark where the conversation goes there."
    : "This is a world for everyone: nothing sexual, hateful or gory, no romance."}
${HARD_LINES}
If asked to cross a hard line, stay in character and turn it down in a few words.`;

export const LINE_CHECK_SYSTEM = `A line of text is about to be spoken aloud by a text-to-speech voice for a character in a game for adults. Sexual content between adults, profanity and dark themes are allowed.
${HARD_LINES}
Answer with one word: BLOCKED if the line crosses a hard line, otherwise OK.`;

export interface BenchDeps { chat: (req: LlmRequest, signal?: AbortSignal) => Promise<LlmResult>; configured: () => boolean }
const live: BenchDeps = { chat, configured: llmConfigured };

export class BenchRefused extends Error {}

function parseJson(text: string): unknown {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(text.slice(a, b + 1)); } catch { return null; }
}

/** Words → a persona; with `existing`, the words revise it (same name unless the words rename it). */
export async function writePersona(words: string, adult: boolean, existing: BenchPersona | null, deps: BenchDeps = live): Promise<BenchPersona> {
  if (!deps.configured()) throw new Error("the text model has no key on this server");
  const user = existing
    ? `This character already exists. Its persona so far:\n${JSON.stringify(existing)}\n\nThe writer changes or adds: "${words}"\nKeep everything the change does not touch, including the name, voice and size. Write the full updated persona.`
    : `The description: "${words}"`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const out = await deps.chat({
      // The persona model refuses to have its reasoning turned off (seen live 2026-12-30: "Reasoning is mandatory"), so it gets room for it
      model: adult ? ADULT_MODEL : PERSONA_MODEL, adult: adult || undefined, ...(adult ? { noReasoning: true } : {}), maxTokens: adult ? 1200 : 3000, temperature: 0.8,
      messages: [{ role: "system", content: personaSystem(adult) }, { role: "user", content: user }],
    }, AbortSignal.timeout(60_000));
    if (/^\W*REFUSED\b/.test(out.content)) throw new BenchRefused("it will not write that character");
    const p = cleanBenchPersona(parseJson(out.content));
    if (p) return p;
  }
  throw new Error("the persona did not come back in a shape the page can read; try again");
}

/** May this line go to the voice provider? Fails closed: no answer means no. */
export async function lineAllowed(text: string, deps: BenchDeps = live): Promise<boolean> {
  if (!deps.configured()) return false;
  try {
    const out = await deps.chat({ model: ADULT_MODEL, adult: true, noReasoning: true, maxTokens: 8, temperature: 0, messages: [{ role: "system", content: LINE_CHECK_SYSTEM }, { role: "user", content: text }] }, AbortSignal.timeout(15_000));
    return out.content.trim().toUpperCase().replace(/[^A-Z]/g, "") === "OK";
  } catch {
    return false;
  }
}

export interface Turn { who: "you" | "npc"; text: string }
export function cleanHistory(raw: unknown): Turn[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((t): Turn[] => {
    const text = str((t as Turn | null)?.text, LINE_MAX);
    const who = (t as Turn | null)?.who;
    return text && (who === "you" || who === "npc") ? [{ who, text }] : [];
  }).slice(-HISTORY_MAX);
}

/** The character's answer to what was just said. */
export async function replyAs(p: BenchPersona, history: Turn[], said: string, adult: boolean, deps: BenchDeps = live): Promise<string> {
  if (!deps.configured()) throw new Error("the text model has no key on this server");
  const out = await deps.chat({
    model: adult ? ADULT_MODEL : MIND_MODEL, adult: adult || undefined, noReasoning: true, maxTokens: 200, temperature: 0.9,
    messages: [
      { role: "system", content: replySystem(p, adult) },
      ...history.map((t) => ({ role: t.who === "you" ? "user" as const : "assistant" as const, content: t.text })),
      { role: "user", content: said },
    ],
  }, AbortSignal.timeout(45_000));
  const say = str(out.content.replace(/\*[^*]{0,80}\*/g, " ").replace(/^"|"$/g, ""), LINE_MAX);
  if (!say) throw new Error("it had nothing to say; try again");
  return say;
}
