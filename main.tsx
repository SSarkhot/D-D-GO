import React, { useState as state, useEffect, useRef } from "react";

import { Icon, Navigation, Setup } from "./Navigation.tsx";
import { RequestRoll, RollPrompt } from "./Roll.tsx";
import { Encounter, Health } from "./Encounter.tsx";
import { Campaign } from "./Campaign.tsx";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import { record } from "./voice.ts";
type R = Record<string, any>;
function Portrait({ name }: { name: string }) {
  const at: Record<string, string> = {
    Arlen: "14.8%",
    Vale: "37.5%",
    "Pip Rowan": "63%",
    Tess: "90%",
  };
  return at[name] ? (
    <span
      className="portrait"
      style={{ backgroundPosition: at[name] + " 8.3%" }}
    />
  ) : null;
}
const tv = location.pathname === "/tv";
function actionId(): string {
  if (globalThis.isSecureContext) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(
    bytes,
    (b, i) =>
      ([4, 6, 8, 10].includes(i) ? "-" : "") + b.toString(16).padStart(2, "0"),
  ).join("");
}
const guestPage = location.protocol === "http:" && location.port === "4175";
const token = location.hash === "#play-area" ? "" : location.hash.slice(1);
if (!token.startsWith("join-") && token !== "waiting")
  history.replaceState({}, "", location.pathname);
