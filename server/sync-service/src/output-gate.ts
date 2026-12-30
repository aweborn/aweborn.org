/**
 * Output gate (2026-11-10, Phase 07 "Gaps before 18+"): check what generation
 * *produced*, not only what was asked for, before anyone else can see it.
 *
 * genai catalogues every finished file as `unrated`, and unrated files stay off
 * the public Library shelves. This rates them:
 *   - pictures: the image itself (vision check)
 *   - models:   Meshy's preview render (<sha>.png); without one, the words it was made from
 *   - sounds, music, voices: the words (an audio check would need a transcript; not yet)
 * A pass rates the file `everyone`; a hard-line hit rates it `blocked` (genai then never
 * serves it again). If the check can't run, the file stays `unrated` and is tried again.
 *
 * A file made as 18+ (2026-12-23) is checked in rating mode instead: the same picture or
 * words go to the rater with the 18+ rules, so only a hard line blocks it (apparent age, a
 * real person, photo-real explicit pictures, …). A pass rates it `adult`, never `everyone`:
 * it was made by the 18+ maker, and the tag is only ever added. It is read from genai's
 * private home, and once rated it goes on this service's list of 18+ files (adult-files.ts).
 *
 * Two callers: the maker's own status poll (creations.ts), so a blocked file never
 * reaches their world, and a background sweep that rates everything else, including
 * the Library from before this existed.
 *
 * A file stopped on the under-18 hard line also gets a facts record and an alert to the person
 * who files (2026-12-29, report-facts.ts; the reporting runbook, Part A, steps 3 and 5). The
 * record holds the account, the times and the file's hash: never the file or its words.
 */
import { checkCreation as checkCreationRaw, checkImage as checkImageRaw, type SafetyVerdict } from "./safety.js";
import { markAdultFile } from "./adult-files.js";
import { recordFileFlag, RECORDED_CATEGORIES } from "./report-facts.js";

const GENAI_URL = process.env.GENAI_URL ?? "http://genai-service:3001";
/** genai /llm takes images up to 600k characters as a data URL. */
const MAX_DATA_URL = 590_000;

export type GateResult = "everyone" | "adult" | "blocked" | "unavailable";
export interface GateAsset { sha: string; file: string; kind: string; prompt: string }

type Fetcher = (url: string) => Promise<Response | null>;
let fetcher: Fetcher = (url) => fetch(url).catch(() => null);
/** Tests swap genai. */
export function setGateFetchForTests(fn: Fetcher | null) {
  fetcher = fn ?? ((url) => fetch(url).catch(() => null));
}

const MIME: Record<string, string> = { png: "image/png", webp: "image/webp", jpg: "image/jpeg", jpeg: "image/jpeg" };

async function dataUrlOf(file: string, adult = false): Promise<string | null | "too_big"> {
  // An 18+ file has no public address: it is read from the private home
  const res = await fetcher(`${GENAI_URL}/assets/${adult ? "adult/" : ""}${file}`);
  if (!res || !res.ok) return null;
  const mime = MIME[file.split(".").pop() ?? ""] ?? "image/png";
  const url = `data:${mime};base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}`;
  return url.length > MAX_DATA_URL ? "too_big" : url;
}

function verdictToResult(v: SafetyVerdict, adult = false): GateResult {
  if (v.ok) return adult ? "adult" : "everyone";
  return v.category === "unavailable" ? "unavailable" : "blocked";
}

/**
 * Check one finished file and record the rating with genai.
 * `adult`: it was made as 18+ (see the top of this file): rated, not refused, and never `everyone`.
 */
