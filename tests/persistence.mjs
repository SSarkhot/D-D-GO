import { test } from "node:test";
import assert from "node:assert/strict";
import { fork, execFileSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
test(
  "persistent launcher recovers a crash and respects an intentional stop",
  { timeout: 60000 },
  async () => {
    const table = "test" + randomUUID();
    const env = {
      ...process.env,
      TABLE: table,
      PORT: "4297",
      ENABLE_CODEX: "no",
      PHONE_LAN: "",
      PHONE_IP: "",
      LANTERN_IP: "127.0.0.1",
      TEST_TABLE: "",
    };
    const service = fork("launch.mjs", ["--manage", "--quiet"], { env });
    const ready = async () => {
      const controller = new AbortController();
      try {
        const result = await Promise.race([
          once(service, "message", { signal: controller.signal }),
          once(service, "exit", { signal: controller.signal }),
        ]);
        assert.ok(result[0]?.ready);
        return result[0].pid;
      } finally {
        controller.abort();
      }
    };
    const url = "http://127.0.0.1:4297/api/state?tv=1";
    let pid;
    try {
      pid = await ready();
      const file = "data/" + table + ".db";
      const db = new DatabaseSync(file);
      db.prepare("UPDATE campaign SET title=?").run("Recovered playtest");
      db.close();
      const restart = ready();
      process.kill(pid, "SIGKILL");
      const previous = pid;
      pid = await restart;
      assert.notEqual(previous, pid);
      assert.equal(
        (await (await fetch(url)).json()).title,
        "Recovered playtest",
      );
      const msg = execFileSync(process.execPath, ["launch.mjs", "--quiet"], {
        env,
        encoding: "utf8",
      });
      assert.match(msg, /already running/);
      const stopped = once(service, "exit");
      execFileSync(process.execPath, ["stop.mjs"], { env });
      assert.equal((await stopped)[0], 0);
      assert.ok(!fs.existsSync("data/run-" + table + ".json"));
    } finally {
      if (service.exitCode === null) {
        service.kill();
        if (pid)
          try {
            process.kill(pid);
          } catch {}
      }
    }
  },
);
