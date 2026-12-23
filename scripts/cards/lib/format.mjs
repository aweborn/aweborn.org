/**
 * The card's physical format: one place for every script.
 *
 * Wallet size (Alex, 2026-12-23): the ID-1 card of ISO/IEC 7810, the size of a
 * credit card or driving licence (print vendors call it CR80), held upright.
 * "That will make it more easily givable as almost a business card that
 * customers will keep in their wallet and talk to people about."
 * Until then cards were trading-card size (63 × 88 mm); the first Origin run
 * was printed at that size.
 *
 * All values in millimetres. Canvas = trim + bleed on every side; SVG user
 * units are canvas millimetres.
 */

/** Trim (the cut card), portrait. */
export const TRIM = { w: 53.98, h: 85.6, radius: 3.18 };
export const BLEED = 3;
export const CANVAS = { w: +(TRIM.w + 2 * BLEED).toFixed(2), h: +(TRIM.h + 2 * BLEED).toFixed(2) };
/** Keep type and marks this far inside the cut. */
export const SAFE = 3;

/** The art window on the front: 11 : 9, like every card painting. Canvas coordinates. */
export const ART = { x: 6.99, y: 15, w: 46, h: +((46 * 9) / 11).toFixed(2) };

/** mm → px at a print resolution. */
export const mmToPx = (v, dpi = 300) => Math.round((v / 25.4) * dpi);

/** `width="…mm" height="…mm" viewBox="…"` for a full canvas SVG. */
export const svgCanvasAttrs = () => `width="${CANVAS.w}mm" height="${CANVAS.h}mm" viewBox="0 0 ${CANVAS.w} ${CANVAS.h}"`;
/** The same art cropped to the trim (no bleed), for on-screen copies. */
export const svgTrimViewBox = () => `viewBox="${BLEED} ${BLEED} ${TRIM.w} ${TRIM.h}"`;
