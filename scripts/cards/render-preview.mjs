#!/usr/bin/env node
/**
 * Render card previews.
 *
 *   node scripts/cards/render-preview.mjs
 *
 * Builds a sample front with scripts/cards/lib/front.mjs (outlined text, real QR,
 * embedded art), reads the static back from cards/templates/back.svg, verifies
 * both are self-contained, and writes SVG + 300 dpi PNG previews (plus a trimmed
 * side-by-side) to cards/previews/.
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import jsQR from "jsqr";
import { renderFront, assertSelfContained, qrTileBox } from "./lib/front.mjs";
import { BLEED, CANVAS, TRIM } from "./lib/format.mjs";
import { originArt } from "./lib/art/origin.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const out = path.join(root, "cards/previews");
const DPI = 300;

// Styled QR (explore-qr.mjs variant C): round dots, brand-coloured eyes, 12 mm symbol.
const QR_SIZE = 12;
const QR_STYLE = { shape: "dot", dot: 0.92, eyeOuter: "#2c5a86", eyeInner: "#5e3f7a" };

// The Origin Set: a single card (no set number: it would add nothing) for Origin, the Aweborn Portal at
// the universe origin (0, 0, 0), sector 0:0:0. Milestone 8A must register the
// portal as a real world entry with a permanent UUIDv4 so /w/<uuid> resolves.
// The name is deliberately open-ended: the world can grow into its identity.
const sample = {
  id: "5949dfc5-3a9b-46b7-a2c8-ad19323c5fa7", // Origin = ORIGIN_WORLD_ID (shared/crdt-schema.ts). Permanent: printed cards encode it
  name: "Origin",
  creator: "aweborn",
  coords: "(0, 0, 0)",
  sector: "0:0:0",
  setName: "Origin Set",
  setNumber: "", // multi-card sets print e.g. "01 / 12" (pad to the set's width)
};

// Usage: node scripts/cards/render-preview.mjs [art.jpg|art.png] [outDir]
// Default art: painted Origin (tunnel). Pass "vector" for lib/art/origin.mjs.
const artArg = process.argv[2] ?? "cards/samples/origin-tunnel.jpg";
const outArg = process.argv[3];

async function main() {
  const outDir = outArg ? path.resolve(root, outArg) : out;
  await mkdir(outDir, { recursive: true });

  let artOpt;
  if (artArg === "vector") {
    artOpt = { artSvg: originArt() };
  } else {
    const buf = await readFile(path.resolve(root, artArg));
    const mime = artArg.endsWith(".png") ? "image/png" : "image/jpeg";
    artOpt = { artHref: `data:${mime};base64,${buf.toString("base64")}` };
  }
  const { svg: front, url, qr } = renderFront({ ...sample, ...artOpt }, { qrStyle: QR_STYLE, qrSize: QR_SIZE });
  const back = await readFile(path.join(root, "cards/templates/back.svg"), "utf8");
  assertSelfContained(back);

  const pngs = {};
  for (const [name, svg] of Object.entries({ front, back })) {
    await writeFile(path.join(outDir, `${name}.svg`), svg);
    // librsvg already maps mm → px and sharp then scales by density/72, so
    // oversample and resize to the exact canvas (trim + bleed) at DPI.
    pngs[name] = await sharp(Buffer.from(svg), { density: 144 })
      .resize(Math.round((CANVAS.w / 25.4) * DPI), Math.round((CANVAS.h / 25.4) * DPI))
      .png()
      .toBuffer();
    await writeFile(path.join(outDir, `${name}.png`), pngs[name]);
  }

  // Side-by-side, trimmed to the cut line with rounded corners.
  const mm = (v) => Math.round((v / 25.4) * DPI);
  const [w, h, r, bleed, gap] = [mm(TRIM.w), mm(TRIM.h), mm(TRIM.radius), mm(BLEED), mm(8)];
  const mask = Buffer.from(
    `<svg width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" fill="#fff"/></svg>`,
  );
  const trim = (buf) =>
    sharp(buf)
      .extract({ left: bleed, top: bleed, width: w, height: h })
      .composite([{ input: mask, blend: "dest-in" }])
      .png()
      .toBuffer();
  const [f, b] = await Promise.all([trim(pngs.front), trim(pngs.back)]);
  await sharp({
    create: { width: w * 2 + gap * 3, height: h + gap * 2, channels: 4, background: "#0b0b0d" },
  })
    .composite([
      { input: f, left: gap, top: gap },
      { input: b, left: w + gap * 2, top: gap },
    ])
    .png()
    .toFile(path.join(outDir, "side-by-side.png"));

  // Scan the QR straight off the rendered front, at print (300 dpi) and a
  // low-res 150 dpi pass, and make sure it decodes to the exact card URL.
  const tile = qrTileBox(QR_SIZE);
  for (const dpi of [300, 150]) {
    const px = (v) => Math.round((v / 25.4) * dpi);
    const { data, info } = await sharp(pngs.front)
      .resize(px(CANVAS.w), px(CANVAS.h))
      .extract({ left: px(tile.x - 2), top: px(tile.y - 2), width: px(tile.size + 4), height: px(tile.size + 4) })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const hit = jsQR(new Uint8ClampedArray(data), info.width, info.height);
    if (hit?.data !== url) throw new Error(`QR check failed at ${dpi} dpi: got ${JSON.stringify(hit?.data)}`);
  }

  console.log(`Front URL : ${url}`);
  console.log(`QR        : v${qr.version}, ${qr.modules}×${qr.modules}, ${qr.moduleSize.toFixed(3)} mm/module — decodes ✓ (300 + 150 dpi)`);
  console.log(`Wrote previews to ${path.relative(root, outDir)}/ (both SVGs verified self-contained)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
