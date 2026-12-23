/**
 * The insights service: read-only answers from the insights database (insights-db.ts), for the
 * company's agents. It runs as its own pod on the game server, from the same image as the sync
 * service, and listens on a port that is open to the Tailnet only: nothing here is reachable from
 * the internet, and nothing here is ever written to the repository.
 *
 *   node dist/server/sync-service/src/insights-server.js
 *   Env: INSIGHTS_DB (/insights/insights.db), PORT (1240)
 *
 *   GET  /health                      is it up, when was the database built, is it stale
 *   GET  /report[?day=YYYY-MM-DD]     that day's report as a page (the latest by default)
 *   GET  /report.json[?day=]          the same, every number
 *   GET  /metrics[?metric=&days=90]   headline numbers by day
 *   GET  /dictionary                  what every table, column and metric means
 *   POST /query                       { "sql": "SELECT ..." } → { columns, rows, truncated }
 *
 * /query takes one read-only statement. The file is opened read-only, a statement that is not a
 * pure read is refused, rows are capped at MAX_ROWS, and a query that runs long only stalls this
 * pod (which Kubernetes restarts), never the game.
 *
 * Who may call it is decided by the Tailnet policy (HANDOFF → Tailscale), not here.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { STALE_AFTER_MS } from "./insights-db.js";

export const MAX_ROWS = 5000;
const MAX_BODY = 64 * 1024;

/** The few calls this file makes on a database; better-sqlite3 in the service, a shim over node:sqlite in tests. */
export interface ReadDb {
  prepare(sql: string): {
    reader: boolean;
    columns(): Array<{ name: string }>;
    iterate(...params: unknown[]): IterableIterator<unknown>;
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
  };
  close(): void;
}

export interface Reply { status: number; type: string; body: string }
const json = (status: number, body: unknown): Reply => ({ status, type: "application/json", body: JSON.stringify(body) });
const text = (status: number, body: string): Reply => ({ status, type: "text/markdown; charset=utf-8", body });
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** One request, answered from an open database. Pure, so it is tested without a socket. */
export function answer(db: ReadDb, method: string, url: string, body: string, now = Date.now()): Reply {
  const u = new URL(url, "http://insights");
  const meta = () => Object.fromEntries((db.prepare("SELECT key, value FROM meta").all() as Array<{ key: string; value: string }>).map((r) => [r.key, r.value]));
  try {
    if (method === "GET" && u.pathname === "/health") {
      const m = meta();
      const builtAt = m.built_at ?? null;
      return json(200, { ok: true, builtAt, snapshotAt: m.snapshot_at ?? null, stale: !builtAt || now - Date.parse(builtAt) > STALE_AFTER_MS });
    }
    if (method === "GET" && (u.pathname === "/report" || u.pathname === "/report.json")) {
      const day = u.searchParams.get("day");
      if (day && !DAY.test(day)) return json(400, { error: "day is YYYY-MM-DD" });
      const row = (day
        ? db.prepare("SELECT day, json, markdown FROM daily_report WHERE day = ?").get(day)
        : db.prepare("SELECT day, json, markdown FROM daily_report ORDER BY day DESC LIMIT 1").get()) as { day: string; json: string; markdown: string } | undefined;
      if (!row) return json(404, { error: day ? `no report for ${day}` : "no report yet" });
      return u.pathname === "/report" ? text(200, row.markdown) : { status: 200, type: "application/json", body: row.json };
    }
    if (method === "GET" && u.pathname === "/metrics") {
      const days = Math.min(400, Math.max(1, Number(u.searchParams.get("days") ?? 90) || 90));
      const since = new Date(now - days * 24 * 3600_000).toISOString().slice(0, 10);
      const metric = u.searchParams.get("metric");
      const rows = metric
        ? db.prepare("SELECT day, metric, value, n FROM metrics WHERE day >= ? AND metric = ? ORDER BY day").all(since, metric)
        : db.prepare("SELECT day, metric, value, n FROM metrics WHERE day >= ? ORDER BY day, metric").all(since);
      return json(200, { since, rows });
    }
    if (method === "GET" && u.pathname === "/dictionary") {
      return json(200, { rows: db.prepare("SELECT tbl, col, meaning FROM dictionary ORDER BY tbl, col").all(), meta: meta() });
    }
    if (method === "POST" && u.pathname === "/query") {
      let sql: unknown;
      try { sql = JSON.parse(body).sql; } catch { return json(400, { error: "send JSON: { \"sql\": \"SELECT ...\" }" }); }
      if (typeof sql !== "string" || !sql.trim()) return json(400, { error: "no sql" });
      let statement;
      try { statement = db.prepare(sql); } catch (err) { return json(400, { error: String(err instanceof Error ? err.message : err).slice(0, 300) }); }
      if (!statement.reader) return json(400, { error: "read-only: one SELECT (or WITH ... SELECT) statement" });
      const rows: unknown[] = [];
      let truncated = false;
      for (const row of statement.iterate()) {
        if (rows.length >= MAX_ROWS) { truncated = true; break; }
        rows.push(row);
      }
      return json(200, { columns: statement.columns().map((c) => c.name), rows, truncated });
    }
    return json(404, { error: "not found", routes: ["GET /health", "GET /report", "GET /report.json", "GET /metrics", "GET /dictionary", "POST /query"] });
  } catch (err) {
    return json(500, { error: String(err instanceof Error ? err.message : err).slice(0, 300) });
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error("too large")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function main(): Promise<void> {
  const path = process.env.INSIGHTS_DB ?? "/insights/insights.db";
  const port = Number(process.env.PORT ?? 1240);
  const { default: Database } = await import("better-sqlite3");
  const send = (res: ServerResponse, r: Reply) => {
    res.writeHead(r.status, { "Content-Type": r.type, "Cache-Control": "no-store" });
    res.end(r.body);
  };
  createServer((req, res) => {
    void (async () => {
      // The build job swaps the file in whole, so open it fresh for each request
      if (!existsSync(path)) {
        return send(res, req.url === "/health" ? json(200, { ok: true, builtAt: null, snapshotAt: null, stale: true }) : json(503, { error: "the insights database has not been built yet" }));
      }
      const body = req.method === "POST" ? await readBody(req).catch(() => null) : "";
      if (body === null) return send(res, json(413, { error: "too large" }));
      const db = new Database(path, { readonly: true, fileMustExist: true }) as unknown as ReadDb;
      try {
        send(res, answer(db, req.method ?? "GET", req.url ?? "/", body));
      } finally {
        db.close();
      }
    })().catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); });
  }).listen(port, () => console.log(`[insights] listening on ${port}`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main();
