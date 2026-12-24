// Sandbox rig: a lobby that floats has a floor, and a way up (2026-12-23).
//
// The theater box sits above the arena. Before this check existed nothing held anyone up in
// one: arrivals fell through, the ring (marked mid-air) could not be stood in, and a player
// on the ground had no way back up. Against the real server, as a second player (not the owner):
// the saved ring and arrival point come down to the floor, an arrival stays in the lobby,
// the ring counts, stepping off the edge falls, and the Play sheet's "Take me to the lobby"
// brings them back.
//
//   RIG_N=3 scripts/verify/rig/up.sh
//   RIG_N=3 node scripts/verify/rig/check-lobby-floor.mjs      # VP=phone|small|landscape|desktop
// Screenshots: /tmp/rig<N>/lobby-floor-<viewport>-<step>.png. Exits 1 if an assertion failed.
import { launch, open, sleep, savedPlayer, plantWorld, enterWorld, standAt, api, store, waitFor, RIG_DIR, WEB } from "./browser.mjs";

const VP = process.env.VP ?? "phone";
const shot = (p, name) => p.screenshot({ path: `${RIG_DIR}/lobby-floor-${VP}-${name}.png` });
let failed = 0;
const ok = (cond, what, extra = "") => { console.log(`${cond ? "ok  " : "FAIL"} ${what}${extra ? `  ${extra}` : ""}`); if (!cond) failed++; };

const FLOOR = 12;
const GAME = {
  template: "race",
  arena: { at: [0, 0, -6], size: [20, 10, 20] },
  zones: [
    { kind: "spawn", team: 1, at: [-6, 0, -6], size: [4, 3, 4] },
    { kind: "goal", at: [6, 0, -6], size: [4, 3, 4] },
  ],
  // Above the arena's ceiling; ring and arrival marked while hovering inside it
  lobby: { at: [0, FLOOR, -6], size: [12, 6, 12], ring: { at: [0, FLOOR + 2.5, -5], radius: 2 }, arrival: [0, FLOOR + 3, -3] },
};

const b = await launch();
const owner = await open(b, WEB, VP);
await savedPlayer(owner);
const w = await plantWorld(owner, "Floating Lobby");
const saved = await api(owner, "/api/player/world/game", { worldId: w, game: GAME });
ok(saved.status === 200, "the game saved", `v${saved.data?.game?.version}`);
const sl = saved.data?.game?.lobby;
ok(sl?.ring.at[1] === FLOOR && sl?.arrival[1] === FLOOR, "the ring and the arrival point were put on the lobby's floor", JSON.stringify([sl?.ring.at, sl?.arrival]));

// A second saved player, so the lobby is seen the way a visitor sees it
const ctx = await b.createBrowserContext();
const p = await open(b, WEB, VP, ctx);
await savedPlayer(p);
const pos = () => p.evaluate(async () => { const { interiorController: c } = await import("/src/systems/InteriorController.ts"); return { x: c.state.x, y: c.state.y, z: c.state.z, grounded: c.state.grounded }; });
const play = (fn) => store(p, "lib/matchPlay", "usePlayStore", fn);
const click = async (sel) => { const el = await p.$(sel); if (!el) { ok(false, `click ${sel}: missing`); return; } await el.evaluate((e) => e.click()); await sleep(400); };

await enterWorld(p, w);
await waitFor(async () => (await pos()).y > 1, 15000);
await sleep(4000); // long enough to have fallen 12 m
let at = await pos();
ok(Math.abs(at.y - FLOOR) < 0.05 && at.grounded, "an arrival stands on the lobby's floor", JSON.stringify(at));
await shot(p, "1-arrived");

await standAt(p, 0, FLOOR, -5);
ok(await waitFor(() => play((s) => s.inRing), 8000), "standing on the floor in the ring counts");
at = await pos();
ok(Math.abs(at.y - FLOOR) < 0.05, "still on the floor in the ring", `y ${at.y.toFixed(2)}`);
await shot(p, "2-ring");

// No button while in the lobby
await click("#lobby-chip");
ok(!(await p.$("#lobby-go")), "in the lobby: the sheet has no 'Take me to the lobby'");
await click("#lobby-close");

// Off the edge: nothing holds them up out there
await standAt(p, 0, FLOOR, 6);
ok(await waitFor(async () => (await pos()).y < 0.5, 20000), "past the lobby's edge they fall to the ground");
ok(!(await play((s) => s.inRing)), "on the ground they are out of the ring");
await standAt(p, 0, 0, 16);
await sleep(1200);
await shot(p, "3-below");

await click("#lobby-chip");
ok(!!(await p.$("#lobby-go")), "on the ground: the sheet offers 'Take me to the lobby'");
await shot(p, "4-sheet");
const box = await p.$eval("#lobby-go", (e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, right: r.right, vw: innerWidth }; }).catch(() => null);
ok(box && box.h >= 44 && box.right <= box.vw, "the button is a full touch target and inside the screen", JSON.stringify(box));
await click("#lobby-go");
ok(!(await p.$("#lobby-sheet")), "the sheet closed");
await sleep(3000);
at = await pos();
ok(Math.abs(at.y - FLOOR) < 0.05 && at.grounded && Math.abs(at.x) < 6 && Math.abs(at.z + 6) < 6, "they stand in the lobby again", JSON.stringify(at));
await shot(p, "5-back");

ok(p.errors.filter((e) => !/Failed to load resource|net::ERR/.test(e)).length === 0, "no page errors", p.errors.slice(0, 3).join(" | "));
await b.close();
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);
