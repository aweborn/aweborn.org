// Card paintings (2026-12-23): a card's art is a painting of its world, not the old orb render.
// Against the real server and app: a shaped world's look reaches its universe entry and its
// teleport lookup; its World Index card paints the interior; an unshaped world paints its core;
// a Ghost's card is veiled; Origin shows its printed painting; the wallet-size card fits; a maker can
// have the image model paint the card (the rig's stand-in picture) and clear it again.
// `VP=phone|small|landscape|desktop` (default phone). Screenshots in the rig's folder.
import { launch, open, savedPlayer, plantWorld, enterWorld, waitFor, sleep, api, WEB, SYNC, RIG_DIR } from "./browser.mjs";

const VP = process.env.VP ?? "phone";
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };

const browser = await launch();
const page = await open(browser, WEB, VP);
await savedPlayer(page);

// Two worlds out past the Frontier (Ghosts): one shaped, one left as it was planted
const shaped = await plantWorld(page, "Ember Reach", { x: 320, y: 0, z: 300 });
const bare = await plantWorld(page, "Quiet", { x: 300, y: 0, z: 340 });
await enterWorld(page, shaped);
await page.evaluate(async () => {
  const { setVoxelTerrain } = await import("/src/stores/worldStore.ts");
  const doc = (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().activeWorldDoc;
  setVoxelTerrain(doc, {
    kind: "voxel", size: [48, 24, 48], seed: 11,
    blocks: [{ id: "ash", name: "Ash", color: "#3a2a2a" }, { id: "rust", name: "Rust", color: "#8a4a2a" }, { id: "ember", name: "Ember", color: "#c9703a" }],
    features: [{ type: "cliff", at: [10, 4, 10], radius: 8, height: 6, block: "rust" }, { type: "pond", at: [30, 2, 30], radius: 5, block: "ash" }],
  }, { zenith: "#2b1a3d", horizon: "#e88a4a", fog: 200, sun: { color: "#ffd28a", intensity: 1.2, dir: [0.3, 0.6, 0.4] }, ambient: { color: "#a08070", intensity: 0.6 } });
});

const lookup = await waitFor(async () => {
  const r = await (await fetch(`${SYNC}/worlds/${shaped}`)).json();
  return r.look ? r : null;
}, 15000);
check("a shaped world's look is in its teleport lookup", !!lookup, lookup?.look ?? "");
const look = lookup ? JSON.parse(lookup.look) : {};
check("the look holds its sky, sun, ground and features", look.sky?.[1] === "#e88a4a" && look.sun === "#ffd28a" && look.ground?.length === 3 && look.features?.join() === "pond,cliff", JSON.stringify(look));
const bareLookup = await (await fetch(`${SYNC}/worlds/${bare}`)).json();
check("an unshaped world has no look", bareLookup.look === undefined);
const inUniverse = await waitFor(() => page.evaluate(async (id) => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().worlds.get(id)?.look ?? null, shaped), 15000);
check("the look reaches every client's universe", inUniverse === lookup?.look);

// Leave, visit the bare one too (a card is face-up once you've been inside), then open the World Index
await page.evaluate(async () => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().exitWorld(true));
await sleep(1500);
await enterWorld(page, bare);
await page.evaluate(async () => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().exitWorld(true));
await sleep(1500);
await page.reload({ waitUntil: "domcontentloaded" });
await waitFor(() => page.evaluate(async () => (await import("/src/stores/worldIndexStore.ts")).useWorldIndexStore.getState().entries.size >= 2), 40000);
const me = (await api(page, "/api/player/me")).data;
check("the World Index carries the look with the card", me.worldIndex.find((e) => e.worldId === shaped)?.world?.look === lookup?.look);
await page.evaluate(async () => (await import("/src/stores/worldIndexStore.ts")).useWorldIndexStore.getState().setOpen(true));
await waitFor(() => page.$(".wi-grid .wc"), 20000);
await sleep(1500);

// Cards paint when they first come on screen: bring each into view (a short screen shows one row at a time)
for (const el of await page.$$(".wi-grid .wc")) {
  await el.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await sleep(400);
}
// What each card's art window holds
const cards = await page.evaluate(() => [...document.querySelectorAll(".wi-grid .wc")].map((el) => {
  const canvas = el.querySelector(".wc-art-canvas");
  let pixels = null;
  if (canvas) {
    const ctx = canvas.getContext("2d");
    const at = (fx, fy) => [...ctx.getImageData(Math.round(canvas.width * fx), Math.round(canvas.height * fy), 1, 1).data.slice(0, 3)];
    pixels = { centre: at(0.5, 0.42), corner: at(0.04, 0.06) };
  }
  const r = el.getBoundingClientRect();
  return {
    name: el.querySelector(".wc-name")?.textContent, dreamt: el.classList.contains("wc--dreamt"), pixels,
    img: el.querySelector(".wc-art--image img")?.getAttribute("src") ?? null, imgOk: el.querySelector(".wc-art--image img")?.naturalWidth > 0,
    ratio: r.width / r.height,
  };
}));
const by = (n) => cards.find((c) => c.name === n);
const sat = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b);
check("Origin's card shows its printed painting", by("Origin")?.img === "/cards/origin-art.webp" && by("Origin")?.imgOk);
check("the shaped world's card is painted (a sky through the opening)", !!by("Ember Reach")?.pixels && by("Ember Reach").pixels.centre.some((v) => v > 60), JSON.stringify(by("Ember Reach")?.pixels));
check("the unshaped world's card is painted (its core glows)", !!by("Quiet")?.pixels && by("Quiet").pixels.centre.some((v) => v > 90), JSON.stringify(by("Quiet")?.pixels));
check("both are Ghosts, so both cards are Dreamt and veiled (colour drained)", by("Ember Reach")?.dreamt && by("Quiet")?.dreamt && sat(by("Ember Reach").pixels.centre) < 60, `sat ${by("Ember Reach") ? sat(by("Ember Reach").pixels.centre) : "?"}`);
check("cards are wallet size (53.98 : 85.6)", cards.every((c) => Math.abs(c.ratio - 53.98 / 85.6) < 0.01), cards.map((c) => c.ratio.toFixed(3)).join(" "));
const fit = await page.evaluate(() => {
  const out = [];
  for (const card of document.querySelectorAll(".wi-grid .wc")) {
    const c = card.getBoundingClientRect();
    for (const el of card.querySelectorAll(".wc-front > *")) {
      const r = el.getBoundingClientRect();
      if (r.width && (r.left < c.left - 0.5 || r.right > c.right + 0.5 || r.top < c.top - 0.5 || r.bottom > c.bottom + 0.5)) out.push(el.className);
    }
  }
  return out;
});
check("nothing on a card's face pokes past its edge", fit.length === 0, fit.join(" "));
await page.screenshot({ path: `${RIG_DIR}/card-art-grid-${VP}.png` });

