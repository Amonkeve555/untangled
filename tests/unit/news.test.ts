import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseChangelog } from "../../src/domain/news";
import news from "../../src/domain/news.json";
import { version } from "../../package.json";

test("the page of news follows the changelog and the version of the app", () => {
  const releases = parseChangelog(readFileSync("CHANGELOG.md", "utf8"));
  assert.deepEqual(
    news,
    releases,
    "CHANGELOG.md changed: run `npm run news` and commit src/domain/news.json",
  );
  assert.equal(releases[0].version, version);
  assert.equal(releases.at(-1)!.version, "0.14.0");
  for (const release of releases) {
    assert.match(release.version, /^\d+\.\d+\.\d+$/);
    assert.match(release.date, /^\d{1,2}\. \d{1,2}\. \d{4}$/);
    assert.ok(release.summary, release.version);
    assert.ok(release.groups.length, release.version);
    for (const group of release.groups)
      assert.ok(group.items.length, `${release.version} ${group.title}`);
  }
  // Marks of Markdown and notes for whoever publishes the release stay out.
  assert.doesNotMatch(JSON.stringify(news), /\*\*|\]\(|dá se vrátit/);
});

test("entries are read with their lead, wrapped lines and links", () => {
  assert.deepEqual(
    parseChangelog(
      "# Co je nového\n\nÚvod.\n\n## 1.2.0 – 1. 2. 2027\n\nJedna věta.\n\n### Nové\n\n- **Úvod.** Text `kódu`\n  na dva řádky.\n- Bez úvodu, viz [popis](docs/A.md).\n\nPoznámka na konec.\n",
    ),
    [
      {
        version: "1.2.0",
        date: "1. 2. 2027",
        summary: "Jedna věta.",
        groups: [
          {
            title: "Nové",
            items: [
              { lead: "Úvod.", text: "Text kódu na dva řádky." },
              { lead: "", text: "Bez úvodu, viz popis." },
            ],
          },
        ],
      },
    ],
  );
});
