/**
 * The worker's HTTP face. Reached only over the Tailnet (the box's firewall
 * lets nothing in from the internet), and every call must also carry the
 * shared token, so a second device on the Tailnet cannot use the card.
 *
 *   GET    /health          is ComfyUI up, is it busy, when will the box sleep
 *   POST   /awake           "a player is here": push the sleep time back
 *   POST   /jobs            { id, recipe, inputs, adult? }  →  202 { id, status }
 *                           adult: an 18+ picture. The box frames the prompt and checks the result itself (adult.ts)
 *   GET    /jobs/:id        status, seconds, size
 *   GET    /jobs/:id/file   the bytes
 *   DELETE /jobs/:id        the caller has the bytes; forget them
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { WorkerError, type Worker } from "./worker.ts";

const MAX_BODY = 64 * 1024;

function tokenOk(req: IncomingMessage, token: string): boolean {
  const got = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1] ?? "";
  const a = Buffer.from(got), b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw new WorkerError(413, "body too large");
    chunks.push(c as Buffer);
  }
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error();
    return v as Record<string, unknown>;
  } catch { throw new WorkerError(400, "body must be a JSON object"); }
}

export function workerServer(worker: Worker, token: string): Server {
  if (token.length < 24) throw new Error("WORKER_TOKEN must be at least 24 characters");
  const send = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };

  return createServer((req, res) => {
    void (async () => {
      try {
        if (!tokenOk(req, token)) return send(res, 401, { error: "unauthorized" });
        const path = (req.url ?? "/").split("?")[0];
        const job = /^\/jobs\/([A-Za-z0-9_-]{1,80})(\/file)?$/.exec(path);

        if (req.method === "GET" && path === "/health") return send(res, 200, await worker.health());
        if (req.method === "POST" && path === "/awake") return send(res, 200, { sleepsInMs: worker.touch() });
        if (req.method === "POST" && path === "/jobs") return send(res, 202, worker.submit(await readJson(req)));
        if (job && req.method === "GET" && !job[2]) {
          const j = worker.status(job[1]);
          return j ? send(res, 200, j) : send(res, 404, { error: "unknown job" });
        }
        if (job && req.method === "GET" && job[2]) {
          const f = worker.file(job[1]);
          if (!f) return send(res, 404, { error: "no file for this job" });
          res.writeHead(200, { "Content-Type": f.contentType, "Content-Length": f.bytes.length, "Cache-Control": "no-store" });
          return void res.end(f.bytes);
        }
        if (job && req.method === "DELETE" && !job[2]) return send(res, worker.drop(job[1]) ? 200 : 404, {});
        send(res, 404, { error: "not found" });
      } catch (err) {
        if (err instanceof WorkerError) return send(res, err.status, { error: err.message });
        console.error("[worker] request failed:", err instanceof Error ? err.message : "error");
        send(res, 500, { error: "internal" });
      }
    })();
  });
}
