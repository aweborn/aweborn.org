/**
 * Progression (Rough Draft M3, 2026-10-27): awe = the character's experience.
 *
 * Phase 05 "Experience & Levels" + "Awe → Experience": a level is a mix of
 * mana channeled into creations and breadth of skills (Alex, 2026-10-14);
 * awe events grant XP and **never** move the high-water line (Alex,
 * 2026-10-27, a deviation from ROADMAP logged in Phase 05).
 *
 * Chapters are the one ladder (Phase 11, Q6, Alex 2026-12-27: "merge the tutorials and
 * chapters and levels. The tutorials will carry the player through the first few levels and
 * then they need to exit the tutorial to go into space"). The top of the ladder was Warp
 * (2026-10-14) until warp was removed (Alex, 2026-12-31: "Let's remove warp. We want it to
 * feel vast!"); chapter 7 keeps its place and its other rewards as Voyager:
 *   1 First steps   walk, sprint, jump                      ┐
 *   2 Builder       place something                         │ the required set (Q3):
 *   3 Out the door  leave a world                           │ the village teaches these
 *   4 First flight  fly                                     ┘
 *   5 Maker         every maker tool once (make an object, shape terrain,
 *                   plant a world): the optional tutorials
 *   6 Explorer      master every core skill (3 uses), visit N, sight M, fly 5,000 u,
 *                   one flight ≥ 1,000 u from Origin
 *   7 Voyager       no leash at all, and a mana cap that grows with each level
 *
 * Numbers are the agent's defaults (Alex: "defaults approved"); tune after
 * playtests. Pure functions so client and server agree.
 */

export const SKILLS = [
  // On foot (Phase 11): the first things the village teaches
  "walk", "sprint", "jump",
  "move", "steer", "drive", "brake", "approach",
  "enter", "leave",
  "place", "arrange",
  "mesh", "terrain", "world",
  // M5 media makers: count toward level breadth, but don't gate chapters (EXPLORER_SKILLS)
  "picture", "sound", "music", "voice", "lore",
] as const;
export type Skill = (typeof SKILLS)[number];

export const SKILL_LABELS: Record<Skill, string> = {
  walk: "Walk",
  sprint: "Sprint",
  jump: "Jump",
  move: "Fly",
  steer: "Steer",
  drive: "Switch flight mode",
  brake: "Stop",
  approach: "Fly close to a world",
  enter: "Enter a world",
  leave: "Leave a world",
  place: "Place something",
  arrange: "Pick up and move something",
  mesh: "Make an object from thought",
  terrain: "Shape a world's terrain",
  world: "Plant a world",
  picture: "Make a picture",
  sound: "Make a sound",
  music: "Make music",
  voice: "Give something a voice",
  lore: "Write lore",
};

/** The skills chapter 6 asks you to master (the ladder from before M5; media makers stay optional). */
export const EXPLORER_SKILLS: readonly Skill[] = [
  "move", "steer", "drive", "brake", "approach", "enter", "leave", "place", "arrange", "mesh", "terrain", "world",
];

/** Skills the server sees for itself; the rest are reported by the client (cheap checks now, Phase 09 later). */
export const SERVER_SKILLS: readonly Skill[] = ["enter", "mesh", "world", "picture", "sound", "music", "voice", "lore"];
export const CLIENT_SKILLS: readonly Skill[] = SKILLS.filter((s) => !SERVER_SKILLS.includes(s));

export const CHAPTERS = [
  { n: 1, name: "First steps", skills: ["walk", "sprint", "jump"] as Skill[] },
  { n: 2, name: "Builder", skills: ["place"] as Skill[] },
  { n: 3, name: "Out the door", skills: ["leave"] as Skill[] },
  { n: 4, name: "First flight", skills: ["move"] as Skill[] },
  { n: 5, name: "Maker", skills: ["mesh", "terrain", "world"] as Skill[] },
  { n: 6, name: "Explorer", skills: [] as Skill[] },
  { n: 7, name: "Voyager", skills: [] as Skill[] },
] as const;

/** The top of the ladder (it was `WARP_CHAPTER`). */
export const VOYAGER_CHAPTER = 7;

/** The required set (Q3) is chapters 1 to this one; finishing it is "the tutorial is done". */
export const REQUIRED_CHAPTERS = 4;
/** What the required set teaches, in order. "I've played before" (Q2) marks exactly these as learned. */
export const REQUIRED_SKILLS: readonly Skill[] = CHAPTERS.slice(0, REQUIRED_CHAPTERS).flatMap((c) => c.skills);

/** What reaching a chapter opens up (Journey panel; enforced by the locks below, caps and the leash). */
export const CHAPTER_UNLOCKS: Partial<Record<number, string>> = {
  2: "The Library: place things",
  5: "The teachers in Firstlight show you Create, Plan, Plant a world and Games · make with mana: 600 a day",
  6: "Fly beyond the Frontier · 1,000 mana a day",
  7: "Fly without limits · more mana every level",
};

