import { Worker } from "node:worker_threads";
import { z } from "zod";
import { must, type openGame } from "./game.ts";
import { createHash, randomUUID } from "node:crypto";
import express from "express";
type Game = ReturnType<typeof openGame>;
export async function parseAdventure(bytes: Buffer, name: string) {
  must(
    bytes.length > 0 && bytes.length <= 64 * 1024 * 1024,
    "Choose a nonempty file up to 64 MB.",
  );
  must(
    /^[^\\/\x00-\x1f]{1,180}\.(pdf|txt|md|markdown)$/i.test(name),
    "Extract an adventure PDF, Markdown or text file first.",
  );
  const worker = new Worker(new URL("./adventure-reader.ts", import.meta.url), {
    workerData: { bytes, name },
    resourceLimits: { maxOldGenerationSizeMb: 512 },
  });
  let timer: NodeJS.Timeout | undefined;
  try {
    return await new Promise<{
      title: string;
      blank: number;
      scenes: {
        heading: string;
        page: number;
        source: string;
        opening: string;
        reference: string;
      }[];
    }>((resolve, reject) => {
      timer = setTimeout(
        () => reject(Error("Reading timed out. Try a smaller chapter.")),
        90000,
      );
      worker.once("message", (m) =>
        m.error ? reject(Error(m.error)) : resolve(m.result),
      );
      worker.once("error", () => reject(Error("Could not process adventure.")));
      worker.once("exit", () => reject(Error("Adventure reader stopped.")));
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}
export function adventures(
  app: express.Express,
  g: Game,
  host: (r: express.Request) => void,
  refresh: () => void,
  backup: () => string,
) {
  const { one, run, all, tx } = g;
  const id = z.coerce.number().int().positive();
  let reading = false;
  app.use("/api/adventures", (req, res, next) => {
    host(req);
    next();
  });
  app.get("/api/adventures", (req, res) => {
    res.json({
      books: all(
        "SELECT id,title,blank,(SELECT count(*) FROM chapters WHERE book=books.id) count FROM books ORDER BY id DESC",
      ),
      active: one("SELECT * FROM reading") || null,
    });
  });
  app.post(
    "/api/adventures",
    express.raw({ type: "application/octet-stream", limit: "64mb" }),
    async (req, res) => {
      must(!reading, "Another adventure is being read.");
      must(Buffer.isBuffer(req.body), "Select an adventure file.");
      const digest = createHash("sha256").update(req.body).digest("hex");
      const old = one("SELECT id FROM books WHERE digest=?", digest);
      if (old) {
        res.json(old);
        return;
      }
      reading = true;
      try {
        const book = await parseAdventure(
          req.body,
          z.string().parse(req.query.name),
        );
        host(req);
        const key = tx(() => {
          const key = Number(
            run(
              "INSERT INTO books(title,digest,blank) VALUES(?,?,?)",
              book.title,
              digest,
              book.blank,
            ).lastInsertRowid,
          );
          const put = g.db.prepare(
            "INSERT INTO chapters(book,heading,page,source,opening,reference) VALUES(?,?,?,?,?,?)",
          );
          for (const s of book.scenes)
            put.run(key, s.heading, s.page, s.source, s.opening, s.reference);
          g.event("import", "Adventure imported · " + book.title, -1);
          return key;
        });
        res.json({ id: key });
      } finally {
        reading = false;
      }
    },
  );
  app.get("/api/adventures/:book", (req, res) => {
    const book = id.parse(req.params.book);
    const chapters = all(
      "SELECT id,heading,page FROM chapters WHERE book=? ORDER BY id",
      book,
    );
    must(chapters.length);
    const selected = one(
      "SELECT * FROM chapters WHERE book=? AND id=?",
      book,
      id.parse(req.query.scene || chapters[0].id),
    );
    must(selected);
    res.json({ chapters, selected });
  });
  app.post("/api/adventures/start", (req, res) => {
    const a = z
      .object({
        book: id,
        scene: id,
        title: z.string().trim().min(1).max(140),
        location: z.string().trim().min(1).max(150),
        opening: z.string().trim().min(1).max(3000),
        reference: z.string().trim().max(2000),
        uid: z.uuid(),
      })
      .parse(req.body);
    if (one("SELECT id FROM events WHERE uid=?", a.uid)) {
      res.json({ ok: true });
      return;
    }
    must(one("SELECT 1 FROM chapters WHERE book=? AND id=?", a.book, a.scene));
    must(
      !one("SELECT id FROM actions WHERE status='pending'") &&
        !one("SELECT 1 FROM combat"),
      "Resolve pending actions and end combat before switching scenes.",
    );
    backup();
    tx(() => {
      g.act(-1, { op: "checkpoint", id: randomUUID() }, true);
      const prev = one("SELECT * FROM reading");
      run("UPDATE books SET title=? WHERE id=?", a.title, a.book);
      run(
        "UPDATE chapters SET opening=?,reference=? WHERE id=?",
        a.opening,
        a.reference,
        a.scene,
      );
      run("UPDATE campaign SET title=?,scene=?", a.title, a.opening);
      run("UPDATE display SET location=?,mode='Exploration'", a.location);
      const first = g.event("scene", a.opening, 0, -1, a.uid);
      run(
        "INSERT OR REPLACE INTO reading(id,book,chapter,boundary,reference) VALUES(1,?,?,?,?)",
        a.book,
        a.scene,
        prev?.book === a.book ? prev.boundary : first,
        a.reference,
      );
    });
    refresh();
    res.json({ ok: true });
  });
}
