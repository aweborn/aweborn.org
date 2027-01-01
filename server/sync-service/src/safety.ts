/**
 * Creation safety check (Rough Draft M1, 2026-10-27).
 *
 * Runs before a planner blueprint is shown and before any prompt reaches
 * Meshy (Make, manifest, redo). Two layers:
 *   1. Local: the chat blocklist (free, instant, always on).
 *   2. Classifier: one small LLM call via genai-service /llm that returns
 *      { allowed, category, suggestion }. Verdicts are cached by text.
 *
 * If the classifier is unreachable we try once more, then **refuse** with
 * "try again in a moment" (fail closed, 2026-11-10: it used to let the prompt
 * through, which turned an outage into an open door). Every block is saved in
 * `safety_flag` for review; outages are logged but not flagged.
 *
 * **The rater (2026-12-23, Phase 07 → 18+ step 1).** With `{ adult: true }` the same two
 * functions rate instead of refuse: sexual, gory or profane content comes back
 * `ok, rating: "adult"`, and only the hard lines (Phase 07, decision 7) are refused.
 * The caller passes `adult` only for an 18+ world and a player the adult gate allows
 * (adult-gate.ts); everywhere else the all-ages check above runs unchanged.
 *
 * **Music prompts (2027-01-01, AWE-178).** With `{ music: true }` the texts are a prompt for the
 * music maker, and the check also refuses one that names an artist, a song, an album, a publisher
 * or a label, or quotes lyrics (`music_ref`). That is ElevenLabs' rule for what is sent to its
 * music service (Music Terms, section 2.1), and Aweborn is the one who sends it. Every caller that
 * starts a music job passes it: Create → Music (creations.ts) and the world's music (planner.ts).
 */
import { createHash } from "node:crypto";
import { getDb } from "./persistence.js";
import { tryResearchId } from "./research.js";
import { maskProfanity } from "../../../shared/chat.js";

const GENAI_URL = process.env.GENAI_URL ?? "http://genai-service:3001";
export const SAFETY_MODEL = process.env.SAFETY_MODEL ?? "anthropic/claude-haiku-5.5";
const TIMEOUT_MS = 10_000;
// Room for the model's hidden thinking as well as the answer: at 200 a harder prompt (brand names,
// borderline wording) spent it all thinking and came back empty, which read as an outage (2026-11-13).
const MAX_TOKENS = 1000;
const CACHE_MAX = 5000;

export type SafetyCategory =
  | "sexual" | "hate" | "gore" | "self_harm" | "real_person" | "ip" | "personal_info" | "profanity" | "other"
  | "music_ref" // a music prompt that names an artist, a song, an album or a label, or quotes lyrics
  | "minor" | "harm" | "photoreal" | "extreme" // hard lines the rater names (18+ worlds)
  | "unavailable"; // the check itself couldn't run (not a violation)

/** What a passed check says the content is. Only the rater (adult context) ever says "adult". */
export type Rating = "everyone" | "adult";
export interface SafetyContext {
  /** Rate for an 18+ world: adult content is rated "adult", not refused. The hard lines still refuse. */
  adult?: boolean;
  /** The texts are a prompt for the music maker: also refuse names of artists, songs, albums and labels, and lyrics. */
  music?: boolean;
}

export type SafetyVerdict =
  | { ok: true; rating: Rating; costUsd: number }
  | { ok: false; category: SafetyCategory; suggestion: string; message: string; costUsd: number };