/**
 * The locks (Phase 11, slices 2 and 4): "players who have never played always start with
 * everything locked until they complete the tutorial associated with the feature" (Alex,
 * 2026-12-27). The Library opens with chapter 2, because chapter 2's step is placing
 * something. Each making tool opens when the required set is done **and** its teacher in
 * Firstlight has shown it (Q12: `shared/teachers.ts`; `ProgressStats.taught`).
 * A lock teaches; it guards nothing (mana and saved-player rules are enforced where they
 * always were), so it lives in the app and the server does not repeat it.
 */
export const TOOLS = ["library", "create", "plan", "plant", "game"] as const;
export type Tool = (typeof TOOLS)[number];

export const TOOL_LABELS: Record<Tool, string> = {
  library: "The Library",
  create: "Create",
  plan: "Plan",
  plant: "Plant a world",
  game: "Games",
};

/** The chapter a player must have reached for the tool to open. */
export const TOOL_CHAPTER: Record<Tool, number> = {
  library: 2,
  create: REQUIRED_CHAPTERS + 1,
  plan: REQUIRED_CHAPTERS + 1,
  plant: REQUIRED_CHAPTERS + 1,
  game: REQUIRED_CHAPTERS + 1,
};

/** The tools a teacher shows (every tool but the Library, which the required tutorial itself opens). */
export const TAUGHT_TOOLS: readonly Tool[] = TOOLS.filter((t) => TOOL_CHAPTER[t] > REQUIRED_CHAPTERS);

/** Who shows each taught tool, as the lock says it (the teachers themselves are `shared/teachers.ts`). */
export const TOOL_TEACHER: Partial<Record<Tool, string>> = {
  plant: "the World teacher",
  plan: "the Terrain teacher",
  create: "the Making teacher",
  game: "the Games teacher",
};

/** The chapter 5 step each taught tool is used for (Games has none: it is not a step on the ladder). */
export const TOOL_STEP: Partial<Record<Tool, Skill>> = { plant: "world", plan: "terrain", create: "mesh" };

/**
 * Null when the tool is open; otherwise what to say: what unlocks it and what is left to do.
 * `taught` omitted means "not known" (an older server): the chapter alone decides, as in slice 2.
 */
export function toolLock(tool: Tool, chapter: number, learned: Partial<Record<Skill, true>> = {}, taught?: Partial<Record<Tool, true>>): string | null {
  const need = TOOL_CHAPTER[tool];
  if (chapter >= need) {
    const teacher = TOOL_TEACHER[tool];
    if (!teacher || !taught || taught[tool]) return null;
    // Whoever is past Maker, or has already ticked the step this tool is used for, plainly knows it:
    // a lock that came later must not close a tool on someone who has used it
    const step = TOOL_STEP[tool];
    if (chapter > need || (step && learned[step])) return null;
    return `${TOOL_LABELS[tool]} unlocks when ${teacher} in Firstlight shows it to you.`;
  }
  const through = CHAPTERS[need - 2];
  const left = CHAPTERS.slice(Math.max(0, chapter - 1), need - 1)
    .flatMap((c) => c.skills)
    .filter((s) => !learned[s])
    .map((s) => SKILL_LABELS[s].toLowerCase());
  return `${TOOL_LABELS[tool]} unlocks when you finish ${through.name}. Still to do: ${left.join(", ")}.`;
}

/** Chapter 6 (Alex, 2026-10-14 evening). */
export const EXPLORER = {
  visits: 10,
  sightings: 30,
  distance: 5000,
  farthest: 1000,
} as const;

/** "Mastered" = used successfully this many times (usage alone). Planting is limited per day, so once is enough. */
export function masteryUses(skill: Skill): number {
  return skill === "world" ? 1 : 3;
}

export const XP = {
  skillFirst: 20,
  skillMastered: 40,
  chapter: 100,
  firstVisit: 40,
  sighting: 8,
  /** Another player's first visit to a world you made. */
  reaction: 15,
  /** Per creation: round(k · √mana settled), concave so burning the pool isn't a shortcut. */
  creationK: 10,
  /** Creation XP per rolling day. */
  creationDailyMax: 400,
  /** Every 1,000 u flown. */
  distanceStep: 1000,
  distance: 25,
} as const;

/** XP needed to reach level n (level 1 = 0). */
export function xpForLevel(n: number): number {
  return n <= 1 ? 0 : Math.round(60 * (n - 1) ** 1.7);
}

/** Breadth gate: level n needs this many mastered skills. */
export function masteredForLevel(n: number): number {
  return Math.max(0, Math.floor((n - 1) / 3));
}

/** Level from XP and breadth (XP keeps counting while the gate holds). */
export function levelFor(xp: number, mastered: number): number {
  let n = 1;
  while (n < 500 && xp >= xpForLevel(n + 1) && mastered >= masteredForLevel(n + 1)) n++;
  return n;
}

export function creationXp(mana: number): number {
  return mana > 0 ? Math.max(1, Math.round(XP.creationK * Math.sqrt(mana))) : 0;
}

