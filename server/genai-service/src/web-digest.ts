/**
 * What a model's web copy hashes to (Phase 06 → Assets from a nearby device; Alex, 2026-12-23).
 *
 * A model is named by the SHA-256 of its original, but phones download a smaller web
 * copy under the same name (optimize.ts), so the name says nothing about the bytes a
 * phone holds. A phone that is handed a model by the phone beside it (shared/peer-files.ts)
 * asks here what those bytes must hash to, and throws away anything else.
 *
 * The answer is worked out from the copy the asset route would serve at that moment and
 * kept in memory for an hour: a web copy can be rebuilt (the `?c=2` on its address), and
 * an answer that is out of date only means two phones don't trade that model until it
 * is worked out again.
 */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";

export interface DigestAnswer {
  sha256: string;
  bytes: number;
}

/** Where the served copy is: a file on this box, or an address on the CDN. */
export type ServedCopy = { path: string } | { url: string };

const TTL_MS = 60 * 60 * 1000;
/** A copy that couldn't be read is tried again after this long. */
const RETRY_MS = 30 * 1000;
/** Web copies are 1 to 2 MB. Anything this large isn't one, and isn't traded between phones. */
const MAX_BYTES = 64 * 1024 * 1024;
const FETCH_MS = 20_000;

export class WebDigests {
  private memo = new Map<string, { until: number; answer: DigestAnswer | null }>();
  private running = new Map<string, Promise<DigestAnswer | null>>();

  constructor(
    private fetcher: typeof fetch = fetch,
    private now: () => number = Date.now,
  ) {}

  /** The hash and size of `copy`, or null when it can't be read. */
  get(copy: ServedCopy): Promise<DigestAnswer | null> {
    const key = "path" in copy ? `path:${copy.path}` : `url:${copy.url}`;
    const hit = this.memo.get(key);
    if (hit && hit.until > this.now()) return Promise.resolve(hit.answer);
    let p = this.running.get(key);
    if (!p) {
      p = ("path" in copy ? this.ofFile(copy.path) : this.ofUrl(copy.url))
        .catch(() => null)
        .then((answer) => {
          this.running.delete(key);
          if (this.memo.size > 5000) this.memo.clear();
          this.memo.set(key, { until: this.now() + (answer ? TTL_MS : RETRY_MS), answer });
          return answer;
        });
      this.running.set(key, p);
    }
    return p;
  }

  private ofFile(path: string): Promise<DigestAnswer | null> {
    return new Promise((resolve) => {
      const hash = createHash("sha256");
      let bytes = 0;
      const stream = createReadStream(path);
      stream.on("data", (chunk) => {
        bytes += chunk.length;
        if (bytes > MAX_BYTES) {
          stream.destroy();
          return resolve(null);
        }
        hash.update(chunk);
      });
      stream.on("error", () => resolve(null));
      stream.on("end", () => resolve(bytes > 0 ? { sha256: hash.digest("hex"), bytes } : null));
    });
  }

  private async ofUrl(url: string): Promise<DigestAnswer | null> {
    const res = await this.fetcher(url, { signal: AbortSignal.timeout(FETCH_MS) });
    if (!res.ok || !res.body) return null;
    const hash = createHash("sha256");
    let bytes = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > MAX_BYTES) {
        await reader.cancel().catch(() => {});
        return null;
      }
      hash.update(value);
    }
    return bytes > 0 ? { sha256: hash.digest("hex"), bytes } : null;
  }
}
