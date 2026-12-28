import React, { useEffect, useRef, useState } from "react";
import {
  originals,
  featured,
  type Casting,
  type Rule,
  roles,
  profiles,
  voiceName,
  lines,
  samples,
} from "./speakers.ts";
const tv = location.pathname === "/tv";
export function Voice({
  text,
  event,
  casting,
}: {
  text: string;
  event: number;
  casting?: Casting;
}) {
  const [rules, setRules] = useState<Rule[]>(
    casting?.rules ||
      (tv
        ? []
        : [
            { kind: "type", label: "old man", voice: "sage" },
            { kind: "type", label: "elderly man", voice: "sage" },
            { kind: "type", label: "female mercenary", voice: "pocket_anna" },
            { kind: "type", label: "male mercenary", voice: "pocket_michael" },
            { kind: "type", label: "old woman", voice: "bf_isabella" },
            { kind: "type", label: "he", voice: "bm_fable" },
            { kind: "type", label: "she", voice: "af_nicole" },
          ]),
  );
  const [kind, setKind] = useState<Rule["kind"]>("name"),
    [label, setLabel] = useState(""),
    [pick, setPick] = useState("pocket_anna");
  const [notice, setNotice] = useState("");
  const revision = useRef(casting?.revision);
  useEffect(() => {
    if (casting && casting.revision !== revision.current) {
      revision.current = casting.revision;
      setN(casting.narrator);
      setD(casting.dialogue);
      setRules(casting.rules);
    }
  }, [casting?.revision]);
  async function save() {
    try {
      const result = await fetch("/api/casting", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ narrator, dialogue, rules }),
      });
      if (!result.ok) throw Error();
      setNotice("Cast saved for this table and TV");
    } catch {
      setNotice(
        "Could not save cast. Check your host session and assignments.",
      );
    }
  }
  const [narrator, setN] = useState(
    casting?.narrator || localStorage.getItem("kokoro-narrator") || "warden",
  );
  const [dialogue, setD] = useState(
    casting?.dialogue || localStorage.getItem("kokoro-dialogue") || "af_nicole",
  );
  const [auto, setAuto] = useState(
    tv && localStorage.getItem("lantern-auto") === "yes",
  );
  const [rate, speed] = useState(1),
    [vol, volume] = useState(1),
    [status, report] = useState("Ready");
  const [caption, subtitle] = useState("");
  const previous = useRef(event),
    player = useRef<HTMLAudioElement>(null),
    generation = useRef(0),
    tail = useRef(Promise.resolve()),
    cancel = useRef(() => {}),
    settings = useRef({ rate, vol });
  settings.current = { rate, vol };
  useEffect(() => {
    if (player.current) {
      player.current.volume = vol;
      player.current.playbackRate = rate;
    }
  }, [vol, rate]);
  function stop() {
    generation.current++;
    cancel.current();
    tail.current = Promise.resolve();
    subtitle("");
    report("Stopped");
  }
  useEffect(
    () => () => {
      generation.current++;
      cancel.current();
    },
    [],
  );
  const [sample, setSample] = useState<"suspense" | "battle">("suspense");
  function preview(voice: string, line: keyof typeof samples) {
    stop();
    speak({ voice, sample: voice === "qwen_moorland" ? "ferryman" : line });
  }
  function speak(demo?: { voice: string; sample: keyof typeof samples }) {
    const current = generation.current;
    const active = () => current === generation.current;
    const chunks = demo
      ? [
          {
            dialogue: demo.sample === "dialogue",
            speech: samples[demo.sample],
            caption: "",
          },
        ]
      : lines(text, rules);
    const voiceAt = (i: number): string =>
      demo?.voice ??
      (chunks[i].dialogue
        ? (tv
            ? casting?.parts[i]
            : (chunks[i] as ReturnType<typeof lines>[number]).assigned) ||
          dialogue
        : narrator);
    async function get(index: number) {
      if (!active() || !chunks[index]) return null;
      const voice = voiceAt(index);
      try {
        const r = await fetch(demo ? "/api/audition" : "/api/kokoro", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(demo ?? { event, index, voice }),
        });
        if (!r.ok) return null;
        return await r.blob();
      } catch {
        return null;
      }
    }
    tail.current = tail.current
      .then(async () => {
        if (!active()) return;
        let next = get(0);
        const audio = player.current!;
        for (let i = 0; i < chunks.length; i++) {
          if (!active()) return;
          report(
            "Preparing " +
              voiceName(voiceAt(i)) +
              " · " +
              (i + 1) +
              " of " +
              chunks.length +
              (voiceAt(i) === "qwen_moorland" && !demo
                ? " · New lines can take minutes"
                : "…"),
          );
          const blob = await next;
          if (!active()) return;
          if (!blob) throw Error();
          next = get(i + 1);
          const url = URL.createObjectURL(blob);
          try {
            await new Promise<void>((resolve, reject) => {
              audio.onplaying = () => {
                if (!active()) return;
                if (tv && !demo)
                  subtitle(
                    (chunks[i].dialogue ? "“" : "") +
                      chunks[i].caption +
                      (chunks[i].dialogue ? "”" : ""),
                  );
                report("Speaking · " + voiceName(voiceAt(i)));
              };
              audio.onended = () => resolve();
              audio.onerror = () => reject();
              cancel.current = () => {
                audio.pause();
                resolve();
              };
              audio.src = url;
              audio.volume = settings.current.vol;
              audio.playbackRate = settings.current.rate;
              audio.play().catch(reject);
            });
          } finally {
            URL.revokeObjectURL(url);
          }
        }
        if (active()) subtitle("");
        if (active())
          report(
            demo
              ? "Preview finished · " + voiceName(demo.voice)
              : "Narration finished",
          );
      })
      .catch(() => {
        if (active()) subtitle("");
        if (active())
          report("Audio unavailable or blocked. Press Read aloud to retry.");
      });
  }
  useEffect(() => {
    if (auto && previous.current !== event) speak();
    previous.current = event;
  }, [event]);
  function choice(label: string, value: string, change: (s: string) => void) {
    return (
      <label>
        {label}{" "}
        <select
          value={value}
          onChange={(e) => {
            change(e.target.value);
            setNotice("");
            if (label !== "Voice" && !casting)
              localStorage.setItem(
                "kokoro-" + label.toLowerCase(),
                e.target.value,
              );
          }}
        >
          <optgroup label="Table favourites">
            {featured.map((v) => (
              <option key={v} value={v}>
                {voiceName(v)}
                {v === "qwen_moorland" ? " · slow" : ""}
              </option>
            ))}
          </optgroup>
          <optgroup label="Fantasy blends">
            {roles.map((v) => (
              <option key={v} value={v}>
                {profiles[v].name}
              </option>
            ))}
          </optgroup>
          <optgroup label="Kokoro originals">
            {originals
              .filter((v) => v !== "bm_fable" && v !== "bf_isabella")
              .map((v) => (
                <option key={v} value={v}>
                  {v[3].toUpperCase() + v.slice(4)} ·{" "}
                  {v[0] === "b" ? "UK" : "US"}
                </option>
              ))}
          </optgroup>
        </select>
      </label>
    );
  }
  return (
    <>
      {tv && (
        <p
          key={caption || event}
          tabIndex={0}
          className={"story " + (caption ? "caption" : "")}
        >
          {caption || text}
        </p>
      )}
      <div className="playback">
        <small>
          {voiceName(narrator)} · {voiceName(dialogue)}
        </small>{" "}
        <div>
          <button
            onClick={() => {
              stop();
              speak();
            }}
          >
            Read aloud
          </button>
          <button
            onClick={() => {
              const p = player.current!;
              if (!p.src || p.ended || status === "Stopped") return;
              if (p.paused) p.play().catch(() => report("Playback blocked"));
              else {
                p.pause();
                report("Paused");
              }
            }}
          >
            Pause / resume
          </button>
          <button onClick={stop}>Skip</button>
          <button
            onClick={() => {
              if (tv) localStorage.setItem("lantern-auto", auto ? "no" : "yes");
              setAuto(!auto);
            }}
          >
            Auto · {auto ? "on" : "off"}
          </button>
        </div>
        <span role="status">{status}</span>
      </div>
      <details>
        <summary>Local voices · Change cast and speed</summary>
        <h3>Table favourites</h3>
        <p>{samples.ferryman}</p>
        {featured.map((id) => (
          <button key={id} onClick={() => preview(id, "ferryman")}>
            ▶ {voiceName(id)}
          </button>
        ))}
        <p>
          Moorland uses a recorded preview. New lines can take minutes and vary
          in tone.
        </p>
        <h3>Audition a storyteller</h3>
        <button
          aria-pressed={sample === "suspense"}
          className={sample === "suspense" ? "chosen" : ""}
          onClick={() => setSample("suspense")}
        >
          Suspense
        </button>
        <button
          aria-pressed={sample === "battle"}
          className={sample === "battle" ? "chosen" : ""}
          onClick={() => setSample("battle")}
        >
          Battle
        </button>
        <p>
          <i>{samples[sample]}</i>
        </p>
        <div className="auditions">
          {roles.map((id) => (
            <div key={id}>
              <strong>{profiles[id].name}</strong>
              <span>{profiles[id].style}</span>
              <button
                aria-label={"Preview " + profiles[id].name}
                onClick={() => preview(id, sample)}
              >
                ▶ Listen
              </button>
              <button
                aria-pressed={narrator === id}
                className={narrator === id ? "chosen" : ""}
                onClick={() => {
                  setN(id);
                  setNotice("");
                  if (label !== "Voice" && !casting) setNotice("");
                  if (!casting) localStorage.setItem("kokoro-narrator", id);
                }}
              >
                {narrator === id ? "Selected" : "Use voice"}
              </button>
            </div>
          ))}
        </div>
        <h3>Cast</h3>
        <div>
          {choice("Narrator", narrator, setN)}
          <button onClick={() => preview(narrator, sample)}>
            Test narrator
          </button>
          <br />
          {choice("Dialogue", dialogue, setD)}
          <button onClick={() => preview(dialogue, "dialogue")}>
            Test dialogue
          </button>
        </div>
        {!tv ? (
          <section>
            <h3>Character voices</h3>
            <p>
              A name takes priority over a type. Other quotes use Dialogue. For
              example, Mara says, “Wait.” Or the old man whispers, “Run.”
            </p>
            <label>
              Assign by{" "}
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as Rule["kind"])}
              >
                <option value="name">Character name</option>
                <option value="type">Character type</option>
              </select>
            </label>
            <input
              aria-label="Character or type"
              placeholder={
                kind === "name" ? "Mara" : "old man, female mercenary…"
              }
              maxLength={60}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            {choice("Voice", pick, setPick)}
            <button onClick={() => preview(pick, "dialogue")}>
              Test voice
            </button>
            <button
              disabled={!/[\p{L}\p{N}]/u.test(label)}
              onClick={() => {
                setRules([
                  ...rules.filter(
                    (r) =>
                      r.kind !== kind ||
                      r.label.toLowerCase() !== label.trim().toLowerCase(),
                  ),
                  { kind, label: label.trim(), voice: pick },
                ]);
                setLabel("");
                setNotice("");
              }}
            >
              Assign voice
            </button>
            {rules.map((r, i) => (
              <div key={i}>
                {r.kind === "type" ? "Type" : "Name"} · {r.label} →{" "}
                {voiceName(r.voice)}{" "}
                <button
                  onClick={() => {
                    setRules(rules.filter((x) => x !== r));
                    setNotice("");
                  }}
                >
                  Remove
                </button>
              </div>
            ))}
            <p>
              <button onClick={save}>Save cast to TV</button> {notice}
            </p>
          </section>
        ) : (
          casting && (
            <p>
              Using the DM’s cast. Changes here last until reload or the DM
              saves again.
            </p>
          )
        )}
        <audio ref={player} preload="auto" />
        <label>
          Speed
          <input
            type="range"
            min=".7"
            max="1.4"
            step=".05"
            value={rate}
            onChange={(e) => speed(+e.target.value)}
          />
        </label>
        <label>
          Volume
          <input
            type="range"
            min="0"
            max="1"
            step=".05"
            value={vol}
            onChange={(e) => volume(+e.target.value)}
          />
        </label>
      </details>
    </>
  );
}
