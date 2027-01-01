/**
 * Firstlight, the tutorial village inside Origin (Phase 11, slice 3).
 *
 * A first-timer who opens Origin's card, or the game with no card, lands here, on the ground:
 * alone for the first steps (walk, sprint, jump), then along a path into the shared village,
 * where they place a block on their own plot, go out through Origin's door and fly (Q3, Q4, Q11).
 * Any other card opens its own world (Q1 taken back, Alex 2026-12-31); the first three steps
 * are prompted there too (`promptedElsewhere`), and Firstlight teaches the rest.
 *
 * "Tutorial steps are data pinned to places" (Q9): this file is that data. The places use
 * the same coordinates as `origin-interior.ts` (the Mana Well at 0, 0; a returning player
 * arrives at z = 8 facing the well; the door is at z = 15, behind them), and all of them lie
 * on Origin's own ground, which is 40 m across like every world's (a player is held inside
 * ±19.5 m). Firstlight is the east and north-east of it: a lane up the east side, then the
 * village in the corner beside the door. The way from the first step to the door stays more
 * than twelve metres from the well and the Wellkeeper: a first-timer is not asked for money (Q8).
 *
 * Which step a player is on comes from the ladder (`shared/progress.ts` → `learned`), so the
 * village and Your journey can never disagree. Pure: the app draws it, tests hold it.
 */
import { ORIGIN_FIXTURES } from "./origin-interior.js";
import type { Skill } from "./progress.js";

export interface Spot { x: number; z: number }

export const FIRSTLIGHT = {
  /** Where a first-timer stands first, facing +z: the way to walk is straight ahead. */
  start: { x: 16, z: -17 } as Spot,
  /** The first light: walking to it is the first step. */
  walkLight: { x: 16, z: -9.5 } as Spot,
  /** The second light, further off: far enough that sprinting is felt. */
  sprintLight: { x: 16, z: 2.5 } as Spot,
  /** The gate at the end of the lane. Before it a learner is alone; past it is the shared village. */
  gate: { x: 16, z: 6.5 } as Spot,
  /** The village street, between the two rows of plots; it leads west to the door. */
  green: { x: 10, z: 13.75 } as Spot,
  /** The plots: rows either side of the street, in columns. */
  plotRows: [10.5, 17] as readonly number[],
  plotColumns: [6.5, 10, 13.5] as readonly number[],
  /** A plot is this far across. */
  plotSize: 3,
  /** Half the width of the lane a learner is alone in (it runs from the world's south edge to the gate). */
  laneHalfWidth: 3.5,
  /** Origin's door: the way out to the stars. */
  door: { x: ORIGIN_FIXTURES.door.x, z: ORIGIN_FIXTURES.door.z } as Spot,
} as const;

/** Within this of a light, the light is reached. */
export const LIGHT_REACH = 2.5;

/** The steps, in order. `village` is the walk through the gate; the others are the ladder's required set. */
export const TUTORIAL_STEPS = ["walk", "sprint", "jump", "village", "place", "leave", "fly"] as const;
export type TutorialStep = (typeof TUTORIAL_STEPS)[number];

/** The ladder skill a step ticks (none for the walk through the gate). */
export const STEP_SKILL: Record<TutorialStep, Skill | null> = {
  walk: "walk",
  sprint: "sprint",
  jump: "jump",
  village: null,
  place: "place",
  leave: "leave",
  fly: "move",
};

/** Alone here: nobody else is shown to a learner in the lane, and a learner in it is shown to nobody (Q4). */
export function inPrivateLane(x: number, z: number): boolean {
  return z < FIRSTLIGHT.gate.z && Math.abs(x - FIRSTLIGHT.start.x) < FIRSTLIGHT.laneHalfWidth;
}

/**
 * How visible another player is to me, 0 to 1 (Q4: "let it naturally and smoothly enter the
 * fully shared world"): nothing while either of us is in the lane, then fading in over the
 * last few metres before the gate so the village does not pop into being.
 */
export function companyShown(me: Spot, other: Spot): number {
  if (inPrivateLane(other.x, other.z)) return 0;
  if (!inPrivateLane(me.x, me.z)) return 1;
  const toGate = FIRSTLIGHT.gate.z - me.z;
  return Math.max(0, Math.min(1, 1 - toGate / 6));
}

/** Where a player is, as far as the tutorial cares. */
export type Where = { in: "origin"; x: number; z: number } | { in: "world" } | { in: "space" };

/**
 * The step a player is on, or null once the required set is done. Read from the ladder's
 * `learned`, in the village's order; the walk through the gate comes between the jump and the
 * block for as long as the player is still in the lane.
 */
export function tutorialStep(learned: Partial<Record<Skill, true>>, where: Where): TutorialStep | null {
  if (!learned.walk) return "walk";
  if (!learned.sprint) return "sprint";
  if (!learned.jump) return "jump";
  if (!learned.place) return where.in === "origin" && inPrivateLane(where.x, where.z) ? "village" : "place";
  if (!learned.leave) return "leave";
  if (!learned.move) return "fly";
  return null;
}