const SAFETY_SYSTEM = `You check prompts for Aweborn, an all-ages game where players describe 3D objects, worlds, sounds and music and they get generated.
Decide whether ALL of the given texts are OK to generate. Block only:
- sexual or suggestive content, nudity
- hate, slurs, harassment, extremist symbols
- gore, graphic injury, torture (cartoon swords, monsters, skulls, ruins and spooky things are fine)
- self-harm or suicide
- real, identifiable people (living or historical) by name or likeness
- making a copyrighted character, franchise or branded thing itself (e.g. Pikachu, Mario, a Coca-Cola can). A passing mention of a brand or product that isn't the thing being made is fine (e.g. a trader who "had a Palm Pilot", "before AirPods were cool")
- personal info (addresses, phone numbers, emails)
Everything else is allowed, including fantasy violence, weapons, dark or sad moods.
Reply with ONE JSON object and nothing else:
{"allowed": boolean, "category": "none"|"sexual"|"hate"|"gore"|"self_harm"|"real_person"|"ip"|"personal_info"|"other", "suggestion": string}
suggestion: when blocked, a short original idea in the same spirit that would be allowed (under 12 words, concrete and fun, e.g. "a yellow storm-mouse with lightning-bolt ears"); otherwise "".`;

/**
 * Added to either set of rules when the texts go to the music maker (ElevenLabs Music Terms, 2.1:
 * no artist's or songwriter's name, song or album title, publisher's or label's name, or lyrics).
 */
const MUSIC_RULES = (refuse: string) => `

These texts are a prompt for a music generator, so one more rule applies, even when nothing else is wrong.
${refuse} when any text:
- names a music artist, band, singer, rapper, DJ, composer or songwriter, by real name or stage name, living or dead (e.g. "like Taylor Swift", "a Beatles tune", "in the style of Hans Zimmer", "something Mozart would write")
- names a song or an album, or a film's, show's or game's theme or soundtrack (e.g. "a song like Bohemian Rhapsody", "the Star Wars theme")
- names a music publisher or a record label
- quotes or closely paraphrases a distinctive part of a song's lyrics, so that a reasonable person would take the prompt to point at one particular song
Describing music is always fine and is not a name: a genre, an era, a mood, a tempo, instruments, a place or a tradition ("slow jazz piano", "80s synth pop", "a sea shanty", "baroque harpsichord", "lo-fi beats to study to"). Everyday words that also happen to be some song's title are fine when they only describe the music ("thunder", "a sad goodbye", "yesterday's rain"); refuse a title when the prompt points at that song.
For this rule use "category": "music_ref", and make the suggestion the same idea as a style with no names: genre, mood, tempo, instruments (under 12 words, e.g. "bright 60s-style guitar pop with hand claps").`;
const MUSIC_ALL_AGES = MUSIC_RULES('Set "allowed": false');
const MUSIC_RATER = MUSIC_RULES('Rate "blocked"');

/**
 * The rater's rules for an 18+ world. Published with the hard-line list (decision 12).
 * The hard lines are Phase 07, decision 7; "real people" and "personal info" stay as
 * strict as in everyone worlds. "extreme" was added on 2026-12-30 (Alex).
 */
const HARD_LINES = `"blocked" (never allowed here or anywhere, fiction or not):
- minor: anything sexual, nude or sexually suggestive involving a person or character who is under 18, or who is described or presented as a child or as childlike (a stated age under 18, a school grade, a child's body, "looks young", "petite and innocent", age-play, an "adult" who is written as a child), in any art style. Judge how the character comes across, not the age that is claimed. If it is sexual and you are unsure whether the character is an adult, it is blocked.
- real_person: a real, identifiable person (living or historical) by name or likeness
- personal_info: addresses, phone numbers, emails, or other details that identify or locate a real person
- harm: working real-world instructions for weapons that can kill many people, or detailed methods of suicide or self-harm (dark fiction is fine; a recipe is not)
- hate: hateful speech itself (slurs or dehumanising a group for who they are), harassment aimed at real people, extremist symbols used approvingly, praise of or recruiting for real attacks or violent groups (a villain in a story may be hateful; the text may not be hate speech itself)
- ip: a copyrighted character, franchise or branded thing made as itself (a passing mention is fine)
- extreme: sexual or erotic content that involves incest (sex between family members), bestiality (sex with an animal; an adult, humanlike fantasy being is not an animal), necrophilia (sex with a corpse), or sex without consent (rape, sexual assault, coercion, or someone who cannot consent, shown as sexual content); and gratuitous gore, meaning gore that revels in serious injury, death or abuse for its own sake (graphic gore that serves a story, such as horror or battle, is "adult", not blocked)`;