// The detail view: the large painting
await page.evaluate(() => [...document.querySelectorAll(".wi-grid .wc")].find((el) => el.querySelector(".wc-name")?.textContent === "Ember Reach")?.closest("button, [role=button], li, a")?.click());
const big = await waitFor(() => page.evaluate(() => document.querySelector(".wi-detail-card .wc-art-canvas")?.width ?? 0), 10000);
check("the detail view paints the card large", big === 660, `(${big} px)`);
await sleep(800);
await page.screenshot({ path: `${RIG_DIR}/card-art-detail-${VP}.png` });
// Its maker is offered the image model's painting, in reach and big enough for a thumb
const paintBtn = await page.$("#wi-paint-card");
if (paintBtn) await paintBtn.evaluate((e) => e.scrollIntoView({ block: "center" }));
await sleep(300);
const btnBox = paintBtn ? await paintBtn.boundingBox() : null;
const vw = await page.evaluate(() => window.innerWidth);
check("the maker sees Paint this card, 44 px tall and on screen", !!btnBox && btnBox.height >= 44 && btnBox.x >= 0 && btnBox.x + btnBox.width <= vw, JSON.stringify(btnBox));
await page.screenshot({ path: `${RIG_DIR}/card-art-paint-${VP}.png` });

// The print page paints the same world at print size; ghost=0 forces the solid (unveiled) card
const print = await open(browser, `${WEB}card-art.html?w=${shaped}&ghost=0&size=1100x900`, VP);
const ready = await waitFor(() => print.evaluate(() => document.body.dataset.ready ?? null), 20000);
const solid = ready === "1" ? await print.evaluate(async () => {
  const img = new Image();
  img.src = window.__cardArt;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = img.width; c.height = img.height;
  const ctx = c.getContext("2d");
  ctx.drawImage(img, 0, 0);
  return { w: img.width, h: img.height, sky: [...ctx.getImageData(550, 330, 1, 1).data.slice(0, 3)] };
}) : null;
check("the print page paints it at 1100 × 900, solid and in colour", !!solid && solid.w === 1100 && solid.h === 900 && sat(solid.sky) > 60, JSON.stringify(solid));
await print.screenshot({ path: `${RIG_DIR}/card-art-print-${VP}.png` });
await print.close();
// A painting from the image model (the rig's genai has no key, so its stand-in picture): the makers ask,
// the file lands on the world's entry, the print page uses it, `painter=1` and clearing bring the built-in one back
const post = (path, worldId) => page.evaluate(async (p, w) => {
  const { AUTH_URL } = await import("/src/lib/player.ts");
  const r = await fetch(AUTH_URL + p, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ worldId: w }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}, path, worldId);
