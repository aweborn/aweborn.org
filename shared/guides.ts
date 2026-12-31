/**
 * A guided first use of each making tool (Phase 11, after slice 4; Alex, 2026-12-31: "we do
 * technically need the guided first use anyway, right? I'd say just build it").
 *
 * A teacher in Firstlight shows a tool and sends the player out (`shared/teachers.ts`). The
 * guide follows on from there: one step in hand at a time, in a world of the player's own,
 * until the tool has been used once. The World teacher's guide ends with the player standing
 * in a world they planted, which is where the other three happen.
 *
 * "Steps as data on the same ladder" as the required tutorial: a guide is finished by the
 * ladder's own step (`shared/progress.ts` → `TOOL_STEP`: plant a world, shape terrain, make an
 * object). Games has no step on the ladder, so its guide ends when the world has a saved game.
 * Which step is in hand is read from where the player is and what is open, never from a
 * "Next" button: doing the thing moves it on (`shared/firstlight.ts` works the same way).
 *
 * Pure: the app draws it, tests hold it.
 */
import { TAUGHT_TOOLS, TOOL_STEP, type Skill, type Tool } from "./progress.js";

/** The tools that have a guide, in the order they are taken when more than one is begun. */
export const GUIDE_TOOLS = ["plant", "plan", "create", "game"] as const;
export type GuideTool = (typeof GUIDE_TOOLS)[number];

/**
 *   save      this tool needs a saved player, and this one is not saved yet
 *   out       go out to space (a world is planted out there)
 *   spot      fly somewhere and open Plant
 *   name      the Plant sheet is open: name the world and plant it
 *   enter     the world is planted: step inside it
 *   home      go into a world of your own
 *   open      open the tool
 *   describe  the tool is open: say what you want
 *   build     the plan is there: shape the land from it
 *   wait      the thing is being made
 *   setup     the Game tab is open: choose, mark, save
 */
export type GuideStepId = "save" | "out" | "spot" | "name" | "enter" | "home" | "open" | "describe" | "build" | "wait" | "setup";

/** Each guide's steps, in order. */
export const GUIDES: Readonly<Record<GuideTool, readonly GuideStepId[]>> = Object.freeze({
  plant: ["save", "out", "spot", "name", "enter"],
  plan: ["save", "home", "open", "describe", "build"],
  create: ["save", "home", "open", "describe", "wait"],
  game: ["save", "home", "open", "setup"],
});

/** What a guide needs to know to say which step is in hand. */
export interface GuideState {
  /** A saved player (not a guest, not an unsaved one): making needs one. */
  saved: boolean;
  /** Inside Origin, out in space, in a world this player may build in as its maker or builder, or in someone else's. */
  where: "origin" | "space" | "own" | "other";
  /** This player has planted a world that still stands. */
  hasWorld: boolean;
  /** The making sheet that is open, if any. */
  sheet: string | null;
  /** The ladder's record of steps done (`ProgressStats.learned`). */
  learned: Partial<Record<Skill, true>>;
  /** Plan has a plan for the world the player stands in. */
  planned: boolean;
  /** Something is being made in Create right now. */
  making: boolean;
  /** The world the player stands in has a saved game. */
  gameSaved: boolean;
}

/** The step in hand for one tool's guide; null when the guide is finished. */
export function guideStep(tool: GuideTool, s: GuideState): GuideStepId | null {
  const step = TOOL_STEP[tool];
  const used = step ? !!s.learned[step] : false;
  if (tool === "plant") {
    // Planted: the guide ends once they stand in a world of their own
    if (used) return s.where === "own" ? null : "enter";
    if (!s.saved) return "save";
    if (s.where !== "space") return "out";
    return s.sheet === "plant" ? "name" : "spot";
  }
  if (tool === "game" ? s.where === "own" && s.gameSaved : used) return null;
  if (!s.saved) return "save";
  if (s.where !== "own") return "home";
  if (tool === "create" && s.making) return "wait";
  if (s.sheet !== tool) return "open";
  if (tool === "game") return "setup";
  if (tool === "plan") return s.planned ? "build" : "describe";
  return "describe";
}

/**
 * The guide in hand: of those begun and not ended, the first in order that still has a step.
 * `finished` lists the begun ones that have none left (the app ends them and says so once).
 */
export function guideInHand(begun: readonly GuideTool[], s: GuideState): { tool: GuideTool; step: GuideStepId } | null {
  for (const tool of GUIDE_TOOLS) {
    if (!begun.includes(tool)) continue;
    const step = guideStep(tool, s);
    if (step) return { tool, step };
  }
  return null;
}
export function guidesFinished(begun: readonly GuideTool[], s: GuideState): GuideTool[] {
  return GUIDE_TOOLS.filter((tool) => begun.includes(tool) && guideStep(tool, s) === null);
}

/**
 * Can this tool's guide begin? Not for a tool already used on this ladder (there is nothing
 * left to guide), and Games, which has no step, can always be walked through again.
 */
export function guideOffered(tool: Tool, learned: Partial<Record<Skill, true>>): tool is GuideTool {
  if (!(GUIDE_TOOLS as readonly string[]).includes(tool)) return false;
  const step = TOOL_STEP[tool];
  return !step || !learned[step];
}

export interface GuideWords {
  title: string;
  /** One line for a thumb, one for keys; `{plantWorld}`-style names are filled by the app with the player's own keys. */
  touch: string;
  keys: string;
}

const SAVE: GuideWords = {
  title: "Save your player first",
  touch: "Making needs a saved player. Saving is free and keeps what you make.",
  keys: "Making needs a saved player. Saving is free and keeps what you make.",
};
const OPEN = (label: string, key: string): GuideWords => ({
  title: `Open ${label}`,
  touch: `Tap Make at the bottom, then ${label}.`,
  keys: key,
});

