/** The session report's helpers: frame-time percentiles and the coarse device family. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FrameTally, deviceFamily, cleanSessionReport } from "./session-report.ts";

test("frame tally: percentiles, slow share and stalls; a tab coming back is not a frame", () => {
  const t = new FrameTally();
  assert.equal(t.percentile(0.5), null);
  assert.equal(t.slowShare(), null);
  for (let i = 0; i < 90; i++) t.add(16.7);
  for (let i = 0; i < 8; i++) t.add(60);
  t.add(300);
  t.add(900);
  t.add(5000); // the tab was in the background
  t.add(0);
  assert.equal(t.n, 100);
  assert.equal(t.percentile(0.5), 17);
  assert.equal(t.percentile(0.95), 60);
  assert.equal(t.percentile(1), 250); // anything slower shares the last bucket
  assert.equal(t.slowShare(), 0.1);
  assert.equal(t.stalls, 2);
});

test("device family from a User-Agent", () => {
  assert.deepEqual(deviceFamily("Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 Version/19.1 Mobile/15E148 Safari/604.1"), { os: "ios", browser: "safari" });
  assert.deepEqual(deviceFamily("Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36"), { os: "android", browser: "chrome" });
  assert.deepEqual(deviceFamily("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0"), { os: "windows", browser: "firefox" });
  assert.deepEqual(deviceFamily(undefined), { os: "other", browser: "other" });
});

test("a cleaned report survives being cleaned again unchanged", () => {
  const once = cleanSessionReport({ sid: "0f8fad5b-d9cb-469f-a165-70867728950e", build: "abc1234", ms: { visible: 1234.6, scene: 2999.5 }, frames: { p50: 16.66, slow: 0.01234 } })!;
  assert.deepEqual(cleanSessionReport(JSON.parse(JSON.stringify(once))), once);
  assert.equal(once.ms.visible, 1235);
  assert.equal(once.frames.p50, 16.7);
});
