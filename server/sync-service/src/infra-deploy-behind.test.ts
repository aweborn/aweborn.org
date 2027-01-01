/**
 * The deploy script decides what to deploy from the commit each service really runs, not from
 * one push's diff. On 2027-01-01 the workflow chose from each push's own diff; GitHub cancelled
 * the runs that were overtaken in the queue, so what those pushes changed was never deployed,
 * and the runs after them were green.
 *
 * This runs infra/k3s/deploy-services.sh for real, in a throwaway repository with a pretend
 * cluster (a `sudo` that answers the two kubectl questions the script asks from a file), and
 * plays that day in small. It lives here because this service's tests run on every pull request.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "../../../infra/k3s/deploy-services.sh");
// The script is for the Linux server (flock, a recent bash); a Mac has neither by default
const skip = process.platform !== "linux" && "the deploy script runs on the Linux server";

const SERVICES = ["sync-service", "genai-service", "agent-runner", "caddy"] as const;
type Service = (typeof SERVICES)[number];

/** A pretend `sudo`: the cluster's answers come from $CLUSTER/<service>, and docker always fails. */
const FAKE_SUDO = `#!/usr/bin/env bash
args="$*"
case "$args" in
  *"get daemonset/caddy"*annotations*) cat "$CLUSTER/caddy" 2>/dev/null; exit 0 ;;
  *"get deployment/"*image*)
    svc="\${args#*get deployment/}"; svc="\${svc%% *}"
    [[ -f "$CLUSTER/$svc" ]] && printf 'ghcr.io/aweborn/%s:%s' "$svc" "$(cat "$CLUSTER/$svc")"
    exit 0 ;;
  *"apply -f infra/k3s/namespace.yaml"*) exit 0 ;;
esac
echo "pretend cluster: refused: $args" >&2
exit 97
`;

class Rig {
  readonly dir = mkdtempSync(join(tmpdir(), "deploy-behind-"));
  private readonly work = join(this.dir, "work");
  private readonly vps = join(this.dir, "vps");
  private readonly cluster = join(this.dir, "cluster");
  private readonly env: NodeJS.ProcessEnv;

  constructor() {
    mkdirSync(join(this.dir, "bin"));
    mkdirSync(this.cluster);
    writeFileSync(join(this.dir, "bin/sudo"), FAKE_SUDO);
    chmodSync(join(this.dir, "bin/sudo"), 0o755);
    this.env = {
      PATH: `${join(this.dir, "bin")}:${process.env.PATH}`,
      HOME: this.dir,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_SYSTEM: "/dev/null",
      GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.org",
      GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.org",
      REPO_DIR: this.vps,
      LOCK_FILE: join(this.dir, "lock"),
      CLUSTER: this.cluster,
    };
    this.git(this.dir, "init", "-q", "--bare", "-b", "main", "origin.git");
    this.git(this.dir, "clone", "-q", "origin.git", "work");
    mkdirSync(join(this.work, "infra/k3s"), { recursive: true });
    copyFileSync(SCRIPT, join(this.work, "infra/k3s/deploy-services.sh"));
  }

  private git(cwd: string, ...args: string[]): string {
    const r = spawnSync("git", args, { cwd, env: this.env, encoding: "utf8" });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  }

  /** A push to main that changes these files. Returns its commit. */
  push(...files: string[]): string {
    for (const f of files) {
      mkdirSync(dirname(join(this.work, f)), { recursive: true });
      writeFileSync(join(this.work, f), `${Math.random()}\n`);
    }
    this.git(this.work, "add", "-A");
    this.git(this.work, "commit", "-q", "-m", files.join(" ") || "script");
    this.git(this.work, "push", "-q", "origin", "HEAD:main");
    return this.git(this.work, "rev-parse", "HEAD");
  }

  /** The server's own checkout, as the bootstrap leaves it. */
  cloneToServer() {
    this.git(this.dir, "clone", "-q", "origin.git", "vps");
  }

  /** What the cluster says a service runs: a commit (its image tag, 12 characters), or nothing. */
  runs(svc: Service, commit: string | null) {
    const f = join(this.cluster, svc);
    if (commit === null) rmSync(f, { force: true });
    else writeFileSync(f, /^[0-9a-f]{40}$/.test(commit) ? commit.slice(0, 12) : commit);
  }