export async function rateOutput(asset: GateAsset, playerId: string | null, opts: { adult?: boolean } = {}): Promise<GateResult> {
  const ref = `out:${asset.sha.slice(0, 12)}`;
  let result: GateResult;
  // Which check stopped it and on which rule, kept only to decide whether a facts record is written
  let stopped: { check: string; category: string } | null = null;
  const checkImage = async (...a: Parameters<typeof checkImageRaw>) => noteStop(a[1], await checkImageRaw(...a));
  const checkCreation = async (...a: Parameters<typeof checkCreationRaw>) => noteStop(a[1], await checkCreationRaw(...a));
  const noteStop = (check: string, v: SafetyVerdict): SafetyVerdict => {
    if (!v.ok && v.category !== "unavailable") stopped = { check, category: v.category };
    return v;
  };
  // Once genai has the file as blocked: the facts record, if the rule is one that is reported
  const blocked = async (): Promise<"blocked"> => {
    const s = stopped as { check: string; category: string } | null;
    if (s && RECORDED_CATEGORIES.has(s.category)) await recordFileFlag({ sha: asset.sha, file: asset.file, kind: asset.kind, check: s.check, playerId });
    return "blocked";
  };
  if (opts.adult) {
    const ctx = { adult: true };
    if (asset.kind === "image") {
      const url = await dataUrlOf(asset.file, true);
      result = url === null || url === "too_big" ? "unavailable" : verdictToResult(await checkImage(playerId, "out:image:18", url, ref, ctx), true);
    } else if (asset.kind === "model") {
      result = "unavailable"; // 18+ models aren't open; nothing here may pass one by its words alone
    } else {
      result = verdictToResult(await checkCreation(playerId, `out:${asset.kind}-words:18`, [asset.prompt], ref, ctx), true);
    }
    if (result === "unavailable") return result;
    const res = await fetcher2(`${GENAI_URL}/library/${asset.sha}/rating`, { rating: result });
    if (!res?.ok) return "unavailable";
    const body = (await res.json().catch(() => ({}))) as { rating?: string };
    if (body.rating === "adult") {
      markAdultFile(asset.file);
      return "adult";
    }
    return body.rating ? blocked() : "unavailable";
  }
  if (asset.kind === "image") {
    const url = await dataUrlOf(asset.file);
    result = url === null || url === "too_big" ? "unavailable" : verdictToResult(await checkImage(playerId, "out:image", url, ref));
  } else if (asset.kind === "model") {
    const url = await dataUrlOf(`${asset.sha}.png`);
    if (url === null) result = verdictToResult(await checkCreation(playerId, "out:model-words", [asset.prompt], ref));
    else if (url === "too_big") result = "unavailable";
    else result = verdictToResult(await checkImage(playerId, "out:model", url, ref));
  } else {
    result = verdictToResult(await checkCreation(playerId, `out:${asset.kind}-words`, [asset.prompt], ref));
  }
  if (result === "unavailable") return result;
  const res = await fetcher2(`${GENAI_URL}/library/${asset.sha}/rating`, { rating: result });
  if (!res?.ok) return "unavailable";
  const body = (await res.json().catch(() => ({}))) as { rating?: string };
  // Only ever raised: a file already blocked (or adult, later) stays that way
  return body.rating === "everyone" ? "everyone" : body.rating ? blocked() : "unavailable";
}

type Poster = (url: string, body: unknown) => Promise<Response | null>;
let fetcher2: Poster = (url, body) =>
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
export function setGatePostForTests(fn: Poster | null) {
  fetcher2 = fn ?? ((url, body) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null));
}

/** One sweep: rate a small batch of unrated files (index.ts runs it every minute). */
export async function sweepUnrated(batch = 5): Promise<{ rated: number; blocked: number; waiting: number }> {
  const res = await fetcher(`${GENAI_URL}/library/unrated?limit=${batch}`);
  if (!res?.ok) return { rated: 0, blocked: 0, waiting: 0 };
  const { assets } = (await res.json()) as { assets: (GateAsset & { thumb: number; private?: number })[] };
  let rated = 0, blocked = 0, waiting = 0;
  for (const a of assets) {
    // `private`: genai made it as 18+ (nobody polled for it, or the poll couldn't check it yet)
    const r = await rateOutput(a, null, { adult: !!a.private });
    if (r === "everyone" || r === "adult") rated++;
    else if (r === "blocked") blocked++;
    else waiting++;
  }
  return { rated, blocked, waiting };
}
