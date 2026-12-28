import { scryptSync, randomBytes, timingSafeEqual } from "node:crypto";
import { hash, must, token, type openGame } from "./game.ts";
import { z } from "zod";
const digest = (pin: string, salt: string) => scryptSync(pin, salt, 32);
export function seats(g: ReturnType<typeof openGame>) {
  const { one, all, run, tx } = g;
  g.db
    .exec(`CREATE TABLE IF NOT EXISTS players(id INTEGER PRIMARY KEY,name TEXT,hero INTEGER REFERENCES heroes,pin TEXT);
 CREATE UNIQUE INDEX IF NOT EXISTS assigned ON players(hero);
 CREATE TABLE IF NOT EXISTS devices(id INTEGER PRIMARY KEY,key TEXT UNIQUE REFERENCES sessions(key) ON DELETE CASCADE,label TEXT,code TEXT,pendingPin TEXT);
 CREATE TABLE IF NOT EXISTS guests(key TEXT PRIMARY KEY REFERENCES sessions(key) ON DELETE CASCADE,ip TEXT NOT NULL);
 DELETE FROM sessions WHERE expires<=unixepoch();`);
  function sync() {
    run(
      "INSERT INTO players(name,hero) SELECT player,id FROM heroes WHERE json_extract(info,'$.enemy') IS NULL AND id NOT IN (SELECT hero FROM players WHERE hero IS NOT NULL)",
    );
    run(
      "INSERT OR IGNORE INTO devices(key,label) SELECT key,'Existing device' FROM sessions WHERE hero>0 AND invite=0",
    );
  }
  sync();
  function list() {
    sync();
    return all(
      "SELECT id,name,hero,pin IS NOT NULL AS hasPin FROM players",
    ).map((p) => ({
      ...p,
      devices: all(
        "SELECT d.id,d.label,d.code,s.invite,s.last,s.expires,guests.key IS NOT NULL AS guest FROM devices d JOIN sessions s USING(key) LEFT JOIN guests USING(key) WHERE hero=? AND expires>unixepoch()",
        p.hero,
      ),
    }));
  }
  function join(value: string, raw: unknown, guestIP?: string) {
    const data = z
      .object({
        pin: guestIP ? z.undefined().optional() : z.string().regex(/^\d{6}$/),
        label: z.string().trim().min(1).max(40),
      })
      .parse(raw);
    return tx(() => {
      const p = one(
        "SELECT p.* FROM players p JOIN sessions s USING(hero) WHERE s.key=? AND s.invite=1 AND expires>unixepoch()",
        hash(guestIP ? "guest:" + value : value),
      );
      must(p, "Invalid or expired invitation");
      const salt = p.pin?.split(".")[0] || token();
      const bytes = guestIP ? null : digest(data.pin!, salt);
      if (p.pin && bytes)
        must(
          timingSafeEqual(bytes, Buffer.from(p.pin.split(".")[1], "hex")),
          "Incorrect PIN",
        );
      const key = token(),
        code = randomBytes(4).toString("hex").toUpperCase();
      run(
        "DELETE FROM sessions WHERE key=?",
        hash(guestIP ? "guest:" + value : value),
      );
      run(
        "INSERT INTO sessions VALUES(?,?,unixepoch()+300,2,0)",
        hash(key),
        p.hero,
      );
      run(
        "INSERT INTO devices(key,label,code,pendingPin) VALUES(?,?,?,?)",
        hash(key),
        data.label,
        code,
        p.pin || !bytes ? null : salt + "." + bytes.toString("hex"),
      );
      if (guestIP) run("INSERT INTO guests VALUES(?,?)", hash(key), guestIP);
      g.event("device", "Awaiting approval for " + p.name, -1);
      return { key, code };
    });
  }
  function manage(raw: unknown) {
    const { op, id, target, name } = z
      .object({
        op: z.enum(["approve", "remove", "reset", "swap", "rename"]),
        id: z.int().positive(),
        target: z.int().positive().optional(),
        name: z.string().trim().min(1).max(48).optional(),
      })
      .parse(raw);
    tx(() => {
      if (op === "approve" || op === "remove") {
        const d = one(
          "SELECT * FROM devices JOIN sessions USING(key) WHERE devices.id=? AND expires>unixepoch()",
          id,
        );
        must(d, "Device expired");
        if (op === "approve") {
          must(d.invite === 2);
          run(
            "UPDATE players SET pin=coalesce(pin,?) WHERE hero=?",
            d.pendingPin,
            d.hero,
          );
          run(
            "UPDATE sessions SET invite=0,expires=unixepoch()+CASE WHEN key IN (SELECT key FROM guests) THEN 28800 ELSE 2592000 END WHERE key=?",
            d.key,
          );
          run("UPDATE devices SET pendingPin=NULL,code=NULL WHERE id=?", id);
        } else run("DELETE FROM sessions WHERE key=?", d.key);
        g.event("device", op + " device " + id + " • hero " + d.hero, -1);
        return;
      }
      const p = one("SELECT * FROM players WHERE id=?", id);
      must(p);
      if (op === "reset") {
        run("UPDATE players SET pin=NULL WHERE id=?", id);
        run("DELETE FROM sessions WHERE hero=?", p.hero);
      }
      if (op === "rename") {
        must(name);
        run("UPDATE players SET name=?,pin=NULL WHERE id=?", name, id);
        run("UPDATE heroes SET player=? WHERE id=?", name, p.hero);
        run("DELETE FROM sessions WHERE hero=?", p.hero);
      }
      if (op === "swap") {
        const q = one("SELECT * FROM players WHERE id=?", target || 0);
        must(q && q.id !== id);
        must(
          !one(
            "SELECT 1 FROM actions WHERE status='pending' AND hero IN (?,?)",
            p.hero,
            q.hero,
          ),
          "Resolve actions first",
        );
        run("DELETE FROM sessions WHERE hero IN (?,?)", p.hero, q.hero);
        run("UPDATE players SET hero=NULL WHERE id=?", id);
        run("UPDATE players SET hero=? WHERE id=?", p.hero, q.id);
        run("UPDATE players SET hero=? WHERE id=?", q.hero, id);
        run("UPDATE heroes SET player=? WHERE id=?", q.name, p.hero);
        run("UPDATE heroes SET player=? WHERE id=?", p.name, q.hero);
      }
      g.event(
        "assignment",
        op + " player " + id + " " + (target || name || ""),
        -1,
      );
    });
  }
  return { list, join, manage, sync };
}