  /** Runs the server's copy of the script, as a person does (arguments) or as CI does (the forced command). */
  run(request: string, how: "args" | "ssh" = "ssh") {
    const script = join(this.vps, "infra/k3s/deploy-services.sh");
    const r = how === "args"
      ? spawnSync("bash", [script, ...request.split(" ").filter(Boolean)], { env: this.env, encoding: "utf8" })
      : spawnSync("bash", [script], { env: { ...this.env, SSH_ORIGINAL_COMMAND: request }, encoding: "utf8" });
    const out = `${r.stdout}\n${r.stderr}`;
    return {
      status: r.status,
      out,
      /** What the workflow reads from "plan" */
      services: /^services=(.*)$/m.exec(r.stdout)?.[1],
      /** The services a deploy set out to roll out, before the pretend docker stopped it */
      deploying: /^Deploying [0-9a-f]{12} \(.*\): (.*)$/m.exec(r.stdout)?.[1],
    };
  }

  done() {
    rmSync(this.dir, { recursive: true, force: true });
  }
}

/** A rig whose four services all run the first commit. */
function rigAtFirstCommit() {
  const rig = new Rig();
  const first = rig.push("server/sync-service/a.ts", "server/genai-service/a.ts", "server/agent-runner/a.ts",
    "infra/k3s/caddy-ingress.yaml", "README.md");
  rig.cloneToServer();
  for (const s of SERVICES) rig.runs(s, first);
  return { rig, first };
}

test("a service changed by a push whose run was cancelled is deployed by the next run", { skip }, () => {
  const { rig } = rigAtFirstCommit();
  try {
    assert.equal(rig.run("plan").services, "", "nothing is behind at the start");

    // 2027-01-01 in small: the generation service is changed, that run is cancelled before it
    // starts (nothing reaches the server), and the next push touches only a document.
    rig.push("server/genai-service/voices.ts", "shared/x.ts");
    const docs = rig.push("docs/plan.md");

    const plan = rig.run("plan");
    assert.equal(plan.status, 0, plan.out);
    assert.equal(plan.services, "sync-service genai-service", "the document push's own diff names no service; the server does");
    assert.match(plan.out, /genai-service\s+BEHIND/);
    assert.match(plan.out, /agent-runner\s+up to date/);

    // "behind" sets out to deploy exactly those (the pretend docker then stops it)
    const deploy = rig.run("behind");
    assert.equal(deploy.deploying, "sync-service genai-service");
    assert.notEqual(deploy.status, 0);

    // The check after a "successful" deploy: loud while they are behind, quiet once they are not
    const before = rig.run(`verify ${docs}`);
    assert.notEqual(before.status, 0);
    assert.match(before.out, /behind [0-9a-f]{12} after the deploy: sync-service genai-service/);
    rig.runs("sync-service", docs);
    const half = rig.run(`verify ${docs}`);
    assert.notEqual(half.status, 0);
    assert.match(half.out, /after the deploy: genai-service(?![ \w-])/);
    rig.runs("genai-service", docs);
    const after = rig.run(`verify ${docs}`);
    assert.equal(after.status, 0, after.out);
    assert.equal(rig.run("plan").services, "");
    assert.match(rig.run("behind").out, /nothing is behind/);
  } finally {
    rig.done();
  }
});

test("a rollout that failed and was rolled back is tried again by the next run", { skip }, () => {
  const { rig, first } = rigAtFirstCommit();
  try {
    rig.push("server/sync-service/b.ts");
    rig.runs("sync-service", first); // the rollback put the old image back
    rig.push("docs/plan.md");
    assert.equal(rig.run("plan").services, "sync-service");
  } finally {
    rig.done();
  }
});

