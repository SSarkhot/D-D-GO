import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
const [cmd, name] = process.argv.slice(2);
const table = process.env.TABLE || "lantern";
if (!/^[\w-]{1,40}$/.test(table)) throw Error("Invalid table");
const file = "data/" + table + ".db";
fs.mkdirSync("data/backups", { recursive: true });
if (cmd === "restore") {
  if (
    !name ||
    path.basename(name) !== name ||
    !name.startsWith(table + "-") ||
    !name.endsWith(".db")
  )
    throw Error("Select backup filename for this table");
  const source = "data/backups/" + name;
  const copy = new DatabaseSync(source, { readOnly: true });
  if (
    copy.prepare("PRAGMA integrity_check").get().integrity_check !== "ok" ||
    copy.prepare("PRAGMA foreign_key_check").all().length ||
    !copy.prepare("SELECT title FROM campaign").get()
  )
    throw Error("Invalid backup");
  const dest = "data/" + table + "-recovered-" + Date.now() + ".db";
  copy.prepare("VACUUM INTO ?").run(dest);
  copy.close();
  const restored = new DatabaseSync(dest);
  restored.exec(
    "DELETE FROM sessions; UPDATE proposals SET status='expired' WHERE status='pending';",
  );
  restored
    .prepare(
      "INSERT INTO events(uid,actor,scope,kind,body,payload) VALUES(?,-1,-1,'recovery',?,'{}')",
    )
    .run(crypto.randomUUID(), name);
  restored.close();
  console.log(
    "Original untouched. To open the restored copy launch start.bat " +
      path.basename(dest, ".db"),
  );
} else if (cmd === "backup") {
  const db = new DatabaseSync(file, { readOnly: true });
  const dest = "data/backups/" + table + "-" + Date.now() + ".db";
  db.prepare("VACUUM INTO ?").run(dest);
  db.close();
  console.log(dest);
} else throw Error("Use backup or restore");
