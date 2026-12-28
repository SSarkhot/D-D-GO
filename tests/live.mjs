import { test } from "node:test";
import assert from "node:assert/strict";
import { openGame } from "../game.ts";
import { live } from "../live.ts";
import { seats } from "../seats.ts";
import fs from "node:fs";
const game = () =>
  openGame(":memory:", JSON.parse(fs.readFileSync("demo.json")));
const act = (g, actor, op, o = {}) =>
  g.act(actor, { id: crypto.randomUUID(), op, ...o });
test("PIN, second device, reset and assignment", () => {
  const g = game(),
    s = seats(g);
  const invite = () => act(g, -1, "invite", { hero: 2 }).invite;
  const join = (t, pin) => s.join(t, { pin, label: "Test phone" });
  join(invite(), "123456");
  s.manage({ op: "approve", id: s.list()[1].devices[0].id });
  const t = invite();
  assert.throws(() => join(t, "111111"));
  join(t, "123456");
  assert.equal(s.list()[1].devices.length, 2);
  s.manage({ op: "reset", id: 2 });
  assert.equal(s.list()[1].devices.length, 0);
  s.manage({ op: "swap", id: 1, target: 2 });
  assert.equal(g.view(-1).heroes[0].player, "Player Two");
  g.db.close();
});
test("automated DM separates visibility, retries safely and prevents duplicate responses", async () => {
  const g = game();
  let calls = 0;
  const dm = live(
    g,
    () => {},
    async (s) => {
      calls++;
      if (calls === 1) throw Error();
      return {
        body: s.private ? "Private answer" : "Public answer",
        usage: {},
      };
    },
    true,
  );
  const ref = act(g, 2, "say", { text: "hidden", private: true }).key;
  await dm.tick();
  await dm.tick();
  assert.equal(calls, 1);
  dm.configure(true, ref);
  await Promise.all([dm.tick(), dm.tick()]);
  assert.equal(g.view(0, "Private").log.length, 0);
  assert.equal(g.view(2, "Private").log.length, 1);
  act(g, 2, "say", { text: "hello" });
  await dm.tick();
  assert.equal(g.view(0, "Public").log.length, 1);
  g.db.close();
});
test("paused and out-of-date answers do not publish", async () => {
  const g = game();
  const dm = live(
    g,
    () => {},
    async () => {
      act(g, -1, "pause");
      return { body: "Wait", usage: {} };
    },
    true,
  );
  act(g, 2, "say", { text: "hello" });
  await dm.tick();
  assert.equal(g.view(-1).queue.length, 1);
  act(g, -1, "scene", { text: "Different scene" });
  act(g, -1, "pause");
  await dm.tick();
  assert.equal(dm.state().jobs[0].status, "stale");
  g.db.close();
});
