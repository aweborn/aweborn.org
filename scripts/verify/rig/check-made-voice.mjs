// Created voices on the Life sheet (2027-01-01; docs/research/2026-12-created-voices). With the server's
// switch on (CREATED_VOICES=1, told in /api/player/me) the voice list says a new mind's voice is made
// from the description, and a mind that exists can be given a new one. The mind route is faked (no gen
// AI in the sandbox) and the script writes the public mind the server would; the server's own side is
// tested in server/sync-service/src/minds.test.ts. The player, the world, the model and the sheet are real.
//   CREATED_VOICES=1 scripts/verify/rig/up.sh && node scripts/verify/rig/check-made-voice.mjs   (VP=phone for one size)
import { launch, open, waitFor, sleep, savedPlayer, plantWorld, enterWorld, VIEWPORTS, RIG_DIR } from "./browser.mjs";

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failed++; };
const cors = (req) => ({ "Access-Control-Allow-Origin": req.headers().origin ?? "*", "Access-Control-Allow-Credentials": "true" });
const sizes = process.env.VP ? [process.env.VP] : Object.keys(VIEWPORTS);
const WORDS = "elderly woman · low, dry · slow · rural English";

const placeModel = (page) => page.evaluate(async (asset) => {
  const doc = (await import("/src/stores/universeStore.ts")).useUniverseStore.getState().activeWorldDoc;
  const me = (await import("/src/lib/player.ts")).getPlayerSnapshot().playerId;
  return (await import("/src/stores/worldStore.ts")).placeModel(doc, asset, "a keeper of the bog", { x: 0, y: 0.9, z: 4 }, me, { scale: 1.8 });
}, "a".repeat(64) + ".glb");
// `mind` is a key only the server may write (the real server refuses it from a client), so the script shows
// the sheet what the server would have written by putting it in this page's copy of the world.
const shownMind = (page, id, mind) => page.evaluate(async (id, mind) => {
  const store = (await import("/src/stores/worldStore.ts")).useWorldStore;
  const objects = new Map(store.getState().objects);
  objects.set(id, { ...objects.get(id), mind });
  store.setState({ objects });
}, id, mind);
const openLife = async (page, id) => {
  await page.evaluate(async (id) => (await import("/src/stores/lifeStore.ts")).openLife(id), id);
  return waitFor(() => page.evaluate(() => document.querySelector("#life-panel")?.open === true && Boolean(document.querySelector("#life-voice"))), 20000);
};
const voiceList = (page) => page.evaluate(() => {
  const s = document.querySelector("#life-voice");
  s.scrollIntoView({ block: "center" });
  const r = s.getBoundingClientRect(), p = document.querySelector("#life-panel").getBoundingClientRect();
  return {
    options: [...s.options].map((o) => [o.value, o.textContent]), h: r.height, inSheet: r.left >= p.left - 0.5 && r.right <= p.right + 0.5,
    px: parseFloat(getComputedStyle(s).fontSize), sideways: document.documentElement.scrollWidth > innerWidth,
  };
});
const give = async (page, words, voice) => {
  await page.evaluate((words, voice) => {
    const set = (el, v, proto) => { Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v); el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true })); };
    set(document.querySelector("#life-mind-words"), words, HTMLTextAreaElement.prototype);
    if (voice !== undefined) set(document.querySelector("#life-voice"), voice, HTMLSelectElement.prototype);
  }, words, voice);
  await sleep(300);
  await page.evaluate(() => { const b = document.querySelector("#life-mind-submit"); b.scrollIntoView({ block: "center" }); b.click(); });
};

const browser = await launch();
try {
  for (const size of sizes) {
    const ctx = await browser.createBrowserContext();
    const page = await open(browser, undefined, size, ctx);
    await savedPlayer(page);
    const world = await plantWorld(page, "Bog Hall");
    const asks = [];
    await page.setRequestInterception(true);
    page.on("request", (req) => {
      const u = new URL(req.url());
      if (u.pathname !== "/api/player/mind") return req.continue();
      if (req.method() === "OPTIONS") return req.respond({ status: 204, headers: { ...cors(req), "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "GET,POST" } });
      asks.push(JSON.parse(req.postData() ?? "{}"));
      req.respond({ status: 200, contentType: "application/json", headers: cors(req), body: JSON.stringify({ ok: true, mind: { name: "Mossa" } }) });
    });
    await enterWorld(page, world);
    await page.evaluate(() => document.querySelector('[aria-label="Dismiss controls guide"]')?.click());
    const on = await page.evaluate(async () => (await import("/src/lib/madeVoices.ts")).madeVoicesOn());
    check(on === true, `[${size}] the server says created voices are on (start the rig with CREATED_VOICES=1)`);

    const id = await placeModel(page);
    check(await openLife(page, id), `[${size}] the Life sheet opens on the model`);
    await sleep(800); // the sheet's opening movement, so sizes are read at rest
    let v = await waitFor(async () => { const l = await voiceList(page); return l.options[0][1] === "Made from your description" ? l : null; }, 10000) || await voiceList(page);
    check(v.options[0][0] === "" && v.options[0][1] === "Made from your description", `[${size}] a new mind: the voice is "${v.options[0][1]}" unless a ready-made one is picked`);
    check(!v.options.some(([val]) => val === "created") && v.options.length === 22, `[${size}] the ready-made voices are still there to pick (${v.options.length - 1})`);
    check(Math.round(v.h) >= 44 && v.inSheet && v.px >= 16 && !v.sideways, `[${size}] the list is a ${Math.round(v.h)} px target inside the sheet, ${v.px} px type, nothing off the side`);
    await page.screenshot({ path: `${RIG_DIR}/made-voice-${size}-1-new.png` });
    await give(page, "An old keeper of the bog who counts frogs and talks slowly.");
    check(Boolean(await waitFor(() => asks.length === 1, 10000)) && asks[0].voice === undefined, `[${size}] giving it a mind sends no voice: the server makes one from the description`);

    // The public mind the server would write, with its created voice in words
    await shownMind(page, id, { name: "Mossa", voice: "bill", size: "human", spoken: true, greeting: "Mind the mud.", voiceWords: WORDS });
    v = await waitFor(async () => { const l = await voiceList(page); return l.options.some(([val]) => val === "created") ? l : null; }, 15000) || await voiceList(page);
    const said = await page.evaluate(() => document.querySelector("#life-mind-voice")?.textContent ?? null);
    check(said === `Its voice was made for it: ${WORDS}.`, `[${size}] a mind with a created voice says so on the sheet: "${said}"`);
    check(v.options[0][1] === "Keep its voice", `[${size}] the list's first choice is short enough to read when closed: "${v.options[0][1]}"`);
    check(v.options[1]?.[0] === "created" && v.options[1][1] === "Make it a new voice from your description", `[${size}] and it can be given a new one: "${v.options[1]?.[1]}"`);
    check(v.inSheet && !v.sideways, `[${size}] the longer words still fit the sheet`);
    await page.screenshot({ path: `${RIG_DIR}/made-voice-${size}-2-has-mind.png` });
    await give(page, "Her voice is lighter now, and quick.", "created");
    check(Boolean(await waitFor(() => asks.length === 2, 10000)) && asks[1].voice === "created", `[${size}] picking it asks the server for a created voice`);
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(failed ? `${failed} FAILED` : "all ok");
process.exit(failed ? 1 : 0);
