import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BINDING_DEFS, DEFAULT_BINDINGS, conflictsFor, rebind, resetBinding, resolveBindings,
  sanitizeOverrides, isBindable, actionsForCode, codeLabel,
} from "./keybindings.js";

test("defaults have no collisions within any context", () => {
  for (const d of BINDING_DEFS) {
    const code = DEFAULT_BINDINGS[d.id];
    assert.ok(code, `${d.id} has a default`);
    assert.deepEqual(conflictsFor(DEFAULT_BINDINGS, d.id, code!), [], `${d.id} on ${code}`);
  }
});

test("the defaults are Alex's layout (2026-12-22)", () => {
  const d = DEFAULT_BINDINGS;
  assert.deepEqual([d.thrust, d.reverse, d.yawLeft, d.yawRight], ["KeyW", "KeyS", "KeyA", "KeyD"]);
  assert.deepEqual([d.strafeLeft, d.strafeRight, d.pitchDown, d.pitchUp], ["KeyQ", "KeyE", "KeyC", "Space"]);
  // Everything a first-time player needs sits under the left hand.
  for (const id of ["brake", "interact", "lockOn", "scan", "gravityToggle", "autoOrient"]) assert.match(d[id]!, /^Key[QWERTASDFGZXCVB]$/, id);
});

test("inside a world Space jumps and R / F look up / down; in space Space / C turn up / down", () => {
  const key = (code: string, ctx: "universe" | "world") =>
    actionsForCode(DEFAULT_BINDINGS, code, ctx).map((id) => BINDING_DEFS.find((d) => d.id === id)!).map((d) => d.action ?? d.id);
  assert.deepEqual(key("Space", "world"), ["brake"]); // brake is jump inside a world
  assert.deepEqual(key("KeyR", "world"), ["pitchUp"]);
  assert.deepEqual(key("KeyF", "world"), ["pitchDown"]);
  assert.deepEqual(key("KeyC", "world"), ["interact"]); // kick / portal
  assert.deepEqual(key("Space", "universe"), ["pitchUp"]);
  assert.deepEqual(key("KeyC", "universe"), ["pitchDown"]);
  assert.deepEqual(key("KeyR", "universe"), ["brake"]);
  assert.deepEqual(key("KeyF", "universe"), ["interact"]);
});

test("the same key may serve different contexts", () => {
  assert.equal(DEFAULT_BINDINGS.lockBehind, "KeyZ");
  assert.equal(DEFAULT_BINDINGS.heldRotateLeft, "KeyZ");
  assert.deepEqual(actionsForCode(DEFAULT_BINDINGS, "KeyZ", "world"), ["heldRotateLeft"]);
  assert.deepEqual(actionsForCode(DEFAULT_BINDINGS, "KeyZ", "universe"), ["lockBehind"]);
});

test("rebinding to a free key just moves it", () => {
  const r = rebind({}, "thrust", "KeyJ");
  assert.equal(resolveBindings(r.overrides).thrust, "KeyJ");
  assert.deepEqual(r.swapped, []);
  assert.deepEqual(r.overrides, { thrust: "KeyJ" });
});

test("rebinding onto a used key swaps the two", () => {
  const r = rebind({}, "thrust", "KeyS"); // S is reverse
  const m = resolveBindings(r.overrides);
  assert.equal(m.thrust, "KeyS");
  assert.equal(m.reverse, "KeyW");
  assert.deepEqual(r.swapped, ["reverse"]);
});

test("a key used only in another context is not a clash", () => {
  const r = rebind({}, "carry", "KeyM"); // M is worldIndex (both): clashes in world
  // worldIndex would take G, but G is gravityToggle in the universe, so it ends up unbound
  assert.deepEqual(r.unbound, ["worldIndex"]);
  assert.equal(resolveBindings(r.overrides).worldIndex, null);
  const r2 = rebind({}, "carry", "KeyL"); // L is look behind (universe only): no clash
  assert.deepEqual(r2.swapped, []);
  assert.equal(resolveBindings(r2.overrides).lookBehind, "KeyL");
});

test("a displaced action that cannot take the old key is unbound, and reported", () => {
  // modTrail (universe) onto M (worldIndex, both). worldIndex would take U, which is free.
  const ok = rebind({}, "modTrail", "KeyM");
  assert.deepEqual(ok.swapped, ["worldIndex"]);
  // An action with no key has nothing to hand over.
  const none = rebind({ modTrail: null }, "modTrail", "KeyM");
  assert.deepEqual(none.unbound, ["worldIndex"]);
  assert.equal(resolveBindings(none.overrides).worldIndex, null);
});

test("unbinding and resetting", () => {
  const cleared = rebind({}, "scan", null);
  assert.equal(resolveBindings(cleared.overrides).scan, null);
  const back = resetBinding(cleared.overrides, "scan");
  assert.deepEqual(back.overrides, {});
});

test("overrides equal to the default are not stored", () => {
  assert.deepEqual(rebind({ thrust: "KeyJ" }, "thrust", "KeyW").overrides, {});
});

test("reserved and browser keys cannot be bound", () => {
  for (const c of ["Escape", "Backquote", "Tab", "MetaLeft", "F5", "F12", "Unidentified", ""]) {
    assert.equal(isBindable(c), false, c);
  }
  assert.equal(isBindable("ShiftLeft"), true);
  assert.deepEqual(rebind({}, "thrust", "Escape").overrides, {});
});

test("sanitize drops junk and repairs collisions from old or hand-edited storage", () => {
  const s = sanitizeOverrides({ nope: "KeyA", thrust: 42, scan: "F5", reverse: "KeyW", warp: "KeyJ" });
  const m = resolveBindings(s);
  assert.equal(m.scan, "KeyB");
  // thrust and reverse both on W: exactly one keeps it
  assert.equal([m.thrust, m.reverse].filter((c) => c === "KeyW").length, 1);
  for (const d of BINDING_DEFS) if (m[d.id]) assert.deepEqual(conflictsFor({ ...m, [d.id]: null }, d.id, m[d.id]!), []);
  assert.deepEqual(sanitizeOverrides("garbage"), {});
  // Sprint was called 'warp' until 2026-12-31: a player's own key for it carries over
  assert.equal(resolveBindings(s).sprint, "KeyJ");
  assert.equal(resolveBindings(sanitizeOverrides({ warp: "KeyJ", sprint: "KeyK" })).sprint, "KeyK");
  assert.equal("warp" in resolveBindings(s), false);
});

test("labels", () => {
  assert.equal(codeLabel("KeyW"), "W");
  assert.equal(codeLabel("Digit3"), "3");
  assert.equal(codeLabel("ArrowLeft"), "←");
  assert.equal(codeLabel(null), "Unbound");
});
