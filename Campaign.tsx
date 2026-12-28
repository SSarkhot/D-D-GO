import React, { useEffect, useRef, useState } from "react";
type Book = { id: number; title: string; count: number; blank: number };
type Chapter = { id: number; heading: string; page: number };
type Draft = Chapter & {
  book: number;
  source: string;
  reference: string;
  opening: string;
};
async function api(path = "", body?: File | object) {
  const file = body instanceof File;
  const r = await fetch(
    "/api/adventures" + path,
    body
      ? {
          method: "POST",
          headers: {
            "Content-Type": file
              ? "application/octet-stream"
              : "application/json",
          },
          body: file ? body : JSON.stringify(body),
        }
      : {},
  );
  if (r.status === 413) throw Error("Maximum adventure size is 64 MB.");
  const json = await r.json();
  if (!r.ok) throw Error(json.error || "Cannot read this adventure.");
  return json;
}
export function Campaign({ refresh }: { refresh: () => Promise<void> }) {
  const [books, list] = useState<Book[]>([]),
    [chapters, outline] = useState<Chapter[]>([]),
    [draft, edit] = useState<Draft>(),
    [title, rename] = useState(""),
    [place, locate] = useState(""),
    [busy, working] = useState(false),
    [message, notify] = useState(""),
    [active, mark] = useState(0),
    [filter, search] = useState("");
  const uid = useRef(crypto.randomUUID());
  const file = useRef<HTMLInputElement>(null);
  const selected = books.find((b) => b.id === draft?.book);
  async function run(fn: () => Promise<void>) {
    working(true);
    notify("");
    try {
      await fn();
    } catch (e: any) {
      notify(e.message);
    } finally {
      working(false);
    }
  }
  async function choose(b: Book, scene?: number) {
    const r = await api("/" + b.id + (scene ? "?scene=" + scene : ""));
    outline(r.chapters);
    edit(r.selected);
    locate(r.selected.heading);
    rename(b.title);
    uid.current = crypto.randomUUID();
  }
  async function sync(book?: number) {
    const r = await api();
    list(r.books);
    mark(r.active?.chapter || 0);
    const b =
      r.books.find((b: Book) => b.id === (book || r.active?.book)) ||
      r.books[0];
    if (b)
      await choose(b, r.active?.book === b.id ? r.active.chapter : undefined);
  }
  useEffect(() => {
    void run(() => sync());
  }, []);
  function importFile(f?: File) {
    if (!f || busy) return;
    if (!/\.(pdf|md|markdown|txt)$/i.test(f.name)) {
      notify(
        "Choose an extracted PDF, Markdown or text file. Archives cannot be read directly.",
      );
      return;
    }
    if (f.size > 64 * 1024 * 1024 || !f.size) {
      notify("Choose a nonempty file up to 64 MB.");
      return;
    }
    void run(async () => {
      const r = await api("?name=" + encodeURIComponent(f.name), f);
      await sync(r.id);
      search("");
      notify("Private preview ready. The current game has not changed.");
    });
  }
  async function publish() {
    if (
      !draft ||
      !confirm(
        "Show this opening on the TV and players’ phones? Lantern will back up the current game and keep the party, inventory, quests and journal.",
      )
    )
      return;
    await run(async () => {
      await api("/start", {
        book: draft.book,
        scene: draft.id,
        title,
        location: place,
        opening: draft.opening,
        reference: draft.reference,
        uid: uid.current,
      });
      mark(draft.id);
      uid.current = crypto.randomUUID();
      await refresh();
      notify(
        "Scene is live. Your previous state is saved under Settings → Recovery.",
      );
    });
  }
  return (
    <section className="adventure">
      <small>Host only · saved with this table</small>
      <h2>Campaign</h2>
      <div
        className="drop"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          importFile(e.dataTransfer.files[0]);
        }}
      >
        <input
          hidden
          type="file"
          ref={file}
          aria-label="Adventure file"
          accept=".pdf,.md,.markdown,.txt"
          onChange={(e) => {
            importFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <button
          className="primary"
          disabled={busy}
          onClick={() => file.current?.click()}
        >
          Import campaign
        </button>
        <span> or drop a PDF, Markdown or text file here · 64 MB max</span>
      </div>
      <p>
        Lantern reads the file on this PC. Only the opening and scene facts you
        approve can enter the live DM’s adventure context.
      </p>
      <div role="status">{busy ? "Reading the table…" : message}</div>
      {draft && selected && (
        <fieldset disabled={busy}>
          <div className="bookgrid">
            <div>
              <label>
                Adventure
                <select
                  value={selected.id}
                  onChange={(e) => {
                    const b = books.find((x) => x.id === +e.target.value);
                    if (b) void run(() => choose(b));
                  }}
                >
                  {books.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title}
                    </option>
                  ))}
                </select>
              </label>
              <h3>{chapters.length} scenes</h3>
              {!!selected.blank && (
                <p>
                  {selected.blank} pages had no extractable text. Check the
                  original before play.
                </p>
              )}
              <input
                type="search"
                aria-label="Find scene"
                placeholder="Find a scene"
                value={filter}
                onChange={(e) => search(e.target.value)}
              />
              <div className="outline">
                {chapters
                  .filter((c) =>
                    c.heading.toLowerCase().includes(filter.toLowerCase()),
                  )
                  .map((c) => (
                    <button
                      key={c.id}
                      className={draft.id === c.id ? "chosen" : ""}
                      onClick={() => run(() => choose(selected, c.id))}
                    >
                      {c.id === active ? "● Live · " : ""}
                      {c.heading} · p. {c.page}
                    </button>
                  ))}
              </div>
            </div>
            <div>
              <small>Review before sharing · page {draft.page}</small>
              <label>
                Campaign title
                <input
                  maxLength={140}
                  value={title}
                  onChange={(e) => rename(e.target.value)}
                />
              </label>
              <label>
                Public location
                <input
                  maxLength={150}
                  value={place}
                  onChange={(e) => locate(e.target.value)}
                />
              </label>
              <details open>
                <summary>Original scene · only you can see this</summary>
                <p className="source">{draft.source}</p>
              </details>
              <label>
                Opening for players and TV
                <textarea
                  maxLength={3000}
                  placeholder="Write the opening or copy a safe passage from the scene."
                  value={draft.opening}
                  onChange={(e) => edit({ ...draft, opening: e.target.value })}
                />
              </label>
              <label>
                Scene facts for the live DM
                <textarea
                  maxLength={2000}
                  placeholder="Add relevant people, goals and encounters. Keep undiscovered secrets out."
                  value={draft.reference}
                  onChange={(e) =>
                    edit({ ...draft, reference: e.target.value })
                  }
                />
              </label>
              <p>
                Review both fields for spoilers. Scene facts go to OpenAI with
                actions and may influence public narration. The original text
                stays private.
              </p>
              <button
                className="primary"
                disabled={
                  !title.trim() || !place.trim() || !draft.opening.trim()
                }
                onClick={publish}
              >
                {active === draft.id ? "Republish scene" : "Start this scene"}
              </button>
            </div>
          </div>
        </fieldset>
      )}
    </section>
  );
}
