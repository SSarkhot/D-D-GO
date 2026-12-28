import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID, X509Certificate, createPrivateKey } from "node:crypto";
import express from "express";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import QRCode from "qrcode";
import { Server } from "socket.io";
import { openGame, hash, token, must } from "./game.ts";
import { importCharacter } from "./adapter.ts";
import { z } from "zod";
import { live } from "./live.ts";
const env = process.env;
const port = Number(env.PORT || 4173),
  bind = env.LANTERN_IP || "127.0.0.1",
  tls = bind !== "127.0.0.1";
must(
  /^(127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(
    bind,
  ),
  "Private IPv4 required",
);
const base = (tls ? "https" : "http") + "://" + bind + ":" + port;
const phone = env.PHONE_IP;
const lan = env.PHONE_LAN;
const mobile = phone && lan ? "https://" + lan + ":4174" : "";
const home = mobile && env.HOME_PLAY === "yes" && localPlayer(lan!);
const guestBase = home ? "http://" + lan + ":4175" : "";
let guestReady = false;
const guest = (r: http.IncomingMessage) =>
  !!guestBase && r.socket.localAddress === lan && r.socket.localPort === 4175;
import { localPlayer } from "./home.ts";
if (mobile)
  must(
    !tls &&
      /^10\.0\.0\.\d{1,3}$/.test(lan!) &&
      /^10\.0\.0\.\d{1,3}$/.test(phone!) &&
      phone !== lan,
  );
function allowed(r: http.IncomingMessage) {
  const remote = r.socket.localAddress === lan && !!mobile;
  const expected = guest(r) ? guestBase : remote ? mobile : base;
  return (
    (remote
      ? home
        ? localPlayer(r.socket.remoteAddress || "")
        : r.socket.remoteAddress === phone || r.socket.remoteAddress === lan
      : r.socket.localAddress === bind && r.socket.remoteAddress === bind) &&
    r.headers.host === new URL(expected).host &&
    (r.method === "POST" || r.headers.origin
      ? r.headers.origin === expected
      : true)
  );
}
const file = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,40}$/)
  .parse(env.TABLE || "lantern");
const path = "data/" + file + ".db";
// Reserve the host endpoint before opening SQLite or recovering interrupted turns.
const app = express();
const server = tls
  ? https.createServer(
      {
        key: fs.readFileSync("data/key.pem"),
        cert: fs.readFileSync("data/cert.pem"),
      },
      app,
    )
  : http.createServer(app);
await new Promise<void>((resolve, reject) => {
  server.once("error", reject);
  server.listen(port, bind, () => {
    server.off("error", reject);
    resolve();
  });
});
const seed = JSON.parse(fs.readFileSync(env.TEST_TABLE === "1" ? "demo.json" : "data/seed.json", "utf8"));
const g = openGame(
  path,
  file === "lantern" || env.TEST_TABLE === "1"
    ? seed
    : { title: file, scene: "", party: [] },
);
import { seats } from "./seats.ts";
const membership = seats(g);
const io = new Server(server, {
  allowRequest: (r, done) => done(null, allowed(r)),
  maxHttpBufferSize: 4096,
});
const secret = token(),
  cookie = "lantern_" + file;
const settings = {
  httpOnly: true,
  sameSite: "strict" as const,
  secure: tls,
  maxAge: 86400000,
};
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.set({
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy":
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
  });
  if (!allowed(req)) {
    res.sendStatus(403);
    return;
  }
  if (req.socket.localAddress === lan) {
    const ok =
      req.method === "GET"
        ? [
            "/",
            "/api/state",
            "/api/wait",
            "/lantern.svg",
            "/manifest.webmanifest",
            "/portraits",
            "/cover",
            "/arrival",
          ].includes(req.path) ||
          req.path.startsWith("/assets/") ||
          (guest(req) && req.path.startsWith("/identity/"))
        : req.method === "POST" &&
          (["/api/action", "/api/invitation", "/api/login"].includes(
            req.path,
          ) ||
            (!guest(req) && req.path === "/api/transcribe"));
    if (!ok || req.query.tv === "1") {
      res.sendStatus(403);
      return;
    }
  }
  next();
});
app.use(cookieParser(), express.json({ limit: "32kb" }));
app.use(
  "/api",
  rateLimit({
    limit: 360,
    windowMs: 60000,
    legacyHeaders: false,
    skip: (req) => req.method === "GET" && req.path === "/state",
    message: { error: "Too many requests. Wait a moment and try again." },
  }),
);
const cookieFor = (req: express.Request) =>
  guest(req) ? cookie + "_guest" : cookie;
