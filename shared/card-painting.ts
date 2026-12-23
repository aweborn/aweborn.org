/**
 * A world's card painting from the image model (2026-12-23, a trial Alex asked
 * for): the brief the model is given.
 *
 * The built-in painter (src/lib/cardPainting.ts) paints a card from a world's
 * colours and terrain, but can't show what the world holds. This brief can: it
 * names the ground, the sky and the things that stand in the world, in the
 * words they were made from, and asks for the manner of the printed Origin
 * card. The built-in painting stays the card's art until a model painting
 * exists, and is what a world goes back to if its makers don't keep one.
 */

/** What an image costs is `makeEstimate("image")` (shared/make-costs.ts). */
export const CARD_PAINTING_REF = "cardart";

/** The Origin card's manner, said to a model. Appended to every brief. */
export const CARD_PAINTING_STYLE =
  "Painted like flat layered gouache: brushy bands of cloud swirl around the scene like a tunnel, simple angular shapes, " +
  "a few shards of light adrift, dusk violet at the edges, a glowing centre. Wide view, the subject in the middle. " +
  "No text, no people, no border.";

/** The whole brief must fit what a creation job takes (creations.ts → startJob). */
export const CARD_PAINTING_MAX = 600;

export interface CardPaintingFacts {
  name: string;
  /** Sky colours, zenith then horizon (hex). */
  sky?: [string, string];
  /** Ground: the terrain blocks' names ("Ash", "Moss"). */
  ground?: string[];
  /** Terrain feature types (blueprint FEATURE_TYPES). */
  features?: string[];
  /** What stands in the world: the words its things were made from. */
  things?: string[];
}

const FEATURE_WORDS: Record<string, string> = {
  hill: "rolling hills", plateau: "a plateau", cliff: "cliffs", pond: "a pond", path: "a winding path", "floating-island": "islands floating in the sky",
};

/** A plain colour word for a hex, so a model that can't read hex still gets the sky right. */
export function colourWord(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "";
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const tone = l < 0.22 ? "dark " : l > 0.72 ? "pale " : "";
  if (d < 0.1) return l < 0.15 ? "black" : l > 0.85 ? "white" : `${tone}grey`;
  const h = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  const hue = h < 15 ? "red" : h < 42 ? "orange" : h < 68 ? "yellow" : h < 160 ? "green" : h < 195 ? "teal" : h < 255 ? "blue" : h < 290 ? "violet" : h < 340 ? "pink" : "red";
  return tone + hue;
}

const tidy = (s: string, max: number): string => s.replace(/[\r\n"“”]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

/**
 * The brief for a world's card painting. Deterministic; at most
 * `CARD_PAINTING_MAX` characters, with the style always whole: the list of
 * things is what gives way.
 */
export function cardPaintingBrief(f: CardPaintingFacts): string {
  const parts: string[] = [`A painting of the inside of a world called "${tidy(f.name, 40) || "Unnamed"}".`];
  const land = [
    f.ground?.length ? `ground of ${f.ground.slice(0, 3).map((g) => tidy(g, 20).toLowerCase()).filter(Boolean).join(", ")}` : "",
    ...(f.features ?? []).map((t) => FEATURE_WORDS[t] ?? "").filter(Boolean).slice(0, 3),
  ].filter(Boolean);
  if (land.length) parts.push(`The land: ${land.join(", ")}.`);
  if (f.sky) {
    const [zenith, horizon] = [colourWord(f.sky[0]), colourWord(f.sky[1])];
    if (zenith && horizon) parts.push(zenith === horizon ? `A ${zenith} sky.` : `The sky goes from ${zenith} overhead to ${horizon} at the horizon.`);
  }
  const room = CARD_PAINTING_MAX - CARD_PAINTING_STYLE.length - parts.join(" ").length - 2;
  const things: string[] = [];
  let used = "Standing in it: ".length + 1;
  for (const raw of f.things ?? []) {
    const t = tidy(raw, 60).replace(/[.;,\s]+$/, "");
    if (!t || things.some((x) => x.toLowerCase() === t.toLowerCase())) continue;
    if (used + t.length + 2 > room) break;
    things.push(t);
    used += t.length + 2;
  }
  if (things.length) parts.push(`Standing in it: ${things.join("; ")}.`);
  else if (!land.length) parts.push("Nothing has been built yet: open, quiet space.");
  return `${parts.join(" ")} ${CARD_PAINTING_STYLE}`.slice(0, CARD_PAINTING_MAX);
}

/** A stored card painting is one of our own image files: `<sha256>.webp`. */
export const isCardArtFile = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}\.webp$/.test(v);

/** `{ cardArt }` from an untrusted value. */
export function cardArtField(v: unknown): { cardArt?: string } {
  return isCardArtFile(v) ? { cardArt: v } : {};
}
