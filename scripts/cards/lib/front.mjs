/**
 * Aweborn Card Front — per-world layout (this module IS the front template).
 *
 * Output is a self-contained SVG: no <text>, no font references, no external
 * files (art must be passed as a data URI). Ready to send to a printer.
 *
 * Format : wallet size (ID-1 / CR80, 53.98 × 85.6 mm trim, portrait), 3 mm bleed
 *          (canvas 59.98 × 91.6 mm), 1 unit = 1 mm. All of it from lib/format.mjs
 * Trim   : x 3–56.98, y 3–88.6      Safe: 3 mm inside the trim
 * Type   : Jost throughout (SIL OFL); numbers/data set monospaced (tabular cells)
 */
import { outline } from "./outline.mjs";
import { qrPath, qrStyled } from "./qr.mjs";
import { ART, CANVAS, svgCanvasAttrs } from "./format.mjs";

/** Text starts a touch inside the art window's edges. */
const LEFT = ART.x + 0.5;
const RIGHT = ART.x + ART.w - 0.5;
const ART_BOTTOM = ART.y + ART.h;
/** Where the QR tile sits (canvas mm), for the scripts that scan it back. */
export const qrTileBox = (qrSize = 10) => {
  const quiet = qrSize > 10 ? 0.7 : 1;
  const size = qrSize + 2 * quiet;
  return { x: ART.x + ART.w - size, y: ART_BOTTOM + 16.5, size, quiet };
};

export const C = {
  bg: "#18181b",
  // Brightened 2026-12-23 (Alex, on the first printed run: "the text is too dim on the printed card").
  // Light type on a dark card prints darker and thinner than it looks on a screen. Before: name #f4f4f5,
  // strong #e4e4e7, label #d4d4d8, muted #acacb4, hairline #3f3f46, divider #27272a, small text weight 450
  name: "#ffffff",
  strong: "#fafafa",
  label: "#ececef",
  muted: "#d4d4d8", // secondary text: "by", data line, tap hint (12:1, AAA)
  hairline: "#52525b",
  divider: "#3f3f46",
  mark: ["#5b8cb8", "#a480b8", "#e8c860"], // f1 favicon palette, same as the back
  qrBg: "#f4f4f5",
  qrInk: "#18181b",
};

/**
 * Permanent public card URL (Card Invariant: never change this format).
 * Every card lands the player inside its world (Origin: at the portal).
 */
export function worldUrl(id) {
  return `https://aweborn.org/w/${id}`;
}

/**
 * @param {object} w
 * @param {string} w.id          world UUIDv4
 * @param {string} w.name
 * @param {string} w.creator
 * @param {string} w.coords      e.g. "(1204, -88, 3310)"
 * @param {string} w.sector      e.g. "4:-1:12"
 * @param {string} w.setName     e.g. "ORIGIN SET"
 * @param {string} [w.setNumber] e.g. "01 / 12" (padded to the set's width); omit/empty for single-card sets
 * @param {string} [w.artHref]  data URI of raster world art, cropped to fill the window
 * @param {string} [w.artSvg]   OR vector art: SVG markup in a 55 × 45 coordinate space (11 : 9, scaled to the window)
 * @param {object} [opts]
 * @param {"jost"|"jetbrains"} [opts.numbers]  typeface for data lines (default: monospaced Jost)
 * @param {Partial<typeof C>} [opts.colors]    palette overrides (exploration)
 * @param {number} [opts.smallWght]           weight of the small secondary text ("by", data, hint)
 * @param {boolean} [opts.enforceAAA]        default true; false only to render failing palettes for comparison
 * @param {object} [opts.qrStyle]            styled QR (see qrStyled) plus `tile` (tile fill); omit for the plain square QR
 * @param {number} [opts.qrSize]             QR symbol side in mm (default 10; tile adds a quiet zone, right edge stays on the art window's)
 * @returns {{ svg: string, url: string, qr: { modules: number, moduleSize: number, version: number } }}
 */
