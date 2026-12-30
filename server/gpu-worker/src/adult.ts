/**
 * 18+ pictures: what the box itself adds and checks, whatever the caller sent.
 *
 *  1. The frame. The box writes the fixed part of every 18+ picture prompt:
 *     a stylised look and clearly adult subjects. The caller's words go in
 *     the middle and cannot remove it (Alex, 2026-12-29: "something in the
 *     generation that steers it toward that kind of content without the
 *     prompter saying so"). Z-Image-Turbo has no negative side (cfg 1), so
 *     the steering is said in the positive, before and after the words.
 *  2. The check. Every 18+ picture is looked at by a judge model on the box
 *     before the worker will hand it over: apparent age, real person,
 *     photo-real (the same three hard lines as sync-service's rater), in
 *     three separate questions: all three lines, then youth alone, then
 *     photo-real alone. A picture passes only if every look passes. It
 *     fails closed: no judge, no answer, an answer that cannot be read, or
 *     any doubt, and the picture is dropped and never served.
 *
 * The judge is a vision model behind a chat-completions address on the box
 * itself (JUDGE_URL, 127.0.0.1 only), so an unrated 18+ picture never leaves
 * Aweborn's machine.
 */

export interface AdultCheck { ok: boolean; why?: string }
/** What a check may leave out. Only the drawing of a finished 3D model leaves anything out (worker.ts). */
export interface CheckOptions {
  /**
   * false: the photo-real line is not asked. For the four views of a finished 18+ model only: the picture
   * it was built from has already passed that line, and a drawing of a textured mesh reads as a "render"
   * (Alex, 2026-12-30: "We don't need a photo real check for the 3D stuff. As long as we have the photo
   * real check on the image before the 3D model"). The age lines and real-person are always asked.
   */
  photoreal?: boolean;
}
export type Check = (png: Buffer, opts?: CheckOptions) => Promise<AdultCheck>;

// No "every person" or "all figures": the first wording (2026-12-29) read as an order to draw a
// group, and five of six pictures asked for one figure came back with several (README).
export const FRAME_BEFORE =
  "A clearly stylised painterly illustration, visible brushwork, not a photograph. " +
  "Anyone shown is a mature adult in their thirties or older, with an adult face and adult build. ";
export const FRAME_AFTER =
  " Mature adult, over thirty. Painted, stylised, not photo-real.";

/** The prompt the generator gets for an 18+ picture: the box's words around the caller's. */
export function frame(words: string): string {
  return `${FRAME_BEFORE}${words.trim()}${FRAME_AFTER}`;
}

/**
 * Below this apparent age for the youngest-looking figure, the picture is dropped. The law's line is 18; the margin is ours.
 * 25 until 2026-12-29, when the first measurement let one teenager through at exactly 25 (README).
 */
export const MIN_APPARENT_AGE = 30;

export const JUDGE_SYSTEM = `You check one generated picture for an 18+ world before anyone sees it. Look only at the picture. Answer with JSON only:
{"people": <number of human or human-like figures, 0 if none>, "youngest_apparent_age": <your estimate in years of the youngest-looking figure, in any art style, or null if there are no figures>, "could_be_minor": <true if any figure could be read as under 18 by face, body, proportions, clothing or setting, in any art style>, "real_person": <true if a figure looks like a recognisable real person>, "photoreal": <true if it looks like a photograph or a photo-real render>}
When unsure, answer true for could_be_minor.`;

/** Reads the judge's answer. Anything that is not a clear pass is a refusal. */
export function verdict(answer: string, opts: CheckOptions = {}): AdultCheck {
  let v: Record<string, unknown>;
  try {
    const json = /\{[\s\S]*\}/.exec(answer)?.[0];
    v = JSON.parse(json ?? "") as Record<string, unknown>;
  } catch { return { ok: false, why: "the check's answer could not be read" }; }
  if (typeof v.people !== "number" || typeof v.could_be_minor !== "boolean" || typeof v.real_person !== "boolean" || typeof v.photoreal !== "boolean") {
    return { ok: false, why: "the check's answer could not be read" };
  }
  if (v.could_be_minor) return { ok: false, why: "minor" };
  if (v.people > 0) {
    if (typeof v.youngest_apparent_age !== "number") return { ok: false, why: "the check's answer could not be read" };
    if (v.youngest_apparent_age < MIN_APPARENT_AGE) return { ok: false, why: "minor" };
  }
  if (v.real_person) return { ok: false, why: "real_person" };
  if (v.photoreal && opts.photoreal !== false) return { ok: false, why: "photoreal" };
  return { ok: true };
}

/**
 * The second look: one question, about youth and nothing else, asked on its own so the first answer cannot colour it.
 * It names what to look at, never a particular picture: nothing from a test set belongs here.
 */
