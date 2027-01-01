/**
 * A host port belongs to one pod. The game server is one node, so two workloads that ask for
 * the same hostPort cannot both run: the second is never started, its rollout times out and the
 * deploy script puts the old version back. That stopped every sync-service deploy on 2027-01-01
 * (the facts reader was given 1241, which the GPU operator's page already had).
 *
 * This reads every manifest in infra/k3s and fails when a number is asked for twice. It lives
 * here because this service's tests run on every pull request.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const K3S = join(dirname(fileURLToPath(import.meta.url)), "../../../infra/k3s");

/** hostPort → the workloads that ask for it, as "file: name". */
export function hostPorts(dir = K3S): Map<number, string[]> {
  const found = new Map<number, string[]>();
  for (const file of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort()) {
    // One document per workload; its name is the first `name:` under metadata
    for (const doc of readFileSync(join(dir, file), "utf8").split(/^---\s*$/m)) {
      const name = /^metadata:\s*\n(?:[ \t]+.*\n)*?[ \t]+name:\s*(\S+)/m.exec(doc)?.[1] ?? "?";
      for (const m of doc.matchAll(/^\s*(?:-\s*)?hostPort:\s*(\d+)/gm)) {
        const port = Number(m[1]);
        found.set(port, [...(found.get(port) ?? []), `${file}: ${name}`]);
      }
    }
  }
  return found;
}

test("no two workloads ask for the same host port", () => {
  const ports = hostPorts();
  assert.ok(ports.size >= 5, `the manifests were not read (found ${ports.size} host ports)`);
  for (const [port, who] of ports) assert.equal(who.length, 1, `host port ${port} is asked for by ${who.join(" and ")}`);
});

test("the ports this is known to guard are the ones it finds", () => {
  const ports = hostPorts();
  assert.deepEqual(ports.get(1240), ["sync-service-deployment.yaml: insights-service"]);
  assert.deepEqual(ports.get(1241), ["genai-service-deployment.yaml: gpu-operator"]);
  assert.deepEqual(ports.get(1242), ["sync-service-deployment.yaml: sync-service"]);
});