export function renderFront(w, { numbers = "jost", colors = {}, smallWght = 500, enforceAAA = true, qrStyle, qrSize = 10 } = {}) {
  const c = { ...C, ...colors };
  if (enforceAAA) assertTextContrast(c);
  const data = numbers === "jetbrains" ? { font: "mono", wght: smallWght } : { font: "jost", wght: smallWght, mono: true };
  if (!w.artSvg && !w.artHref?.startsWith("data:")) {
    throw new Error("Provide artSvg, or artHref as a data: URI (self-contained SVG)");
  }
  const artBox = `x="${ART.x}" y="${ART.y}" width="${ART.w}" height="${ART.h}"`;
  const art = w.artSvg
    ? `<svg ${artBox} viewBox="0 0 55 45" preserveAspectRatio="xMidYMid slice">${w.artSvg}</svg>`
    : `<image ${artBox} preserveAspectRatio="xMidYMid slice" href="${w.artHref}" xlink:href="${w.artHref}"/>`;
  const url = worldUrl(w.id);

  // Header: set number (right) first, so the name can shrink to fit beside it.
  const setNo = outline(w.setNumber ?? "", { ...data, size: 2.2, x: RIGHT, y: 12.2, anchor: "end", fill: c.muted });
  const name = outline(w.name, {
    font: "jost", wght: 500, size: 4.4, x: LEFT, y: 12.2, fill: c.name,
    maxWidth: RIGHT - setNo.width - LEFT - 2.5,
  });

  // Creator line: "by " muted + creator emphasized
  const textWidth = RIGHT - LEFT;
  const byY = +(ART_BOTTOM + 5.6).toFixed(2);
  const locY = +(ART_BOTTOM + 10).toFixed(2);
  const by = outline("by ", { font: "jost", wght: smallWght, size: 2.7, x: LEFT, y: byY, fill: c.muted });
  const creator = outline(w.creator, {
    font: "jost", wght: 500, size: 2.7, x: LEFT + by.width, y: byY, fill: c.strong, maxWidth: textWidth - by.width,
  });
  const loc = outline(`${w.coords} · SECTOR ${w.sector}`, {
    ...data, size: 2.1, x: LEFT, y: locY, fill: c.muted, maxWidth: textWidth,
  });

  // QR fallback: `qrSize` mm symbol inside a light tile with a quiet zone, right-aligned to the art window
  const { x: tileX, y: tileY, size: tileSize, quiet } = qrTileBox(qrSize);
  const { tile: qrTile, ...qrOpts } = qrStyle ?? {};
  const qrAt = { x: tileX + quiet, y: tileY + quiet, size: qrSize, ecc: "M" };
  const qr = qrStyle
    ? qrStyled(url, { ...qrAt, ink: c.qrInk, ...qrOpts })
    : qrPath(url, { ...qrAt, fill: c.qrInk });

  // Footer: mark, set name and hint, centred on the QR tile's height, in the room left of it
  const ruleY = +(ART_BOTTOM + 13.7).toFixed(2);
  const midY = tileY + tileSize / 2;
  const footX = ART.x + 7.6;
  const footWidth = tileX - 1.5 - footX;
  const setName = outline(w.setName.toUpperCase(), {
    font: "jost", wght: 500, size: 2.3, tracking: 0.18, x: footX, y: +(midY - 0.6).toFixed(2), fill: c.label, maxWidth: footWidth,
  });
  const hint = outline("Tap or scan · aweborn.org", {
    font: "jost", wght: smallWght, size: 2.0, x: footX, y: +(midY + 2.8).toFixed(2), fill: c.muted, maxWidth: footWidth,
  });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${svgCanvasAttrs()}>
  <!--
    Aweborn Card Front — ${escapeXml(w.name)}
    URL: ${url}
    GENERATED by scripts/cards/lib/front.mjs — self-contained (outlined text, embedded art).
    QR: version ${qr.version}, ${qr.modules}×${qr.modules} modules, ${qr.moduleSize.toFixed(3)} mm/module, ECC M
  -->
  <defs>
    <clipPath id="art-window"><rect ${artBox} rx="1.5"/></clipPath>
    <linearGradient id="art-fade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="70%" stop-color="${c.bg}" stop-opacity="0"/>
      <stop offset="100%" stop-color="${c.bg}" stop-opacity="0.55"/>
    </linearGradient>
  </defs>

  <!-- Full-bleed background -->
  <rect width="${CANVAS.w}" height="${CANVAS.h}" fill="${c.bg}"/>

  <!-- Header -->
  ${name.svg}
  ${setNo.svg}

  <!-- Art window (11 : 9, cropped to fill) -->
  <g clip-path="url(#art-window)">
    <rect ${artBox} fill="#0a0a12"/>
    ${art}
    <rect ${artBox} fill="url(#art-fade)"/>
  </g>
  <rect ${artBox} rx="1.5" fill="none" stroke="${c.hairline}" stroke-width="0.25"/>

  <!-- Creator + location -->
  ${by.svg}
  ${creator.svg}
  ${loc.svg}

  <line x1="${ART.x}" y1="${ruleY}" x2="${ART.x + ART.w}" y2="${ruleY}" stroke="${c.divider}" stroke-width="0.2"/>

  <!-- Footer: mark + set name + tap hint -->
  <g transform="translate(${+(ART.x + 2.8).toFixed(2)} ${+(midY + 0.6).toFixed(2)}) scale(0.034) translate(-201.5 -198)">
    <circle cx="177" cy="198" r="55" fill="${c.mark[0]}"/>
    <circle cx="247" cy="217" r="34" fill="${c.mark[1]}"/>
    <circle cx="234" cy="173" r="21" fill="${c.mark[2]}"/>
  </g>
  ${setName.svg}
  ${hint.svg}

  <!-- QR fallback → ${url} -->
  <rect x="${+tileX.toFixed(3)}" y="${tileY}" width="${+tileSize.toFixed(3)}" height="${+tileSize.toFixed(3)}" rx="0.8" fill="${qrTile ?? c.qrBg}"/>
  ${qr.svg}
</svg>
`;
  assertSelfContained(svg);
  return { svg, url, qr: { modules: qr.modules, moduleSize: qr.moduleSize, version: qr.version } };
}

function escapeXml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/--/g, "‐‐");
}

/** Throw if the SVG depends on fonts or external files. */
export function assertSelfContained(svg) {
  const problems = [];
  if (/<text[\s>]/.test(svg)) problems.push("<text> element");
  if (/font-family/.test(svg)) problems.push("font-family reference");
  if (/@font-face|@import/.test(svg)) problems.push("CSS font import");
  for (const [, href] of svg.matchAll(/href="([^"]*)"/g)) {
    if (!href.startsWith("data:") && !href.startsWith("#")) problems.push(`external href: ${href.slice(0, 60)}`);
  }
  if (problems.length) throw new Error(`SVG is not self-contained: ${problems.join(", ")}`);
}

/** Text colours on the card front (each must reach WCAG AAA against `bg`). */
export const TEXT_COLORS = ["name", "strong", "label", "muted"];

/** WCAG 2.x contrast ratio between two #rrggbb colours. */
export function contrast(a, b) {
  const lum = (h) => {
    const [r, g, bl] = [1, 3, 5]
      .map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}

/** Throw if any text colour is below WCAG AAA (7:1). Card type is ~6 pt, so the large-text allowance never applies. */
export function assertTextContrast(c) {
  const fails = TEXT_COLORS.map((k) => [k, contrast(c[k], c.bg)]).filter(([, r]) => r < 7);
  if (fails.length) {
    throw new Error(`Text below WCAG AAA (7:1) on ${c.bg}: ${fails.map(([k, r]) => `${k} ${c[k]} = ${r.toFixed(2)}:1`).join(", ")}`);
  }
}
