import { test } from "node:test";
import assert from "node:assert/strict";
import { importCharacter } from "../adapter.ts";
test("character import preserves scores and rejects incomplete sheets", async () => {
  const fields = { CharacterName: "Scout", MaxHP: "12", STR: "11", DEX: "12",
    CON: "13", INT: "14", WIS: "15", CHA: "16", FeaturesTraits1: "PHB-2024" };
  const p = await importCharacter(fields);
  assert.equal(p.hp, 12);
  assert.deepEqual(p.scores, [11,12,13,14,15,16]);
  assert.equal(p.edition, "2024");
  assert.deepEqual(p.fields, fields);
  await assert.rejects(importCharacter({ CharacterName: "Incomplete" }));
});
