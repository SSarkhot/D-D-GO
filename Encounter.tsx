import React, { useState } from "react";
type Row = Record<string, any>;
type Act = (op: string, data?: Row) => Promise<boolean>;
const resources = [
  ["Action", "acted"],
  ["Bonus action", "bonusUsed"],
  ["Reaction", "reactionUsed"],
];
function square(n: number) {
  return String.fromCharCode(65 + (n % 8)) + (Math.floor(n / 8) + 1);
}
export function Encounter({
  v,
  selected,
  act,
  pick,
}: {
  v: Row;
  selected: Row;
  act: Act;
  pick: (n: number) => void;
}) {
  const [place, setPlace] = useState(false);
  const host = v.actor === -1,
    order: Row[] = v.order,
    active = order[v.turn],
    unit = host ? order.find((u) => u.hero === selected.id) : active;
  const speed = selected.info?.fields?.Speed?.toString().match(/^\d+/)?.[0];
  if (!active || !unit) return null;
  const canMove = host && (place || unit.hero === active.hero);
  return (
    <div className="battle">
      <small>Round {v.round} · Initiative</small>
      <h2>{active.name} to act</h2>
      <div className="initiative">
        {order.map((u, i) => (
          <button
            key={u.hero}
            disabled={!host}
            aria-pressed={i === v.turn}
            className={i === v.turn ? "chosen" : ""}
            onClick={() => pick(u.hero)}
          >
            {u.name} · {u.initiative}
          </button>
        ))}
      </div>
      {host && (
        <div className="resources">
          <strong>{unit.name}</strong> · {unit.distance}
          {speed ? " / " + speed : ""} ft moved
          <div>
            {resources.map(([label, key]) => (
              <button
                key={key}
                aria-pressed={!!unit[key]}
                onClick={() =>
                  act("resource", {
                    hero: unit.hero,
                    text: label,
                    n: unit[key] ? 0 : 1,
                  })
                }
              >
                {label} · {unit[key] ? "used" : "ready"}
              </button>
            ))}
          </div>
          <label>
            <input
              type="checkbox"
              checked={place}
              onChange={(e) => setPlace(e.target.checked)}
            />
            Place freely for setup or special movement
          </label>
          <p>
            {canMove
              ? (place ? "Place " : "Move ") +
                unit.name +
                " on an empty square."
              : "Select " + active.name + " to move."}{" "}
            Each square is 5 ft.
          </p>
        </div>
      )}
      <div className="map" aria-label="Battlefield">
        {Array.from({ length: 64 }, (_, i) => {
          const occupant = order.find((u) => u.x + u.y * 8 === i);
          const label = square(i);
          const dist =
            5 *
            Math.max(
              Math.abs(unit.x - (i % 8)),
              Math.abs(unit.y - Math.floor(i / 8)),
            );
          const near =
            canMove && !place && speed && dist + unit.distance <= Number(speed);
          return (
            <button
              key={i}
              disabled={!host || (!canMove && !occupant)}
              aria-label={label + " " + (occupant?.name || "empty")}
              title={occupant?.name || label}
              className={
                occupant
                  ? occupant.hero === active.hero
                    ? "activeToken"
                    : "token"
                  : near
                    ? "near"
                    : ""
              }
              onClick={() =>
                occupant
                  ? pick(occupant.hero)
                  : act("move", {
                      hero: unit.hero,
                      n: i,
                      text: place ? "place" : "",
                    })
              }
            >
              {occupant ? <strong>{occupant.name.slice(0, 2)}</strong> : label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
export function Health({ hero, act }: { hero: Row; act: Act }) {
  const [op, choose] = useState(""),
    [working, wait] = useState(false);
  const names: Record<string, string> = {
    damage: "Damage",
    heal: "Heal",
    temp: "Temporary HP",
    xp: "Award XP",
  };
  return (
    <>
      <div>
        {Object.keys(names)
          .filter((k) => !hero.enemy || k !== "xp")
          .map((k) => (
            <button
              key={k}
              aria-pressed={k === op}
              className={k === op ? "chosen" : ""}
              onClick={() => choose(k === op ? "" : k)}
            >
              {names[k]}
            </button>
          ))}
      </div>
      {op && (
        <form
          className="adjust"
          key={op}
          onSubmit={async (e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            wait(true);
            try {
              if (
                await act(op, {
                  hero: hero.id,
                  n: Number(data.get("amount")),
                  text: String(data.get("type") || ""),
                })
              )
                choose("");
            } finally {
              wait(false);
            }
          }}
        >
          <label>
            {names[op]} · {hero.name}
            <input
              autoFocus
              type="number"
              name="amount"
              inputMode="numeric"
              min={op === "temp" ? 0 : 1}
              max="100000"
              required
            />
          </label>
          {op === "damage" && (
            <label>
              Damage type (optional)
              <input name="type" placeholder="Fire, cold…" />
            </label>
          )}
          <button className="primary" disabled={working}>
            Apply {names[op].toLowerCase()}
          </button>
          <button type="button" onClick={() => choose("")}>
            Cancel
          </button>
        </form>
      )}
    </>
  );
}
