import { test } from "node:test";
import assert from "node:assert/strict";
import { openGame, hash } from "../game.ts";
import { seats } from "../seats.ts";
import { localPlayer } from "../home.ts";
import fs from "node:fs";
test("home boundary rejects gateway, routed addresses and invalid clients", () => {
  for (const ip of [
    "10.0.0.254",
    "10.0.0.255",
    "10.0.0.0",
    "10.0.1.2",
    "203.0.113.9",
    "::1",
    "10.0.0.2.3",
  ])
    assert.equal(localPlayer(ip), false);
  assert.ok(localPlayer("10.0.0.51"));
});
test("guest QR is isolated from PIN seats, requires host approval, expires and can be revoked", () => {
  const g = openGame(":memory:", JSON.parse(fs.readFileSync("demo.json")));
  const s = seats(g);
  const invite = (n) =>
    g.act(-1, { id: crypto.randomUUID(), hero: 2, op: "invite", n }).invite;
  const secret = invite(0);
  assert.throws(() => s.join(secret, { label: "Guest" }, "10.0.0.52"));
  const ticket = invite(1);
  assert.throws(() => s.join(ticket, { label: "Guest", pin: "123456" }));
  const joined = s.join(ticket, { label: "Guest" }, "10.0.0.52");
  const session = () =>
    g.one(
      "SELECT *,expires-unixepoch() AS ttl FROM sessions WHERE key=?",
      hash(joined.key),
    );
  assert.equal(session().invite, 2);
  assert.throws(() => s.join(ticket, { label: "Guest" }, "10.0.0.53"));
  const d = s.list().find((p) => p.hero === 2).devices[0];
  assert.equal(d.guest, 1);
  s.manage({ op: "approve", id: d.id });
  assert.equal(session().invite, 0);
  assert.ok(session().ttl <= 28800 && session().ttl > 28700);
  assert.equal(g.one("SELECT pin FROM players WHERE hero=2").pin, null);
  s.manage({ op: "remove", id: d.id });
  assert.equal(session(), undefined);
  assert.equal(g.all("SELECT * FROM guests").length, 0);
  g.db.close();
});
