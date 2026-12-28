import React, { useState } from "react";
import { tests, modifier } from "./checks.ts";
import { Icon } from "./Navigation.tsx";
type Row = Record<string, any>;
type Act = (op: string, data: Row) => Promise<boolean>;
export function RequestRoll({
  hero,
  pending,
  act,
}: {
  hero: Row;
  pending?: Row;
  act: Act;
}) {
  const [skill, setSkill] = useState<string>(pending?.skill || "Investigation");
  const bonus = modifier(hero.info, skill);
  if (hero.enemy || pending?.outcome) return null;
  return (
    <details className="rollForm">
      <summary>
        {pending?.skill ? "Edit requested roll" : "Request roll"}
      </summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = new FormData(form);
          if (
            await act("check", {
              hero: hero.id,
              ref: pending?.id,
              skill,
              n: Number(data.get("dc")),
              mode: data.get("mode"),
              bonus: Number(data.get("bonus")),
              private: data.has("private"),
            })
          )
            form.closest("details")!.open = false;
        }}
      >
        <label>
          Check or save
          <select value={skill} onChange={(e) => setSkill(e.target.value)}>
            {tests.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label>
          Difficulty
          <input
            required
            name="dc"
            type="number"
            min="1"
            max="40"
            defaultValue={pending?.dc || 12}
          />
        </label>
        <label>
          Modifier
          <input
            required
            name="bonus"
            key={skill}
            type="number"
            min="-30"
            max="60"
            defaultValue={
              skill === pending?.skill ? (pending.bonus ?? "") : (bonus ?? "")
            }
            placeholder="Confirm bonus"
          />
        </label>
        <label>
          Roll mode
          <select name="mode" defaultValue={pending?.mode || "normal"}>
            <option value="normal">Normal</option>
            <option value="advantage">Advantage</option>
            <option value="disadvantage">Disadvantage</option>
          </select>
        </label>
        {!pending && (
          <label>
            <input type="checkbox" name="private" />
            Only the player and DM
          </label>
        )}
        <button className="primary">Send to {hero.name}</button>
      </form>
    </details>
  );
}
export function RollPrompt({
  check,
  act,
  paused,
}: {
  check: Row;
  act: Act;
  paused: boolean;
}) {
  const [busy, toggle] = useState(false);
  async function roll(physical?: number) {
    toggle(true);
    try {
      await act("roll", { ref: check.id, physical });
    } finally {
      toggle(false);
    }
  }
  return (
    <section className="challenge" aria-live="polite">
      <small>
        <Icon name="Dice" />
        {check.scope ? "Private roll" : "Party roll"}
      </small>
      <h2>{check.skill}</h2>
      {check.outcome ? (
        <p>{check.outcome}</p>
      ) : check.bonus == null ? (
        <p>The DM needs to confirm your modifier.</p>
      ) : (
        <>
          <p>
            {check.mode === "normal"
              ? "Roll a d20"
              : check.mode === "advantage"
                ? "Roll twice and keep the higher die"
                : "Roll twice and keep the lower die"}
            . Your {check.bonus >= 0 ? "+" : ""}
            {check.bonus} modifier is included.
          </p>
          <button
            disabled={paused || busy}
            className="primary"
            onClick={() => roll()}
          >
            Roll {check.skill}
          </button>
          {check.mode === "normal" && (
            <details>
              <summary>Use a physical die</summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  roll(Number(new FormData(e.currentTarget).get("face")));
                }}
              >
                <label>
                  Die face
                  <input
                    required
                    type="number"
                    inputMode="numeric"
                    name="face"
                    min="1"
                    max="20"
                  />
                </label>
                <button disabled={paused || busy}>Submit roll</button>
              </form>
            </details>
          )}
        </>
      )}
    </section>
  );
}
