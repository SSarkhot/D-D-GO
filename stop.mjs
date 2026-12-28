import fs from "node:fs";
import http from "node:http";
import https from "node:https";
const table = process.env.TABLE || "lantern";
if (!/^[\w-]{1,40}$/.test(table)) throw Error("Invalid table");
const { base, stopKey } = JSON.parse(
  fs.readFileSync("data/run-" + table + ".json", "utf8"),
);
if (
  !/^http:\/\/127\.0\.0\.1:\d+$/.test(base) &&
  !/^https:\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)[\d.]+:\d+$/.test(
    base,
  )
)
  throw Error("Invalid local address");
const tls = base.startsWith("https:");
const r = (tls ? https : http).request(
  base + "/api/stop",
  {
    method: "POST",
    headers: { Origin: base, "Content-Type": "application/json" },
    ...(tls ? { ca: fs.readFileSync("data/lantern-ca.crt") } : {}),
  },
  (res) => {
    if (res.statusCode !== 200) throw Error("Could not stop table");
    console.log("Backed up and stopped.");
  },
);
r.end(JSON.stringify({ stopKey }));