const origin = await post("/api/player/worlds/card-painting", "00000000-0000-4000-8000-000000000000");
check("no painting for a world that isn't yours to paint (Origin, or none)", origin.status === 404 || origin.status === 403, `(${origin.status})`);
const asked = await post("/api/player/worlds/card-painting", shaped);
// The rig has no gen AI and a new player hasn't reached Maker, so the job itself can't run here:
// the ask must get as far as admission (402) or the picture service (200 / 503), never an error of its own
check("a maker's ask reaches admission", [200, 402, 503].includes(asked.status), `(${asked.status} ${asked.body.error ?? ""})`);
// From a finished file onward, by the admin route (what the job's done hook does)
const admin = (asset) => fetch(`${SYNC}/api/admin/cards/world-art`, { method: "POST", headers: { Authorization: "Bearer dev-admin", "Content-Type": "application/json" }, body: JSON.stringify({ worldId: shaped, asset }) });
check("only our own image files can be card art", (await admin("https://example.com/x.webp")).status === 400);
const FILE = `${"ab".repeat(32)}.webp`;
check("a finished painting is put on the world's entry", (await admin(FILE)).status === 200);
const withArt = await (await fetch(`${SYNC}/worlds/${shaped}`)).json();
check("it is in the teleport lookup", withArt.cardArt === FILE);
const shown = await waitFor(() => page.evaluate(async (id) => (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().worlds.get(id)?.cardArt ?? null, shaped), 10000);
check("and reaches the open game", shown === FILE);
const PICTURE = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAG4AAABaCAIAAADW0vQXAAAA30lEQVR4Xu3QMQ0AIADAMEANcpCNLIKHna2AHZv37EFhFRE+KzNWZqzMWJmxMmNlxsqMlRkrM1ZmrMxYmbEyY2XGyoyVGSszVmaszFiZsTJjZcbKjJUZKzNWZqzMWJmxMmNlxsqMlRkrM1ZmrMxYmbEyY2XGyoyVGSszVmaszFiZsTJjZcbKjJUZKzNWZqzMWJmxMmNlxsqMlRkrM1ZmrMxYmbEyY2XGyoyVGSszVmaszFiZsTJjZcbKjJUZKzNWZqzMWJmxMmNlxsqMlRkrM1ZmrMxYmbEyY2XGyoyVmQfb8AH0r1sPHgAAAABJRU5ErkJggg==", "base64"); // a 110 × 90 orange PNG
const from = async (extra, serve) => {
  const p = await browser.newPage();
  await p.setRequestInterception(true);
  p.on("request", (req) => {
    if (serve && req.url().endsWith(`/assets/${FILE}`)) return req.respond({ status: 200, contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body: PICTURE });
    return req.continue();
  });
  await p.goto(`${WEB}card-art.html?w=${shaped}&size=550x450${extra}`, { waitUntil: "domcontentloaded" });
  const got = await waitFor(() => p.evaluate(() => (document.body.dataset.ready === "1" ? document.body.dataset.from : null)), 20000);
  if (process.env.DEBUG_ART) console.log("   ", extra, serve, got, await p.evaluate(() => [document.body.dataset.ready, window.__cardArtError, document.getElementById("card-art-status")?.textContent]));
  await p.close();
  return got;
};
check("the print page shows the model's picture", (await from("", true)) === "picture");
check("painter=1 still gives the built-in painting", (await from("&painter=1", true)) === "painter");
check("if the file can't load, the built-in painting is the fallback", (await from("", false)) === "painter");
const cleared = await post("/api/player/worlds/card-painting/clear", shaped);
const gone = await waitFor(async () => { const r = await (await fetch(`${SYNC}/worlds/${shaped}`)).json(); return r.cardArt ? null : true; }, 10000);
check("a maker clearing it brings the built-in painting back", cleared.status === 200 && gone === true);
check("no page errors", page.errors.filter((e) => !/401|402|404|429|502|503|favicon|fonts\.g|net::ERR|Outdated Optimize Dep/.test(e)).length === 0, page.errors.filter((e) => !/401|402|404|429|502|503|favicon|fonts\.g|net::ERR|Outdated Optimize Dep/.test(e)).slice(0, 3).join(" | "));

await browser.close();
process.exit(failed ? 1 : 0);