const auth = (req: express.Request) => {
  const key = hash(req.cookies[cookieFor(req)] || "");
  const s = g.one(
    "SELECT * FROM sessions WHERE key=? AND expires>unixepoch() AND invite=0",
    key,
  );
  if (!s || (s.hero === -1 && req.socket.localAddress !== bind)) return;
  const seat = g.one("SELECT ip FROM guests WHERE key=?", key);
  if (guest(req) ? seat?.ip !== req.socket.remoteAddress : !!seat) return;
  if (s) g.run("UPDATE sessions SET last=unixepoch() WHERE key=?", key);
  return s?.hero as number | undefined;
};
function grant(res: express.Response, id: number) {
  const key = token();
  g.run(
    "INSERT INTO sessions VALUES(?,?,unixepoch()+86400,0,unixepoch())",
    hash(key),
    id,
  );
  res.cookie(cookie, key, { ...settings, secure: res.req.secure });
}
app.post(
  "/api/login",
  rateLimit({ limit: 12, windowMs: 60000 }),
  (req, res) => {
    const value = z.string().max(100).parse(req.body.token);
    if (value === secret && req.socket.remoteAddress === bind) {
      grant(res, -1);
    } else {
      must(/^[a-zA-Z0-9_-]{43}$/.test(value), "Invalid invitation");
      const { key, code } = membership.join(
        value,
        req.body,
        guest(req) ? req.socket.remoteAddress : undefined,
      );
      res.cookie(cookieFor(req), key, {
        ...settings,
        secure: req.secure,
        maxAge: guest(req) ? 28800000 : 2592000000,
      });
      res.json({ code });
      refresh();
      return;
    }
    res.json({ ok: true });
    refresh();
  },
);
app.post("/api/devices", (req, res) => {
  must(auth(req) === -1);
  membership.manage(req.body);
  refresh();
  res.json({ ok: true });
});
app.post(
  "/api/invitation",
  rateLimit({ limit: 36, windowMs: 60000 }),
  (req, res) => {
    const invite = z
      .string()
      .regex(/^[a-zA-Z0-9_-]{43}$/)
      .parse(req.body.token);
    const seat = g.one(
      "SELECT heroes.name FROM sessions JOIN heroes ON heroes.id=sessions.hero WHERE sessions.key=? AND invite=1 AND expires>unixepoch()",
      hash(guest(req) ? "guest:" + invite : invite),
    );
    must(
      seat,
      "This invitation has expired or was used. Ask your host for a fresh QR code.",
    );
    res.json({ name: seat.name, guest: guest(req) });
  },
);
app.get("/api/wait", (req, res) => {
  const d = g.one(
    "SELECT invite,code FROM sessions LEFT JOIN devices USING(key) WHERE key=? AND expires>unixepoch()",
    hash(req.cookies[cookieFor(req)] || ""),
  );
  res.json({
    code: d?.invite === 2 ? d.code : undefined,
    status: d?.invite === 0 ? "ready" : d?.invite === 2 ? "waiting" : "expired",
  });
});
g.run(
  "CREATE TABLE IF NOT EXISTS casting(id INTEGER PRIMARY KEY, body TEXT NOT NULL)",
);
app.post("/api/casting", (req, res) => {
  host(req);
  const config = z
    .object({
      narrator: z.enum(cast),
      dialogue: z.enum(cast),
      rules: z
        .array(
          z
            .object({
              kind: z.enum(["type", "name"]),
              label: z
                .string()
                .trim()
                .min(1)
                .max(60)
                .regex(/[\p{L}\p{N}]/u),
              voice: z.enum(cast),
            })
            .strict(),
        )
        .max(100),
    })
    .strict()
    .parse(req.body);
  const revision = randomUUID();
  g.run(
    "INSERT OR REPLACE INTO casting VALUES(1,?)",
    JSON.stringify({ ...config, revision }),
  );
  res.json({ revision });
  refresh();
});
app.get(
  "/api/state",
  rateLimit({
    windowMs: 60000,
    limit: 360,
    legacyHeaders: false,
    message: { error: "Too many refreshes. Reconnecting shortly." },
  }),
  (req, res) => {
    const actor = req.query.tv === "1" ? 0 : auth(req);
    if (actor === undefined) {
      res.sendStatus(401);
      return;
    }
    const view = g.view(actor, String(req.query.q || "").slice(0, 100));
    const stored = actor <= 0 && g.one("SELECT body FROM casting WHERE id=1");
    const config = stored ? JSON.parse(stored.body) : null;
    const current = view.log.find(
      (e) =>
        e.scope === 0 && ["scene", "answer", "recap", "check"].includes(e.kind),
    );
    res.json({
      ...view,
      ...(actor > 0
        ? {
            draftScope: hash(
              "draft:" + file + ":" + req.cookies[cookieFor(req)],
            ).slice(0, 24),
          }
        : {}),
      ...(config
        ? {
            casting: {
              ...config,
              rules: actor === -1 ? config.rules : [],
              parts: lines(current?.body || "", config.rules).map(
                (c) => c.assigned,
              ),
            },
          }
        : {}),
      ...(actor === -1
        ? {
            players: membership.list(),
            guestReady,
            identity: guestReady ? identity : undefined,
            base: mobileReady ? mobile : base,
            persistence: {
              lastBackup,
              backupError,
              supervised: env.LANTERN_SUPERVISED === "1",
              lastEvent: g.one("SELECT max(at) AS at FROM events").at,
            },
            voice: voiceReady(),
            ai: env.ENABLE_CODEX === "yes",
            dm: dm.state(),
            lan: tls || mobileReady,
          }
        : {}),
    });
  },
);
let mobileIO: Server | undefined;
let guestIO: Server | undefined;
const refresh = () => {
  dirty = true;
  io.emit("refresh");
  mobileIO?.emit("refresh");
  guestIO?.emit("refresh");
};
app.post("/api/action", async (req, res) => {
  const actor = auth(req);
  must(actor !== undefined);
  const quick = req.body.op === "invite" && req.body.n === 1;
  if (quick) must(guestReady, "Guest access is unavailable");
  const result: any = g.act(actor, req.body);
  if (req.body.op === "add") membership.sync();
  refresh();
  if (result.invite) {
    const link =
      (quick ? guestBase : mobileReady ? mobile : base) +
      "/#join-" +
      result.invite;
    res.json({
      quick,
      link,
      qr: await QRCode.toDataURL(link, { margin: 2, width: 300 }),
    });
    return;
  }
  res.json(result);
});
const host = (req: express.Request) => must(auth(req) === -1, "Host only");
app.post(
  "/api/import",
  express.raw({ type: "application/pdf", limit: "3mb" }),
  async (req, res) => {
    host(req);
    const hero = await importCharacter(req.body);
    const { name } = hero;
    must(
      !g.one("SELECT id FROM heroes WHERE lower(name)=lower(?)", name),
      "Existing hero protected",
    );
    g.tx(() => {
      g.add(hero);
      g.event("import", name, -1);
      membership.sync();
    });
    refresh();
    res.json({ ok: true });
  },
);
const cli = "data/voice/Release/whisper-cli.exe";
const voiceReady = () =>
  fs.existsSync(cli) && fs.existsSync("data/voice/tiny.bin");
