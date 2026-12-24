import { readFileSync, writeFileSync } from "node:fs";
import { format } from "prettier";
import { parseChangelog } from "../src/domain/news.ts";

/** Prepares CHANGELOG.md for the page Nastavení → Co je nového: `npm run news`. */
const releases = parseChangelog(readFileSync("CHANGELOG.md", "utf8"));
writeFileSync(
  "src/domain/news.json",
  await format(JSON.stringify(releases), { parser: "json" }),
);
console.log(`${releases.length} releases, newest ${releases[0]?.version}`);
