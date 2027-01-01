/**
 * A created voice, as a form (Alex, 2027-01-01: "Yes, players should get created voices. with the
 * suggested limits"; docs/research/2026-12-created-voices).
 *
 * A player describes a character in their own words. Our text model fills this form by picking
 * from the lists below; it writes no free text. `voiceSentence` (our code, not a model) turns the
 * form into the one sentence the voice maker gets. So nothing a player typed can reach the voice
 * maker or be kept there: a name, a personal detail or an odd phrase cannot pass through a pick
 * list. Two rules are structural for the same reason: there is no age under "young adult" to
 * pick, and no field in which to name a real person.
 *
 * The same picks are the same voice for everyone (`voiceSpecKey`): voices are shared, never a
 * player's own. Growing a list is fine; adding a free-text field would break the Privacy claim.
 */

export const VOICE_SPEC = {
  kind: ["human", "small creature", "large creature", "giant", "machine", "spirit"],
  age: ["young adult", "adult", "middle-aged", "elderly"],
  gender: ["man", "woman", "neither"],
  pitch: ["very low", "low", "middle", "high"],
  pace: ["slow", "measured", "even", "quick"],
  texture: ["gravelly", "breathy", "smooth", "nasal", "booming", "thin", "husky", "warm", "dry", "metallic"],
  accent: [
    "neutral American", "Southern American", "New York", "Canadian", "neutral British", "rural English", "Scottish", "Irish", "Welsh",
    "Australian", "French", "German", "Italian", "Spanish", "Scandinavian", "Eastern European", "Indian", "West African", "Caribbean", "Japanese",
  ],
  manner: ["calm", "stern", "cheerful", "sly", "weary", "grand", "timid", "menacing", "kind"],
} as const;

type Pick<K extends keyof typeof VOICE_SPEC> = (typeof VOICE_SPEC)[K][number];
export interface VoiceSpec {
  kind: Pick<"kind">; age: Pick<"age">; gender: Pick<"gender">; pitch: Pick<"pitch">; pace: Pick<"pace">;
  /** Up to two, in list order. */
  texture: Pick<"texture">[];
  accent: Pick<"accent">;
  /** Up to two, in list order. */
  manner: Pick<"manner">[];
}

const one = <K extends keyof typeof VOICE_SPEC>(k: K, v: unknown): Pick<K> | null =>
  typeof v === "string" && (VOICE_SPEC[k] as readonly string[]).includes(v) ? (v as Pick<K>) : null;
const some = <K extends "texture" | "manner">(k: K, v: unknown): Pick<K>[] => {
  const given = Array.isArray(v) ? v : [];
  // List order, so the same picks in another order are the same voice
  return (VOICE_SPEC[k] as readonly string[]).filter((x) => given.includes(x)).slice(0, 2) as Pick<K>[];
};

/** Only values from the lists survive. Null unless every single-pick field is a listed value: a half-read form makes no voice. */
export function cleanVoiceSpec(raw: unknown): VoiceSpec | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const kind = one("kind", r.kind), age = one("age", r.age), gender = one("gender", r.gender), pitch = one("pitch", r.pitch), pace = one("pace", r.pace), accent = one("accent", r.accent);
  if (!kind || !age || !gender || !pitch || !pace || !accent) return null;
  return { kind, age, gender, pitch, pace, texture: some("texture", r.texture), accent, manner: some("manner", r.manner) };
}

const KIND_WORDS: Record<VoiceSpec["kind"], string> = {
  human: "", "small creature": "a small fantasy creature", "large creature": "a large fantasy creature", giant: "a giant", machine: "a machine", spirit: "a spirit",
};
const list = (xs: readonly string[]): string => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs[0] ?? "");
const an = (w: string): string => (/^[aeiou]/i.test(w) ? "an" : "a");

/** The sentence the voice maker gets. Every word of it is ours. */
export function voiceSentence(s: VoiceSpec): string {
  const who = s.gender === "neither" ? "adult" : s.gender; // "an elderly adult" never reads as a child
  const person = s.age === "adult" && who === "adult" ? "An adult" : `${an(s.age)[0].toUpperCase()}${an(s.age).slice(1)} ${s.age === "adult" ? "adult " : `${s.age} `}${who}`;
  const voice = [s.pitch === "middle" ? "mid-pitched" : `${s.pitch}-pitched`, ...s.texture].join(", ");
  const being = KIND_WORDS[s.kind] ? `, the voice of ${KIND_WORDS[s.kind]}` : "";
  const manner = s.manner.length ? ` The manner is ${list(s.manner)}.` : "";
  return `${person} with a ${voice} voice${being}, speaking at ${an(s.pace)} ${s.pace} pace with ${an(s.accent)} ${s.accent} accent.${manner}`;
}

/** The same picks, the same key: one shared voice per key. */
export const voiceSpecKey = (s: VoiceSpec): string =>
  [s.kind, s.age, s.gender, s.pitch, s.pace, s.texture.join("+"), s.accent, s.manner.join("+")].join("|");

/** The form, for the model that fills it (one line per field). */
export const VOICE_SPEC_FORM = (Object.keys(VOICE_SPEC) as (keyof typeof VOICE_SPEC)[])
  .map((k) => `"${k}": ${k === "texture" || k === "manner" ? "a list of 0 to 2 of" : "one of"} ${VOICE_SPEC[k].map((v) => `"${v}"`).join(" | ")}`)
  .join(",\n  ");

/** Short words for a panel: "elderly man · low, gravelly · slow · rural English". */
export const voiceSpecWords = (s: VoiceSpec): string =>
  [`${s.age}${s.gender === "neither" ? "" : ` ${s.gender}`}${s.kind === "human" ? "" : `, ${s.kind}`}`, [s.pitch, ...s.texture].join(", "), s.pace, s.accent].join(" · ");
