export const abilities = [
  "Strength",
  "Dexterity",
  "Constitution",
  "Intelligence",
  "Wisdom",
  "Charisma",
];
const skills = [
  "Athletics",
  "Acrobatics",
  "Animal Handling",
  "Arcana",
  "Deception",
  "History",
  "Insight",
  "Intimidation",
  "Investigation",
  "Medicine",
  "Nature",
  "Perception",
  "Performance",
  "Persuasion",
  "Religion",
  "Sleight of Hand",
  "Stealth",
  "Survival",
];
export const tests = [
  ...skills,
  ...abilities,
  ...abilities.map((a) => a + " save"),
];
export function modifier(
  sheet: { fields?: Record<string, string>; scores?: number[] },
  label: string,
) {
  const i = abilities.indexOf(label);
  if (i >= 0) {
    const score = sheet.scores?.[i];
    return score ? Math.floor((score - 10) / 2) : null;
  }
  const key = label.endsWith(" save")
    ? "ST " + label.slice(0, -5)
    : label === "Animal Handling"
      ? "Animal"
      : label.replaceAll(" ", "");
  const value = Object.entries(sheet.fields || {}).find(
    ([name]) => name.trim() === key,
  )?.[1];
  return value != null && /^[+-]?\d{1,2}$/.test(String(value))
    ? Number(value)
    : null;
}
