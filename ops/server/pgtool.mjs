// Small database helper for the operations server. Uses the libraries that
// ship inside Paperclip's own install, so nothing extra is installed.
//
//   node pgtool.mjs <paperclip payload dir> <command> [argument]
//
//   counts            print how many agents, tasks, routines and secrets exist
//   recreate          drop the "paperclip" database and create it empty
//   restore <file>    load a Paperclip dump (.sql.gz) with Paperclip's own restore function
//   quiet             turn every routine trigger off and pause every agent
//                     (for a TEST copy, so it cannot act as the real company)
//
// The built-in database listens on 127.0.0.1 only, with a fixed local login.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const [payload, command, argument] = process.argv.slice(2);
if (!payload || !command) { console.error("usage: node pgtool.mjs <payload dir> <command> [argument]"); process.exit(2); }
const port = process.env.PGPORT || "54329";
const find = (suffix) => {
  const out = execFileSync("find", ["-L", payload, "-path", `*${suffix}`, "-print", "-quit"], { encoding: "utf8" }).trim();
  if (!out) throw new Error(`not found under ${payload}: ${suffix}`);
  return out;
};
const require = createRequire(find("/node_modules/postgres/package.json"));
const postgres = require("postgres");
const url = (db) => `postgres://paperclip:paperclip@127.0.0.1:${port}/${db}`;
const run = async (db, statements) => {
  const sql = postgres(url(db), { max: 1, onnotice: () => {} });
  try { let last; for (const s of statements) last = await sql.unsafe(s); return last; } finally { await sql.end(); }
};

if (command === "counts") {
  const rows = await run("paperclip", [`select
    (select count(*)::int from agents) as agents,
    (select count(*)::int from agents where status = 'paused') as agents_paused,
    (select count(*)::int from issues) as tasks,
    (select count(*)::int from routines) as routines,
    (select count(*)::int from routine_triggers where enabled) as triggers_on,
    (select count(*)::int from company_secrets where deleted_at is null) as secrets`]);
  console.log(JSON.stringify(rows[0]));
} else if (command === "recreate") {
  await run("postgres", ["drop database if exists paperclip", "create database paperclip owner paperclip"]);
  console.log("database recreated, empty");
} else if (command === "restore") {
  if (!argument) throw new Error("restore needs a dump file");
  const lib = await import(find("/node_modules/@paperclipai/db/dist/backup-lib.js"));
  await lib.runDatabaseRestore({ connectionString: url("paperclip"), backupFile: argument });
  console.log("dump loaded");
} else if (command === "quiet") {
  await run("paperclip", [
    "update routine_triggers set enabled = false",
    "update agents set status = 'paused', pause_reason = 'restore test', paused_at = now() where status <> 'paused'",
  ]);
  console.log("every routine trigger is off and every agent is paused");
} else {
  console.error(`unknown command: ${command}`); process.exit(2);
}
