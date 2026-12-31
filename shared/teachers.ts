/**
 * The teachers of Firstlight (Phase 11, slice 4): the optional tutorials.
 *
 * "Each is a building or station in the village with an NPC teacher. Locked tools in the
 * Make sheet say which teacher unlocks them and point there" (Q12). Placing a world and
 * shaping terrain come first, "standing right beside the exit so most people do them" (Q3):
 * the World teacher and the Terrain teacher stand either side of Origin's door. The Making
 * teacher and the Games teacher stand where the lane meets the village street.
 *
 * A teacher's lines are fixed text, like the Wellkeeper's: what the tool is, where it is used
 * and what it needs. A teacher never speaks first. Being shown a tool opens it (the ladder's
 * `taught`, shared/progress.ts); using it once is the step chapter 5 counts, as before.
 *
 * None of these tools can be used inside Origin (it is closed to building, and a world is
 * planted out in space), so a teacher shows and sends: the doing happens out there.
 * The tool's guide goes out with them (`shared/guides.ts`): it begins at "Show me".
 *
 * Pure: the app draws them, tests hold them.
 */
import { TAUGHT_TOOLS, TOOL_LABELS, type Tool } from "./progress.js";

export const TEACHER_IDS = ["world", "terrain", "making", "games"] as const;
export type TeacherId = (typeof TEACHER_IDS)[number];

export interface Teacher {
  id: TeacherId;
  /** The tool this teacher shows. */
  tool: Tool;
  /** As the lock and the label say it. */
  name: string;
  /** Where the teacher stands, in Origin's coordinates (shared/origin-interior.ts). */
  x: number;
  z: number;
  /** Within this, the use button says TALK. */
  reach: number;
  /** One line under the name, seen from afar. */
  sign: string;
  /** What the teacher says: what the tool is, and what it needs. */
  lines: readonly string[];
  /** Said once the tool is open: where to go and what to press. */
  next: string;
}

const REACH = 2.2;

export const TEACHERS: Readonly<Record<TeacherId, Teacher>> = Object.freeze({
  // Either side of the door, a little beyond it: the last two things passed on the way out (Q3)
  world: {
    id: "world", tool: "plant", name: "The World teacher", x: -4.6, z: 18, reach: REACH,
    sign: "A world of your own",
    lines: [
      "A world is a place of your own in the universe. You plant it out in space, and it stays there.",
      "Then you step inside and build, and anyone with its link or its card can visit.",
    ],
    next: "Go out through the door, fly to a spot you like and open Plant.",
  },
  terrain: {
    id: "terrain", tool: "plan", name: "The Terrain teacher", x: -4.6, z: 12, reach: REACH,
    sign: "Shape the land",
    lines: [
      "Plan shapes the land of a world from what you describe. It shows you a plan first, and nothing is built until you say so.",
      "It works inside a world you can build in, and it needs a saved player and some mana.",
    ],
    next: "Step inside a world of your own and open Plan.",
  },
  // Where the lane meets the street
  making: {
    id: "making", tool: "create", name: "The Making teacher", x: 18, z: 11.5, reach: REACH,
    sign: "Make things from a thought",
    lines: [
      "Create makes a thing from a thought: describe it, and it appears in front of you.",
      "It works inside a world you can build in, and it needs a saved player and some mana. You have mana to make with every day.",
    ],
    next: "Step inside a world you can build in and open Create.",
  },
  games: {
    id: "games", tool: "game", name: "The Games teacher", x: 18, z: 16.5, reach: REACH,
    sign: "Turn a world into a game",
    lines: [
      "A world can hold a game. You mark where it is played and choose its rules, and whoever visits can play.",
      "Games opens inside a world you made or help to build.",
    ],
    next: "Step inside a world of your own, open Make and choose Game.",
  },
});

/** The teacher a player at (x, z) would talk to right now: the nearest within reach, or null. */
export function teacherAt(x: number, z: number): Teacher | null {
  let best: Teacher | null = null;
  let bestDist = Infinity;
  for (const t of Object.values(TEACHERS)) {
    const d = Math.hypot(t.x - x, t.z - z);
    if (d <= t.reach && d < bestDist) { best = t; bestDist = d; }
  }
  return best;
}

/** The teacher who shows a tool; null for a tool no teacher shows (the Library). */
export function teacherOf(tool: Tool): Teacher | null {
  return Object.values(TEACHERS).find((t) => t.tool === tool) ?? null;
}

/** Where someone sent to a teacher stands, and that they face the teacher: two steps in front, on the village's side. */
export function standBefore(t: Teacher): { at: { x: number; z: number }; face: { x: number; z: number } } {
  // Toward the middle of the street's end nearest them, so nobody is put against the world's edge
  const toward = t.x < 0 ? { x: 0, z: 15 } : { x: 14, z: 13.75 };
  const dx = toward.x - t.x, dz = toward.z - t.z;
  const len = Math.hypot(dx, dz) || 1;
  return { at: { x: t.x + (dx / len) * 1.8, z: t.z + (dz / len) * 1.8 }, face: { x: t.x, z: t.z } };
}

/**
 * What a teacher's sheet says and offers, from where the player is on the ladder:
 *   'early'  the required set is not done: come back after your first flight
 *   'show'   the tool can be shown now
 *   'shown'  it already has been
 */
export function teacherState(requiredDone: boolean, taught: Partial<Record<Tool, true>>, t: Teacher): "early" | "show" | "shown" {
  if (!requiredDone) return "early";
  return taught[t.tool] ? "shown" : "show";
}

/** The words for each state. */
export function teacherOffer(state: "early" | "show" | "shown", t: Teacher): string {
  const tool = TOOL_LABELS[t.tool];
  if (state === "early") return `Finish your first flight, then come back and I will show you ${tool}.`;
  if (state === "show") return `Shall I show you ${tool}?`;
  return `${tool} is open for you. ${t.next}`;
}

/** Every taught tool has its teacher (a test holds this; here so the app can rely on it). */
export const TEACHER_TOOLS: readonly Tool[] = TAUGHT_TOOLS;
