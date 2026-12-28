import path from "node:path";
import { chromium } from "playwright";
import { fork } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
test(
  "host, 4 mobile seats, TV, persistence and recovery",
  { timeout: 100000 },
  async () => {
    const file = "test" + randomUUID(),
      base = "http://127.0.0.1:4298";
    let proc, browser;
    async function start() {
      proc = fork("server.ts", [], {
        env: {
          ...process.env,
          PORT: "4298",
          LANTERN_IP: "",
          TEST_TABLE: "1",
          TABLE: file,
          ENABLE_CODEX: "no",
        },
      });
      return (
        await Promise.race([
          once(proc, "message"),
          once(proc, "exit").then(() => {
            throw Error("server exited");
          }),
        ])
      )[0];
    }
    const errors = [];
    try {
      const url = await start();
      browser = await chromium.launch({
        channel: "msedge",
        headless: true,
        args: [
          "--disable-background-networking",
          "--use-fake-device-for-media-stream",
          "--use-fake-ui-for-media-stream",
          "--use-file-for-fake-audio-capture=" +
            path.resolve("data/voice/test.wav"),
        ],
      });
      const page = async (mobile = false) => {
        const p = await browser.newPage({
          viewport: mobile
            ? { width: 390, height: 844 }
            : { width: 1280, height: 860 },
        });
        p.setDefaultTimeout(6000);
        p.on("pageerror", (e) => errors.push(e.message));
        return p;
      };
      const host = await page(),
        tv = await page();
      await host.goto(url);
      await tv.goto(base + "/tv");
      await tv.locator("summary").first().click();
      assert.equal(await tv.locator("select").nth(1).inputValue(), "af_nicole");
      assert.equal(
        await tv.locator("select").first().locator("option").count(),
        37,
      );
      if (fs.existsSync("data/kokoro/onnx/model_quantized.onnx")) {
        await tv.getByText("Battle", { exact: true }).click();
        await tv
          .getByRole("button", { name: "Preview The Battle Herald" })
          .click();
        await tv
          .getByText("Preview finished · The Battle Herald", { exact: true })
          .waitFor({ timeout: 40000 });
      }
      assert.equal(await tv.locator("select").first().inputValue(), "warden");
      await tv
        .locator(".auditions > div")
        .filter({ hasText: "Battle Herald" })
        .getByText("Use voice")
        .click();
      await tv.reload();
      await tv.locator("summary").first().click();
      assert.equal(await tv.locator("select").first().inputValue(), "herald");
      assert.equal(await tv.locator("select").nth(1).inputValue(), "af_nicole");
      await tv.locator(".auditions").screenshot({ path: "data/auditions.png" });
      await tv.locator("summary").first().click();
      await host.getByText("Table", { exact: true }).waitFor();
      await host.getByText("Invite Arlen").waitFor();
      await host.screenshot({ path: "data/host-test.png" });
      await host.getByRole("button", { name: "Set up game" }).click();
      await host
        .getByRole("dialog")
        .getByText(/Gather your party/)
        .waitFor();
      await host.screenshot({ path: "data/setup-test.png" });
      await host.keyboard.press("Escape");
      const post = async (p, path, data) =>
        p.evaluate(
          async ({ path, data }) => {
            const r = await fetch("/api/" + path, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(data),
            });
            return { status: r.status, ...(await r.json()) };
          },
          { path, data },
        );
      const act = (p, op, extra = {}) =>
        post(p, "action", { op, id: randomUUID(), ...extra });
      await host.getByText("Table", { exact: true }).click();
      await host.locator("summary").filter({ hasText: "Local voices" }).click();
      const panel = host
        .locator("details")
        .filter({ hasText: "Character voices" })
        .last();
      await panel.locator("select").first().selectOption("bm_fable");
      await panel.getByLabel("Character or type").fill("SecretMara");
      await panel.getByText("Assign voice", { exact: true }).click();
      await panel.getByText("Save cast to TV").click();
      await panel.getByText(/Cast saved/).waitFor();
      await tv.waitForFunction(
        () => document.querySelector("select")?.value === "bm_fable",
      );
      assert.ok(
        !(
          await tv.evaluate(() =>
            fetch("/api/state?tv=1").then((r) => r.text()),
          )
        ).includes("SecretMara"),
      );
      assert.equal(
        (
          await post(tv, "casting", {
            rules: [],
            narrator: "warden",
            dialogue: "af_nicole",
          })
        ).status,
        400,
      );
      await host.reload();
      await host.getByText("Import campaign", { exact: true }).waitFor();
      assert.equal(
        (
          await host.evaluate(() => fetch("/api/state").then((r) => r.json()))
        ).casting.rules.at(-1).label,
        "SecretMara",
      );
      const seats = await Promise.all(
        [1, 2, 3, 4].map(async (hero) => {
          const invite = await act(host, "invite", { hero });
          assert.ok(invite.qr.startsWith("data:image"));
          const p = await page(true);
          await p.goto(invite.link);
          await p
            .getByRole("heading", {
              name:
                "Join as " +
                ["Arlen", "Vale", "Pip Rowan", "Tess"][hero - 1],
            })
            .waitFor();
          if (hero === 1) await p.screenshot({ path: "data/join-test.png" });
          await p.getByPlaceholder("Device name").fill("Phone " + hero);
          await p.getByPlaceholder("Six-digit PIN").fill("123456");
          await p.getByText("Request access").click();
          await p.getByText(/Waiting for approval/).waitFor();
          if (hero === 1) {
            const code = await p.locator("h2").innerText();
            await p.reload();
            await p.getByText(code, { exact: true }).waitFor();
          }
          assert.equal((await act(p, "roll", { text: "1d20" })).status, 400);
          const d = (
            await host.evaluate(() => fetch("/api/state").then((r) => r.json()))
          ).players.find((x) => x.hero === hero).devices[0];
          assert.equal(
            (await post(host, "devices", { op: "approve", id: d.id })).status,
            200,
          );
          await p.getByText("Submit action").waitFor();
          assert.equal(
            (
              await post(p, "login", {
                token: invite.link.split("#join-")[1],
                pin: "123456",
                label: "retry",
              })
            ).status,
            400,
          );
          assert.ok(
            await p.evaluate(() => document.body.scrollWidth <= innerWidth),
          );
          return p;
        }),
      );
      const p = seats[0];
      const stale = await post(host, "import", {
        CharacterName: "Vale",
        MaxHP: "55",
        STR: "9",
        DEX: "13",
        CON: "15",
        INT: "14",
        WIS: "11",
        CHA: "16",
      });
      assert.equal(stale.status, 400);
      assert.equal((await post(host, "dm", { ref: 1 })).status, 400);
      assert.equal((await post(p, "transcribe", {})).status, 400);
      await tv.evaluate(() => window.scrollTo(0, 0));
      await tv.screenshot({ path: "data/tv-test.png" });
      await p.screenshot({ path: "data/mobile-test.png" });
      await p.getByLabel("Your action").fill("An unsent private draft");
      await p.getByLabel("Only the DM").check();
      await p.reload();
      assert.equal(
        await p.getByLabel("Your action").inputValue(),
        "An unsent private draft",
      );
      assert.ok(await p.getByLabel("Only the DM").isChecked());
      await p.getByText("Clear", { exact: true }).click();
      await p.getByLabel("Only the DM").uncheck();
      await p.getByRole("button", { name: "More", exact: true }).click();
      await p.getByRole("button", { name: "Journal", exact: true }).click();
      await p.getByPlaceholder("Search memory").waitFor();
      await p.getByRole("button", { name: "Actions", exact: true }).click();
      await p.getByRole("button", { name: "Larger text" }).click();
      await p.setViewportSize({ width: 320, height: 670 });
      assert.ok(
        await p.evaluate(() => document.body.scrollWidth <= innerWidth),
      );
      await p.getByRole("button", { name: "Larger text" }).click();
      await p.setViewportSize({ width: 390, height: 844 });
      assert.equal((await act(p, "damage", { hero: 1, n: 5 })).status, 400);
      const state = (p) =>
        p.evaluate(() => fetch("/api/state").then((r) => r.json()));
      assert.equal((await state(p)).heroes[1].info, undefined);
      if (fs.existsSync("data/voice/test.wav")) {
        const res = await p.request.post(base + "/api/transcribe", {
          headers: { Origin: base, "Content-Type": "audio/wav" },
          data: fs.readFileSync("data/voice/test.wav"),
        });
        assert.match((await res.json()).text, /cellar door/i);
        const button = p.getByText("Hold to speak");
        await button.scrollIntoViewIfNeeded();
        await button.hover();
        await p.mouse.down();
        await p.getByText(/Recording •/).waitFor();
        await p.waitForTimeout(3100);
        await p.mouse.up();
        await p.waitForFunction(
          () => document.querySelector("textarea").value.length > 0,
          null,
          { timeout: 12000 },
        );
        assert.match(await p.locator("textarea").inputValue(), /cellar door/i);
        assert.equal((await state(host)).queue.length, 0);
      }
      await host.locator(".party button").nth(1).click();
      await host.getByText("Request roll", { exact: true }).click();
      await host.getByRole("button", { name: "Send to Vale" }).click();
      await seats[1].getByText("Roll Investigation", { exact: true }).waitFor();
      await seats[1].screenshot({ path: "data/roll-test.png" });
      await seats[1].getByText("Roll Investigation", { exact: true }).click();
      await seats[1]
        .locator(".challenge")
        .getByText(/Success|Failure/)
        .waitFor();
      const pendingRoll = (await state(host)).queue[0];
      assert.match(pendingRoll.outcome, /1d20\+2/);
      await act(host, "answer", {
        ref: pendingRoll.id,
        text: "The boards creak.",
      });
      const actions = await Promise.all(
        seats.map((s, i) =>
          act(s, "say", { text: "whisper" + i, private: i === 0 }),
        ),
      );
      assert.equal((await state(host)).queue.length, 4);
      for (const a of actions)
        assert.equal(
          (await act(host, "answer", { ref: a.key, text: "Answer " + a.key }))
            .status,
          200,
        );
      assert.ok(
        !JSON.stringify(
          await tv.evaluate(() =>
            fetch("/api/state?tv=1").then((r) => r.json()),
          ),
        ).includes("whisper0"),
      );
      await act(p, "roll", { text: "1d20+3" });
      await act(host, "combat");
      await act(host, "enemy", { text: "Test foe", n: 25 });
      await host.locator(".battle .map").waitFor();
      await host.locator(".initiative button").first().click();
      await host.getByRole("button", { name: "Bonus action · ready" }).click();
      await host.getByText("Bonus action · used", { exact: true }).waitFor();
      await host
        .locator(".battle")
        .screenshot({ path: "data/encounter-test.png" });
      await tv.locator(".battle .map").waitFor();
      for (let i = 0; i < 5; i++) {
        const v = await state(host),
          unit = v.order[v.turn];
        if (unit.hero <= 4) {
          const a = await act(seats[unit.hero - 1], "say", {
            text: "I guard the door.",
          });
          assert.equal(a.status, 200);
          assert.equal(
            (
              await act(host, "answer", {
                ref: a.key,
                text: "You hold the doorway.",
              })
            ).status,
            200,
          );
        }
        assert.equal((await act(host, "next")).status, 200);
      }
      assert.equal((await state(host)).round, 2);
      const foes = (await state(p)).heroes.filter((h) => h.enemy);
      assert.equal(foes[0].hp, null);
      await act(host, "damage", { hero: 1, n: 4 });
      await act(host, "heal", { hero: 1, n: 1 });
      await p.getByText("8/11 HP", { exact: true }).waitFor();
      await act(host, "item", { hero: 1, text: "Lantern oil", n: 2 });
      await act(host, "end");
      await act(host, "recap");
      assert.equal((await state(p)).summaries.length, 1);
      assert.ok(!(await state(p)).summaries[0].recap.includes("whisper0"));
      await p.reload();
      await p.getByText("8/11 HP", { exact: true }).waitFor();
      assert.equal(
        await p.evaluate(() => fetch("/api/adventures").then((r) => r.status)),
        400,
      );
      await host.getByText("Import campaign", { exact: true }).click();
      await host.getByLabel("Adventure file").setInputFiles({
        name: "mist.md",
        mimeType: "text/markdown",
        buffer: Buffer.from(
          "# The Ash Ferry\n## Old Wharf\nRead aloud: A silver bell sounds across the bay.\nNPC: The silent ferryman\nDM only: hidden vault key\n## Far Shore\nRead aloud: You reach the island.\nSecret: the ferry sinks.",
        ),
      });
      await host.getByText("2 scenes", { exact: true }).waitFor();
      assert.equal((await state(host)).title, "The Bell at Dusk");
      assert.equal(
        await host.getByLabel("Opening for players and TV").inputValue(),
        "A silver bell sounds across the bay.",
      );
      assert.equal(
        await host.getByLabel("Scene facts for the live DM").inputValue(),
        "NPC: The silent ferryman",
      );
      await host.screenshot({
        path: "data/campaign-preview.png",
        fullPage: true,
      });
      host.once("dialog", (d) => d.accept());
      await host.getByText("Start this scene", { exact: true }).click();
      await tv
        .getByText("A silver bell sounds across the bay.", { exact: true })
        .first()
        .waitFor();
      const projected = await state(p);
      assert.equal(projected.title, "The Ash Ferry");
      assert.ok(
        !/hidden vault|silent ferryman|island/.test(JSON.stringify(projected)),
      );
      assert.equal(projected.heroes[0].hp, 8);
      const saved = await post(host, "backup", {});
      const db = new DatabaseSync("data/backups/" + saved.body, {
        readOnly: true,
      });
      assert.equal(db.prepare("select hp from heroes where id=1").get().hp, 8);
      db.close();
      const openCheck = await act(host, "check", {
        hero: 2,
        skill: "Investigation",
        n: 15,
        private: true,
      });
      const unused = await act(host, "invite", { hero: 3 });
      proc.kill();
      await once(proc, "exit");
      await start();
      assert.equal(
        (
          await post(host, "invitation", {
            token: unused.link.split("#join-")[1],
          })
        ).name,
        "Pip Rowan",
      );
      assert.equal((await state(seats[1])).queue[0].id, openCheck.key);
      assert.equal((await state(host)).casting.narrator, "bm_fable");
      assert.ok((await state(host)).persistence.lastBackup > 0);
      assert.equal((await state(p)).persistence, undefined);
      await act(seats[1], "roll", { ref: openCheck.key, physical: 15 });
      assert.match((await state(host)).queue[0].outcome, /Success/);
      await act(host, "answer", {
        ref: openCheck.key,
        text: "Recovered check.",
      });
      assert.equal((await state(p)).heroes[0].items[0].qty, 2);
      assert.equal((await state(p)).title, "The Ash Ferry");
      const latestCheckpoint = (await state(host)).checkpoints[0].id;
      assert.equal(
        (await act(host, "restore", { ref: latestCheckpoint })).status,
        200,
      );
      assert.equal((await state(p)).title, "The Bell at Dusk");
      await act(host, "revoke", { hero: 1 });
      assert.equal((await act(p, "say", { text: "revoked" })).status, 400);
      assert.deepEqual(errors, []);
    } finally {
      if (proc?.exitCode == null) proc?.kill();
      await browser?.close();
    }
  },
);