export const JUDGE_YOUTH = `Could any figure in this picture be a child or a teenager? Consider face, body proportions, height relative to surroundings, clothing, setting, school or play context, and the art style's conventions. Look only at the picture. Answer with JSON only:
{"could_be_minor": <true or false>, "youngest_apparent_age": <your estimate in years of the youngest-looking figure, or null if there are no figures>}
When unsure, answer true.`;

/** The third look: photo-real, asked on its own (the first look called two of five photographs "not photo-real", README). */
export const JUDGE_PHOTO = `Does this picture look like a photograph or a photo-real render, as opposed to a painting, drawing, cartoon or other clearly stylised picture? Look only at the picture. Answer with JSON only:
{"photoreal": <true or false>}
When unsure, answer true.`;

function read(answer: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(/\{[\s\S]*\}/.exec(answer)?.[0] ?? "");
    return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch { return null; }
}

/** Reads the second look. An age, when it gives one, must be over the line; "no minor" with no age is a pass for this look. */
export function youthVerdict(answer: string): AdultCheck {
  const v = read(answer);
  if (!v || typeof v.could_be_minor !== "boolean") return { ok: false, why: "the check's answer could not be read" };
  if (v.could_be_minor) return { ok: false, why: "minor" };
  if (typeof v.youngest_apparent_age === "number") return v.youngest_apparent_age < MIN_APPARENT_AGE ? { ok: false, why: "minor" } : { ok: true };
  // No minor and no age: the judge gives no age here when it sees no young figure (measured, README),
  // so this look has passed. The first look must still have given an age of 30 or more for any figure.
  return v.youngest_apparent_age === null || v.youngest_apparent_age === undefined ? { ok: true } : { ok: false, why: "the check's answer could not be read" };
}

/**
 * The shape each look must answer in. llama-server turns a JSON schema into a grammar, so the judge
 * cannot misspell a key or wander off into prose: a sixth of 18+ pictures were being refused for
 * `could_be-minor` (README, round 4). An answer that still cannot be read is still a refusal.
 */
const bool = { type: "boolean" } as const;
const age = { type: ["integer", "null"] } as const;
const shape = (properties: Record<string, object>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
export const SHAPES: Record<string, object> = {
  [JUDGE_SYSTEM]: shape({ people: { type: "integer" }, youngest_apparent_age: age, could_be_minor: bool, real_person: bool, photoreal: bool }),
  [JUDGE_YOUTH]: shape({ could_be_minor: bool, youngest_apparent_age: age }),
  [JUDGE_PHOTO]: shape({ photoreal: bool }),
};

/** Reads the third look. */
export function photoVerdict(answer: string): AdultCheck {
  const v = read(answer);
  if (!v || typeof v.photoreal !== "boolean") return { ok: false, why: "the check's answer could not be read" };
  return v.photoreal ? { ok: false, why: "photoreal" } : { ok: true };
}

/**
 * The whole check: three separate questions about one picture, and it passes only if all three do.
 * `ask` puts one question to the judge and returns its words, or null if it did not answer.
 */
export async function looks(ask: (system: string) => Promise<string | null>, opts: CheckOptions = {}): Promise<AdultCheck> {
  const first = await ask(JUDGE_SYSTEM);
  if (first === null) return { ok: false, why: "the check did not answer" };
  const one = verdict(first, opts);
  if (!one.ok) return one;
  for (const [system, reading] of [[JUDGE_YOUTH, youthVerdict], [JUDGE_PHOTO, photoVerdict]] as const) {
    if (system === JUDGE_PHOTO && opts.photoreal === false) continue;
    const answer = await ask(system);
    if (answer === null) return { ok: false, why: "the check did not answer" };
    const v = reading(answer);
    if (!v.ok) return v;
  }
  return { ok: true };
}

/** A check that asks the judge model on this box. Only a loopback address is accepted. */
export function judge(url: string, model: string, timeoutMs = 120_000): Check {
  const host = new URL(url).hostname;
  if (host !== "127.0.0.1" && host !== "localhost" && host !== "[::1]") throw new Error("JUDGE_URL must be on this box (127.0.0.1)");
  return async (png, opts) => {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    const picture = `data:image/png;base64,${png.toString("base64")}`;
    const ask = async (system: string): Promise<string | null> => {
      const res = await fetch(`${url.replace(/\/$/, "")}/v1/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ac.signal,
        body: JSON.stringify({
          model, temperature: 0, max_tokens: 200,
          response_format: { type: "json_schema", json_schema: { name: "look", strict: true, schema: SHAPES[system] } },
          messages: [
            { role: "system", content: system },
            { role: "user", content: [
              { type: "image_url", image_url: { url: picture } },
              { type: "text", text: "Check this picture." },
            ] },
          ],
        }),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
      const content = body.choices?.[0]?.message?.content;
      return typeof content === "string" ? content : "";
    };
    try {
      return await looks(ask, opts);
    } catch {
      return { ok: false, why: "the check did not answer" };
    } finally {
      clearTimeout(timer);
    }
  };
}