const busy = new Set<number>();
app.post(
  "/api/transcribe",
  rateLimit({ limit: 20, windowMs: 60000 }),
  express.raw({ type: "audio/wav", limit: "1mb" }),
  async (req, res) => {
    const actor = auth(req);
    must(
      actor && actor > 0 && voiceReady() && !busy.has(actor) && busy.size < 4,
      "Speech unavailable",
    );
    const b = req.body;
    must(
      Buffer.isBuffer(b) &&
        b.length > 44 &&
        b.toString("ascii", 0, 4) === "RIFF" &&
        b.toString("ascii", 8, 16) === "WAVEfmt " &&
        b.readUInt32LE(24) === 16000 &&
        b.readUInt16LE(22) === 1,
    );
    const audio = "data/voice/" + randomUUID() + ".wav",
      start = Date.now();
    busy.add(actor);
    try {
      fs.writeFileSync(audio, b, { flag: "wx" });
      await promisify(execFile)(
        cli,
        ["-m", "data/voice/tiny.bin", "-f", audio, "-otxt", "-t", "3", "-ng"],
        { timeout: 60000, windowsHide: true },
      );
      const text = fs.readFileSync(audio + ".txt", "utf8").trim();
      must(auth(req) === actor && text);
      g.run(
        "INSERT INTO usage(ms,metrics) VALUES(?,?)",
        Date.now() - start,
        '{"service":"speech"}',
      );
      res.json({ text });
    } finally {
      busy.delete(actor);
      for (const p of [audio, audio + ".txt"]) fs.rmSync(p, { force: true });
    }
  },
);
g.run(
  "CREATE TABLE IF NOT EXISTS preferences(key TEXT PRIMARY KEY,value TEXT NOT NULL)",
);
const dm = live(
  g,
  refresh,
  undefined,
  env.ENABLE_CODEX === "yes" &&
    (g.one("SELECT value FROM preferences WHERE key='auto'")?.value ??
      env.AUTO_DM) === "yes",
  Number(env.AI_LIMIT || 20),
);
if (env.ENABLE_CODEX === "yes") setInterval(() => void dm.tick(), 1000).unref();
app.post("/api/dm", (req, res) => {
  host(req);
  must(env.ENABLE_CODEX === "yes");
  const input = z
    .object({ on: z.boolean(), retry: z.int().positive().optional() })
    .parse(req.body);
  dm.configure(input.on, input.retry);
  g.run(
    "INSERT OR REPLACE INTO preferences VALUES('auto',?)",
    input.on ? "yes" : "no",
  );
  res.json({ ok: true });
});
let lastBackup = 0,
  backupError = false,
  dirty = true,
  mobileReady = false;