test("a run that was overtaken by a later push does not fail the check", { skip }, () => {
  const { rig } = rigAtFirstCommit();
  try {
    const mine = rig.push("server/genai-service/b.ts");
    const later = rig.push("server/genai-service/c.ts", "server/sync-service/c.ts");

    // My run deployed what was on main by then, which was already the later push
    rig.runs("genai-service", later);
    rig.runs("sync-service", later);
    assert.equal(rig.run(`verify ${mine}`).status, 0);

    // The other way round: the later push's sync change is not out yet. My push did not touch
    // the sync service, so my run passes; the later run's own check is the one that must fail.
    rig.runs("sync-service", mine);
    assert.equal(rig.run(`verify ${mine}`).status, 0);
    const theirs = rig.run(`verify ${later}`);
    assert.notEqual(theirs.status, 0);
    assert.match(theirs.out, /after the deploy: sync-service(?![ \w-])/);
    assert.equal(rig.run("plan").services, "sync-service");
  } finally {
    rig.done();
  }
});

test("a service whose commit cannot be told counts as behind", { skip }, () => {
  const { rig } = rigAtFirstCommit();
  try {
    rig.runs("caddy", null); // never deployed by this script version: no annotation yet
    rig.runs("agent-runner", "latest"); // an image tag that is not a commit
    rig.runs("genai-service", "0123456789ab"); // a commit this repository does not have
    const plan = rig.run("plan");
    assert.equal(plan.services, "genai-service agent-runner caddy");
    assert.match(plan.out, /caddy\s+BEHIND\s+runs unknown/);
    assert.match(plan.out, /genai-service\s+BEHIND\s+runs 0123456789ab: it runs 0123456789ab, which is not a commit/);
  } finally {
    rig.done();
  }
});

test("a file outside a service's list puts nothing behind, the deploy script included", { skip }, () => {
  const { rig } = rigAtFirstCommit();
  try {
    const head = rig.push("docs/a.md", "src/game.ts", "infra/k3s/deploy.sh", "server/gpu-worker/a.py");
    assert.equal(rig.run("plan").services, "");
    assert.equal(rig.run(`verify ${head}`).status, 0);
    // Each service's own files
    rig.push(".dockerignore");
    assert.equal(rig.run("plan").services, "sync-service");
    rig.push("infra/k3s/agent-runner-deployment.yaml", "infra/k3s/caddy-pvc.yaml");
    assert.equal(rig.run("plan").services, "sync-service agent-runner caddy");
  } finally {
    rig.done();
  }
});

test("the older requests still work, by hand and through the deploy key", { skip }, () => {
  const { rig } = rigAtFirstCommit();
  try {
    assert.equal(rig.run("genai-service").deploying, "genai-service");
    assert.equal(rig.run("caddy sync-service", "args").deploying, "sync-service caddy", "always in deploy order");
    assert.equal(rig.run("all", "args").deploying, "sync-service genai-service agent-runner caddy");
    assert.equal(rig.run("plan", "args").services, "");
  } finally {
    rig.done();
  }
});

test("the server's checkout is brought to main first, and the request is read by main's script", { skip }, () => {
  const { rig } = rigAtFirstCommit();
  try {
    // The server still has the first commit checked out; main has moved twice since
    rig.push("server/agent-runner/b.ts");
    const head = rig.push("docs/b.md");
    const plan = rig.run("plan");
    assert.match(plan.out, new RegExp(`Services against origin/main \\(${head.slice(0, 12)}\\)`));
    assert.equal(plan.services, "agent-runner");
  } finally {
    rig.done();
  }
});

test("anything else is refused and nothing is deployed", { skip }, () => {
  const { rig, first } = rigAtFirstCommit();
  try {
    rig.push("server/genai-service/b.ts");
    const offMain = "0123456789abcdef0123456789abcdef01234567";
    for (const bad of [
      "plan genai-service", "verify", "verify main", "verify HEAD~1", `verify ${first} extra`, `verify ${offMain}`,
      "behind all", "genai-service; id", "$(id)", "--synced plan", "nonsense", "all plan", "-h",
    ]) {
      const r = rig.run(bad);
      assert.notEqual(r.status, 0, `"${bad}" was accepted: ${r.out}`);
      assert.equal(r.deploying, undefined, `"${bad}" started a deploy`);
      assert.equal(r.services, undefined, `"${bad}" was answered as a plan`);
    }
    // The script in the repository is the one that was run
    assert.equal(readFileSync(SCRIPT, "utf8").includes("service_behind"), true);
  } finally {
    rig.done();
  }
});
