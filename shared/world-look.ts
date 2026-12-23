/**
 * A world's look (2026-12-23): the few facts about a world's interior that its
 * card painting is made from (src/lib/cardPainting.ts): sky, sun, ground
 * colours, terrain features, and roughly how much has been made there.
 *
 * The server reads them from the world's own doc and mirrors them, as one
 * small JSON string, onto the world's universe entry (`WorldEntry.look`), so a
 * card can be painted without loading the world. Like the world's music, an
 * 18+ world's look stays inside it.
 *
 * Everything here is treated as untrusted: only well-formed colours and known
 * feature names survive `parseWorldLook`.
 */

export interface WorldLook {
  /** Sky colours, zenith then horizon. */
  sky?: [string, string];
  /** The sun's colour. */
  sun?: string;
  /** Ground colours, in the terrain's own order (at most 4). */
  ground?: string[];
  /** Terrain feature types present (blueprint FEATURE_TYPES). */
  features?: string[];
  /** Things placed in the world, counted up to `LOOK_MAX_THINGS`. */
  things?: number;
}

export const LOOK_FEATURES = ["plateau", "hill", "pond", "path", "cliff", "floating-island"] as const;
/** Past this the painting doesn't change, so the universe entry doesn't either. */
export const LOOK_MAX_THINGS = 6;
const LOOK_MAX_GROUND = 4;
/** A look is a few short fields; anything longer isn't one. */
export const LOOK_MAX_LENGTH = 400;

const COLOR = /^#[0-9a-f]{6}$/i;
const color = (v: unknown): string | undefined => (typeof v === "string" && COLOR.test(v) ? v.toLowerCase() : undefined);

function clean(v: unknown): WorldLook | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const out: WorldLook = {};
  if (Array.isArray(o.sky)) {
    const [zenith, horizon] = [color(o.sky[0]), color(o.sky[1])];
    if (zenith && horizon) out.sky = [zenith, horizon];
  }
  const sun = color(o.sun);
  if (sun) out.sun = sun;
  if (Array.isArray(o.ground)) {
    const ground = o.ground.map(color).filter((c): c is string => !!c).slice(0, LOOK_MAX_GROUND);
    if (ground.length) out.ground = ground;
  }
  if (Array.isArray(o.features)) {
    const features = LOOK_FEATURES.filter((f) => (o.features as unknown[]).includes(f));
    if (features.length) out.features = features;
  }
  if (typeof o.things === "number" && Number.isFinite(o.things) && o.things >= 1) {
    out.things = Math.min(LOOK_MAX_THINGS, Math.floor(o.things));
  }
  return Object.keys(out).length ? out : null;
}

/** The look from a universe entry's `look` string. Null if absent or malformed. */
export function parseWorldLook(raw: unknown): WorldLook | null {
  if (typeof raw !== "string" || raw.length > LOOK_MAX_LENGTH) return null;
  try {
    return clean(JSON.parse(raw));
  } catch {
    return null;
  }
}

const parseJson = (raw: unknown): unknown => {
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

/**
 * The look of a world, from its doc: the `terrain` map's `voxel` and `sky`
 * JSON strings and the number of placed objects. Returns the canonical string
 * to store (same world → same string), or null for a world nobody has shaped:
 * no planned ground, no sky, nothing placed.
 */
export function worldLookOf(voxelRaw: unknown, skyRaw: unknown, objectCount: number): string | null {
  const voxel = parseJson(voxelRaw) as { blocks?: { color?: unknown }[]; features?: { type?: unknown }[] } | null;
  const sky = parseJson(skyRaw) as { zenith?: unknown; horizon?: unknown; sun?: { color?: unknown } } | null;
  const look = clean({
    sky: sky ? [sky.zenith, sky.horizon] : undefined,
    sun: sky?.sun?.color,
    ground: Array.isArray(voxel?.blocks) ? voxel.blocks.map((b) => b?.color) : undefined,
    features: Array.isArray(voxel?.features) ? voxel.features.map((f) => f?.type) : undefined,
    things: objectCount,
  });
  return look ? JSON.stringify(look) : null;
}