function backup() {
  fs.mkdirSync("data/backups", { recursive: true });
  const name = file + "-" + Date.now() + ".db";
  g.run("VACUUM INTO ?", "data/backups/" + name);
  lastBackup = Date.now();
  backupError = false;
  dirty = false;
  return name;
}
const stopKey = token(),
  reopenKey = token();
function openHost() {
  execFile(
    "rundll32.exe",
    ["url.dll,FileProtocolHandler", base + "/host#" + secret],
    { windowsHide: true },
  );
}
app.post("/api/reopen", (req, res) => {
  must(
    req.socket.remoteAddress === bind &&
      req.body.reopenKey === reopenKey &&
      env.TEST_TABLE !== "1",
  );
  openHost();
  res.json({ ok: true });
});
app.post("/api/stop", (req, res) => {
  if (!(req.socket.remoteAddress === bind && req.body?.stopKey === stopKey))
    host(req);
  backup();
  res.json({ ok: true });
  setTimeout(close, 250);
});
import { adventures } from "./adventures.ts";
adventures(app, g, host, refresh, backup);
app.post("/api/backup", (req, res) => {
  host(req);
  res.json({ body: backup() });
});
app.get("/portraits", (_, res) =>
  res.sendFile("public/lantern.svg", { root: process.cwd() }),
);
app.get("/arrival", (_, res) =>
  res.sendFile("public/lantern.svg", { root: process.cwd() }),
);
import { render } from "./kokoro.ts";
import { lines, cast, samples } from "./speakers.ts";
app.post(
  "/api/audition",
  rateLimit({ limit: 50, windowMs: 60000 }),
  async (req, res) => {
    must(req.socket.remoteAddress === bind, "Local display only");
    const { voice, sample } = z
      .object({
        voice: z.enum(cast),
        sample: z.enum(["suspense", "battle", "dialogue", "ferryman"]),
      })
      .strict()
      .parse(req.body);
    if (sample === "ferryman") {
      const clip = new Map([
        ["qwen_moorland", "moorland"],
        ["pocket_anna", "anna"],
        ["pocket_michael", "michael"],
        ["bm_fable", "bm_fable"],
        ["bf_isabella", "bf_isabella"],
      ]).get(voice);
      must(clip, "Unknown preview");
      if (!fs.existsSync("data/audition/" + clip + ".wav")) {
        res.type("audio/wav").send(await render(samples.ferryman, voice));
        return;
      }
      res.sendFile("data/audition/" + clip + ".wav", { root: process.cwd() });
      return;
    }
    res.type("audio/wav").send(await render(samples[sample], voice));
  },
);
app.post(
  "/api/kokoro",
  rateLimit({ limit: 80, windowMs: 60000 }),
  async (req, res) => {
    must(req.socket.remoteAddress === bind, "Local display only");
    const { event, index, voice } = z
      .object({
        event: z.int().positive(),
        index: z.int().min(0).max(150),
        voice: z.enum(cast),
      })
      .strict()
      .parse(req.body);
    const e = g.one(
      "SELECT body FROM events WHERE id=? AND scope=0 AND kind IN ('scene','answer','recap','check')",
      event,
    );
    must(e, "No public narration");
    const part = lines(e.body)[index];
    must(part, "Unknown line");
    const wav = await render(part.speech, voice);
    res.type("audio/wav").send(wav);
  },
);
let identity:
  { name: string; fingerprint: string; expires: string } | undefined;
