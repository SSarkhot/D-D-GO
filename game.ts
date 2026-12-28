import { modifier, tests } from "./checks.ts";
import { DatabaseSync } from "node:sqlite";
import { randomInt, randomUUID, createHash, randomBytes } from "node:crypto";
import { z } from "zod";
export const token = () => randomBytes(32).toString("base64url");
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const input = z
  .object({
    id: z.uuid(),
    op: z.enum([
      "say",
      "roll",
      "damage",
      "heal",
      "temp",
      "item",
      "equip",
      "condition",
      "slot",
      "combat",
      "next",
      "end",
      "pause",
      "answer",
      "scene",
      "quest",
      "revoke",
      "invite",
      "recap",
      "note",
      "xp",
      "coin",
      "move",
      "resource",
      "check",
      "edition",
      "reject",
      "checkpoint",
      "undo",
      "add",
      "transfer",
      "restore",
      "attack",
      "save",
      "concentration",
      "death",
      "rest",
      "approve",
      "deny",
      "npc",
      "correct",
      "enemy",
      "display",
    ]),
    hero: z.int().min(1).optional(),
    target: z.int().min(1).optional(),
    text: z.string().trim().max(3000).default(""),
    n: z.int().min(-100000).max(100000).default(0),
    private: z.boolean().default(false),
    ref: z.int().positive().optional(),
    mode: z.enum(["normal", "advantage", "disadvantage"]).default("normal"),
    skill: z.enum(tests).optional(),
    bonus: z.int().min(-30).max(60).optional(),
    physical: z.int().min(1).max(100).optional(),
  })
  .strict();