export interface ProgressStats {
  /** Skill → successful uses. Mastery and the level's breadth are counted from these. */
  skills: Partial<Record<Skill, number>>;
  /**
   * The ladder's own record: the skills this character has done **on the ladder** (chapters
   * 1 to 5 tick from these, not from `skills`). Kept apart from the counts so that starting
   * everyone at the beginning (Q5, 2026-12-27) empties this and nothing else: awe, level and
   * mastery stay.
   */
  learned: Partial<Record<Skill, true>>;
  /** The tools a teacher in Firstlight has shown this character (Phase 11, slice 4). */
  taught: Partial<Record<Tool, true>>;
  visits: number;
  sightings: number;
  /** Total distance flown (u), teleports excluded. */
  distance: number;
  /** Farthest flight from Origin (u). */
  farthest: number;
}

export function emptyStats(): ProgressStats {
  return { skills: {}, learned: {}, taught: {}, visits: 0, sightings: 0, distance: 0, farthest: 0 };
}

/** Mastered skills (all of them count for the level breadth gate; chapter 6 passes EXPLORER_SKILLS). */
export function masteredCount(stats: ProgressStats, among: readonly Skill[] = SKILLS): number {
  return among.filter((s) => (stats.skills[s] ?? 0) >= masteryUses(s)).length;
}

/** Explorer thresholds shrink with a sparse universe, so nobody is locked out (2026-10-14 safety valve). */
export function explorerTargets(worldsInFrontier: number) {
  const w = Math.max(1, worldsInFrontier);
  return {
    visits: Math.min(EXPLORER.visits, w),
    sightings: Math.min(EXPLORER.sightings, w),
    distance: EXPLORER.distance,
    farthest: EXPLORER.farthest,
  };
}

/** One step of a chapter's checklist. */
export interface ChapterStep {
  id: string;
  label: string;
  have: number;
  need: number;
}

/** What chapter `n` asks for, with progress. */
export function chapterSteps(n: number, stats: ProgressStats, worldsInFrontier: number): ChapterStep[] {
  const ch = CHAPTERS[n - 1];
  if (!ch) return [];
  if (n <= 5) {
    return ch.skills.map((s) => ({ id: s, label: SKILL_LABELS[s], have: stats.learned[s] ? 1 : 0, need: 1 }));
  }
  if (n === 6) {
    const t = explorerTargets(worldsInFrontier);
    return [
      { id: "mastery", label: "Master every core skill (use each 3×)", have: masteredCount(stats, EXPLORER_SKILLS), need: EXPLORER_SKILLS.length },
      { id: "visits", label: "Visit worlds", have: Math.min(stats.visits, t.visits), need: t.visits },
      { id: "sightings", label: "Sight worlds", have: Math.min(stats.sightings, t.sightings), need: t.sightings },
      { id: "distance", label: "Fly in total (u)", have: Math.min(Math.floor(stats.distance), t.distance), need: t.distance },
      { id: "farthest", label: "Fly far from Origin (u)", have: Math.min(Math.floor(stats.farthest), t.farthest), need: t.farthest },
    ];
  }
  return [];
}

/** The chapter a character is in: the first one whose steps aren't all done (7 = Voyager, the top). */
export function chapterFor(stats: ProgressStats, worldsInFrontier: number, floor = 1): number {
  let n = Math.max(1, Math.min(VOYAGER_CHAPTER, floor));
  while (n < VOYAGER_CHAPTER && chapterSteps(n, stats, worldsInFrontier).every((s) => s.have >= s.need)) n++;
  return n;
}

/** What players see (GET /api/player/progress). */
export interface ProgressView {
  xp: number;
  level: number;
  /** XP at the start of this level and at the next one. */
  levelXp: number;
  nextLevelXp: number;
  /** Mastered skills the next level needs (breadth gate), and how many you have. */
  nextLevelMastered: number;
  mastered: number;
  chapter: number;
  chapterName: string;
  steps: ChapterStep[];
  /** Chapter 7: no leash, and the mana cap grows with each level from here. */
  voyager: boolean;
  /** The required set (chapters 1 to 4) is done: the tutorial is behind this character. */
  requiredDone: boolean;
  /**
   * Has been inside no world but Origin (the server's answer; absent from an older server).
   * The pointer to a newcomer's first world hangs on it.
   */
  newcomer?: boolean;
  stats: ProgressStats;
}

export function progressView(xp: number, stats: ProgressStats, chapter: number, worldsInFrontier: number): ProgressView {
  const mastered = masteredCount(stats);
  const level = levelFor(xp, mastered);
  return {
    xp,
    level,
    levelXp: xpForLevel(level),
    nextLevelXp: xpForLevel(level + 1),
    nextLevelMastered: masteredForLevel(level + 1),
    mastered,
    chapter,
    chapterName: CHAPTERS[chapter - 1]?.name ?? "",
    steps: chapterSteps(chapter, stats, worldsInFrontier),
    voyager: chapter >= VOYAGER_CHAPTER,
    requiredDone: chapter > REQUIRED_CHAPTERS,
    stats,
  };
}