/** What each step says. `home` has two readings: `GUIDE_NO_WORLD` is said to a player with no world yet. */
export const GUIDE_WORDS: Readonly<Record<GuideTool, Partial<Record<GuideStepId, GuideWords>>>> = Object.freeze({
  plant: {
    save: SAVE,
    out: { title: "Go out to the stars", touch: "A world is planted out in space. Walk to the door and tap LEAVE.", keys: "A world is planted out in space. Walk to the door and press {kick}." },
    spot: { title: "Fly to a spot you like", touch: "Then tap Plant, at the bottom.", keys: "Then press {plantWorld}." },
    name: { title: "Name your world", touch: "Pick a colour if you like, then tap Plant it here.", keys: "Pick a colour if you like, then plant it." },
    enter: { title: "Step inside your world", touch: "It is just ahead of you.", keys: "It is just ahead of you." },
  },
  plan: {
    save: SAVE,
    home: { title: "Step inside your world", touch: "Plan shapes the land of a world you can build in.", keys: "Plan shapes the land of a world you can build in." },
    open: OPEN("Plan", "Press {plannerPanel}."),
    describe: { title: "Describe the land you want", touch: "For example: rolling hills with a lake in the middle. Then send it.", keys: "For example: rolling hills with a lake in the middle. Then press Enter." },
    build: { title: "Now shape the land", touch: "This is a plan so far, and nothing is built. Tap Shape terrain to build it.", keys: "This is a plan so far, and nothing is built. Click Shape terrain to build it." },
  },
  create: {
    save: SAVE,
    home: { title: "Step inside your world", touch: "Create makes things in a world you can build in.", keys: "Create makes things in a world you can build in." },
    open: OPEN("Create", "Press {createPanel}."),
    describe: { title: "Describe one thing", touch: "For example: a small stone lantern. Then tap Make.", keys: "For example: a small stone lantern. Then press Enter." },
    wait: { title: "It is being made", touch: "It takes a minute or two and appears in front of you. You can walk about until then.", keys: "It takes a minute or two and appears in front of you. You can walk about until then." },
  },
  game: {
    save: SAVE,
    home: { title: "Step inside your world", touch: "A game is set up in a world you made or help to build.", keys: "A game is set up in a world you made or help to build." },
    open: { title: "Open Game", touch: "Tap Make at the bottom, then Game.", keys: "Click Game, at the side." },
    setup: { title: "Set up a game and save it", touch: "Pick a game and tap Save game. The “to do” count says what a match still needs.", keys: "Pick a game and click Save game. The “to do” count says what a match still needs." },
  },
});

/** The name on each tool's tab in the Make sheet. */
const TAB: Record<GuideTool, string> = { plant: "Portal", plan: "Plan", create: "Create", game: "Game" };
/**
 * Said at `open` inside the Library, on a phone: Make opens the Library first, so "tap Make"
 * is already done and the tool's tab is in the row above.
 */
export function guideTabLine(tool: GuideTool): string {
  return `Tap ${TAB[tool]} in the row above.`;
}

/** Said at `home` to a player who has no world yet: the World teacher's guide comes first. */
export const GUIDE_NO_WORLD: GuideWords = {
  title: "First, a world of your own",
  touch: "Out in space, tap Plant to plant one.",
  keys: "Out in space, press {plantWorld} to plant one.",
};

/** Said once when a guide ends by the tool being used. */
export const GUIDE_DONE: Readonly<Record<GuideTool, { title: string; line: string }>> = Object.freeze({
  plant: { title: "This world is yours", line: "Its link brings anyone here. Open Make to build in it." },
  plan: { title: "The land is shaped", line: "Say more in Plan to change it. Nothing is built until you say so." },
  create: { title: "You made something", line: "Grab it to move it. Create makes pictures, sounds and music too." },
  game: { title: "Your world holds a game", line: "The “to do” count in Game says what a match still needs." },
});

/** Said at `out` to a player who is inside a world that is not Origin: there is no door to walk to. */
export const GUIDE_LEAVE_WORLD: GuideWords = {
  title: "Go out to the stars",
  touch: "A world is planted out in space. Hold the world’s name at the top to leave this one.",
  keys: "A world is planted out in space. Press Esc to leave this one.",
};

/** A step's words, for where the player is. */
export function guideWords(tool: GuideTool, step: GuideStepId, s: Pick<GuideState, "hasWorld" | "where">): GuideWords {
  if (step === "home" && !s.hasWorld) return GUIDE_NO_WORLD;
  if (step === "out" && s.where !== "origin") return GUIDE_LEAVE_WORLD;
  return GUIDE_WORDS[tool][step] ?? SAVE;
}

/**
 * Where a step stands in its guide, for the card ("2 / 4"). Saving is not counted: a saved
 * player never sees it, so their first step is 1.
 */
export function guideCount(tool: GuideTool, step: GuideStepId): { n: number; of: number } | null {
  const steps: readonly GuideStepId[] = GUIDES[tool].filter((s) => s !== "save");
  const i = steps.indexOf(step);
  return i < 0 ? null : { n: i + 1, of: steps.length };
}

/**
 * How far through a guide a session got, as one small number (the required tutorial's
 * `stepNumber` does the same): 0 not begun, then the step's place in `GUIDES` from 1, and
 * one more than the last step once it is finished.
 */
export function guideNumber(tool: GuideTool, step: GuideStepId | null): number {
  return step === null ? GUIDES[tool].length + 1 : GUIDES[tool].indexOf(step) + 1;
}

/** Every tool a teacher shows has a guide (a test holds this). */
export const GUIDED: readonly Tool[] = TAUGHT_TOOLS;
