/**
 * "Does this have a body that should be rigged?" for a 3D model made on our own box.
 *
 * The box picks rigging from the words of the prompt (gpu-worker src/motion.ts), and the
 * first run missed ordinary people: a fisherman, a blacksmith and a boy all came back
 * without a skeleton. A word list never ends, so the caller asks the text model first
 * and tells the box `rig: on` or `off`. Whenever the answer is missing, late or unclear
 * this returns "auto", and the box falls back to its word list. A rig that looks broken
 * still falls back to the ambient idle on the box, whatever was asked here.
 *
 * The prompt goes to the same verified hosts as the operator page's rewriter (llm.ts,
 * `adult: true`: zero retention, no fallback), because an operator's prompt may be
 * anything. Nothing is logged.
 */
import { chat, llmConfigured, type LlmRequest, type LlmResult } from "./llm.js";

export type RigAnswer = "on" | "off" | "auto";

const RIG_MODEL = process.env.RIG_ASK_MODEL ?? process.env.REWRITE_MODEL ?? "deepseek/deepseek-v4.1-flash";

export const RIG_SYSTEM = `A text prompt will be turned into one animated 3D model for a game. Decide whether the model should get a skeleton.
Answer RIG if the main subject is a living or walking thing with a body and limbs that would move on its own: a person of any trade or age, an animal, a monster, a robot, a humanoid creature. What it wears or holds does not matter.
Answer STILL if the main subject is an object, plant, building, vehicle, food, tool or scenery, or a statue, figurine, doll, bust, toy or carving of a living thing.
Answer with one word: RIG or STILL.`;

export interface RigAskDeps { chat: (req: LlmRequest, signal?: AbortSignal) => Promise<LlmResult>; configured: () => boolean }

export async function askRig(prompt: string, deps: RigAskDeps = { chat, configured: llmConfigured }, timeoutMs = 8_000): Promise<RigAnswer> {
  if (!deps.configured()) return "auto";
  try {
    const out = await deps.chat({ model: RIG_MODEL, adult: true, noReasoning: true, maxTokens: 8, temperature: 0, messages: [{ role: "system", content: RIG_SYSTEM }, { role: "user", content: prompt }] }, AbortSignal.timeout(timeoutMs));
    const word = out.content.trim().toUpperCase().replace(/[^A-Z]/g, "");
    return word === "RIG" ? "on" : word === "STILL" ? "off" : "auto";
  } catch {
    return "auto";
  }
}
