import { mkdirSync, copyFileSync, constants } from "node:fs";
mkdirSync("data", { recursive: true });
try {
  copyFileSync("demo.json", "data/seed.json", constants.COPYFILE_EXCL);
} catch (error) {
  if (error.code !== "EEXIST") throw error;
}
