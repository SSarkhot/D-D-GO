import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import fs from "node:fs";
import { openGame, must, input } from "./game.ts";
const table = z
  .string()
  .regex(/^[\w-]{1,40}$/)
  .parse(process.env.TABLE || "lantern");
const file = "data/" + table + ".db";
must(fs.existsSync(file));
const g = openGame(file, {});
const server = new McpServer({ name: "lantern", version: "1.0.0" });
const reply = (value: any) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value) }],
  structuredContent: { result: value },
});
const changes: Record<string, string> = {
  apply_damage: "damage",
  heal_character: "heal",
  set_temporary_hp: "temp",
  add_condition: "condition",
  remove_condition: "condition",
  award_experience: "xp",
  add_item: "item",
  remove_item: "item",
  consume_item: "item",
  transfer_item: "transfer",
  equip_item: "equip",
  unequip_item: "equip",
  add_currency: "coin",
  remove_currency: "coin",
  create_encounter: "combat",
  add_combatant: "enemy",
  roll_initiative: "combat",
  advance_turn: "next",
  request_player_roll: "check",
  roll_dice: "roll",
  resolve_attack: "attack",
  resolve_saving_throw: "save",
  end_encounter: "end",
  consume_spell_slot: "slot",
  restore_spell_slot: "slot",
  set_concentration: "concentration",
  end_concentration: "concentration",
  update_scene: "scene",
  create_npc: "npc",
  update_npc_relationship: "npc",
  create_quest: "quest",
  update_quest: "quest",
  log_event: "note",
  save_checkpoint: "checkpoint",
  request_state_correction: "correct",
};
const args = {
  id: z.uuid().describe("Unique request UUID, reuse for retries"),
  hero: z.int().positive().optional(),
  target: z.int().positive().optional(),
  text: z.string().max(1000).optional(),
  n: z.int().min(0).max(10000).optional(),
  ref: z.int().positive().optional(),
};
for (const [name, op] of Object.entries(changes)) {
  server.registerTool(
    name,
    {
      description:
        "Propose " +
        op +
        " for human approval. n = amount/DC, text = name/dice/scene or NPC|notes, ref = spell level. Never narrate before approval.",
      inputSchema: args,
    },
    async (a) => {
      let n = a.n ?? 1;
      if (name.startsWith("remove_") || name.startsWith("consume_")) n = -n;
      if (["remove_condition", "create_quest"].includes(name)) n = 0;
      if (
        ["add_condition", "restore_spell_slot", "update_quest"].includes(name)
      )
        n = 1;
      if (name === "consume_spell_slot") n = -1;
      const move = input.parse({
        ...a,
        op,
        n,
        text: name === "end_concentration" ? "" : a.text,
      });
      return reply(
        g.tx(() => {
          const prior = g.one(
            "SELECT id,status FROM proposals WHERE uid=?",
            move.id,
          );
          if (prior) return prior;
          if (op === "equip")
            must(
              g.one(
                "SELECT equipped FROM items WHERE hero=? AND name=?",
                move.hero || 0,
                move.text,
              )?.equipped === (name === "equip_item" ? 0 : 1),
            );
          must(
            g.one("SELECT count(*) AS n FROM proposals WHERE status='pending'")
              .n < 30,
          );
          const id = Number(
            g.run(
              "INSERT INTO proposals(uid,body,status) VALUES(?,?,'pending')",
              move.id,
              JSON.stringify(move),
            ).lastInsertRowid,
          );
          g.event("proposal", name + " #" + id, -1);
          return { id, status: "pending" };
        }),
      );
    },
  );
}
for (const name of [
  "get_character",
  "get_party_status",
  "get_character_abilities",
  "get_character_conditions",
  "get_inventory",
  "get_combat_state",
  "get_spell_slots",
  "get_current_scene",
  "get_npc",
  "recall_memory",
  "get_session_summary",
]) {
  server.registerTool(
    name,
    {
      description:
        "Local DM read. Private sheet and NPC queries require explicit host opt-in.",
      inputSchema: {
        hero: z.int().positive().optional(),
        text: z.string().max(80).optional(),
      },
    },
    async (a) => {
      const v = g.view(0, a.text || "");
      const h = v.heroes.find((x) => x.id === a.hero);
      if (name === "get_party_status") return reply(v.heroes);
      if (name === "get_character") return reply(h || null);
      if (name === "get_character_conditions")
        return reply(h?.conditions || []);
      if (name === "get_current_scene") return reply(v.scene);
      if (name === "get_combat_state")
        return reply({ round: v.round, turn: v.turn, order: v.order });
      if (name === "recall_memory") return reply(v.log.slice(0, 5));
      if (name === "get_session_summary")
        return reply(v.log.find((e) => e.kind === "recap") || null);
      must(process.env.MCP_PRIVATE === "yes");
      if (name === "get_npc")
        return reply(
          g.one("SELECT * FROM npcs WHERE name=?", a.text || "") || null,
        );
      const p: any = g.view(-1).heroes.find((x) => x.id === a.hero);
      must(p);
      return reply(
        name === "get_inventory"
          ? p.items
          : name === "get_spell_slots"
            ? p.slots
            : p.info.scores,
      );
    },
  );
}
await server.connect(new StdioServerTransport());