async function request(path: string, data?: any) {
  const binary = data instanceof Blob;
  const res = await fetch(
    "/api/" + path,
    data
      ? {
          method: "POST",
          headers: { "Content-Type": binary ? data.type : "application/json" },
          body: binary ? data : JSON.stringify(data),
        }
      : {},
  );
  if (res.status === 401)
    throw Error("Scan your personal invitation to enter.");
  const json = await res.json().catch(() => ({ error: "Request unavailable" }));
  if (!res.ok) throw Error(json.error || "Request failed");
  return json;
}
import { Voice } from "./Narrator.tsx";
function Join() {
  const [seat, identify] = state(""),
    [joining, submitting] = state(false);
  useEffect(() => {
    if (token.startsWith("join-"))
      request("invitation", { token: token.slice(5) })
        .then((r) => identify(r.name))
        .catch((e) => fail(e.message));
  }, []);
  const [code, setCode] = state(token === "waiting" ? "…" : ""),
    [error, fail] = state("");
  useEffect(() => {
    if (!code) return;
    const id = setInterval(async () => {
      try {
        const r = await request("wait");
        if (r.status === "ready") {
          history.replaceState({}, "", "/");
          location.reload();
        }
        if (r.status === "waiting") setCode(r.code);
        if (r.status === "expired") {
          clearInterval(id);
          fail("Request denied or expired. Ask for a new invitation.");
        }
      } catch {}
    }, 1500);
    return () => clearInterval(id);
  }, [code]);
  return (
    <main className="entry">
      <div className="joinPanel">
        <img src="/lantern.svg" width="44" alt="" />
        <small>Lantern • private invitation</small>
        {seat && <Portrait name={seat} />}
        <h1>
          {seat
            ? "Join as " + seat
            : code
              ? "Join the party"
              : "Your invitation"}
        </h1>
        {code ? (
          <section>
            Show this code to your host<h2>{code}</h2>Waiting for approval…
          </section>
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              try {
                submitting(true);
                const r = await request("login", {
                  token: token.slice(5),
                  pin: guestPage ? undefined : form.get("pin"),
                  label: form.get("label"),
                });
                history.replaceState({}, "", "/#waiting");
                setCode(r.code);
                fail("");
              } catch (err: any) {
                fail(err.message);
              } finally {
                submitting(false);
              }
            }}
          >
            {guestPage ? (
              <p>
                Guest access for eight hours. This local connection is
                unencrypted. Use it only on trusted Wi-Fi. No download or PIN
                needed.
              </p>
            ) : (
              <p>
                Choose a six-digit PIN on your first visit. Returning players
                use their existing PIN.
              </p>
            )}
            <label>
              Device name
              <input
                name="label"
                required
                maxLength={40}
                placeholder="Device name"
                autoComplete="off"
              />
            </label>
            {!guestPage && (
              <label>
                Six-digit PIN
                <input
                  name="pin"
                  type="password"
                  required
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  placeholder="Six-digit PIN"
                />
              </label>
            )}
            <button disabled={!seat || joining} className="primary">
              {joining ? "Requesting…" : "Request access"}
            </button>
          </form>
        )}
        <p role="status">{error}</p>
      </div>
    </main>
  );
}
function App() {
  const [identityQR, setIdentityQR] = state("");
  const [large, enlarge] = state(
    localStorage.getItem("lantern-large") === "yes",
  );
  const [v, set] = state<R>(),
    [msg, notice] = state("Opening the table…"),
    [tab, select] = state(location.pathname === "/host" ? "Table" : "Actions"),
    [hero, pick] = state(1),
    [text, write] = state(""),
    [priv, hide] = state(false),
    [qr, show] = state<R>(),
    [expr, die] = state("1d20"),
    [mode, choose] = state("normal"),
    [physical, face] = state(""),
    [busy, wait] = state(""),
    [online, connect] = state(false),
    [query, search] = state(""),
    [results, found] = state<R[]>(),
    [focus, target] = state(0);
  const mic = useRef<Awaited<ReturnType<typeof record>> | null>(null),
    playerScope = useRef(""),
    draftId = useRef<string>(actionId()),
    sending = useRef(false),
    held = useRef(false),
    seq = useRef(0);
  const fail = (e: any) => notice(e.message);
  useEffect(() => {
    if (!v?.draftScope || playerScope.current !== v.draftScope) return;
    try {
      const key = "lantern.draft." + v.draftScope;
      if (!text.trim()) sessionStorage.removeItem(key);
      else
        sessionStorage.setItem(
          key,
          JSON.stringify({ text, priv, id: draftId.current }),
        );
    } catch {}
  }, [v?.draftScope, text, priv]);
  async function load() {
    const n = ++seq.current;
    try {
      const next = await request("state?tv=" + Number(tv));
      if (n === seq.current) {
        if (next.draftScope && next.draftScope !== playerScope.current) {
          playerScope.current = next.draftScope;
          let draft;
          try {
            draft = JSON.parse(
              sessionStorage.getItem("lantern.draft." + next.draftScope) ||
                "null",
            );
          } catch {}
          draftId.current = draft?.id || actionId();
          write(draft?.text || "");
          hide(!!draft?.priv);
          if (draft)
            notice("Draft restored on this device. Review before sending.");
        }
        if (!next.heroes.length && next.actor === -1)
          select((t) => (t === "Table" ? "Settings" : t));
        set(next);
      }
    } catch (e: any) {
      if (n !== seq.current) return;
      if (e.message.startsWith("Scan")) {
        playerScope.current = "";
        write("");
        hide(false);
        set(undefined);
        found(undefined);
        show(undefined);
      }
      if (n === seq.current)
        notice(
          e.message.startsWith("Scan")
            ? location.pathname === "/host"
              ? "Reopen Lantern with start.bat on the host PC."
              : e.message
            : "Connection interrupted. Retrying automatically…",
        );
    }
  }
  useEffect(() => {
    let socket: ReturnType<typeof io>, timer: number, refreshTimer: number;
    async function init() {
      if (token && !tv) await request("login", { token });
      notice("");
      await load();
      socket = io({ transports: ["websocket"] });
      socket.on("connect", () => {
        connect(true);
        notice((previous) =>
          previous.startsWith("Connection interrupted") ? "" : previous,
        );
        load();
      });
      socket.on("disconnect", () => connect(false));
      socket.on("refresh", () => {
        clearTimeout(refreshTimer);
        refreshTimer = window.setTimeout(load, 100);
      });
      timer = window.setInterval(load, 15000);
    }
    const resume = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    init().catch(fail);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      socket?.close();
      clearTimeout(refreshTimer);
      clearInterval(timer);
    };
  }, []);
  if (!v)
    return (
      <main className="entry">
        <small>Lantern • private table</small>
        <h1>The Bell at Dusk</h1>
        <p>{msg}</p>
      </main>
    );
  const requests =
    v.players?.reduce(
      (n: number, p: R) => n + p.devices.filter((d: R) => d.code).length,
      0,
    ) || 0;
  function go(t: string) {
    select(t);
    notice("");
    window.scrollTo(0, 0);
    requestAnimationFrame(() =>
      document.getElementById("play-area")?.focus({ preventScroll: true }),
    );
  }
  const host = v.actor === -1,
    heroes: R[] = v.heroes,
    h = heroes.find((p) => p.id === (host ? hero : v.actor)) || heroes[0],
    f = h?.info?.fields || {};
  const current = v.order[v.turn],
    latestEvent = v.log.find(
      (e: R) =>
        ["scene", "answer", "recap", "check"].includes(e.kind) && e.scope === 0,
    ),
    latest = latestEvent?.body || v.scene;
  async function act(op: string, data: R = {}) {
    try {
      const r = await request("action", {
        op,
        id: actionId(),
        ...data,
      });
      if (r.qr)
        show({
          ...r,
          hero: data.hero,
          name: heroes.find((x) => x.id === data.hero)?.name,
        });
      notice(
        r.qr
          ? ""
          : r.duplicate
            ? "Already saved. No duplicate was sent."
            : r.body?.slice(0, 120) || "Saved",
      );
      await load();
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  }
  function command(op: string, label: string, extra: R = {}) {
    const t = prompt(label);
    if (t?.trim()) act(op, { text: t, ...extra });
  }
  function amount(op: string, extra: R = {}) {
    const n = prompt(op + " · " + h.name + " · amount");
    if (n) act(op, { hero: h.id, n: Number(n), ...extra });
  }
  async function start() {
    if (busy) return;
    held.current = true;
    wait("Opening microphone…");
    try {
      const rec = await record();
      mic.current = rec;
      wait("Recording • release to finish");
      if (!held.current) rec.stop();
      const timer = setTimeout(rec.stop, 29500);
      const audio = await rec.done;
      clearTimeout(timer);
      wait("Transcribing locally…");
      const r = await request("transcribe", audio);
      write(r.text);
      notice("Review before sending.");
    } catch (e) {
      fail(e);
    } finally {
      wait("");
      mic.current = null;
    }
  }
  function stop() {
    held.current = false;
    mic.current?.stop();
  }
  const party = (
    <div className="party" aria-label="Party members">
      {heroes.map((p) => (
        <button
          key={p.id}
          className={
            (host ? p.id === h.id : current?.hero === p.id) ? "chosen" : ""
          }
          disabled={!host}
          onClick={() => {
            pick(p.id);
            show(undefined);
          }}
        >
          <Portrait name={p.name} />
          <small>
            {current?.hero === p.id
              ? "◆ Acting"
              : p.enemy
                ? "Opponent"
                : host
                  ? p.online
                    ? "● Online"
                    : "○ Away"
                  : current?.hero === p.id
                    ? "Acting"
                    : "Party"}
          </small>
          <strong>{p.name}</strong>
          {p.hp === null ? (
            "Foe"
          ) : (
            <>
              {p.hp} / {p.max} HP {p.temp ? " +" + p.temp : ""}
              <meter aria-label={p.name + " health"} max={p.max} value={p.hp} />
            </>
          )}
          {p.conditions.join(", ")}
        </button>
      ))}
    </div>
  );
  const map = current && (
    <Encounter
      key={v.round + "-" + v.turn}
      v={v}
      selected={h}
      act={act}
      pick={(id) => {
        pick(id);
        show(undefined);
      }}
    />
  );
  const feed = (rows: R[]) => (
    <div>
      {rows.map((e) => (
        <article key={e.id}>
          <small>
            {new Date(e.at * 1000).toLocaleTimeString()} · {e.kind}
            {e.scope ? " • private" : ""}
          </small>
          <p>{e.body}</p>
        </article>
      ))}
    </div>
  );
  const journal = (
    <>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            found(
              query
                ? (await request("state?q=" + encodeURIComponent(query))).log
                : undefined,
            );
          } catch (e) {
            fail(e);
          }
        }}
      >
        <input
          placeholder="Search memory"
          value={query}
          onChange={(e) => {
            search(e.target.value);
            if (!e.target.value) found(undefined);
          }}
        />
        <button>Search</button>
      </form>
      {feed(results || v.log)}
    </>
  );
  const tabs = host
    ? [
        "Table",
        "Campaign",
        "Party",
        "Queue",
        "Character",
        "Inventory",
        "Spells",
        "Quests",
        "Journal",
        "Settings",
      ]
    : [
        "Actions",
        "Character",
        "Inventory",
        "Spells",
        "Abilities",
        "Dice",
        "Quests",
        "Journal",
        "Private",
      ];
  return (
    <main
      className={
        (tv ? "tv" : host ? "host" : "player") + (large ? " large" : "")
      }
    >
      <a className="skiplink" href="#play-area">
        Skip to game
      </a>
      {!tv && (
        <Navigation
          tabs={tabs}
          tab={tab}
          go={go}
          count={v.queue.length}
          requests={requests}
        />
      )}
      <header>
        <div className="role">
          <img src="/lantern.svg" alt="" width="28" />
          {tv ? "Shared table" : host ? "Game master" : v.title}
        </div>
        <small role="status" className={online && !v.paused ? "connected" : ""}>
          {v.paused ? "Paused" : online ? "● Connected" : "Reconnecting"}
        </small>
        <button
          className="textSize"
          aria-label="Larger text"
          aria-pressed={large}
          onClick={() => {
            localStorage.setItem("lantern-large", large ? "no" : "yes");
            enlarge(!large);
          }}
        >
          Aa
        </button>
        {host && (
          <Setup
            go={go}
            title={v.title}
            online={heroes.filter((p) => p.online).length}
            total={v.players.length}
            lan={v.lan}
            requests={requests}
          />
        )}
      </header>
      {(host || tv) && (
        <>
          <div className={"banner " + v.display.art}>
            <small>
              {current
                ? "Combat • " + current.name + " to act"
                : v.display.mode +
                  "  /  " +
                  (v.paused ? "Paused" : "Current adventure")}
            </small>
            <h1>{v.display.location || v.title}</h1>
            {host && (
              <div className="heroActions">
                <button className="primary" onClick={() => go("Party")}>
                  <Icon name="Party" />
                  {requests
                    ? "Review devices (" + requests + ")"
                    : "Invite players"}
                </button>
                <a href="/tv" target="_blank" rel="noreferrer">
                  <Icon name="TV" />
                  Open TV ↗
                </a>
                <button onClick={() => go("Campaign")}>
                  <Icon name="Campaign" />
                  Import campaign
                </button>
              </div>
            )}
          </div>
        </>
      )}
      {(host || tv) && party}
      {tv ? (
        <div className="columns theatre">
          <section>
            <small>
              <Icon name="Campaign" /> From the storyteller
            </small>
            <Voice
              casting={v.casting}
              text={latest}
              event={latestEvent?.id || 0}
            />
          </section>
          <div>
            {!map && (
              <img
                className="sceneArt"
                src={v.display.art === "Arrival" ? "/arrival" : "/cover"}
                alt="Campaign illustration"
              />
            )}
            {map}
            {feed(
              v.log
                .filter((e: R) =>
                  ["roll", "say", "quest", "combat", "attack", "save"].includes(
                    e.kind,
                  ),
                )
                .slice(0, 5),
            )}
          </div>
        </div>
      ) : (
        <>
          {!host && (
            <section className="playerCard">
              <Portrait name={h.name} />
              <small>
                {h.info.species} • {h.info.job} {h.info.level}
              </small>
              <h2>
                {h.name}{" "}
                <em>
                  {h.hp}/{h.max} HP
                </em>
              </h2>
              <meter aria-label="Health" value={h.hp} max={h.max} />
              <p>
                AC {f.AC || "—"}　 Initiative {f.Init || "—"}　 Temp {h.temp}　{" "}
                {h.conditions.join(" · ")}
              </p>
            </section>
          )}
          <div id="play-area" tabIndex={-1} aria-label={tab} role="region" />
          {msg && (
            <aside role="status" onClick={() => notice("")}>
              {msg}
            </aside>
          )}
          {!host &&
            v.queue
              .filter((a: R) => a.skill)
              .map((a: R) => (
                <RollPrompt
                  key={a.id}
                  check={a}
                  act={act}
                  paused={!!v.paused}
                />
              ))}
          {host && tab === "Campaign" && <Campaign refresh={load} />}
          {tab === "Party" && (
            <section className="invitations">
              <h2>Party & invitations</h2>
              <p>
                Compare the code on the player’s screen before you approve.{" "}
                {v.guestReady
                  ? "Guest QR gives eight hours of unencrypted text and dice on trusted home Wi-Fi. Use a voice invitation for trusted HTTPS and 30-day access."
                  : "A trusted device can join for 30 days."}
              </p>
              {v.identity && (
                <details className="identity">
                  <summary>
                    Lantern identity · Optional voice certificate
                  </summary>
                  <p>
                    Already set up? Use a voice invitation. For a new phone,
                    compare the certificate in the device’s own details against
                    this PC before trusting it. If you cannot verify the full
                    fingerprint, use Guest QR.
                  </p>
                  <strong>{v.identity.name}</strong>
                  <p>Expires {v.identity.expires}</p>
                  <small>SHA-256 fingerprint</small>
                  <p style={{ overflowWrap: "anywhere" }}>
                    <code>{v.identity.fingerprint}</code>
                  </p>
                  <button
                    onClick={() =>
                      request("identity", {})
                        .then((r) => setIdentityQR(r.qr))
                        .catch(fail)
                    }
                  >
                    Show certificate QR
                  </button>
                  {identityQR && (
                    <>
                      <img
                        src={identityQR}
                        alt="Optional Lantern certificate verification page"
                      />
                      <p>
                        One download · five minutes. This is a local root
                        certificate. Your device may label it unverified.
                      </p>
                      <button onClick={() => setIdentityQR("")}>
                        Hide setup code
                      </button>
                    </>
                  )}
                </details>
              )}
              {v.players.map((p: R) => {
                const seat = heroes.find((x) => x.id === p.hero);
                if (!seat) return null;
                const manage = async (
                  op: string,
                  id: number,
                  extra: R = {},
                ) => {
                  try {
                    await request("devices", { op, id, ...extra });
                    show(undefined);
                    await load();
                  } catch (e) {
                    fail(e);
                  }
                };
                return (
                  <article key={p.id}>
                    <Portrait name={seat.name} />
                    <small>
                      {seat.online ? "Online" : "Away"} ·{" "}
                      {p.hasPin ? "PIN set" : "Set PIN on next join"}
                    </small>
                    <h3>
                      {p.name} · {seat.name}
                    </h3>
                    {v.guestReady && (
                      <button
                        className="primary"
                        onClick={() => act("invite", { hero: p.hero, n: 1 })}
                      >
                        Guest QR · {seat.name}
                      </button>
                    )}
                    <button
                      className={v.guestReady ? "" : "primary"}
                      onClick={() => act("invite", { hero: p.hero })}
                    >
                      {v.guestReady ? "Voice invite" : "Invite " + p.name}
                    </button>
                    <details>
                      <summary>Manage access</summary>
                      <button
                        onClick={() =>
                          confirm(
                            "Reset PIN and sign out all devices for " +
                              p.name +
                              "?",
                          ) && manage("reset", p.id)
                        }
                      >
                        Reset PIN
                      </button>
                      <button
                        onClick={() => {
                          const name = prompt(
                            "Replacement player name. This clears access and PIN.",
                          );
                          if (name && confirm("Replace " + p.name + "?"))
                            manage("rename", p.id, { name });
                        }}
                      >
                        Replace player
                      </button>
                      <select
                        aria-label={"Reassign " + p.name}
                        value=""
                        onChange={(e) => {
                          const target = +e.target.value;
                          if (
                            target &&
                            confirm(
                              "Swap characters and revoke both players’ devices? Private history stays with each character.",
                            )
                          )
                            manage("swap", p.id, { target });
                        }}
                      >
                        <option value="">Swap character with…</option>
                        {v.players
                          .filter((q: R) => p.id !== q.id)
                          .map((q: R) => (
                            <option key={q.id} value={q.id}>
                              {q.name}
                            </option>
                          ))}
                      </select>
                    </details>
                    {qr && qr.hero === p.hero && (
                      <div>
                        <img width="230" src={qr.qr} alt="Private invitation" />
                        <p>
                          {qr.quick ? "Guest · no download" : "Trusted device"}{" "}
                          · Single use · 5 minutes
                        </p>
                        <button
                          onClick={() =>
                            navigator.clipboard.writeText(qr.link).catch(fail)
                          }
                        >
                          Copy invitation
                        </button>
                        <button onClick={() => show(undefined)}>Hide</button>
                      </div>
                    )}
                    {p.devices.map((d: R) => (
                      <div key={d.id}>
                        {d.guest ? "Guest · " : ""}
                        {d.label}{" "}
                        {d.code ? (
                          <>
                            <strong>{d.code}</strong>{" "}
                            <button onClick={() => manage("approve", d.id)}>
                              Approve device
                            </button>
                          </>
                        ) : (
                          <small>
                            Approved · expires{" "}
                            {new Date(d.expires * 1000).toLocaleDateString()}
                          </small>
                        )}
                        <button
                          onClick={() =>
                            confirm("Remove this device?") &&
                            manage("remove", d.id)
                          }
                        >
                          {d.code ? "Deny" : "Revoke device"}
                        </button>
                      </div>
                    ))}
                  </article>
                );
              })}
            </section>
          )}
          {tab === "Table" && (
            <div className="columns tableLayout">
              <section className="management">
                <small>
                  {h?.enemy
                    ? "Opponent"
                    : "Seat • " + (h?.player || "Unassigned")}
                </small>
                <h2>{h?.name || "Add a character"}</h2>
                {h && (
                  <>
                    {!h.enemy && (
                      <>
                        <button
                          className="primary"
                          onClick={() => {
                            if (
                              !h.online ||
                              confirm(
                                "Invite an additional device for " +
                                  h.name +
                                  "?",
                              )
                            )
                              act("invite", {
                                hero: h.id,
                                n: v.guestReady ? 1 : 0,
                              });
                          }}
                        >
                          {v.guestReady
                            ? "Guest QR · " + h.name
                            : "Invite " + h.name}
                        </button>
                        <button
                          onClick={() => {
                            if (confirm("Revoke this seat?")) {
                              act("revoke", { hero: h.id });
                              show(undefined);
                            }
                          }}
                        >
                          Revoke
                        </button>
                        {qr && qr.hero === h.id && (
                          <div>
                            <img
                              alt="Private invitation"
                              width="230"
                              src={qr.qr}
                            />
                            <p>
                              {qr.name} • single use • 5 minutes{" "}
                              {qr.quick
                                ? "· Guest Wi-Fi · unencrypted · no download"
                                : ""}
                            </p>
                            <button onClick={() => select("Party")}>
                              Review devices in Party
                            </button>
                            <button
                              onClick={() =>
                                navigator.clipboard
                                  .writeText(qr.link)
                                  .catch(fail)
                              }
                            >
                              Copy invitation
                            </button>
                            <button onClick={() => show(undefined)}>
                              Hide
                            </button>
                          </div>
                        )}
                        {!v.lan && (
                          <p>
                            Local preview only. Phone access requires trusted
                            LAN HTTPS.
                          </p>
                        )}
                      </>
                    )}
                    <details>
                      <summary>Shared display</summary>
                      {[
                        "Exploration",
                        "Dialogue",
                        "Combat",
                        "Travel",
                        "Resting",
                        "Summary",
                        "Introduction",
                      ].map((m) => (
                        <button
                          key={m}
                          onClick={() =>
                            act("display", {
                              text: [m, v.display.art, v.display.location].join(
                                "|",
                              ),
                            })
                          }
                        >
                          {m}
                        </button>
                      ))}
                      <button
                        onClick={() => {
                          const loc = prompt(
                            "Current location",
                            v.display.location || v.title,
                          );
                          if (loc)
                            act("display", {
                              text: [v.display.mode, v.display.art, loc].join(
                                "|",
                              ),
                            });
                        }}
                      >
                        Location
                      </button>
                      <button
                        onClick={() =>
                          act("display", {
                            text: [
                              v.display.mode,
                              v.display.art === "Cover" ? "Arrival" : "Cover",
                              v.display.location,
                            ].join("|"),
                          })
                        }
                      >
                        Switch illustration
                      </button>
                    </details>
                    <h3>Encounter</h3>
                    <Health key={h.id} hero={h} act={act} />{" "}
                    <button
                      onClick={() => {
                        const text = prompt("Attack expression, e.g. 1d20+4");
                        if (text)
                          act("attack", {
                            hero: h.id,
                            text,
                            n: Number(prompt("Target AC")),
                          });
                      }}
                    >
                      Resolve attack
                    </button>
                    <button
                      onClick={() =>
                        command("condition", "Add condition", {
                          hero: h.id,
                          n: 1,
                        })
                      }
                    >
                      Condition
                    </button>
                    {h.conditions.map((c: string) => (
                      <button
                        key={c}
                        onClick={() =>
                          act("condition", { hero: h.id, text: c })
                        }
                      >
                        Clear {c}
                      </button>
                    ))}
                    {!h.hp && (
                      <button onClick={() => act("death", { hero: h.id })}>
                        Death save
                      </button>
                    )}
                    <RequestRoll
                      key={
                        h.id +
                        "-" +
                        (v.queue.find((x: R) => x.hero === h.id)?.id || 0)
                      }
                      hero={h}
                      pending={v.queue.find((x: R) => x.hero === h.id)}
                      act={act}
                    />
                    {current ? (
                      <>
                        <button
                          onClick={() => {
                            const text = prompt("Revealed opponent"),
                              n = Number(prompt("HP"));
                            if (text && n) act("enemy", { text, n });
                          }}
                        >
                          Add foe
                        </button>
                        <button onClick={() => act("next")}>Next turn</button>
                        <button
                          onClick={() => confirm("End combat?") && act("end")}
                        >
                          End combat
                        </button>
                      </>
                    ) : (
                      <button onClick={() => act("combat")}>
                        Roll initiative
                      </button>
                    )}
                    <button onClick={() => act("pause")}>
                      {v.paused ? "Resume" : "Pause"}
                    </button>
                    <button
                      onClick={() => command("scene", "New public scene")}
                    >
                      Set scene
                    </button>
                    <button
                      onClick={() =>
                        command("npc", "Name | DM-only relationship notes")
                      }
                    >
                      Record NPC
                    </button>
                    {v.npcs.map((p: R) => (
                      <p key={p.name}>
                        {p.name} • {p.notes}
                      </p>
                    ))}
                    <button onClick={() => command("note", "DM-only note")}>
                      Private note
                    </button>
                  </>
                )}
              </section>
              <section className="narrative">
                {map || (
                  <>
                    <small>
                      <Icon name="Campaign" /> Current scene
                    </small>
                    <p key={latestEvent?.id} className="story" tabIndex={0}>
                      {latest}
                    </p>
                  </>
                )}
                <Voice
                  casting={v.casting}
                  text={latest}
                  event={latestEvent?.id || 0}
                />
              </section>
            </div>
          )}
          {tab === "Queue" && (
            <section>
              <h2>Pending actions</h2>
              {v.ai && (
                <article>
                  <strong>
                    Live DM ·{" "}
                    {v.dm.busy
                      ? "Thinking…"
                      : v.dm.auto
                        ? "Automatic"
                        : "Manual"}
                  </strong>
                  <p>
                    {v.dm.used} / {v.dm.limit} requests
                  </p>
                  <button
                    onClick={() =>
                      request("dm", { on: !v.dm.auto }).then(load).catch(fail)
                    }
                  >
                    {v.dm.auto
                      ? "Switch to manual"
                      : "Enable automatic replies"}
                  </button>
                  {v.dm.jobs.map((j: R) => (
                    <p key={j.ref}>
                      #{j.ref} · {j.status}{" "}
                      {["failed", "interrupted", "stale"].includes(
                        j.status,
                      ) && (
                        <button
                          onClick={() =>
                            request("dm", { on: true, retry: j.ref })
                              .then(load)
                              .catch(fail)
                          }
                        >
                          Retry
                        </button>
                      )}
                    </p>
                  ))}
                </article>
              )}
              {!v.queue.length && <p>No actions waiting.</p>}
              {v.proposals?.map((p: R) => (
                <article key={p.id}>
                  <p>{p.body}</p>
                  <button
                    onClick={() =>
                      confirm("Apply this proposed change?") &&
                      act("approve", { ref: p.id })
                    }
                  >
                    Approve
                  </button>
                  <button onClick={() => act("deny", { ref: p.id })}>
                    Deny
                  </button>
                </article>
              ))}
              {v.queue.map((a: R) => (
                <article key={a.id}>
                  <small>
                    {a.scope ? "Private" : "Party"} • #{a.id}
                  </small>
                  <p>{a.body}</p>
                  {a.skill && (
                    <p>
                      {a.outcome ||
                        a.skill +
                          " · DC " +
                          a.dc +
                          (a.bonus === null
                            ? " · Confirm modifier"
                            : " · Awaiting roll")}
                    </p>
                  )}
                  <RequestRoll
                    key={a.id + "-" + a.skill}
                    pending={a}
                    hero={heroes.find((p) => p.id === a.hero)!}
                    act={act}
                  />
                  <button
                    onClick={() => {
                      target(a.id);
                      write("");
                    }}
                  >
                    Respond
                  </button>
                  {focus === a.id && (
                    <>
                      <textarea
                        value={text}
                        onChange={(e) => write(e.target.value)}
                      />
                      <button
                        disabled={!text}
                        onClick={() => act("answer", { ref: a.id, text })}
                      >
                        Send response
                      </button>
                      <button
                        onClick={() =>
                          command("reject", "Reason", { ref: a.id })
                        }
                      >
                        Decline
                      </button>
                    </>
                  )}
                </article>
              ))}
            </section>
          )}
          {tab === "Actions" && (
            <section className="actionPanel">
              {current && (
                <div className="turnInfo">
                  Round {v.round} · {current.name} to act
                  <div>
                    {v.order
                      .filter((u: R) => u.hero === h.id)
                      .map((u: R) => (
                        <span key={u.hero}>
                          {u.distance} ft moved ·{" "}
                          {u.bonusUsed ? "Bonus spent" : "Bonus ready"} ·{" "}
                          {u.reactionUsed ? "Reaction spent" : "Reaction ready"}
                        </span>
                      ))}
                  </div>
                </div>
              )}
              <small>
                {v.paused
                  ? "Table paused"
                  : v.queue.length
                    ? v.queue[0].skill &&
                      !v.queue[0].outcome &&
                      v.queue[0].bonus !== null
                      ? "Your roll"
                      : "Waiting for the DM"
                    : current
                      ? current.hero !== h.id
                        ? current.name + " to act"
                        : current.acted
                          ? "Turn complete"
                          : "Your turn"
                      : "Your move"}
              </small>
              <p key={latestEvent?.id} className="story" tabIndex={0}>
                {latest}
              </p>
              {!v.queue.length && (
                <>
                  {!guestPage ? (
                    <button
                      className="mic"
                      onPointerDown={(e) => {
                        e.currentTarget.setPointerCapture(e.pointerId);
                        start();
                      }}
                      onPointerUp={stop}
                      onPointerCancel={stop}
                      onKeyDown={(e) => {
                        if (e.key === " " && !e.repeat) start();
                      }}
                      onKeyUp={stop}
                    >
                      <Icon name="Mic" />
                      {busy || "Hold to speak"}
                    </button>
                  ) : (
                    <p>
                      Type or use your keyboard’s dictation. In-game voice
                      requires a trusted connection.
                    </p>
                  )}
                  <textarea
                    aria-label="Your action"
                    placeholder="What do you do?"
                    value={text}
                    onChange={(e) => write(e.target.value)}
                  />
                  <label>
                    <input
                      type="checkbox"
                      checked={priv}
                      onChange={(e) => hide(e.target.checked)}
                    />{" "}
                    Only the DM
                  </label>
                  <button
                    className="primary"
                    disabled={
                      !!busy ||
                      !!v.paused ||
                      !text.trim() ||
                      !!v.queue.length ||
                      !!(current && (current.hero !== h.id || current.acted))
                    }
                    onClick={async () => {
                      if (sending.current) return;
                      sending.current = true;
                      try {
                        if (
                          await act("say", {
                            text,
                            private: priv,
                            id: draftId.current,
                          })
                        ) {
                          draftId.current = actionId();
                          write("");
                        }
                      } finally {
                        sending.current = false;
                      }
                    }}
                  >
                    Submit action
                  </button>
                  <button
                    onClick={() => {
                      draftId.current = actionId();
                      write("");
                    }}
                  >
                    Clear
                  </button>
                </>
              )}
              {v.queue
                .filter((a: R) => !a.skill || a.body !== latest)
                .map((a: R) => (
                  <p key={a.id}>Pending · {a.body}</p>
                ))}
              {feed(
                v.log
                  .filter((e: R) =>
                    ["answer", "reject", "check"].includes(e.kind),
                  )
                  .slice(0, 3),
              )}
            </section>
          )}
          {(tab === "Character" || tab === "Abilities") && h && (
            <section>
              <h2>{h.name}</h2>
              <p>
                {h.info.species} {h.info.job} {h.info.level} •{" "}
                {h.info.edition || "Unverified"}
              </p>
              <p>
                AC {f.AC || "—"} · {f.Speed || "Speed unknown"} · XP{" "}
                {h.xp ?? f["EXPERIENCE POINTS"] ?? "—"} · Inspiration{" "}
                {f.Inspiration || "—"}
              </p>
              {host && (
                <button
                  onClick={() => {
                    const text = prompt(
                      "AC, Speed, Init, STR, DEX, CON, INT, WIS or CHA",
                    );
                    if (text) amount("correct", { text });
                  }}
                >
                  Correct statistic
                </button>
              )}
              <div className="stats">
                {["STR", "DEX", "CON", "INT", "WIS", "CHA"].map((s, i) => (
                  <div key={s}>
                    <small>{s}</small>
                    <h2>{h.info.scores?.[i] ?? "—"}</h2>
                  </div>
                ))}
              </div>
              {Object.keys(f)
                .filter((k) =>
                  /^(FeaturesTraits|Actions|ProficienciesLang)/.test(k),
                )
                .map((k) => (
                  <p key={k}>{f[k]}</p>
                ))}
            </section>
          )}
          {tab === "Inventory" && h && (
            <section>
              <h2>Pack & purse</h2>
              {!h.items.length && <p>No items recorded.</p>}
              {h.items.map((i: R) => (
                <article key={i.name}>
                  {i.qty} × {i.name} {i.equipped ? "• equipped" : ""}
                  {host && (
                    <>
                      <button
                        onClick={() =>
                          act("item", { hero: h.id, text: i.name, n: -1 })
                        }
                      >
                        −1
                      </button>
                      <button
                        onClick={() => {
                          const to = Number(
                            prompt(
                              heroes.map((x) => x.id + " " + x.name).join(", "),
                            ),
                          );
                          if (to)
                            amount("transfer", { text: i.name, target: to });
                        }}
                      >
                        Transfer
                      </button>
                      <button
                        onClick={() =>
                          act("equip", { hero: h.id, text: i.name })
                        }
                      >
                        Toggle equip
                      </button>
                    </>
                  )}
                </article>
              ))}
              {host && (
                <button
                  onClick={() =>
                    command("item", "Item or currency", { hero: h.id, n: 1 })
                  }
                >
                  Add item
                </button>
              )}
            </section>
          )}
          {tab === "Spells" && h && (
            <section>
              <h2>Spellbook</h2>
              <p>Concentration · {h.focus || "None recorded"}</p>
              {host && (
                <>
                  <button
                    onClick={() =>
                      command("concentration", "Spell name", { hero: h.id })
                    }
                  >
                    Concentrate
                  </button>
                  <button onClick={() => act("concentration", { hero: h.id })}>
                    End focus
                  </button>
                </>
              )}
              {h.slots.map((s: R) => (
                <p key={s.level}>
                  Level {s.level} · {s.left}/{s.max} slots{" "}
                  {host && (
                    <button
                      onClick={() =>
                        act("slot", { hero: h.id, ref: s.level, n: -1 })
                      }
                    >
                      Use
                    </button>
                  )}
                </p>
              ))}
              {host && (
                <button onClick={() => act("rest", { hero: h.id })}>
                  Restore slots
                </button>
              )}
              {Object.keys(f)
                .filter((k) => /^spellName/.test(k))
                .map((k) => (
                  <article key={k}>
                    {f[k]} • {f["spellSource" + k.slice(9)]}
                  </article>
                ))}
              {!h.slots.length && <p>No slots recorded.</p>}
            </section>
          )}
          {tab === "Dice" && (
            <section>
              <h2>Dice tray</h2>
              {[4, 6, 8, 10, 12, 20, 100].map((n) => (
                <button key={n} onClick={() => die("1d" + n)}>
                  d{n}
                </button>
              ))}
              <input
                aria-label="Dice expression"
                value={expr}
                onChange={(e) => die(e.target.value)}
              />
              <select onChange={(e) => choose(e.target.value)}>
                <option>normal</option>
                <option>advantage</option>
                <option>disadvantage</option>
              </select>
              <input
                type="number"
                placeholder="Physical roll (optional)"
                value={physical}
                onChange={(e) => face(e.target.value)}
              />
              <label>
                <input
                  type="checkbox"
                  checked={priv}
                  onChange={(e) => hide(e.target.checked)}
                />{" "}
                Private
              </label>
              <button
                className="primary"
                onClick={() =>
                  act("roll", {
                    text: expr,
                    mode,
                    private: priv,
                    physical: physical ? +physical : undefined,
                  })
                }
              >
                Roll
              </button>
              {feed(v.log.filter((e: R) => e.kind === "roll").slice(0, 8))}
            </section>
          )}
          {tab === "Quests" && (
            <section>
              <h2>Quest log</h2>
              {host && (
                <button onClick={() => command("quest", "Quest title")}>
                  New quest
                </button>
              )}
              {!v.quests.length && <p>No quests recorded.</p>}
              {v.quests.map((q: R) => (
                <p key={q.name}>
                  {q.name} · {q.status}
                  {host && (
                    <button
                      onClick={() => act("quest", { text: q.name, n: 1 })}
                    >
                      Complete
                    </button>
                  )}
                </p>
              ))}
            </section>
          )}
          {tab === "Private" && feed(v.log.filter((e: R) => e.scope === h.id))}
          {tab === "Journal" && (
            <section>
              {host && (
                <button
                  onClick={() =>
                    confirm(
                      "Close this session, save a checkpoint and create a public recap?",
                    ) && act("recap")
                  }
                >
                  Create recap
                </button>
              )}
              {v.summaries.map((s: R) => (
                <details key={s.id}>
                  <summary>
                    Session {s.id} ·{" "}
                    {new Date(s.finish * 1000).toLocaleDateString()}
                  </summary>
                  <p>{s.recap}</p>
                </details>
              ))}
              {journal}
            </section>
          )}
          {tab === "Settings" && (
            <section>
              <h2>Table settings</h2>
              <p>
                {v.base} • Whisper {v.voice ? "ready" : "offline"} • Codex{" "}
                {v.ai ? "enabled" : "disabled"}
              </p>
              <p>Rules · {v.edition}</p>
              {["Mixed", "2014", "2024"].map((s) => (
                <button key={s} onClick={() => act("edition", { text: s })}>
                  {s}
                </button>
              ))}
              <button
                onClick={() => {
                  const text = prompt("Character name"),
                    n = Number(prompt("Full HP")),
                    target = Number(prompt("Dexterity score"));
                  if (text && n && target) act("add", { text, n, target });
                }}
              >
                Create manual hero
              </button>
              <h3>Import a new hero</h3>
              <input
                aria-label="Character sheet"
                type="file"
                accept=".pdf,.json"
                onChange={async (e) => {
                  try {
                    const file = e.target.files?.[0];
                    if (file) {
                      await request(
                        "import",
                        file.name.endsWith(".json")
                          ? JSON.parse(await file.text())
                          : file,
                      );
                      notice("Imported");
                      load();
                    }
                  } catch (err) {
                    fail(err);
                  }
                }}
              />
              <button
                onClick={() =>
                  confirm("Back up and stop the table?") &&
                  request("stop", {})
                    .then(() => notice("Table stopped."))
                    .catch(fail)
                }
              >
                Stop table
              </button>
              <h3>Recovery</h3>
              {v.persistence && (
                <div className="recoveryPanel">
                  <strong>
                    {v.persistence.supervised
                      ? "Persistent mode on"
                      : "Local saves on"}
                  </strong>
                  <p>
                    Moves save immediately.{" "}
                    {v.persistence.supervised
                      ? "Lantern keeps running when you close this tab. Open start.bat to return."
                      : ""}
                  </p>
                  <p>
                    Last event ·{" "}
                    {new Date(v.persistence.lastEvent * 1000).toLocaleString()}
                  </p>
                  {v.persistence.backupError ? (
                    <p role="alert">
                      Backup failed. Check available disk space and try Back up
                      database.
                    </p>
                  ) : (
                    <p>
                      Last backup ·{" "}
                      {new Date(v.persistence.lastBackup).toLocaleString()}
                    </p>
                  )}
                  <p>
                    Lantern keeps up to 12 rotating backups. Changes are copied
                    every 15 minutes. Manual backups are separate.
                  </p>
                </div>
              )}
              <button
                onClick={() =>
                  request("backup", {})
                    .then((r) => notice(r.body))
                    .catch(fail)
                }
              >
                Back up database
              </button>
              <button onClick={() => act("checkpoint")}>Checkpoint</button>
              {v.checkpoints.map((p: R) => (
                <button
                  key={p.id}
                  onClick={() =>
                    confirm("Restore game state to checkpoint " + p.id + "?") &&
                    act("restore", { ref: p.id })
                  }
                >
                  Restore #{p.id}
                </button>
              ))}
              <h3>Usage · {v.usage.length} requests</h3>
              <p>
                AI replies {v.usage.filter((x: R) => x.action).length} ·
                Transcriptions {v.usage.filter((x: R) => !x.action).length}
              </p>
              {v.usage.slice(-10).map((u: R) => (
                <p key={u.id}>
                  {u.ms} ms · {u.metrics}
                </p>
              ))}
            </section>
          )}
        </>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  token.startsWith("join-") || token === "waiting" ? <Join /> : <App />,
);
