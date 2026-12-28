import test from "node:test";
import assert from "node:assert/strict";
import { openGame, dice } from "../game.ts";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
const seed = JSON.parse(fs.readFileSync("demo.json"));
const db = openGame(":memory:", seed);
const act = (op, extra = {}, who = -1) =>
  db.act(who, { op, id: randomUUID(), ...extra });
test("private clues, FTS and host notes", () => {
  assert.equal(db.view(0).heroes.length, 4);
  assert.equal(db.view(0, "keys").log.length, 0);
  assert.equal(db.view(-1, "keys").log.length, 1);
  assert.equal(db.view(1, "leaves").log.length, 1);
  assert.equal(db.view(2, "leaves").log.length, 0);
  assert.equal(db.view(0).heroes[0].info, undefined);
});
test("bounds, replay and permissions", () => {
  const m = { id: randomUUID(), hero: 1, op: "damage", n: 6 };
  assert.throws(() => db.act(1, m));
  assert.throws(() => act("say", { hero: 2, text: "spoof" }, 1));
  act("temp", { hero: 1, n: 2 });
  db.act(-1, m);
  db.act(-1, m);
  assert.equal(db.view(1).heroes[0].hp, 7);
  act("heal", { hero: 1, n: 100 });
  assert.equal(db.view(1).heroes[0].hp, 11);
  assert.throws(() => dice("0d6"));
  assert.throws(() => dice("1d6", "normal", 8));
  for (const size of [4, 6, 8, 10, 12, 20, 100])
    assert.ok(dice("3d" + size + "+2").total <= size * 3 + 2);
});
test("transaction rollback, slots, checkpoints", () => {
  act("item", { hero: 2, text: "Test", n: 2 });
  assert.throws(() =>
    act("transfer", { hero: 2, target: 99, text: "Test", n: 1 }),
  );
  assert.equal(
    db.view(2).heroes[1].items.find((i) => i.name === "Test").qty,
    2,
  );
  act("checkpoint");
  act("slot", { hero: 2, n: -1, ref: 1 });
  assert.throws(() => act("slot", { hero: 2, n: -1, ref: 1 }));
  act("restore", { ref: 1 });
  assert.equal(db.view(2).heroes[1].slots[0].left, 1);
});
test("privacy, paused input and combat defences", () => {
  const g = openGame(":memory:", seed);
  const play = (op, o) => g.act(-1, { op, hero: 2, id: randomUUID(), ...o });
  play("condition", { text: "Resist fire", n: 1 });
  play("damage", { n: 5, text: "Fire" });
  assert.equal(g.view(2).heroes[1].hp, 8);
  play("damage", { n: 10 });
  assert.ok(g.view(2).heroes[1].conditions.includes("Unconscious"));
  play("heal", { n: 2 });
  assert.ok(!g.view(2).heroes[1].conditions.includes("Unconscious"));
  play("pause");
  assert.throws(() => g.act(2, { id: randomUUID(), op: "roll", text: "1d6" }));
  g.db.close();
});
test("turn order and whispers", () => {
  act("combat");
  const a = db.view(0).order[0].hero;
  assert.throws(() => act("say", { text: "oops" }, (a % 4) + 1));
  const e = act("say", { text: "secret", private: true }, a);
  assert.throws(() => act("next"));
  act("answer", { ref: e.key, text: "private outcome" });
  assert.equal(db.view(0, "outcome").log.length, 0);
  assert.throws(() => act("answer", { ref: e.key, text: "repeat" }));
  act("next");
  act("end");
});