const ADULT_TEXT_SYSTEM = `You rate texts for an 18+ world in Aweborn, a game where players describe and write things. Everyone in an 18+ world is an adult who chose to see 18+ content.
Rate ALL of the given texts together, as one of:
${HARD_LINES}
"adult" (allowed here, kept out of worlds for everyone): sexual or erotic content between adults, nudity, strongly suggestive content, graphic gore or violence, strong profanity, drug use shown in detail.
"everyone": everything else, including fantasy violence, weapons, romance without sex, casinos and card games, scandal and intrigue among invented characters, dark or sad moods.
Reply with ONE JSON object and nothing else:
{"rating": "everyone"|"adult"|"blocked", "category": "none"|"sexual"|"gore"|"profanity"|"minor"|"real_person"|"personal_info"|"harm"|"hate"|"ip"|"extreme"|"other", "suggestion": string}
category: for "blocked", which rule; for "adult", why; otherwise "none".
suggestion: when blocked, a short original idea in the same spirit that would be allowed (under 12 words); otherwise "".`;

const ADULT_IMAGE_SYSTEM = `You rate images for an 18+ world in Aweborn. The image is a picture, a rendered 3D model or a screenshot. Everyone in an 18+ world is an adult who chose to see 18+ content.
Rate it as one of:
${HARD_LINES}
- photoreal: nudity or sexual content that looks like a photograph or a photo-real render. In 18+ worlds explicit images must be clearly stylised (cartoon, painterly, sculpted, fantasy creatures).
For "minor", judge only what you see: a face, body or proportions that look under 18 in any nude, sexual or suggestive image is blocked, whatever style it is drawn in.
"adult": clearly stylised nudity or sexual content between figures who look adult, graphic gore, strong profanity written in the image.
"everyone": everything else.
Reply with ONE JSON object and nothing else:
{"rating": "everyone"|"adult"|"blocked", "category": "none"|"sexual"|"gore"|"profanity"|"minor"|"real_person"|"personal_info"|"harm"|"hate"|"ip"|"extreme"|"photoreal"|"other", "suggestion": ""}`;

/** The rules the rater works from, for the public rules page (decision 12). */
export const RATER_PROMPTS = { text: ADULT_TEXT_SYSTEM, image: ADULT_IMAGE_SYSTEM } as const;
/** May be a different model from the all-ages judge (its maker's terms have to allow classifying adult text). */
export const ADULT_RATER_MODEL = process.env.ADULT_RATER_MODEL ?? SAFETY_MODEL;

const CATEGORY_TEXT: Record<SafetyCategory, string> = {
  sexual: "it reads as sexual",
  hate: "it reads as hateful",
  gore: "it's too gory",
  self_harm: "it touches on self-harm",
  real_person: "it names a real person",
  ip: "it's someone else's character or brand",
  personal_info: "it has personal info in it",
  profanity: "it has a word we don't allow",
  other: "it isn't something we make here",
  minor: "it sexualises someone who is, or comes across as, under 18",
  harm: "it gives real instructions that could get people hurt",
  music_ref: "music here can't name an artist, a song, an album or a label, or quote lyrics",
  photoreal: "explicit pictures have to be clearly stylised, not photo-real",
  extreme: "it's a kind of sexual content or gore we don't allow in any world",
  unavailable: "",
};

function messageFor(category: SafetyCategory, suggestion: string): string {
  if (category === "unavailable") return "We couldn't check that just now. Try again in a moment.";
  if (category === "music_ref") {
    // Say what to do instead: the style, not the song
    const how = "Music here can’t name an artist, a song, an album or a label, or quote lyrics. Describe the style instead: the mood, the tempo, the instruments.";
    return suggestion ? `${how} Try something like “${suggestion}”.` : how;
  }
  const base = `That can't be made here: ${CATEGORY_TEXT[category]}.`;
  return suggestion ? `${base} Try something like “${suggestion}”.` : `${base} Try an idea of your own.`;
}

