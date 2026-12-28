export const originals = [
  "bm_george",
  "bm_fable",
  "bm_lewis",
  "bm_daniel",
  "bf_emma",
  "bf_alice",
  "bf_lily",
  "bf_isabella",
  "af_heart",
  "af_nicole",
  "af_sky",
  "af_bella",
  "am_michael",
  "am_fenrir",
  "am_onyx",
  "am_puck",
  "am_adam",
  "am_echo",
  "am_eric",
  "am_liam",
  "am_santa",
  "af_alloy",
  "af_aoede",
  "af_jessica",
  "af_kore",
  "af_nova",
  "af_river",
  "af_sarah",
] as const;
export const roles = [
  "warden",
  "bard",
  "herald",
  "raven",
  "voyager",
  "sage",
] as const;
export const featured = [
  "qwen_moorland",
  "pocket_anna",
  "bm_fable",
  "bf_isabella",
  "pocket_michael",
] as const;
export const cast = [
  ...roles,
  ...originals,
  "qwen_moorland",
  "pocket_anna",
  "pocket_michael",
] as const;
export type Rule = { kind: "name" | "type"; label: string; voice: string };
export type Casting = {
  narrator: string;
  dialogue: string;
  rules: Rule[];
  revision: string;
  parts: (string | null)[];
};
type Base = (typeof originals)[number];
export const profiles: Record<
  (typeof roles)[number],
  {
    name: string;
    style: string;
    lead: Base;
    second: Base;
    mix: number;
    pace: number;
  }
> = {
  warden: {
    name: "The Crypt Warden",
    style: "Low, measured suspense",
    lead: "bm_george",
    second: "bm_daniel",
    mix: 0.38,
    pace: 0.91,
  },
  bard: {
    name: "The Tavern Bard",
    style: "Lively, quick turns",
    lead: "bm_fable",
    second: "bm_lewis",
    mix: 0.34,
    pace: 1.04,
  },
  herald: {
    name: "The Battle Herald",
    style: "Forceful, urgent calls",
    lead: "am_fenrir",
    second: "am_eric",
    mix: 0.42,
    pace: 1.02,
  },
  raven: {
    name: "The Raven King",
    style: "Dark, deliberate threats",
    lead: "am_onyx",
    second: "am_michael",
    mix: 0.32,
    pace: 0.89,
  },
  voyager: {
    name: "The Wayfarer",
    style: "Curious, light on his feet",
    lead: "am_puck",
    second: "am_liam",
    mix: 0.44,
    pace: 1.01,
  },
  sage: {
    name: "The Old Spellbinder",
    style: "Warm, unhurried tales",
    lead: "am_santa",
    second: "am_echo",
    mix: 0.39,
    pace: 0.94,
  },
};
export function profile(id: string) {
  return roles.includes(id as (typeof roles)[number])
    ? profiles[id as (typeof roles)[number]]
    : undefined;
}
export function voiceName(id: string) {
  if (id === "qwen_moorland") return "Moorland";
  if (id === "pocket_anna") return "Anna";
  if (id === "pocket_michael") return "Michael · Pocket";
  return profile(id)?.name || id.slice(3, 4).toUpperCase() + id.slice(4);
}
export const samples = {
  ferryman:
    "The ferryman knows every soul in this village. So why, when you tell him your name, does he take a step back?",
  suspense:
    "Three knocks. Then silence. Under your chair, the floorboards begin to breathe.",
  battle:
    "The gates burst open! A dragon dives through the smoke, straight for you. What do you do?",
  dialogue: "Keep your voice down. I know what sleeps beneath this inn.",
};
function words(s: string) {
  return (
    " " +
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim() +
    " "
  );
}
function speaker(before: string, after: string, rules: Rule[]) {
  const verb =
    "(?:says?|said|asks?|asked|whispers?|whispered|replies|replied|mutters?|muttered|calls?|called|shouts?|shouted|growls?|growled|answers?|answered|warns?|warned|adds?|added|cries|cried|snaps?|snapped|murmurs?|murmured)";
  const lead =
    before
      .split(/[.!?…;\n]/)
      .at(-1)
      ?.trim() || "";
  const tail = after.split(/[.!?…;\n]/)[0].trim();
  const subject =
    lead.match(
      new RegExp(
        "^(.+?)\\s+" +
          verb +
          "(?:\\s+(?:softly|quietly|sharply|to you))?[, :] *$",
        "i",
      ),
    )?.[1] ||
    lead.match(/^(.+):$/)?.[1] ||
    tail.match(new RegExp("^" + verb + "\\s+(.+)$", "i"))?.[1] ||
    tail.match(new RegExp("^(.+?)\\s+" + verb + "$", "i"))?.[1];
  if (!subject) return null;
  const phrase = words(subject);
  const matches = rules.filter((r) => phrase.includes(words(r.label)));
  return (
    matches.sort((a, b) =>
      a.kind === b.kind
        ? b.label.length - a.label.length
        : a.kind === "name"
          ? -1
          : 1,
    )[0]?.voice ?? null
  );
}
export function lines(text: string, rules: Rule[] = []) {
  const chunks: {
    speech: string;
    dialogue: boolean;
    assigned: string | null;
  }[] = [];
  const sections = text.split(/(“[^”]+”|"[^"]+")/g);
  for (const [i, section] of sections.entries()) {
    const dialogue = /^[“"]/.test(section);
    const assigned = dialogue
      ? speaker(sections[i - 1] || "", sections[i + 1] || "", rules)
      : null;
    const clean = section
      .replace(/[“”"]/g, "")

      .replace(/\s+/g, " ")
      .trim();
    if (!clean) continue;
    const sentences = clean.match(/[^.!?…]+[.!?…]*/g) || [clean];
    let pending = "";
    for (const s of sentences) {
      const sentence = s.trim();
      if (pending.length + sentence.length > 160 && pending) {
        chunks.push({ speech: pending, dialogue, assigned });
        pending = "";
      }
      pending = (pending + " " + sentence).trim();
      while (pending.length > 190) {
        let end = pending.lastIndexOf(" ", 190);
        if (end < 70) end = 190;
        chunks.push({ speech: pending.slice(0, end), dialogue, assigned });
        pending = pending.slice(end).trim();
      }
    }
    if (pending) chunks.push({ speech: pending, dialogue, assigned });
  }
  return chunks.map((c) => ({
    ...c,
    caption: c.speech,
    speech: c.speech,
  }));
}
