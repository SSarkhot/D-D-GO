import { test } from "node:test";
import assert from "node:assert/strict";
import { lines, featured, cast } from "../speakers.ts";
import { render } from "../kokoro.ts";
import fs from "node:fs";
test("three speakers, name overrides type, unmatched dialogue falls back", () => {
  const rules = [
    ["type", "mercenary", "pocket_michael"],
    ["type", "female mercenary", "pocket_anna"],
    ["type", "old man", "sage"],
    ["name", "Mara", "bf_isabella"],
  ].map(([kind, label, voice]) => ({ kind, label, voice }));
  const parts = lines(
    'The door opens. Mara the mercenary says, “Hello.” The old man whispers, “Quiet.” The female mercenary asks, "Who?" “Unknown.”',
    rules,
  );
  assert.deepEqual(
    parts.filter((p) => p.dialogue).map((p) => p.assigned),
    ["bf_isabella", "sage", "pocket_anna", null],
  );
  assert.ok(parts.filter((p) => !p.dialogue).every((p) => !p.assigned));
  assert.equal(lines("“Run!” says Mara.", rules)[0].assigned, "bf_isabella");
  assert.equal(featured.length, 5);
  assert.ok(!cast.some((x) => x.includes("alba")));
});
test(
  "Pocket voices produce distinct audio for a new line",
  { skip: !fs.existsSync("data/audition/node_modules/pocket-tts-onnx") },
  async () => {
    const a = await render("Beyond the gate.", "pocket_michael"),
      b = await render("Beyond the gate.", "pocket_anna");
    assert.ok(!a.equals(b));
  },
);
