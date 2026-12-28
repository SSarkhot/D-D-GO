import { test } from "node:test";
import assert from "node:assert/strict";
import { openGame } from "../game.ts";
import { live } from "../live.ts";
import fs from "node:fs";
const game = () =>
  openGame(":memory:", JSON.parse(fs.readFileSync("demo.json")));
const act = (g, actor, op, data) =>
  g.act(actor, { id: crypto.randomUUID(), op, ...data });
test("private check binds to actor, survives retries and resolves exactly once", async () => {
  const g = game(),
    calls = [];
  const dm = live(
    g,
    () => {},
    async (snapshot) => {
      calls.push(snapshot);
      return snapshot.resolved
        ? { body: "You find the latch.", usage: {} }
        : {
            body: "The board tilts.",
            request: { skill: "Investigation", dc: 12 },
            usage: {},
          };
    },
    true,
  );
  const ref = act(g, 2, "say", {
    text: "I look for a latch.",
    private: true,
  }).key;
  await dm.tick();
  await dm.tick();
  assert.equal(calls.length, 1);
  assert.equal(g.view(2).queue[0].bonus, 2);
  assert.equal(g.view(2).queue[0].dc, null);
  assert.equal(g.view(-1).queue[0].dc, 12);
  assert.throws(() => act(g, 1, "roll", { ref }));
  assert.throws(() => act(g, 2, "roll", { ref, physical: 21 }));
  const roll = {
    op: "roll",
    id: crypto.randomUUID(),
    ref,
    physical: 10,
    text: "1d20+999",
    private: false,
  };
  assert.match(g.act(2, roll).body, /12.*Success/);
  assert.ok(g.act(2, roll).duplicate);
  assert.throws(() => act(g, 2, "roll", { ref }));
  await dm.tick();
  await dm.tick();
  assert.match(calls[1].resolved, /Success/);
  assert.equal(calls.length, 2);
  assert.equal(g.view(2).queue.length, 0);
  assert.equal(g.view(2).log[0].kind, "answer");
  assert.equal(g.view(0, "latch").log.length, 0);
  assert.equal(g.view(1, "Investigation").log.length, 0);
  g.db.close();
});
test("host confirms missing skill and an advantage check blocks turn completion", () => {
  const seed = JSON.parse(fs.readFileSync("demo.json"));
  for (const hero of seed.party) delete hero.fields.Investigation;
  const g = openGame(":memory:", seed);
  act(g, -1, "combat", {});
  const hero = g.view(-1).order[0].hero;
  const ref = act(g, -1, "check", { hero, skill: "Investigation", n: 12 }).key;
  assert.throws(() => act(g, -1, "next", {}));
  assert.throws(() => act(g, hero, "roll", { ref }));
  act(g, -1, "check", {
    hero,
    ref,
    skill: "Investigation",
    bonus: 2,
    n: 12,
    mode: "advantage",
  });
  assert.throws(() => act(g, hero, "roll", { ref, physical: 10 }));
  assert.match(act(g, hero, "roll", { ref }).body, /advantage \[\d+,\d+\]/);
  act(g, -1, "answer", { ref, text: "Done." });
  act(g, -1, "next", {});
  g.db.close();
});
test("combat tracks movement, turn resources, placement and recovery", () => {
  const g = game();
  const play = (op, data = {}) => act(g, -1, op, data);
  play("combat");
  const order = g.view(-1).order,
    hero = order[0].hero,
    other = order[1].hero;
  const dest = order[0].x + 8;
  assert.throws(() => play("move", { hero: other, n: dest }));
  play("move", { hero, n: dest });
  assert.throws(() => play("move", { hero: other, n: dest, text: "place" }));
  for (const text of ["Bonus action", "Reaction", "Action"])
    play("resource", { hero, n: 1, text });
  const unit = () => g.view(-1).order[0];
  assert.equal(unit().distance, 5);
  assert.equal(unit().reactionUsed, 1);
  play("checkpoint");
  const save = g.view(-1).checkpoints[0].id;
  for (let i = 0; i < 4; i++) play("next");
  for (const k of ["distance", "bonusUsed", "reactionUsed", "acted"])
    assert.equal(unit()[k], 0);
  play("restore", { ref: save });
  assert.equal(unit().bonusUsed, 1);
  play("end");
  assert.equal(g.all("SELECT * FROM economy").length, 0);
  g.db.close();
});