let ticket = "",
  expires = 0;
const caFile = "data/lantern-ca.crt";
const root = home ? new X509Certificate(fs.readFileSync(caFile)) : undefined;
if (root) {
  const leaf = new X509Certificate(fs.readFileSync("data/cert.pem"));
  must(
    root.ca &&
      root.verify(root.publicKey) &&
      leaf.verify(root.publicKey) &&
      leaf.checkIP(lan!) &&
      leaf.checkPrivateKey(createPrivateKey(fs.readFileSync("data/key.pem"))),
    "Check Lantern certificate identity",
  );
  identity = {
    name: root.subject.replace(/^CN=/, ""),
    fingerprint: root.fingerprint256,
    expires: root.validTo,
  };
}
app.post("/api/identity", async (req, res) => {
  host(req);
  must(
    guestReady && identity && Date.parse(identity.expires) > Date.now(),
    "Certificate setup unavailable",
  );
  ticket = token();
  expires = Date.now() + 300000;
  res.json({
    link: guestBase + "/identity/" + ticket,
    qr: await QRCode.toDataURL(guestBase + "/identity/" + ticket, {
      width: 300,
      margin: 3,
    }),
  });
});
app.get("/identity/:id", (req, res) => {
  must(
    guest(req) && ticket === req.params.id && Date.now() < expires && identity,
    "Setup expired. Ask the host for a new code.",
  );
  const name = identity.name.replace(/[^a-zA-Z0-9. -]/g, "");
  res
    .type("html")
    .send(
      `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Lantern · Verify voice setup</title><link rel="stylesheet" href="/identity/style/app.css"><main><img src="/lantern.svg" width="54" alt=""><p>LANTERN · LOCAL TABLE</p><h1>Verify voice setup</h1><p>Optional root certificate for a trusted microphone connection. For text and dice, ask for a guest QR instead.</p><h2>${name}</h2><p>Expires ${identity.expires}</p><h3>SHA-256 fingerprint</h3><code>${identity.fingerprint}</code><p>Compare the downloaded certificate’s full fingerprint in your device’s details with the host PC before trusting it. Anyone can copy this page. If you cannot verify it, stop here.</p><p>You’re installing a root authority. Only proceed if you trust the host. Never install a VPN or device management profile for Lantern.</p><a href="/identity/${ticket}/Lantern-Local-Voice.crt">Download Lantern certificate</a></main></html>`,
    );
});
app.get("/identity/style/app.css", (_, res) =>
  res
    .type("css")
    .send(
      "body{background:#19171b;color:#ffedd6;font:17px/1.5 system-ui}main{max-width:510px;margin:auto;padding:24px}h1,h2{font-family:Georgia}code{overflow-wrap:anywhere;color:#f5ca87}a{display:block;background:#efcb90;color:#251e17;padding:16px;border-radius:8px;text-align:center}",
    ),
);
app.get("/identity/:id/Lantern-Local-Voice.crt", (req, res) => {
  must(
    guest(req) && root && req.params.id === ticket && Date.now() < expires,
    "Certificate link expired",
  );
  ticket = "";
  res
    .set({
      "Content-Type": "application/x-x509-ca-cert",
      "Content-Disposition": 'attachment; filename="Lantern-Local-Voice.crt"',
    })
    .send(root.raw);
});
app.get("/cover", (_, res) =>
  res.sendFile("public/lantern.svg", { root: process.cwd() }),
);
app.use(express.static("dist"));
app.get(["/host", "/tv", "/"], (_, res) =>
  res.sendFile("dist/index.html", { root: process.cwd() }),
);
app.use(((err, req, res, next) => {
  res.status(400).json({
    error:
      err instanceof Error &&
      err.constructor === Error &&
      err.message.length < 90
        ? err.message
        : "Unable to complete request",
  });
}) as express.ErrorRequestHandler);
function autosave() {
  if (!dirty) return;
  try {
    fs.mkdirSync("data/backups", { recursive: true });
    const stamp = Date.now();
    const slot = Array.from({ length: 12 }, (_, i) => i)
      .map((i) => ({
        i,
        time:
          fs.statSync("data/backups/" + file + "-auto-" + i + ".db", {
            throwIfNoEntry: false,
          })?.mtimeMs ?? 0,
      }))
      .sort((a, b) => a.time - b.time)[0].i;
    const dest = "data/backups/" + file + "-auto-" + slot + ".db";
    const temp = dest + "." + randomUUID() + ".tmp";
    try {
      g.run("VACUUM INTO ?", temp);
      fs.renameSync(temp, dest);
    } finally {
      fs.rmSync(temp, { force: true });
    }
    lastBackup = stamp;
    dirty = false;
    backupError = false;
  } catch {
    backupError = true;
    console.error("Automatic backup failed. Check storage in Settings.");
  }
}
autosave();
const timer = setInterval(autosave, 900000);
if (mobile) {
  const remote = https.createServer(
    {
      key: fs.readFileSync("data/key.pem"),
      cert: fs.readFileSync("data/cert.pem"),
    },
    app,
  );
  mobileIO = new Server(remote, {
    allowRequest: (r, done) => done(null, allowed(r)),
    maxHttpBufferSize: 4096,
  });
  remote.on("error", () => {
    mobileReady = false;
    console.error(
      "Phone listener unavailable. Retrying on the configured LAN address.",
    );
    setTimeout(() => {
      if (!remote.listening) remote.listen(4174, lan);
    }, 30000).unref();
  });
  remote.on("listening", () => {
    mobileReady = true;
    io.emit("refresh");
  });
  remote.listen(4174, lan);
  if (home) {
    const guests = http.createServer(app);
    guestIO = new Server(guests, {
      allowRequest: (r, done) => done(null, allowed(r)),
      maxHttpBufferSize: 4096,
    });
    guests.on("error", () => {
      guestReady = false;
      setTimeout(() => {
        if (!guests.listening) guests.listen(4175, lan);
      }, 30000).unref();
    });
    guests.on("listening", () => {
      guestReady = true;
      io.emit("refresh");
    });
    guests.listen(4175, lan);
  }
}
{
  const url = base + "/host#" + secret;
  console.log("Table available at " + base);
  if (env.TEST_TABLE === "1") process.send?.(url);
  else {
    fs.writeFileSync(
      "data/run-" + file + ".json",
      JSON.stringify({ base, stopKey, reopenKey }),
      { mode: 0o600 },
    );
    console.log("To stop, use Settings in the dashboard.");
    if (env.LANTERN_QUIET !== "1") openHost();
    process.send?.("ready");
  }
}
function close() {
  autosave();
  if (env.TEST_TABLE !== "1")
    fs.rmSync("data/run-" + file + ".json", { force: true });
  clearInterval(timer);
  io.close();
  server.close();
  g.db.close();
  process.exit(0);
}
process.once("SIGINT", close);
process.once("SIGTERM", close);