type Row = Record<string, any>;
export function must(value: unknown, message = "Invalid move"): asserts value {
  if (!value) throw Error(message);
}
export function dice(expr: string, mode = "normal", physical?: number) {
  const m = /^(\d{0,2})d(4|6|8|10|12|20|100)([+-]\d{1,3})?$/.exec(expr);
  must(m, "Use 1d20 or 2d6+3");
  const count = Number(m[1] || 1),
    sides = +m[2],
    mod = Number(m[3] || 0);
  must(
    count > 0 &&
      count <= 30 &&
      (mode === "normal" || (count === 1 && sides === 20)),
  );
  must(!physical || (count === 1 && physical <= sides && mode === "normal"));
  const rolls = physical
    ? [physical]
    : Array.from({ length: mode === "normal" ? count : 2 }, () =>
        randomInt(1, sides + 1),
      );
  const face =
    mode === "advantage"
      ? Math.max(...rolls)
      : mode === "disadvantage"
        ? Math.min(...rolls)
        : rolls.reduce((a, b) => a + b, 0);
  return { rolls, total: face + mod, face };
}
export function openGame(path: string, seed: Row) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA foreign_keys=ON;PRAGMA journal_mode=WAL;PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS campaign(id INTEGER PRIMARY KEY,title TEXT,scene TEXT,paused INTEGER DEFAULT 0,round INTEGER DEFAULT 0,turn INTEGER DEFAULT 0,edition TEXT DEFAULT 'Mixed • confirm');
 CREATE TABLE IF NOT EXISTS heroes(id INTEGER PRIMARY KEY,name TEXT UNIQUE,player TEXT,max INTEGER CHECK(max>0),hp INTEGER CHECK(hp BETWEEN 0 AND max),temp INTEGER DEFAULT 0 CHECK(temp>=0),info TEXT,xp INTEGER,focus TEXT,success INTEGER DEFAULT 0,failure INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS items(hero INTEGER REFERENCES heroes,name TEXT,qty INTEGER CHECK(qty>=0),equipped INTEGER DEFAULT 0,PRIMARY KEY(hero,name));
 CREATE TABLE IF NOT EXISTS slots(hero INTEGER REFERENCES heroes,level INTEGER,max INTEGER,left INTEGER CHECK(left BETWEEN 0 AND max),PRIMARY KEY(hero,level));
 CREATE TABLE IF NOT EXISTS conditions(hero INTEGER REFERENCES heroes,name TEXT,PRIMARY KEY(hero,name));
 CREATE TABLE IF NOT EXISTS combat(hero INTEGER PRIMARY KEY REFERENCES heroes,initiative INTEGER,acted INTEGER DEFAULT 0,x INTEGER,y INTEGER);
 CREATE TABLE IF NOT EXISTS economy(hero INTEGER PRIMARY KEY REFERENCES combat(hero) ON DELETE CASCADE,bonusUsed INTEGER DEFAULT 0,reactionUsed INTEGER DEFAULT 0,distance INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS sessions_log(id INTEGER PRIMARY KEY,start INTEGER DEFAULT(unixepoch()),finish INTEGER,recap TEXT);
 INSERT OR IGNORE INTO sessions_log(id) VALUES(1);
 CREATE TABLE IF NOT EXISTS books(id INTEGER PRIMARY KEY,title TEXT NOT NULL,digest TEXT UNIQUE,blank INTEGER);
 CREATE TABLE IF NOT EXISTS chapters(id INTEGER PRIMARY KEY,book INTEGER REFERENCES books(id),heading TEXT,page INTEGER,source TEXT,opening TEXT,reference TEXT);
 CREATE INDEX IF NOT EXISTS chapters_book ON chapters(book,id);
 CREATE TABLE IF NOT EXISTS reading(id INTEGER PRIMARY KEY,book INTEGER REFERENCES books(id),chapter INTEGER REFERENCES chapters(id),boundary INTEGER,reference TEXT);
 CREATE TABLE IF NOT EXISTS display(id INTEGER PRIMARY KEY,mode TEXT,location TEXT,art TEXT);
 INSERT OR IGNORE INTO display VALUES(1,'Exploration','','Cover');
 CREATE TABLE IF NOT EXISTS proposals(id INTEGER PRIMARY KEY,uid TEXT UNIQUE,body TEXT,status TEXT);
 CREATE TABLE IF NOT EXISTS npcs(name TEXT PRIMARY KEY,notes TEXT);
 CREATE TABLE IF NOT EXISTS quests(name TEXT PRIMARY KEY,status TEXT);
 CREATE TABLE IF NOT EXISTS sessions(key TEXT PRIMARY KEY,hero INTEGER,expires INTEGER,invite INTEGER,last INTEGER);
 CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT,uid TEXT UNIQUE,actor INTEGER,scope INTEGER,kind TEXT,body TEXT,at INTEGER DEFAULT(unixepoch()),payload TEXT);
 CREATE TABLE IF NOT EXISTS actions(id INTEGER PRIMARY KEY REFERENCES events,hero INTEGER REFERENCES heroes,status TEXT);
 CREATE TABLE IF NOT EXISTS checks(ref INTEGER PRIMARY KEY REFERENCES actions(id),skill TEXT,dc INTEGER,bonus INTEGER,mode TEXT,outcome TEXT);
 CREATE TABLE IF NOT EXISTS usage(id INTEGER PRIMARY KEY,action INTEGER,ms INTEGER,metrics TEXT);
 CREATE TABLE IF NOT EXISTS checkpoints(id INTEGER PRIMARY KEY,state TEXT);
 CREATE VIRTUAL TABLE IF NOT EXISTS memory USING fts5(body);
 CREATE TRIGGER IF NOT EXISTS remember AFTER INSERT ON events BEGIN INSERT INTO memory(rowid,body) VALUES(new.id,new.body); END;
 PRAGMA user_version=1;`);
  const run = (sql: string, ...p: any[]) => db.prepare(sql).run(...p);
  const all = (sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];
  const one = (sql: string, ...p: any[]) => all(sql, ...p)[0];
  function tx<T>(fn: () => T) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const v = fn();
      db.exec("COMMIT");
      return v;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  const event = (
    kind: string,
    body: string,
    scope = 0,
    actor = -1,
    uid: string = randomUUID(),
    payload: unknown = {},
  ) =>
    Number(
      run(
        "INSERT INTO events(uid,actor,scope,kind,body,payload) VALUES(?,?,?,?,?,?)",
        uid,
        actor,
        scope,
        kind,
        body,
        JSON.stringify(payload),
      ).lastInsertRowid,
    );
  function add(p: Row) {
    const f = p.fields || {};
    const hero = Number(
      run(
        "INSERT INTO heroes(name,player,max,hp,info) VALUES(?,?,?,?,?)",
        p.name,
        p.player,
        p.hp,
        p.hp,
        JSON.stringify(p),
      ).lastInsertRowid,
    );
    for (const [key, name] of Object.entries(f)) {
      if (key.startsWith("Eq Name"))
        run(
          "INSERT INTO items(hero,name,qty) VALUES(?,?,?) ON CONFLICT DO UPDATE SET qty=qty+excluded.qty",
          hero,
          name,
          Number(f["Eq Qty" + key.slice(7)]),
        );
      if (/^spellSlotHeader[1-9]$/.test(key) && parseInt(String(name)))
        run(
          "INSERT INTO slots VALUES(?,?,?,?)",
          hero,
          +key.slice(-1),
          parseInt(String(name)),
          parseInt(String(name)),
        );
    }
    for (const k of ["GP", "SP", "CP", "EP", "PP"])
      if (f[k] != null)
        run("INSERT INTO items(hero,name,qty) VALUES(?,?,?)", hero, k, +f[k]);
    if (p.clue) event("clue", p.clue, hero);
  }
  if (!one("SELECT id FROM campaign"))
    tx(() => {
      run(
        "INSERT INTO campaign(id,title,scene) VALUES(1,?,?)",
        seed.title,
        seed.scene,
      );
      seed.party.forEach(add);
      event("scene", seed.scene);
      if (seed.secret) event("note", seed.secret, -1);
    });
  const tables = [
    "campaign",
    "heroes",
    "items",
    "slots",
    "conditions",
    "combat",
    "economy",
    "quests",
    "npcs",
    "display",
    "reading",
  ];
  const snapshot = () =>
    JSON.stringify(
      Object.fromEntries(tables.map((t) => [t, all("SELECT * FROM " + t)])),
    );
  const order = () =>
    all(
      "SELECT combat.*,name,coalesce(bonusUsed,0) bonusUsed,coalesce(reactionUsed,0) reactionUsed,coalesce(distance,0) distance FROM combat LEFT JOIN economy USING(hero) JOIN heroes ON heroes.id=combat.hero ORDER BY initiative DESC,combat.hero",
    );
  const campaign = () => one("SELECT * FROM campaign");
  function view(actor: number, q = "") {
    const host = actor === -1;
    const heroes = all(
      "SELECT * FROM heroes WHERE json_extract(info,'$.enemy') IS NULL OR id IN (SELECT hero FROM combat)",
    ).map((h) => {
      const { id, name, hp, max, temp } = h;
      const enemy = Boolean(JSON.parse(h.info).enemy);
      const pub = {
        id,
        name,
        hp: enemy && !host ? null : hp,
        max: enemy && !host ? null : max,
        temp: enemy && !host ? null : temp,
        enemy,
        conditions: all("SELECT name FROM conditions WHERE hero=?", id).map(
          (x) => x.name,
        ),
      };
      if (!host && actor !== id) return pub;
      return {
        ...pub,
        ...h,
        info: JSON.parse(h.info),
        items: all("SELECT * FROM items WHERE hero=? AND qty>0", id),
        slots: all("SELECT * FROM slots WHERE hero=?", id),
        online:
          host &&
          !!one(
            "SELECT 1 FROM sessions WHERE hero=? AND invite=0 AND last>unixepoch()-35 AND expires>unixepoch()",
            id,
          ),
      };
    });
    const terms = q
      .match(/[\p{L}\p{N}]+/gu)
      ?.slice(0, 6)
      .map((t) => '"' + t + '"')
      .join(" AND ");
    const log = all(
      "SELECT id,kind,at,scope,body,actor FROM events WHERE (scope=0 OR scope=? OR ?=-1) " +
        (terms
          ? "AND id IN (SELECT rowid FROM memory WHERE memory MATCH ?) "
          : "") +
        "ORDER BY id DESC LIMIT 100",
      actor,
      actor,
      ...(terms ? [terms] : []),
    );
    const queue =
      actor === 0
        ? []
        : all(
            "SELECT actions.*,body,scope,skill,bonus,mode,outcome,CASE WHEN ?=-1 THEN dc END AS dc FROM actions JOIN events USING(id) LEFT JOIN checks ON ref=actions.id WHERE status='pending' AND (?=-1 OR hero=?) ORDER BY id",
            actor,
            actor,
            actor,
          );
    const { title, scene, paused, turn, round, edition } = campaign();
    return {
      summaries: all(
        "SELECT * FROM sessions_log WHERE finish IS NOT NULL ORDER BY id DESC LIMIT 25",
      ),
      display: one("SELECT * FROM display"),
      actor,
      title,
      scene,
      paused,
      turn,
      round,
      edition,
      heroes,
      order: order(),
      quests: all("SELECT * FROM quests"),
      log,
      queue,
      ...(host
        ? {
            npcs: all("SELECT * FROM npcs"),
            proposals: all("SELECT * FROM proposals WHERE status='pending'"),
            usage: all("SELECT * FROM usage"),
            checkpoints: all(
              "SELECT id FROM checkpoints ORDER BY id DESC LIMIT 20",
            ),
          }
        : {}),
    };
  }
  function act(actor: number, raw: unknown, nested = false): Row {
    const a = input.parse(raw);
    const execute = () => {
      const c = campaign(),
        host = actor === -1;
      must(
        host || (actor > 0 && !c.paused && ["roll", "say"].includes(a.op)),
        "Not authorised or paused",
      );
      const existing = one("SELECT actor FROM events WHERE uid=?", a.id);
      if (existing) {
        must(existing.actor === actor);
        return { duplicate: true };
      }
      const id = host ? a.hero : actor;
      const h = one("SELECT * FROM heroes WHERE id=?", id ?? 0);
      if (id) must(h);
      if (!host) must(!a.hero || a.hero === actor);
      const { op, text } = a;
      let n = a.n;
      const active = order()[c.turn];
      let scope = a.private ? actor : 0,
        body = text,
        result: Row = {};
      if (
        [
          "damage",
          "heal",
          "temp",
          "slot",
          "condition",
          "item",
          "equip",
          "coin",
          "transfer",
          "xp",
          "check",
          "move",
          "invite",
          "revoke",
          "concentration",
          "death",
          "rest",
        ].includes(op)
      )
        must(h);
      switch (op) {
        case "display": {
          const [mode, art, location] = text.split("|");
          must(
            [
              "Exploration",
              "Dialogue",
              "Combat",
              "Travel",
              "Resting",
              "Summary",
              "Introduction",
            ].includes(mode) && ["Cover", "Arrival"].includes(art),
          );
          run(
            "UPDATE display SET mode=?,art=?,location=?",
            mode,
            art,
            location || "",
          );
          body = mode + " · " + location;
          break;
        }
        case "approve":
        case "deny": {
          const row = one(
            "SELECT * FROM proposals WHERE id=? AND status='pending'",
            a.ref || 0,
          );
          must(row);
          const move = input.parse(JSON.parse(row.body));
          must(
            ![
              "approve",
              "deny",
              "revoke",
              "invite",
              "undo",
              "restore",
              "add",
              "pause",
              "edition",
            ].includes(move.op),
          );
          if (op === "approve") act(-1, move, true);
          run("UPDATE proposals SET status=? WHERE id=?", op, row.id);
          body = op + " proposal " + row.id;
          scope = -1;
          break;
        }
        case "npc": {
          const [name, ...notes] = text.split("|");
          must(name && notes.length);
          run("INSERT OR REPLACE INTO npcs VALUES(?,?)", name, notes.join("|"));
          scope = -1;
          break;
        }
        case "correct": {
          must(
            h &&
              [
                "AC",
                "Speed",
                "Init",
                "STR",
                "DEX",
                "CON",
                "INT",
                "WIS",
                "CHA",
              ].includes(text) &&
              n >= 0 &&
              n <= 100,
          );
          const sheet = JSON.parse(h.info);
          sheet.fields[text] = text === "Speed" ? n + " ft." : String(n);
          const idx = ["STR", "DEX", "CON", "INT", "WIS", "CHA"].indexOf(text);
          if (idx >= 0) {
            must(n > 0 && n <= 30);
            sheet.scores[idx] = n;
          }
          run("UPDATE heroes SET info=? WHERE id=?", JSON.stringify(sheet), id);
          body = h.name + " · corrected " + text + " to " + n;
          scope = id!;
          break;
        }
        case "enemy":
          must(text && n > 0 && active);
          add({
            name: text,
            player: "NPC",
            hp: n,
            scores: [],
            fields: {},
            enemy: true,
          });
          {
            const enemy = one("SELECT id FROM heroes WHERE name=?", text).id;
            const occupied = new Set(order().map((p) => p.x + 8 * p.y));
            let spot = 63;
            while (occupied.has(spot)) spot--;
            must(spot >= 0, "Battlefield is full");
            run(
              "INSERT INTO combat VALUES(?,?,0,?,?)",
              enemy,
              randomInt(1, 21),
              spot % 8,
              Math.floor(spot / 8),
            );
            run(
              "UPDATE campaign SET turn=?",
              order().findIndex((p) => p.hero === active.hero),
            );
          }
          body = "Encounter · " + text;
          break;
        case "say":
          must(
            text && h && (!active || (active.hero === id && !active.acted)),
            "Wait for your turn",
          );
          must(
            !one("SELECT 1 FROM actions WHERE hero=? AND status='pending'", id),
            "Already queued",
          );
          body = h.name + " · " + text;
          break;
        case "roll":
        case "attack":
        case "save": {
          if (op === "roll" && a.ref) {
            const check = one(
              "SELECT checks.*,actions.hero,events.scope FROM checks JOIN actions ON actions.id=ref JOIN events ON events.id=ref WHERE ref=? AND status='pending' AND outcome IS NULL",
              a.ref,
            );
            must(
              check && check.hero === id,
              "This roll is no longer available",
            );
            must(
              check.bonus !== null,
              "The host needs to confirm the modifier",
            );
            const expr = "1d20" + (check.bonus < 0 ? "" : "+") + check.bonus;
            const d = dice(expr, check.mode, a.physical);
            scope = check.scope;
            body =
              h.name +
              " · " +
              check.skill +
              " · " +
              expr +
              " " +
              check.mode +
              " [" +
              d.rolls +
              "] = " +
              d.total +
              (a.physical ? " (physical)" : "") +
              " · " +
              (d.total >= check.dc ? "Success" : "Failure");
            run("UPDATE checks SET outcome=? WHERE ref=?", body, a.ref);
            break;
          }
          const d = dice(text, a.mode, a.physical);
          body =
            (h?.name || "DM") +
            " · " +
            text +
            " " +
            a.mode +
            " [" +
            d.rolls +
            "] = " +
            d.total +
            (a.physical ? " (physical)" : "");
          if (op !== "roll")
            body +=
              op === "attack" && d.face === 20
                ? " · Critical hit"
                : (op === "attack" && d.face === 1) || d.total < n
                  ? " · Miss"
                  : " · Success";
          break;
        }
        case "invite":
        case "revoke": {
          must(!JSON.parse(h.info).enemy);
          run(
            op === "invite"
              ? "DELETE FROM sessions WHERE hero=? AND invite<>0"
              : "DELETE FROM sessions WHERE hero=?",
            id,
          );
          if (op === "invite") {
            result.invite = token();
            run(
              "INSERT INTO sessions VALUES(?,?,unixepoch()+300,1,0)",
              hash(n === 1 ? "guest:" + result.invite : result.invite),
              id,
            );
          }
          scope = -1;
          body = op + " · " + h.name;
          break;
        }
        case "damage":
        case "heal":
        case "temp": {
          must(n >= 0);
          if (op === "damage") {
            const tags = all(
              "SELECT name FROM conditions WHERE hero=?",
              id,
            ).map((x) => x.name.toLowerCase());
            const type = text.toLowerCase();
            if (type && tags.includes("immune " + type)) n = 0;
            else if (type) {
              if (tags.includes("resist " + type)) n = Math.floor(n / 2);
              if (tags.includes("vulnerable " + type)) n *= 2;
            }
          }
          const temp =
            op === "damage"
              ? Math.max(0, h.temp - n)
              : op === "temp"
                ? n
                : h.temp;
          const hp =
            op === "damage"
              ? Math.max(0, h.hp - Math.max(0, n - h.temp))
              : op === "heal"
                ? Math.min(h.max, h.hp + n)
                : h.hp;
          run(
            "UPDATE heroes SET hp=?,temp=?,focus=CASE WHEN ?=0 THEN NULL ELSE focus END WHERE id=?",
            hp,
            temp,
            hp,
            id,
          );
          if (!hp) {
            run(
              "INSERT OR IGNORE INTO conditions VALUES(?, 'Unconscious')",
              id,
            );
            if (h.hp === 0 && op === "damage" && n > h.temp)
              run("UPDATE heroes SET failure=min(3,failure+1) WHERE id=?", id);
          }
          if (hp > 0)
            run(
              "DELETE FROM conditions WHERE hero=? AND name='Unconscious'",
              id,
            );
          if (hp > 0)
            run("UPDATE heroes SET success=0,failure=0 WHERE id=?", id);
          body =
            h.name +
            " · " +
            op +
            " " +
            n +
            (JSON.parse(h.info).enemy
              ? ""
              : " → " + hp + "/" + h.max + " HP, " + temp + " temporary");
          break;
        }
        case "death": {
          must(!h.hp && h.success < 3 && h.failure < 3);
          const r = randomInt(1, 21);
          run(
            "UPDATE heroes SET hp=?,success=?,failure=? WHERE id=?",
            r === 20 ? 1 : 0,
            r === 20 ? 0 : h.success + Number(r >= 10),
            r === 20
              ? 0
              : Math.min(3, h.failure + Number(r < 10) + Number(r === 1)),
            id,
          );
          if (r === 20)
            run(
              "DELETE FROM conditions WHERE hero=? AND name='Unconscious'",
              id,
            );
          body = h.name + " · death save " + r;
          break;
        }
        case "condition":
          must(text);
          run(
            n
              ? "INSERT INTO conditions VALUES(?,?)"
              : "DELETE FROM conditions WHERE hero=? AND name=?",
            id,
            text,
          );
          body = h.name + (n ? " gains " : " clears ") + text;
          break;
        case "concentration":
          run("UPDATE heroes SET focus=? WHERE id=?", text, id);
          body = h.name + " · focus " + (text || "ended");
          break;
        case "xp":
          must(n > 0);
          run("UPDATE heroes SET xp=coalesce(xp,0)+? WHERE id=?", n, id);
          body = h.name + " +" + n + " XP";
          break;
        case "rest":
          run("UPDATE slots SET left=max WHERE hero=?", id);
          body = h.name + " · slots restored";
          break;
        case "slot":
          must(
            Math.abs(n) === 1 &&
              run(
                "UPDATE slots SET left=left+? WHERE hero=? AND level=?",
                n,
                id,
                a.ref ?? 0,
              ).changes,
          );
          body = h.name + " · slot " + a.ref + " " + n;
          scope = id!;
          break;
        case "equip":
          must(
            run(
              "UPDATE items SET equipped=1-equipped WHERE hero=? AND name=? AND qty>0",
              id,
              text,
            ).changes,
          );
          body = h.name + " · equipment changed " + text;
          scope = id!;
          break;
        case "coin":
        case "item":
        case "transfer": {
          must(text && n !== 0);
          const adjust = (who: number, amount: number) => {
            if (amount < 0)
              must(
                run(
                  "UPDATE items SET qty=qty+?,equipped=CASE WHEN qty+?=0 THEN 0 ELSE equipped END WHERE hero=? AND name=?",
                  amount,
                  amount,
                  who,
                  text,
                ).changes,
              );
            else
              run(
                "INSERT INTO items(hero,name,qty) VALUES(?,?,?) ON CONFLICT DO UPDATE SET qty=qty+excluded.qty",
                who,
                text,
                amount,
              );
          };
          if (op === "transfer") {
            must(a.target && a.target !== id && n > 0);
            adjust(id!, -n);
            adjust(a.target, n);
          } else adjust(id!, n);
          scope = id!;
          body = h.name + " · " + op + " " + n + " " + text;
          break;
        }
        case "combat": {
          must(
            !one("SELECT id FROM actions WHERE status='pending'"),
            "Resolve pending actions before combat",
          );
          must(!active);
          let position = 0;
          for (const p of all(
            "SELECT * FROM heroes WHERE json_extract(info,'$.enemy') IS NULL",
          )) {
            const info = JSON.parse(p.info);
            const dex =
              info.fields?.Init != null
                ? Number(info.fields.Init)
                : Math.floor((info.scores[1] - 10) / 2);
            must(Number.isFinite(dex));
            run(
              "INSERT INTO combat VALUES(?,?,0,?,?)",
              p.id,
              randomInt(1, 21) + dex,
              position % 8,
              Math.floor(position++ / 8),
            );
          }
          must(order().length);
          run("UPDATE campaign SET round=1,turn=0");
          body =
            "Initiative · " +
            order()
              .map((p) => p.name + " " + p.initiative)
              .join(", ");
          break;
        }
        case "resource": {
          const field =
            text === "Action"
              ? "acted"
              : text === "Bonus action"
                ? "bonusUsed"
                : text === "Reaction"
                  ? "reactionUsed"
                  : "";
          must(
            field &&
              h &&
              order().some((p) => p.hero === id) &&
              (n === 1 || n === 0),
          );
          must(
            !one(
              "SELECT 1 FROM actions WHERE hero=? AND status='pending'",
              id,
            ) || field !== "acted",
            "Resolve the action first",
          );
          run("INSERT OR IGNORE INTO economy(hero) VALUES(?)", id);
          run(
            "UPDATE " +
              (field === "acted" ? "combat" : "economy") +
              " SET " +
              field +
              "=? WHERE hero=?",
            n,
            id,
          );
          body = h.name + " · " + text + (n ? " used" : " restored");
          break;
        }
        case "move": {
          const unit = order().find((p) => p.hero === id);
          must(unit && n >= 0 && n < 64);
          const x = n % 8,
            y = Math.floor(n / 8);
          must(
            !one("SELECT 1 FROM combat WHERE x=? AND y=?", x, y),
            "Choose an empty square",
          );
          const cost = 5 * Math.max(Math.abs(unit.x - x), Math.abs(unit.y - y));
          if (text !== "place") {
            must(
              id === active?.hero,
              "Only the active character can move. Use placement to reposition.",
            );
            const speed = Number(
              String(JSON.parse(h.info).fields?.Speed || "").match(
                /^\d+/,
              )?.[0] ?? NaN,
            );
            must(
              !Number.isFinite(speed) || unit.distance + cost <= speed,
              "Beyond walking speed. Use placement for a special move.",
            );
            run(
              "INSERT INTO economy(hero,distance) VALUES(?,?) ON CONFLICT(hero) DO UPDATE SET distance=distance+excluded.distance",
              id,
              cost,
            );
          }
          run("UPDATE combat SET x=?,y=? WHERE hero=?", x, y, id);
          body =
            h.name +
            (text === "place" ? " placed at " : " moves " + cost + " ft to ") +
            String.fromCharCode(65 + x) +
            (y + 1);
          break;
        }
        case "next":
          must(active);
          must(
            !one(
              "SELECT id FROM actions WHERE status='pending' AND hero=?",
              active.hero,
            ),
          );
          run(
            "UPDATE campaign SET turn=?,round=round+?",
            (c.turn + 1) % order().length,
            Number(c.turn + 1 === order().length),
          );
          run(
            "UPDATE combat SET acted=0 WHERE hero=?",
            order()[campaign().turn].hero,
          );
          run(
            "DELETE FROM economy WHERE hero=?",
            order()[campaign().turn].hero,
          );
          body = order()[campaign().turn].name + " to act";
          break;
        case "end":
          must(
            !one("SELECT 1 FROM actions WHERE status='pending'"),
            "Resolve pending actions before ending combat",
          );
          run("DELETE FROM combat");
          run("UPDATE campaign SET round=0,turn=0");
          body = "Encounter ended";
          break;
        case "pause":
          run("UPDATE campaign SET paused=1-paused");
          body = c.paused ? "Resumed" : "Paused";
          break;
        case "answer":
        case "reject": {
          const pending = one(
            "SELECT * FROM actions JOIN events USING(id) WHERE id=? AND status='pending'",
            a.ref || 0,
          );
          must(pending && text);
          scope = pending.scope;
          run("UPDATE actions SET status=? WHERE id=?", op, a.ref!);
          if (op === "answer" && pending.kind === "say")
            run("UPDATE combat SET acted=1 WHERE hero=?", pending.hero);
          break;
        }
        case "scene":
          must(text);
          run("UPDATE campaign SET scene=?", text);
          break;
        case "note":
          must(text);
          scope = -1;
          break;
        case "check":
          if (a.skill) {
            must(
              n >= 1 && n <= 40 && !JSON.parse(h.info).enemy,
              "Choose a DC between 1 and 40 for a party member",
            );
            const pending = one(
              "SELECT actions.id,events.scope FROM actions JOIN events USING(id) WHERE hero=? AND status='pending'",
              id,
            );
            must(
              pending?.id === a.ref,
              "Select the pending action or resolve it first",
            );
            scope = pending?.scope ?? (a.private ? id! : 0);
            const bonus = a.bonus ?? modifier(JSON.parse(h.info), a.skill);
            const old = a.ref && one("SELECT * FROM checks WHERE ref=?", a.ref);
            must(!old || old.outcome === null, "Already rolled");
            body =
              (text ? text + " " : "") +
              h.name +
              ", roll " +
              a.skill +
              (a.mode === "normal" ? "" : " with " + a.mode) +
              ".";
            const key = event("check", body, scope, actor, a.id, a);
            if (!pending)
              run("INSERT INTO actions VALUES(?,?,'pending')", key, id);
            run(
              "INSERT OR REPLACE INTO checks VALUES(?,?,?,?,?,NULL)",
              a.ref ?? key,
              a.skill,
              n,
              bonus,
              a.mode,
            );
            return { key, body };
          }
          must(text);
          scope = a.private ? id! : 0;
          body = h.name + " · roll " + text;
          break;
        case "quest":
          must(text);
          run(
            "INSERT OR REPLACE INTO quests VALUES(?,?)",
            text,
            n ? "Complete" : "Open",
          );
          break;
        case "edition":
          must(["2014", "2024", "Mixed"].includes(text));
          run("UPDATE campaign SET edition=?", text);
          break;
        case "recap":
          must(
            !one("SELECT id FROM actions WHERE status='pending'"),
            "Resolve pending actions first",
          );
          body = all(
            "SELECT body FROM events WHERE scope=0 AND id>=coalesce((SELECT boundary FROM reading),0) AND id>coalesce((SELECT max(id) FROM events WHERE kind='recap'),0) AND kind IN ('answer','scene','quest','end','xp','damage','heal','say') ORDER BY id DESC LIMIT 30",
          )
            .reverse()
            .map((x) => x.body)
            .join("\n")
            .slice(-6000);
          must(body);
          run(
            "UPDATE sessions_log SET finish=unixepoch(),recap=? WHERE finish IS NULL",
            body,
          );
          run("INSERT INTO sessions_log DEFAULT VALUES");
          run("INSERT INTO checkpoints(state) VALUES(?)", snapshot());
          break;
        case "checkpoint":
        case "restore":
        case "undo": {
          scope = -1;
          must(
            !one("SELECT 1 FROM actions WHERE status='pending'"),
            "Resolve queue first",
          );
          const target =
            op === "undo"
              ? one("SELECT * FROM checkpoints ORDER BY id DESC LIMIT 1")
              : one("SELECT * FROM checkpoints WHERE id=?", a.ref || 0);
          const key = Number(
            one("SELECT coalesce(max(id),0)+1 AS k FROM checkpoints").k,
          );
          run("INSERT INTO checkpoints VALUES(?,?)", key, snapshot());
          body = "Checkpoint " + key;
          if (op !== "checkpoint") {
            must(target);
            const state = JSON.parse(target.state);
            if (!state.display) state.display = all("SELECT * FROM display");
            must(
              state.heroes.length === all("SELECT * FROM heroes").length,
              "Roster changed. Restore a full backup instead.",
            );
            for (const t of [...tables].reverse())
              if (t !== "heroes") run("DELETE FROM " + t);
            for (const t of tables)
              for (const row of state[t] || []) {
                const keys = Object.keys(row);
                if (t === "heroes")
                  run(
                    "UPDATE heroes SET " +
                      keys.map((k) => k + "=?").join(",") +
                      " WHERE id=?",
                    ...Object.values(row),
                    row.id,
                  );
                else
                  run(
                    "INSERT INTO " +
                      t +
                      " VALUES(" +
                      keys.map(() => "?").join(",") +
                      ")",
                    ...Object.values(row),
                  );
              }
            const restored = event("scene", campaign().scene);
            run("UPDATE reading SET boundary=?", restored);
            body =
              "Restored checkpoint " + target.id + " · previous state " + key;
            scope = 0;
          }
          break;
        }
        case "add":
          must(text && n > 0 && a.target && a.target <= 30);
          add({
            name: text,
            player: text,
            hp: n,
            scores: [null, a.target],
            fields: {},
          });
          body = "Joined · " + text;
          break;
      }
      const key = event(op, body, scope, actor, a.id, a);
      if (op === "say")
        run("INSERT INTO actions VALUES(?,?,'pending')", key, id);
      return { ...result, key, body };
    };
    return nested ? execute() : tx(execute);
  }
  return { db, act, view, one, run, all, tx, event, add };
}
