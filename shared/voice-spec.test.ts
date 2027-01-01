import assert from "node:assert/strict";
import { test } from "node:test";
import { VOICE_SPEC, VOICE_SPEC_FORM, cleanVoiceSpec, voiceSentence, voiceSpecKey, voiceSpecWords } from "./voice-spec.js";

const GOOD = { kind: "human", age: "elderly", gender: "man", pitch: "low", pace: "slow", texture: ["gravelly"], accent: "rural English", manner: ["weary", "kind"] };

test("only listed values survive; a half-read form makes no voice", () => {
  assert.deepEqual(cleanVoiceSpec(GOOD), GOOD);
  assert.equal(cleanVoiceSpec({ ...GOOD, age: "child" }), null);
  assert.equal(cleanVoiceSpec({ ...GOOD, age: "a 9 year old" }), null);
  assert.equal(cleanVoiceSpec({ ...GOOD, accent: "like Morgan Freeman" }), null);
  assert.equal(cleanVoiceSpec(null), null);
  const s = cleanVoiceSpec({ ...GOOD, texture: ["like my uncle Bob", "dry", "warm", "husky"], manner: "kind", extra: "call 555-0100" })!;
  assert.deepEqual(s.texture, ["husky", "warm"]); // two at most, in list order
  assert.deepEqual(s.manner, []);
  assert.ok(!("extra" in s));
});

test("no list offers an age under adult", () => {
  assert.ok(!VOICE_SPEC.age.some((a) => /child|kid|teen|boy|girl|young$|baby|toddler/i.test(a)));
  assert.ok(!VOICE_SPEC.gender.some((g) => /boy|girl/i.test(g)));
});

test("the sentence is built from list words only", () => {
  assert.equal(voiceSentence(cleanVoiceSpec(GOOD)!), "An elderly man with a low-pitched, gravelly voice, speaking at a slow pace with a rural English accent. The manner is weary and kind.");
  assert.equal(
    voiceSentence(cleanVoiceSpec({ kind: "giant", age: "adult", gender: "neither", pitch: "very low", pace: "even", texture: [], accent: "Irish", manner: [] })!),
    "An adult with a very low-pitched voice, the voice of a giant, speaking at an even pace with an Irish accent.",
  );
  // Every combination: only our words, and always an adult
  const ours = new Set(["an", "a", "adult", "with", "voice", "the", "of", "speaking", "at", "pace", "accent", "manner", "is", "and", "mid", "pitched", "fantasy",
    ...Object.values(VOICE_SPEC).flat().flatMap((v) => v.toLowerCase().split(/[\s-]+/))]);
  for (const kind of VOICE_SPEC.kind) for (const age of VOICE_SPEC.age) for (const gender of VOICE_SPEC.gender) for (const accent of VOICE_SPEC.accent) {
    const text = voiceSentence(cleanVoiceSpec({ kind, age, gender, pitch: "middle", pace: "quick", texture: ["thin", "metallic"], accent, manner: ["sly"] })!);
    for (const w of text.toLowerCase().split(/[^a-z]+/).filter(Boolean)) assert.ok(ours.has(w), `"${w}" in: ${text}`);
    assert.match(text, /^An? (young adult|adult|middle-aged|elderly)/);
  }
});

test("the same picks are the same key, whatever order they came in", () => {
  const a = cleanVoiceSpec({ ...GOOD, texture: ["warm", "dry"], manner: ["kind", "calm"] })!;
  const b = cleanVoiceSpec({ ...GOOD, texture: ["dry", "warm"], manner: ["calm", "kind"] })!;
  assert.equal(voiceSpecKey(a), voiceSpecKey(b));
  assert.notEqual(voiceSpecKey(a), voiceSpecKey(cleanVoiceSpec(GOOD)!));
});

test("the form names every field, and the panel words are short", () => {
  for (const k of Object.keys(VOICE_SPEC)) assert.ok(VOICE_SPEC_FORM.includes(`"${k}":`));
  assert.equal(voiceSpecWords(cleanVoiceSpec(GOOD)!), "elderly man · low, gravelly · slow · rural English");
});
