import assert from "node:assert/strict";
import test from "node:test";
import { parseAdventure } from "../adventures.ts";
import { context } from "../live.ts";
import { openGame } from "../game.ts";
import fs from "node:fs";
test("Private notes never auto-fill a marked player opening", async () => {
  const b = await parseAdventure(
    Buffer.from(
      "Chapter 1: Crossing\nRead aloud: Mist drifts over the lake.\nDM notes: a lost boat\nChapter 2: Ice\nSnow falls on the ice.",
    ),
    "story.txt",
  );
  assert.equal(b.scenes.length, 2);
  assert.equal(b.scenes[0].opening, "Mist drifts over the lake.");
  await assert.rejects(parseAdventure(Buffer.from("archive"), "unpacked.rar"));
  await assert.rejects(parseAdventure(Buffer.from("not pdf"), "bad.pdf"));
});
test("PDF text layer is read locally", async () => {
  const stream =
    "BT /F1 12 Tf 50 700 Td (A lantern floats over a moonlit lake.) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream",
  ];
  let pdf = "%PDF-1.4\n",
    xref = "xref\n0 6\n0000000000 65535 f \n";
  objects.forEach((o, i) => {
    xref += String(pdf.length).padStart(10, "0") + " 00000 n \n";
    pdf += i + 1 + " 0 obj\n" + o + "\nendobj\n";
  });
  pdf +=
    xref +
    "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" +
    pdf.length +
    "\n%%EOF";
  const b = await parseAdventure(Buffer.from(pdf), "ferry.pdf");
  assert.match(b.scenes[0].opening, /moonlit lake/);
});
test("DM gets only current approved reference, not future scenes or previous game", () => {
  const g = openGame(":memory:", JSON.parse(fs.readFileSync("demo.json")));
  g.event("answer", "Old adventure");
  g.run("INSERT INTO books VALUES(1,'Ferry','digest',0)");
  g.run("INSERT INTO chapters VALUES(1,1,'Dock',1,'secret source','','')");
  g.run("UPDATE campaign SET title='Ferry', scene='The lake shimmers.'");
  const first = g.event("scene", "The lake shimmers.");
  g.run("INSERT INTO reading VALUES(1,1,1,?,'Golden oar')", first);
  const a = g.act(2, {
    op: "say",
    text: "Investigate",
    id: crypto.randomUUID(),
  });
  const c = JSON.stringify(context(g, a.key));
  assert.ok(
    c.includes("Golden oar") &&
      !c.includes("Old adventure") &&
      !c.includes("secret source"),
  );
  g.db.close();
});
