// What a player is told when the 18+ switch is on and a world that holds 18+ content still won't open
// (playtest 2027-01-01: "isn't open where you are yet" read as a bug). Against the real server and app:
// a saved player with the switch on makes an 18+ world; the world is marked as holding 18+ content
// (a row in the rig's database, then the server is restarted so it reads it); stepping in is refused
// and the notice names the player's own state and what to do, is a readable card with a 44 px link,
// and stays clear of the radar on the phone sizes. The routes say the same. After the operator's age
// check the world opens. Who is allowed is not changed by any of this.
//   scripts/verify/rig/up.sh && node scripts/verify/rig/check-age-notice.mjs      (VP=phone for one size)
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { launch, open, savedPlayer, session, api, store, waitFor, sleep, VIEWPORTS, RIG_DIR } from "./browser.mjs";

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failed++; };
const active = (page) => store(page, "stores/universeStore", "useUniverseStore", (s) => s.activeWorldId);
const tryEnter = (page, id) => page.evaluate(async (id) => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().enterWorld(id), id);
const sizes = process.env.VP ? [process.env.VP] : Object.keys(VIEWPORTS);

const browser = await launch();
try {
  const ctx = await browser.createBrowserContext();
  let page = await open(browser, undefined, "phone", ctx);
  await savedPlayer(page);
  check((await api(page, "/api/player/door", { show: true })).status === 200, "the 18+ switch is on");
  const made = await api(page, "/api/player/world", { name: "Velvet Rig", color: "#aa3366", position: { x: 40, y: 0, z: 40 }, adult: true });
  check(made.status === 200 && made.data.world.tier === "adult", "an 18+ world is made");
  const world = made.data.world.id;
  await page.close();

  // The world comes to hold 18+ content. The server keeps its answer in memory, so it is started again on the same database.
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(`${RIG_DIR}/universe.db`);
  db.prepare("INSERT OR IGNORE INTO adult_content (world_id, at) VALUES (?, ?)").run(world, Date.now());
  db.close();
  execFileSync(fileURLToPath(new URL("./up.sh", import.meta.url)), { env: { ...process.env, RIG_KEEP_DB: "1" }, stdio: "ignore" });

  for (const size of sizes) {
    const [vw, , touch] = VIEWPORTS[size];
    page = await open(browser, undefined, size, ctx);
    await session(page);
    await waitFor(() => page.evaluate(async () => (await import("/src/lib/door.ts")).getDoorSnapshot().show), 15000);
    await sleep(3000); // let the page finish arriving
    await page.evaluate(async () => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().exitWorld(true));
    // The rig's players were "in research through the 18+ switch" (up.sh sets that date far ahead), so they get the one-time
    // research card, which sits where this notice does. A new player on the live site does not get it. Answer it first.
    if (await waitFor(() => page.$("#research-ask-no"), 5000)) await page.evaluate(() => document.querySelector("#research-ask-no").click());
    await tryEnter(page, world);
    const shown = await waitFor(() => page.$("#teleport-toast-link"), 20000);
    check(Boolean(shown), `[${size}] stepping in is refused with a notice`);
    check((await active(page)) === null, `[${size}] the player is not in the world`);
    // The notice grows in from 96%; measure it at rest (this can take seconds where frames are slow)
    await waitFor(() => page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector("#teleport-toast")).transform).a === 1), 15000);
    const n = await page.evaluate(() => {
      const box = (el) => { const r = el?.getBoundingClientRect(); return r && r.width > 0 ? { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } : null; };
      const toast = document.querySelector("#teleport-toast"), link = document.querySelector("#teleport-toast-link"), detail = toast.querySelector(".teleport-toast__detail");
      return {
        text: toast.innerText, href: link.getAttribute("href"), toast: box(toast), link: box(link), close: box(document.querySelector("#teleport-toast-dismiss")),
        radar: box(document.querySelector(".radar-container")), speed: box(document.querySelector(".hud-speed")),
        detailPx: parseFloat(getComputedStyle(detail).fontSize), linkPx: parseFloat(getComputedStyle(link).fontSize),
        sideways: document.documentElement.scrollWidth > innerWidth, vh: innerHeight,
      };
    });
    check(/Your 18\+ switch is on, but this world holds 18\+ content and your age isn’t confirmed yet\./.test(n.text), `[${size}] it names the player's state: the switch is on, the age isn't confirmed`);
    check(!/where you are/i.test(n.text), `[${size}] it no longer points at a place`);
    check(n.href === "mailto:hello@aweborn.org" && /Write to hello@aweborn\.org/.test(n.text), `[${size}] it says what to do: write to hello@aweborn.org`);
    check(Math.round(n.link.h) >= 44 && Math.round(n.close.w) >= 44 && Math.round(n.close.h) >= 44, `[${size}] the link and the close button are 44 px targets (link ${Math.round(n.link.w)}×${Math.round(n.link.h)}, close ${Math.round(n.close.w)}×${Math.round(n.close.h)})`);
    check(n.detailPx >= 14 && n.linkPx >= 14, `[${size}] its text is ≥ 14 px (${n.detailPx}, ${n.linkPx})`);
    check(n.toast.l >= 0 && n.toast.r <= vw + 0.5 && !n.sideways, `[${size}] nothing runs off the side (${Math.round(n.toast.l)} to ${Math.round(n.toast.r)} of ${vw})`);
    const over = (a, b) => a && b && a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
    if (touch) check(n.radar && !over(n.toast, n.radar) && !over(n.toast, n.speed), `[${size}] it is clear of the radar and the speed (notice ${Math.round(n.toast.t)} to ${Math.round(n.toast.b)} px down; radar ends at ${Math.round(n.radar?.b ?? -1)}, speed at ${Math.round(n.speed?.b ?? -1)})`);
    // It goes away by itself or with its button; on a phone on its side 44 px of link is a bigger share of a 390 px screen
    check(n.toast.h <= n.vh * (size === "landscape" ? 0.4 : 0.3), `[${size}] it takes ${Math.round((100 * n.toast.h) / n.vh)}% of the screen's height`);
    await page.screenshot({ path: `${RIG_DIR}/age-notice-${size}.png` });
    await page.evaluate(() => document.querySelector("#teleport-toast-dismiss")?.click());
    check(await waitFor(async () => !(await page.$("#teleport-toast")), 5000), `[${size}] the close button puts it away`);
    if (size !== sizes.at(-1)) await page.close();
  }

  // The routes say the same
  const pass = await api(page, "/api/player/adult-pass");
  check(pass.status === 403 && pass.data.error === "age_check_needed" && /your age isn’t confirmed yet\. To ask, write to hello@aweborn\.org\./.test(pass.data.message) && !/where you are/.test(pass.data.message), `a route refuses with the same words: "${pass.data?.message}"`);

  // Who is allowed is unchanged: the operator's age check opens the world
  const r = await api(page, "/api/player/age-check", { passed: true, token: "dev-admin" });
  check(r.status === 200 && r.data.adult === true, "the operator marks the account age-checked");
  await tryEnter(page, world);
  check(await waitFor(async () => (await active(page)) === world, 20000), "and the world opens, as before");
} finally {
  await browser.close();
}
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
