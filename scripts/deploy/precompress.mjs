// The game's code and styles, compressed once at deploy time as hard as brotli goes.
// (Alex, 2026-12-23: "please build the code compression.")
//
// CloudFront compresses on the fly at about brotli level 4 or 5. Level 11 is an eighth smaller (2,645 KB of code and styles: 707 KB at level 5, 625 KB at 11),
// and on a weak signal the code is the wait (docs/research/2026-12-first-load/README.md).
// Level 11 takes seconds per file, which an edge can't spend on a request and a deploy can.
//
//   node scripts/deploy/precompress.mjs <dist> <out>
//
// Writes <out>/assets/<name> for every <dist>/assets/*.js and *.css that Vite named by its
// content hash, each one brotli of the original, checked by decompressing it again. The
// deploy uploads <out> over the plain copies with `Content-Encoding: br`
// (.github/workflows/deploy.yml). Nothing else is touched: a file not written here stays as
// it was uploaded, and CloudFront compresses it as before.
//
// Exit 1 if any file does not survive the round trip, so nothing half-right is uploaded.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, brotliDecompressSync, constants as z } from "node:zlib";

const [dist, out] = process.argv.slice(2);
if (!dist || !out) {
  console.error("usage: node scripts/deploy/precompress.mjs <dist> <out>");
  process.exit(2);
}
/** Vite's names: <chunk>-<8 characters of content hash>.js|css. Only those never change under a name. */
const HASHED = /-[A-Za-z0-9_-]{8}\.(js|css)$/;
/** Below this CloudFront doesn't compress either, and there is nothing to gain. */
const MIN_BYTES = 1024;

const from = join(dist, "assets"), to = join(out, "assets");
rmSync(out, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
let files = 0, before = 0, after = 0, skipped = 0;
const t0 = Date.now();
for (const name of readdirSync(from).sort()) {
  if (!HASHED.test(name)) continue;
  const raw = readFileSync(join(from, name));
  if (raw.length < MIN_BYTES) { skipped++; continue; }
  const br = brotliCompressSync(raw, {
    params: { [z.BROTLI_PARAM_QUALITY]: 11, [z.BROTLI_PARAM_MODE]: z.BROTLI_MODE_TEXT, [z.BROTLI_PARAM_SIZE_HINT]: raw.length },
  });
  if (!brotliDecompressSync(br).equals(raw)) {
    console.error(`precompress: ${name} does not decompress to itself; nothing will be uploaded`);
    rmSync(out, { recursive: true, force: true });
    process.exit(1);
  }
  if (br.length >= raw.length) { skipped++; continue; }
  writeFileSync(join(to, name), br);
  files++; before += raw.length; after += br.length;
}
const kb = (n) => (n / 1024).toFixed(0) + " KB";
console.log(`precompress: ${files} files, ${kb(before)} -> ${kb(after)} at brotli 11 (${skipped} left as they are), ${((Date.now() - t0) / 1000).toFixed(1)} s`);