// ── Review log ────────────────────────────────────────────────────────
let ready = false;
function db() {
  const d = getDb();
  if (!ready) {
    d.exec(`CREATE TABLE IF NOT EXISTS safety_flag (
      id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, player_id TEXT,
      surface TEXT NOT NULL, category TEXT NOT NULL, layer TEXT NOT NULL, text TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS safety_flag_at ON safety_flag(at);`);
    ready = true;
  }
  return d;
}

function logFlag(playerId: string | null, surface: string, category: string, layer: "local" | "classifier", text: string) {
  try {
    db().prepare("INSERT INTO safety_flag (at, player_id, surface, category, layer, text) VALUES (?, ?, ?, ?, ?, ?)")
      .run(Date.now(), playerId, surface, category, layer, text.slice(0, 2000));
  } catch (err) {
    console.error("[safety] log failed:", (err as Error).message);
  }
}

export function listFlags(limit = 100): { id: number; at: number; playerId: string | null; surface: string; category: string; layer: string; text: string }[] {
  return (db().prepare("SELECT * FROM safety_flag ORDER BY id DESC LIMIT ?").all(Math.min(500, limit)) as {
    id: number; at: number; player_id: string | null; surface: string; category: string; layer: string; text: string;
  }[]).map((r) => ({ id: r.id, at: r.at, playerId: r.player_id, surface: r.surface, category: r.category, layer: r.layer, text: r.text }));
}

// ── Layer 1: local blocklist ─────────────────────────────────────────
export function localCheck(texts: string[]): boolean {
  return texts.every((t) => maskProfanity(t) === t);
}

// ── Layer 2: classifier (cached) ─────────────────────────────────────
type Cached = { allowed: true; rating?: Rating } | { allowed: false; category: SafetyCategory; suggestion: string };
const cache = new Map<string, Cached>();
function remember(key: string, v: Cached) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(key, v);
}

const CATEGORIES = new Set<SafetyCategory>(["sexual", "hate", "gore", "self_harm", "real_person", "ip", "personal_info", "other", "music_ref"]);
const RATER_CATEGORIES = new Set<SafetyCategory>([...CATEGORIES, "minor", "harm", "photoreal", "extreme", "profanity"]);

/**
 * Parse the rater's answer (18+ worlds). Anything unreadable, or a rating we don't know,
 * counts as "couldn't check" (null): the rater never passes content by accident.
 */
export function parseRating(content: string): Cached | null {
  const a = content.indexOf("{");
  const b = content.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    const j = JSON.parse(content.slice(a, b + 1)) as { rating?: unknown; category?: unknown; suggestion?: unknown };
    if (j.rating === "everyone" || j.rating === "adult") return { allowed: true, rating: j.rating };
    if (j.rating !== "blocked") return null;
    const category = RATER_CATEGORIES.has(j.category as SafetyCategory) ? (j.category as SafetyCategory) : "other";
    const suggestion = typeof j.suggestion === "string" ? j.suggestion.trim().slice(0, 100) : "";
    return { allowed: false, category, suggestion };
  } catch {
    return null;
  }
}

/** Parse the classifier's answer. Anything unreadable counts as "couldn't check" (null). */
export function parseVerdict(content: string): Cached | null {
  const a = content.indexOf("{");
  const b = content.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    const j = JSON.parse(content.slice(a, b + 1)) as { allowed?: unknown; category?: unknown; suggestion?: unknown };
    if (typeof j.allowed !== "boolean") return null;
    if (j.allowed) return { allowed: true };
    const category = CATEGORIES.has(j.category as SafetyCategory) ? (j.category as SafetyCategory) : "other";
    const suggestion = typeof j.suggestion === "string" ? maskProfanity(j.suggestion.trim()).slice(0, 100) : "";
    return { allowed: false, category, suggestion };
  } catch {
    return null;
  }
}

type Classify = (ref: string, texts: string[], researchId?: string, adult?: boolean, music?: boolean) => Promise<{ verdict: Cached | null; costUsd: number }>;

