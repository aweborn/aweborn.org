// The creator's whole path by tapping, at phone size, against the REAL server (2026-12-10):
// a saved player in their own new world opens Make ▸ 🎯 Game, keeps the default race, marks
// the arena, two spawns, a goal and the lobby WITHOUT changing any size (standing 22 m from
// the arena's middle, which is still on a 40 m stage), saves, sees "ready", stands in the
// ring, starts "Play now with NPCs", walks to the goal, sees the results, returns to the lobby.
// Places are reached with standAt (walking in software Chrome is slow); every choice is a tap.
//   scripts/verify/rig/up.sh && node scripts/verify/rig/check-creator-path.mjs
import { launch, open, sleep, savedPlayer, plantWorld, enterWorld, standAt, walkTo, store, waitFor, RIG_DIR, WEB } from "./browser.mjs";

const VP = process.env.VP ?? "phone";
let failed = 0;
const ok = (cond, what, extra = "") => { console.log(`${cond ? "ok  " : "FAIL"} ${what}${extra ? `  ${extra}` : ""}`); if (!cond) failed++; };
const b = await launch();
const p = await open(b, WEB, VP);
try {
  await savedPlayer(p);
  const w = await plantWorld(p, "My First Game");
  await enterWorld(p, w);
  await sleep(2000);
  await p.evaluate(() => document.querySelector('[aria-label="Dismiss controls guide"]')?.click());
  const shot = (n) => p.screenshot({ path: `${RIG_DIR}/creator-${VP}-${n}.png` });
  const tap = async (sel) => { const el = await p.$(sel); if (!el) { ok(false, `tap ${sel}: missing`); return false; } await el.evaluate((e) => e.scrollIntoView({ block: "center" })); await sleep(120); await el.tap(); await sleep(350); return true; };
  const tapText = async (sel, re) => { for (const el of await p.$$(sel)) { const [t, vis] = await el.evaluate((e) => [(e.getAttribute("aria-label") || "") + " " + e.textContent, e.offsetParent !== null]); if (vis && re.test(t)) { await el.evaluate((e) => e.scrollIntoView({ block: "center", inline: "center", behavior: "instant" })); await sleep(300); await el.tap(); await sleep(450); return true; } } return false; };
  const match = (fn, ...args) => store(p, "lib/match", "useMatchStore", fn, ...args);
  const game = () => store(p, "stores/worldStore", "useWorldStore", (s) => s.meta?.game ?? null);

  ok(await tapText(".touch-dock button", /Make/), "the dock has Make");
  await sleep(500);
  await shot("0-make");
  const strip = await p.evaluate(() => { const g = [...document.querySelectorAll("button")].find((x) => /🎯\s*Game/.test(x.textContent) && x.offsetParent !== null); if (!g) return null; const r = g.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), width: innerWidth }; });
  ok(strip && strip.right <= strip.width && strip.left >= 0, "the 🎯 Game tab is on screen when Make opens (no sideways scroll needed to find it)", JSON.stringify(strip));
  ok(await tapText("button", /🎯\s*Game/), "Make has a 🎯 Game tab");
  await sleep(600);
  ok(Boolean(await p.$("#game-sub-places")), "the Game tab opens for the world's creator");
  await tap("#game-sub-places");
  await standAt(p, 0, 0, -8); await tap("#game-arena-mark");
  await standAt(p, -6, 0, -8); await tap("#game-zone-add-spawn-1");
  await standAt(p, 6, 0, -8); await tap("#game-zone-add-spawn-2");
  await tap("#game-zone-kind-goal"); await standAt(p, 0, 0, -16); await tap("#game-zone-add-goal");
  await standAt(p, 0, 0, 14); await tap("#game-lobby-mark");
  ok(Boolean(await p.$("#game-lobby-moved")), "marking the lobby while standing on the stage puts it beside the stage, and says so");
  ok(!(await p.$("#game-lobby-beside")), "no 'the lobby is on the stage' warning");
  await shot("1-places");
  await tap("#game-save");
  const saved = await waitFor(async () => { const g = await game(); return g?.lobby ? g : null; }, 8000);
  ok(Boolean(saved), "the game saved", saved ? `(v${saved.version}, lobby at ${JSON.stringify(saved.lobby.at)})` : "");
  await tap("#game-checklist"); await sleep(300);
  const missing = await p.$$eval(".game-missing li", (l) => l.map((x) => x.textContent));
  ok(missing.length === 0, "nothing left on the 'before a match can start' list", JSON.stringify(missing));
  await shot("2-ready");
  await store(p, "stores/sheetStore", "useSheetStore", (s) => s.close());
  await waitFor(() => match((s) => s.lobby?.ready === true), 15000);
  ok((await match((s) => s.lobby?.ready)) === true, "the lobby is open (the server says ready)");
  const ring = saved.lobby.ring.at;
  await standAt(p, ring[0], ring[1], ring[2]);
  await waitFor(() => match((s) => s.lobby?.queued === true), 15000);
  ok((await match((s) => s.lobby?.queued)) === true, "standing in the ring joins the pool");
  await shot("3-ring");
  const offered = await waitFor(async () => { if (!(await p.$("#lobby-sheet"))) await tap("#lobby-chip"); return p.$("#lobby-play-now"); }, 25000, 1000);
  ok(Boolean(offered), "alone in the ring, the sheet offers Play now with NPCs");
  await tap("#lobby-play-now");
  const started = await waitFor(() => match((s) => s.playing && { team: s.playing.you.team, npcs: s.playing.roster.filter((x) => x.kind === "npc").length }), 30000);
  ok(started?.npcs >= 1, "a match starts with NPCs", JSON.stringify(started));
  await waitFor(() => match((s) => s.snap?.phase === "playing"), 20000);
  await shot("4-playing");
  await walkTo(p, 0, 0, -16);
  const ended = await waitFor(() => match((s) => s.ended && { winner: s.ended.result.winner }), 60000);
  ok(Boolean(ended), "the race ends with a result", JSON.stringify(ended));
  await sleep(600);
  ok(Boolean(await p.$("#match-results")), "the results screen shows", await p.$eval("#match-results-title", (e) => e.textContent).catch(() => ""));
  await shot("5-results");
  await tap("#match-back");
  await waitFor(() => match((s) => s.playing === null && s.ended === null && s.lobby !== null), 15000);
  ok(Boolean(await p.$("#lobby-chip")), "back in the lobby");
  const errors = p.errors.filter((e) => !/ERR_|Failed to load resource|fonts|stripe|google|WebSocket/i.test(e));
  ok(errors.length === 0, "no page errors", JSON.stringify(errors.slice(0, 4)));
} finally { await b.close(); }
console.log(failed ? `\n${failed} FAILED` : "\nall passed", `(${VP}; screenshots in ${RIG_DIR}/creator-${VP}-*.png)`);
process.exit(failed ? 1 : 0);
