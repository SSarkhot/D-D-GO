import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { openGame } from "../game.ts";
import { execFileSync } from "node:child_process";
test("MCP proposes once, host approves once, backup restores as separate campaign", async () => {
  const table = "m" + Date.now(),
    file = "data/" + table + ".db";
  const g = openGame(file, JSON.parse(fs.readFileSync("demo.json")));
  const c = new Client({ name: "test", version: "1" });
  try {
    await c.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ["mcp.ts"],
        env: { TABLE: table },
      }),
    );
    const tools = await c.listTools();
    assert.ok(tools.tools.length >= 43);
    const args = { id: crypto.randomUUID(), hero: 1, n: 3 };
    const call = () => c.callTool({ name: "apply_damage", arguments: args });
    const a = await call(),
      b = await call();
    assert.equal(a.structuredContent.result.id, b.structuredContent.result.id);
    assert.equal(g.view(1).heroes[0].hp, 11);
    assert.equal(g.view(0).proposals, undefined);
    assert.equal(
      (await c.callTool({ name: "get_inventory", arguments: { hero: 1 } }))
        .isError,
      true,
    );
    const approve = () =>
      g.act(-1, {
        op: "approve",
        id: crypto.randomUUID(),
        ref: a.structuredContent.result.id,
      });
    approve();
    assert.throws(approve);
    assert.equal(g.view(1).heroes[0].hp, 8);
    const run = (...args) =>
      execFileSync(process.execPath, ["maintenance.mjs", ...args], {
        env: { ...process.env, TABLE: table },
        encoding: "utf8",
      }).trim();
    const backup = run("backup").split("/").pop();
    const restored = run("restore", backup).split(" ").pop();
    const clone = openGame("data/" + restored + ".db", {});
    assert.equal(clone.view(1).heroes[0].hp, 8);
    assert.equal(clone.one("SELECT count(*) n FROM sessions").n, 0);
    clone.db.close();
  } finally {
    await c.close();
    g.db.close();
  }
});
