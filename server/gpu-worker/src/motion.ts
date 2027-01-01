/**
 * Which idle a model gets, from the words of its prompt. Plain rules, on the
 * box, with no model call: the same prompt always gets the same motion, and a
 * caller that knows better says so (the recipe's `motion` input).
 *
 * The first rule that matches wins, so the order is the judgement: a "wizard's
 * lantern" is a lantern, a "fox statue" is a statue.
 */
import { CLIPS, type AmbientPlan, type Clip, type Pivot } from "./animate.ts";

export interface MotionPlan {
  /** Try to give it a skeleton first. If the rig is refused, `ambient` is used. */
  rig: boolean;
  ambient: AmbientPlan;
  /** Which rule chose it; goes in the job's detail, never the prompt itself. */
  why: string;
}

const words = (list: string): RegExp => new RegExp(`\\b(${list.trim().split(/\s+/).join("|")})(s|es)?\\b`, "i");

interface Rule { name: string; match: RegExp; clips: Clip[]; pivot: Pivot; rig?: boolean }

const RULES: Rule[] = [
  // Things that are a picture of a living thing but do not move like one.
  { name: "still figure", match: words("statue statuette figurine bust idol totem effigy trophy scarecrow mannequin doll puppet plush toy"), clips: ["breathe"], pivot: "base" },
  // Hanging things swing from the top.
  { name: "hanging", match: words("hanging lantern chandelier pendant banner flag pennant windchime chime bell signboard mobile dreamcatcher swing censer"), clips: ["sway"], pivot: "top" },
  // Flames and small lights.
  { name: "flame", match: words("torch candle campfire bonfire brazier flame fire ember lamp firefly"), clips: ["flicker", "sway"], pivot: "base" },
  // Things that float.
  { name: "floating glow", match: words("crystal gem gemstone jewel orb shard prism wisp spirit ghost soul rune sigil"), clips: ["bob", "pulse"], pivot: "center" },
  { name: "floating", match: words("floating hovering levitating cloud balloon bubble star moon planet asteroid comet drone ufo coin key medal token pickup"), clips: ["bob", "spin"], pivot: "center" },
  // Containers and machines rattle now and then.
  { name: "container", match: words("chest crate barrel box trunk coffer cauldron kettle pot urn safe engine machine generator clock"), clips: ["rattle"], pivot: "base" },
  // Plants bend from where they stand.
  { name: "plant", match: words("tree sapling bush shrub flower plant fern reed grass vine cactus mushroom bamboo wheat sunflower palm pine oak willow"), clips: ["sway"], pivot: "base" },
  // Soft and round things wobble.
  { name: "soft", match: words("slime jelly blob egg potion flask bottle vial pudding cake"), clips: ["wobble", "pulse"], pivot: "base" },
  // Living and walking things: a skeleton, and breathing if that fails.
  {
    name: "creature", rig: true, clips: ["breathe"], pivot: "base",
    match: words(`creature animal beast monster pet fox wolf dog puppy cat kitten lion tiger bear deer stag horse pony unicorn cow bull pig boar sheep goat rabbit hare
      mouse rat squirrel raccoon badger otter beaver monkey ape gorilla elephant giraffe camel lizard dragon wyvern dinosaur raptor crocodile frog toad turtle bird owl eagle
      hawk raven crow chicken duck penguin griffin phoenix bat spider crab scorpion insect beetle ant
      person people human man men woman women boy girl child kid baby lady gentleman figure character hero heroine adventurer explorer traveler traveller
      fisherman fisher blacksmith smith sailor captain hunter huntress shepherd baker cook chef miner lumberjack woodcutter carpenter mason tailor innkeeper bartender
      peasant noble lord jester bard minstrel druid ranger paladin cleric barbarian necromancer shaman chieftain chief elder sage scholar alchemist healer nurse doctor
      scientist engineer astronaut pilot cowboy gladiator bandit assassin mercenary squire maid butler dancer musician beggar hermit pilgrim nun
      mermaid centaur minotaur satyr werewolf imp gremlin kobold dryad nymph
      wizard witch mage sorcerer sorceress knight warrior soldier guard archer rogue thief monk priest king queen
      prince princess villager farmer merchant pirate ninja samurai viking elf dwarf gnome goblin orc troll ogre giant zombie skeleton vampire demon angel fairy
      robot android golem mech cyborg alien`),
  },
];

const DEFAULT: Omit<Rule, "match"> = { name: "default", clips: ["breathe"], pivot: "base" };

/**
 * `motion`: "auto" (the rules), or clip names joined by "+" with an optional pivot, e.g. "sway+flicker@top".
 * `rig`: "auto" (the rules decide), "on" or "off".
 */
export function planMotion(prompt: string, motion = "auto", rig = "auto"): MotionPlan {
  let rule: Omit<Rule, "match"> = RULES.find((r) => r.match.test(prompt)) ?? DEFAULT;
  if (motion !== "auto") {
    const [names, pivot] = motion.split("@");
    const clips = names.split("+").map((c) => c.trim()).filter((c): c is Clip => (CLIPS as readonly string[]).includes(c));
    if (!clips.length) throw new Error(`motion must be "auto" or some of ${CLIPS.join(", ")} joined by "+", with an optional @base, @top or @center`);
    if (pivot !== undefined && !["base", "top", "center"].includes(pivot)) throw new Error("the pivot after @ must be base, top or center");
    rule = { name: "asked", clips, pivot: (pivot as Pivot | undefined) ?? (clips.includes("bob") || clips.includes("spin") ? "center" : "base"), rig: rule.rig };
  }
  if (!["auto", "on", "off"].includes(rig)) throw new Error('rig must be "auto", "on" or "off"');
  return { rig: rig === "on" || (rig === "auto" && rule.rig === true), ambient: { clips: rule.clips, pivot: rule.pivot }, why: rule.name };
}