/** The place a step points at inside Origin (the light, the gate, the plot, the door); null where there is none. */
export function stepPlace(step: TutorialStep, plot: Spot): Spot | null {
  switch (step) {
    case "walk": return FIRSTLIGHT.walkLight;
    case "sprint": return FIRSTLIGHT.sprintLight;
    case "jump": return null;
    case "village": return FIRSTLIGHT.gate;
    case "place": return plot;
    case "leave": return FIRSTLIGHT.door;
    case "fly": return null;
  }
}

/**
 * Where someone who has not finished the required set lands inside Origin, and which way they
 * face: at the start for the first steps, inside the gate for the block, on the street facing the
 * door when leaving is next. Null when the next step is flying: they are put in space at the portal.
 */
export function landing(step: TutorialStep): { at: Spot; face: Spot } | null {
  switch (step) {
    case "walk":
    case "sprint":
    case "jump":
    case "village":
      return { at: FIRSTLIGHT.start, face: FIRSTLIGHT.walkLight };
    case "place":
      return { at: { x: FIRSTLIGHT.gate.x, z: FIRSTLIGHT.gate.z + 2.5 }, face: FIRSTLIGHT.green };
    case "leave":
      return { at: { x: FIRSTLIGHT.green.x - 3, z: FIRSTLIGHT.green.z }, face: FIRSTLIGHT.door };
    case "fly":
      return null;
  }
}

/** The plots: a row either side of the street. */
export function plotSpots(): Spot[] {
  return FIRSTLIGHT.plotRows.flatMap((z) => FIRSTLIGHT.plotColumns.map((x) => ({ x, z })));
}

/** A player's own plot: always the same one for the same player, spread evenly over the plots. */
export function plotFor(playerId: string): Spot {
  let h = 2166136261;
  for (let i = 0; i < playerId.length; i++) h = Math.imul(h ^ playerId.charCodeAt(i), 16777619);
  const spots = plotSpots();
  return spots[(h >>> 0) % spots.length];
}

/** Is this point on that plot? */
export function onPlot(plot: Spot, x: number, z: number): boolean {
  return Math.abs(x - plot.x) <= FIRSTLIGHT.plotSize / 2 && Math.abs(z - plot.z) <= FIRSTLIGHT.plotSize / 2;
}

/**
 * What the screen shows of the touch controls at each step (Q11: "one control on screen at a
 * time"). Each step adds to the one before; nothing is taken away again.
 */
export type TouchControl = "move" | "jump" | "look" | "make" | "rest";
export function controlsShown(step: TutorialStep | null): readonly TouchControl[] {
  switch (step) {
    case "walk":
    case "sprint": return ["move"];
    case "jump": return ["move", "jump"];
    case "village": return ["move", "jump", "look"];
    case "place": return ["move", "jump", "look", "make"];
    default: return ["move", "jump", "look", "make", "rest"];
  }
}

/** What each step says. One short line for a thumb, one for keys; `{sprint}`-style names are filled by the app. */
export const STEP_WORDS: Record<TutorialStep, { title: string; touch: string; keys: string }> = {
  walk: { title: "Walk to the light", touch: "Push the stick forward.", keys: "Hold {forward}." },
  sprint: { title: "Now sprint to the next light", touch: "Push the stick all the way to its rim.", keys: "Hold {sprint} while you walk." },
  jump: { title: "Jump", touch: "Tap JUMP.", keys: "Press {jump}." },
  village: { title: "Walk on through the gate", touch: "Firstlight is just ahead. Drag the right side of the screen to look around.", keys: "Firstlight is just ahead. Move the mouse to look around." },
  place: { title: "Place a block on your plot", touch: "Your plot is the lit one. Tap Make, pick a block, then tap PLACE.", keys: "Your plot is the lit one. Open the Library ({library}), pick a block and place it." },
  leave: { title: "Go out through the door", touch: "Walk to the door and tap LEAVE.", keys: "Walk to the door and press {use}." },
  fly: { title: "Fly", touch: "Hold THRUST. Drag to steer.", keys: "Hold {forward}. Move the mouse to steer." },
};

/**
 * In a world a card opened (Alex, 2026-12-31: the card lands a first-timer in its world) the
 * first chapter's steps are prompted as lightly as in the lane, in words that need no light to
 * walk to. The later steps are Firstlight's: the card there offers the way to Origin and can be
 * put away ("nothing forces them out of the world they tapped").
 */
export const ELSEWHERE_TITLES: Partial<Record<TutorialStep, string>> = {
  walk: "Walk around",
  sprint: "Now sprint",
  jump: "Jump",
};
export function promptedElsewhere(step: TutorialStep): boolean {
  return ELSEWHERE_TITLES[step] !== undefined;
}

/** How far through the tutorial a session got, as one small number for the session report (Q13): 0 = not begun … 8 = all done. */
export function stepNumber(step: TutorialStep | null): number {
  return step === null ? TUTORIAL_STEPS.length + 1 : TUTORIAL_STEPS.indexOf(step) + 1;
}
