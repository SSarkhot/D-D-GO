import React, { useRef, useState } from "react";
const paths: Record<string, string> = {
  Table: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  Campaign: "M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5Q17 3 12 6v15",
  Party:
    "M9 12a4 4 0 1 0 0-8 4 4 0 1 0 0 8M2 21q0-6 7-6t7 6M16 5q6 3 0 7m2 4q4 1 4 5",
  Queue: "M3 4h18v13H10l-6 4v-4H3zM7 9h10M7 13h6",
  Character: "M12 2l9 4v6q-1 6-9 10-8-4-9-10V6zM12 7v9M8 11h8",
  Inventory: "M4 8h16l2 13H2zM8 8Q8 2 12 2t4 6M8 13h8",
  Spells: "M11 3Q10 11 2 12q8 1 9 10 1-9 9-10-8-1-9-9M19 2v5M16.5 4.5h5",
  Quests: "M5 22V3M5 4q4-3 8 0t7 0v10q-3 3-7 0t-8 0",
  Journal: "M5 3h15v18H5zM9 3v18M13 8h4M13 12h3",
  Settings: "M3 6h6m4 0h8M3 17h10m4 0h4M9 3h4v6H9zM13 14h4v6h-4z",
  Actions: "M3 20L20 3m-6 1 7-2-2 7M4 12l8 8M2 17l5 5",
  Dice: "M12 2l10 6v9l-10 5-10-5V8z M2 8l10 5 10-5M12 13v9M12 2v11",
  Private: "M4 10h16v11H4zM8 10V6a4 4 0 0 1 8 0v4M12 14v3",
  More: "M4 6h16M4 12h16M4 18h16",
  TV: "M2 4h20v14H2zM8 22h8M12 18v4",
  Mic: "M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v4M8 22h8",
};
export function Icon({ name }: { name: string }) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name] || paths.Spells} />
    </svg>
  );
}
export function Navigation({
  tabs,
  tab,
  go,
  count,
  requests,
}: {
  tabs: string[];
  tab: string;
  go: (t: string) => void;
  count: number;
  requests: number;
}) {
  const [open, toggle] = useState(false);
  const home =
    tabs[0] === "Table"
      ? ["Table", "Party", "Queue"]
      : ["Actions", "Character", "Dice"];
  const more = useRef<HTMLButtonElement>(null);
  return (
    <nav
      aria-label="Game sections"
      className={open ? "expanded" : ""}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          toggle(false);
          more.current?.focus();
        }
      }}
    >
      <div className="wordmark">
        <img src="/lantern.svg" alt="" width="34" />
        Lantern
      </div>
      {tabs.map((t) => (
        <button
          key={t}
          aria-current={tab === t ? "page" : undefined}
          className={
            (tab === t ? "chosen " : "") +
            (home.includes(t) ? "quick" : "extra")
          }
          onClick={() => {
            toggle(false);
            go(t);
          }}
        >
          <Icon name={t} />
          {t}
          {((t === "Queue" && count > 0) ||
            (t === "Party" && requests > 0)) && (
            <b>{t === "Queue" ? count : requests}</b>
          )}
        </button>
      ))}
      <button
        ref={more}
        className={"more " + (!home.includes(tab) ? "chosen" : "")}
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <Icon name="More" />
        {open ? "Close" : "More"}
      </button>
    </nav>
  );
}
export function Setup({
  go,
  title,
  online,
  total,
  lan,
  requests,
}: {
  go: (t: string) => void;
  title: string;
  online: number;
  total: number;
  lan: boolean;
  requests: number;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  function visit(t: string) {
    dialog.current?.close();
    go(t);
  }
  return (
    <>
      <button className="setup" onClick={() => dialog.current?.showModal()}>
        <Icon name="Settings" />
        Set up game
      </button>
      <dialog ref={dialog} aria-labelledby="setup-title">
        <form method="dialog">
          <button aria-label="Close setup">×</button>
        </form>
        <small>Game master</small>
        <h2 id="setup-title">Gather your party</h2>
        <p>{title} is loaded. You can pick up where you left off.</p>
        <button className="step" onClick={() => visit("Campaign")}>
          <Icon name="Campaign" />
          <span>
            Choose a campaign
            <em>
              Import a PDF or text file and review the opening in private.
            </em>
          </span>
          ›
        </button>
        <button className="step" onClick={() => visit("Settings")}>
          <Icon name="Character" />
          <span>
            Add characters
            <em>
              {total} at the table. Import a character sheet or create a hero.
            </em>
          </span>
          ›
        </button>
        <button className="step" onClick={() => visit("Party")}>
          <Icon name="Party" />
          <span>
            Invite players · {online}/{total} online
            <em>
              {requests
                ? requests + " devices awaiting approval"
                : lan
                  ? "Show each player their QR code, then approve their device."
                  : "Local preview only. Enable phone access before sharing QR codes."}
            </em>
          </span>
          ›
        </button>
        <a className="step" href="/tv" target="_blank" rel="noreferrer">
          <Icon name="TV" />
          <span>
            Open shared display
            <em>
              Move this window to the TV. Turn on Auto for spoken narration.
            </em>
          </span>
          ↗
        </a>
        <button className="primary" onClick={() => visit("Table")}>
          Return to table
        </button>
      </dialog>
    </>
  );
}