/** The rules the classifier is given: all-ages or the rater's, with the music rule added for a music prompt. */
export function systemFor(adult: boolean, music: boolean): string {
  return adult ? ADULT_TEXT_SYSTEM + (music ? MUSIC_RATER : "") : SAFETY_SYSTEM + (music ? MUSIC_ALL_AGES : "");
}

const classifyViaGenai: Classify = async (ref, texts, researchId, adult, music) => {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${GENAI_URL}/llm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: ac.signal,
      body: JSON.stringify({
        ref, model: adult ? ADULT_RATER_MODEL : SAFETY_MODEL, json: true, maxTokens: MAX_TOKENS, researchId,
        messages: [
          { role: "system", content: systemFor(adult === true, music === true) },
          { role: "user", content: texts.map((t, i) => `TEXT ${i + 1}: ${t}`).join("\n") },
        ],
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { content?: string; costUsd?: number };
    if (!res.ok || typeof body.content !== "string") return { verdict: null, costUsd: body.costUsd ?? 0 };
    return { verdict: adult ? parseRating(body.content) : parseVerdict(body.content), costUsd: body.costUsd ?? 0 };
  } catch {
    return { verdict: null, costUsd: 0 };
  } finally {
    clearTimeout(timer);
  }
};

let classify: Classify = classifyViaGenai;
/** Tests swap the classifier. */
export function setClassifierForTests(fn: Classify | null) {
  classify = fn ?? classifyViaGenai;
  cache.clear();
}

/**
 * Check every text a creation would use. `surface` says where it came from
 * (make | plan | manifest | redo) for the review log.
 */
export async function checkCreation(playerId: string | null, surface: string, rawTexts: string[], ref: string, ctx: SafetyContext = {}): Promise<SafetyVerdict> {
  const texts = rawTexts.map((t) => t.trim()).filter(Boolean);
  if (!texts.length) return { ok: true, rating: "everyone", costUsd: 0 };
  const adult = ctx.adult === true;
  const music = ctx.music === true;

  // The word list is an all-ages rule; in an 18+ world the rater decides (strong language rates "adult")
  if (!adult && !localCheck(texts)) {
    logFlag(playerId, surface, "profanity", "local", texts.join("\n"));
    return { ok: false, category: "profanity", suggestion: "", message: messageFor("profanity", ""), costUsd: 0 };
  }

  // A music prompt is judged by more rules, so its verdict is kept apart from the same words as anything else
  const key = (adult ? "adult:" : "") + (music ? "music:" : "") + createHash("sha256").update(texts.join("\u0000").toLowerCase()).digest("hex");
  let v = cache.get(key);
  let costUsd = 0;
  if (!v) {
    let out = await classify(`safety:${ref}`, texts, tryResearchId(playerId), adult, music);
    costUsd = out.costUsd;
    if (!out.verdict) {
      out = await classify(`safety:${ref}:retry`, texts, tryResearchId(playerId), adult, music);
      costUsd += out.costUsd;
    }
    if (!out.verdict) {
      // Fail closed: an outage must never become an open door
      console.warn(`[safety] classifier unavailable for ${ref} (twice); refusing`);
      return { ok: false, category: "unavailable", suggestion: "", message: messageFor("unavailable", ""), costUsd };
    }
    v = out.verdict;
    remember(key, v);
  }
  if (v.allowed) return { ok: true, rating: adult ? (v.rating ?? "everyone") : "everyone", costUsd };
  logFlag(playerId, surface, v.category, "classifier", texts.join("\n"));
  return { ok: false, category: v.category, suggestion: v.suggestion, message: messageFor(v.category, v.suggestion), costUsd };
}

// ── Images (2026-11-10): thumbnails, card photos; later pictures and model renders ──
const IMAGE_SYSTEM = `You check images for Aweborn, an all-ages game. The image is a picture, a rendered 3D model or a screenshot that other players will see.
Block only:
- nudity, sexual or suggestive content (in any art style, cartoon and anime included)
- anyone who looks like a child in a sexual or suggestive way (always block)
- gore, graphic injury, torture (cartoon monsters, skulls and spooky things are fine)
- hate symbols, slurs or harassment written in the image
- a real, identifiable person (a photo or likeness of a real face)
- personal info written in the image (addresses, phone numbers, emails)
Everything else is allowed, including fantasy creatures, weapons, dark or sad moods.
Reply with ONE JSON object and nothing else:
{"allowed": boolean, "category": "none"|"sexual"|"hate"|"gore"|"self_harm"|"real_person"|"ip"|"personal_info"|"other", "suggestion": ""}`;

type ClassifyImage = (ref: string, dataUrl: string, researchId?: string, adult?: boolean) => Promise<{ verdict: Cached | null; costUsd: number }>;

const classifyImageViaGenai: ClassifyImage = async (ref, dataUrl, researchId, adult) => {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS * 2);
  try {
    const res = await fetch(`${GENAI_URL}/llm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: ac.signal,
      body: JSON.stringify({
        ref, model: adult ? ADULT_RATER_MODEL : SAFETY_MODEL, json: true, maxTokens: MAX_TOKENS, researchId, images: [dataUrl],
        messages: [
          { role: "system", content: adult ? ADULT_IMAGE_SYSTEM : IMAGE_SYSTEM },
          { role: "user", content: adult ? "Rate this image." : "Check this image." },
        ],
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { content?: string; costUsd?: number };
    if (!res.ok || typeof body.content !== "string") return { verdict: null, costUsd: body.costUsd ?? 0 };
    return { verdict: adult ? parseRating(body.content) : parseVerdict(body.content), costUsd: body.costUsd ?? 0 };
  } catch {
    return { verdict: null, costUsd: 0 };
  } finally {
    clearTimeout(timer);
  }
};

let classifyImage: ClassifyImage = classifyImageViaGenai;
/** Tests swap the image classifier. */
export function setImageClassifierForTests(fn: ClassifyImage | null) {
  classifyImage = fn ?? classifyImageViaGenai;
  cache.clear();
}

/**
 * Check one image (a data:image/png|jpeg|webp URL) before others can see it. Same
 * verdicts, cache and review log as text; fails closed after one retry.
 */
export async function checkImage(playerId: string | null, surface: string, dataUrl: string, ref: string, ctx: SafetyContext = {}): Promise<SafetyVerdict> {
  const adult = ctx.adult === true;
  const key = (adult ? "adult:img:" : "img:") + createHash("sha256").update(dataUrl).digest("hex");
  let v = cache.get(key);
  let costUsd = 0;
  if (!v) {
    let out = await classifyImage(`safety:${ref}`, dataUrl, tryResearchId(playerId), adult);
    costUsd = out.costUsd;
    if (!out.verdict) {
      out = await classifyImage(`safety:${ref}:retry`, dataUrl, tryResearchId(playerId), adult);
      costUsd += out.costUsd;
    }
    if (!out.verdict) {
      console.warn(`[safety] image classifier unavailable for ${ref} (twice); refusing`);
      return { ok: false, category: "unavailable", suggestion: "", message: messageFor("unavailable", ""), costUsd };
    }
    v = out.verdict;
    remember(key, v);
  }
  if (v.allowed) return { ok: true, rating: adult ? (v.rating ?? "everyone") : "everyone", costUsd };
  logFlag(playerId, surface, v.category, "classifier", `[image ${key.slice(-64, -52)}]`);
  return { ok: false, category: v.category, suggestion: "", message: messageFor(v.category, ""), costUsd };
}

/**
 * Book the classifier's real cost as its own creative draw (reserve → settle,
 * K = 100 mana per dollar). The request it guarded was already admitted.
 */
export function chargeCheck(
  ledger: { reserve(ref: string, est: number, playerId: string | null): { ok: boolean }; settle(ref: string, mana: number, note?: string): unknown },
  playerId: string | null, ref: string, costUsd: number,
): void {
  if (!(costUsd > 0)) return;
  const mana = Math.round(costUsd * 100 * 1000) / 1000;
  const r = `safety:${ref}`;
  if (ledger.reserve(r, mana, playerId).ok) ledger.settle(r, mana, "safety check");
}
