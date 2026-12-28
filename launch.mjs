import { fork } from "node:child_process";
import fs from "node:fs";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import http from "node:http";
import https from "node:https";

const table = process.env.TABLE || "lantern";
if (!/^[\w-]{1,40}$/.test(table)) throw Error("Invalid table name");
const running = "data/run-" + table + ".json";
const quiet = process.argv.includes("--quiet");
const log = "data/" + table + "-service.log";
async function reopen() {
  if (!fs.existsSync(running)) return false;
  const { base, reopenKey } = JSON.parse(fs.readFileSync(running, "utf8"));
  const address = process.env.LANTERN_IP || "127.0.0.1";
  const tls = address !== "127.0.0.1";
  if (
    base !==
    (tls ? "https" : "http") +
      "://" +
      address +
      ":" +
      (process.env.PORT || 4173)
  )
    return false;
  return new Promise((resolve, reject) => {
    const request = (tls ? https : http).request(
      base + (quiet ? "/api/state?tv=1" : "/api/reopen"),
      {
        method: quiet ? "GET" : "POST",
        headers: { Origin: base, "Content-Type": "application/json" },
        ...(tls ? { ca: fs.readFileSync("data/lantern-ca.crt") } : {}),
      },
      (res) => {
        res.resume();
        if (res.statusCode === 200) resolve(true);
        else
          reject(
            Error(
              "Another process is on the table port. Stop it before opening Lantern.",
            ),
          );
      },
    );
    request.on("error", (e) =>
      e.code === "ECONNREFUSED" ? resolve(false) : reject(e),
    );
    request.setTimeout(10000, () =>
      request.destroy(Error("The table did not respond.")),
    );
    request.end(quiet ? undefined : JSON.stringify({ reopenKey }));
  });
}
async function manage() {
  let retries = 0,
    started = false;
  while (true) {
    const time = Date.now();
    const child = fork("server.ts", [], {
      windowsHide: true,
      execArgv: [],
      env: {
        ...process.env,
        LANTERN_SUPERVISED: "1",
        LANTERN_QUIET: started || quiet ? "1" : "0",
      },
    });
    child.on("message", (msg) => {
      if (msg !== "ready" && !process.env.TEST_TABLE) return;
      if (process.connected) process.send?.({ ready: true, pid: child.pid });
      started = true;
    });
    const [code] = await once(child, "exit");
    if (code === 0) return;
    if (!started) {
      process.exitCode = 1;
      return;
    }
    if (Date.now() - time > 60000) retries = 0;
    if (++retries > 3) {
      process.exitCode = 1;
      return;
    }
    console.error(
      new Date().toISOString(),
      "Unexpected server exit. Restart attempt",
      retries,
    );
    await wait(1000 * retries);
  }
}
if (process.argv.includes("--manage")) {
  await manage();
} else if (await reopen()) {
  console.log("Lantern is already running.");
} else {
  const handle = fs.openSync(log, "a");
  const proc = fork(
    fileURLToPath(import.meta.url),
    ["--manage", ...(quiet ? ["--quiet"] : [])],
    {
      detached: true,
      windowsHide: true,
      execArgv: [],
      stdio: ["ignore", handle, handle, "ipc"],
    },
  );
  fs.closeSync(handle);
  const result = await Promise.race([
    once(proc, "message"),
    once(proc, "exit"),
  ]);
  if (!result[0]?.ready) throw Error("Lantern could not start. Check " + log);
  proc.disconnect();
  proc.unref();
  console.log("Lantern is running. Use Settings to stop the table.");
}
