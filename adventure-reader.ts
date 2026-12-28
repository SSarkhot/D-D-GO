import { parentPort, workerData } from "node:worker_threads";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
type Line = { text: string; page: number };
export function structure(lines: Line[], fallback: string) {
  let title = fallback,
    heading = "",
    page = 1,
    body: string[] = [];
  const scenes: {
    heading: string;
    page: number;
    source: string;
    opening: string;
    reference: string;
  }[] = [];
  function flush() {
    const source = body.join("\n").trim();
    body = [];
    if (!source) return;
    const publicText: string[] = [],
      facts: string[] = [],
      prose: string[] = [];
    let quote = false,
      secret = false;
    for (const line of source.split("\n")) {
      const s = line.replace(/\*\*/g, "").trim();
      if (
        /^(?:dm|gm|secret|hidden|spoiler|for the dm|referee|treasure|trap)\b/i.test(
          s,
        )
      ) {
        secret = true;
        quote = false;
        continue;
      }
      const marker =
        /^(?:read[- ]aloud|boxed text|narration|player text)\s*[:—-]\s*(.*)$/i.exec(
          s,
        );
      if (marker) {
        secret = false;
        quote = !marker[1];
        if (marker[1]) publicText.push(marker[1]);
        continue;
      }
      if (secret) continue;
      if (
        /^(?:npc|location|objective|quest|encounter|setting|goal|hook|hazard)s?\s*:/i.test(
          s,
        )
      ) {
        facts.push(s);
        quote = false;
        continue;
      }
      if (!s) {
        quote = false;
        continue;
      }
      if (quote || s.startsWith(">")) publicText.push(s.replace(/^>\s*/, ""));
      else prose.push(s);
    }
    const intro = source
      .split(/\n\s*\n/)[0]
      .replace(/\s+/g, " ")
      .trim();
    const opening =
      publicText.join(" ") ||
      (!/\b(?:DM|GM|secret|hidden|spoiler|treasure|trap|DC\s*\d+)\b/i.test(
        intro,
      )
        ? intro
        : "");
    if (!facts.length) {
      const sentences = prose.join(" ").match(/[^.!?]+[.!?]+/g) || [];
      for (const sentence of sentences) {
        const s = sentence.trim();
        if (
          s.length < 18 ||
          s.length > 380 ||
          opening.includes(s) ||
          /\b(secret|hidden|unseen|reveal|unless|trap|DM|GM|DC\s*\d+)\b/i.test(
            s,
          )
        )
          continue;
        if (
          /\b(wants?|needs?|seeks?|asks?|must|travels?|guards?|leads?|offers?|promises?|stands?|connects?|attacks?|protects?|arrives?|lies|finds?)\b/i.test(
            s,
          )
        )
          facts.push(s);
        if (facts.length === 6) break;
      }
    }
    scenes.push({
      heading: heading || "Opening",
      page,
      source,
      opening: opening.slice(0, 2400),
      reference: facts.join("\n").slice(0, 1800),
    });
    if (scenes.length > 1500)
      throw Error("Too many scenes. Import a chapter at a time.");
  }
  for (const l of lines) {
    const s = l.text.trim();
    if (s.length > 9000) {
      flush();
      for (let i = 0; i < s.length; i += 9000) {
        body = [s.slice(i, i + 9000)];
        page = l.page;
        flush();
      }
      continue;
    }
    const md = /^(#{1,5})\s+(.{1,150})$/.exec(s);
    const section =
      /^(?:chapter|part|act|scene|area|encounter|appendix)\s+(?:\d+|[IVX]+|[A-Z]|one|two|three|four|five|six|seven|eight|nine|ten)\b.{0,125}$/i.test(
        s,
      );
    if (
      md ||
      section ||
      (/^[A-Z][A-Z '’&-]{5,68}$/.test(s) &&
        !/(READ ALOUD|DM NOTES|SECRET|BOXED TEXT)/.test(s))
    ) {
      if (md?.[1] === "#" && !body.length && !heading && !scenes.length)
        title = md[2];
      flush();
      heading = md?.[2] || s;
      page = l.page;
      continue;
    }
    if (body.length && body.join("").length + s.length > 9000) {
      flush();
      heading =
        (heading || "Scene").replace(/ · continued$/, "") + " · continued";
      page = l.page;
    }
    if (s || body.length) body.push(s);
  }
  flush();
  if (!scenes.length || scenes.reduce((n, s) => n + s.source.length, 0) < 20)
    throw Error(
      "No readable adventure text. Use a text PDF, Markdown or plain text.",
    );
  return { title: title.slice(0, 140), scenes };
}
async function read(bytes: Uint8Array, name: string) {
  const lines: Line[] = [];
  let chars = 0,
    blank = 0;
  function add(text: string, page: number) {
    chars += text.length;
    if (chars > 4000000 || lines.length > 150000)
      throw Error("Adventure too large. Import a chapter at a time.");
    lines.push({ text, page });
  }
  if (/\.pdf$/i.test(name)) {
    if (!Buffer.from(bytes.subarray(0, 5)).equals(Buffer.from("%PDF-")))
      throw Error("Invalid PDF.");
    const task = getDocument({
      data: bytes,
      verbosity: 0,
      useSystemFonts: false,
      disableFontFace: true,
    });
    try {
      const doc = await task.promise;
      if (doc.numPages > 800)
        throw Error("Limit is 800 pages. Import one volume at a time.");
      for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p);
        const entries = (await page.getTextContent()).items;
        const sizes = entries
          .flatMap((t) =>
            "str" in t && t.str.trim() && t.height > 0 ? [t.height] : [],
          )
          .sort((a, b) => a - b);
        const normal = sizes[Math.floor(sizes.length / 2)] || 12;
        let line = "",
          y = 0,
          prev = 0,
          height = 0;
        function finish() {
          const s = line.trim();
          const header =
            height >= normal * 1.26 &&
            s.length >= 3 &&
            s.length < 100 &&
            !/[.:?!]$/.test(s) &&
            !/^(?:dm|gm|secret|read aloud|boxed text)\b/i.test(s);
          add(header ? "## " + s : s, p);
          line = "";
          height = 0;
        }
        const before = chars;
        for (const item of entries) {
          if (!("str" in item)) continue;
          const top = item.transform[5];
          if (line && Math.abs(top - y) > 3) finish();
          if (prev && Math.abs(top - prev) > Math.max(18, item.height * 1.6))
            add("", p);
          y = prev = top;
          line += item.str;
          height = Math.max(height, item.height);
          if (item.hasEOL) finish();
        }
        if (line) finish();
        if (chars === before) blank++;
        add("", p);
        page.cleanup();
      }
    } finally {
      await task.destroy();
    }
  } else {
    const s = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (s.includes("\0") || s.startsWith("%PDF"))
      throw Error("Use a UTF-8 text or Markdown adventure.");
    for (const line of s.split(/\r?\n/)) add(line, 1);
  }
  return { ...structure(lines, name.replace(/\.[^.]+$/, "")), blank };
}
if (parentPort)
  read(workerData.bytes, workerData.name)
    .then((result) => parentPort!.postMessage({ result }))
    .catch((e) =>
      parentPort!.postMessage({
        error:
          e.constructor === Error
            ? e.message
            : "Cannot read this file. Use an unlocked text PDF or UTF-8 text.",
      }),
    );
