import { extract } from "./pdf.ts";
import { z } from "zod";
export async function importCharacter(data: unknown) {
  const f = Buffer.isBuffer(data)
    ? await extract(data)
    : z.record(z.string().max(80), z.string().max(5000)).parse(data);
  const name = z.string().trim().min(1).max(60).parse(f.CharacterName);
  const scores = ["STR", "DEX", "CON", "INT", "WIS", "CHA"].map((k) =>
    z.coerce.number().int().min(1).max(30).parse(f[k]),
  );
  const hp = z.coerce.number().int().min(1).max(10000).parse(f.MaxHP);
  const [job, level] = (f["CLASS  LEVEL"] || "").split(" ");
  return {
    name,
    player: name,
    species: f.RACE,
    job,
    level,
    hp,
    scores,
    fields: f,
    edition: f.FeaturesTraits1?.includes("PHB-2024")
      ? "2024"
      : f.FeaturesTraits1?.includes("PHB ")
        ? "2014"
        : "Unknown",
  };
}
