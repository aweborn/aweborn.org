/** Adult text goes only to verified hosts, with no retention and no fallback. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { providerRouting, ADULT_LLM_HOSTS } from "./llm.js";

test("ordinary requests carry no provider routing", () => {
  assert.equal(providerRouting({}), undefined);
  assert.equal(providerRouting({ adult: false }), undefined);
});

test("adult requests are pinned to the verified hosts, zero retention, no fallback", () => {
  assert.deepEqual(providerRouting({ adult: true }), { only: ADULT_LLM_HOSTS, allow_fallbacks: false, data_collection: "deny", zdr: true });
  assert.deepEqual(ADULT_LLM_HOSTS, ["deepinfra", "parasail"]);
});
