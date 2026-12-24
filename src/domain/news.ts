/** One numbered release as the team reads it in the app. */
export interface Release {
  version: string;
  date: string;
  summary: string;
  groups: { title: string; items: { lead: string; text: string }[] }[];
}

/** Markdown marks inside a sentence; the page shows plain text. */
const plain = (text: string) =>
  text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\[(.+?)\]\(.+?\)/g, "$1")
    .replace(/`(.+?)`/g, "$1")
    .trim();

/**
 * Reads CHANGELOG.md: `## <version> – <date>`, one sentence, then lists under `###` headings.
 * Paragraphs after the lists are notes for whoever publishes the release and stay out.
 */
export function parseChangelog(markdown: string): Release[] {
  return markdown
    .split(/^## /m)
    .slice(1)
    .map((entry) => {
      const [head, ...blocks] = entry
        .split(/\n{2,}/)
        .map((block) => block.trim())
        .filter(Boolean);
      const [version, date] = head.split(" – ");
      const release: Release = { version, date, summary: "", groups: [] };
      for (const block of blocks) {
        if (block.startsWith("### "))
          release.groups.push({ title: block.slice(4), items: [] });
        else if (block.startsWith("- "))
          release.groups.at(-1)!.items = block
            .split(/^- /m)
            .slice(1)
            .map((item) => {
              const text = item.replace(/\s*\n\s*/g, " ").trim();
              const [, lead = "", rest = text] =
                text.match(/^\*\*(.+?)\*\*(.*)$/) ?? [];
              return { lead: plain(lead), text: plain(rest) };
            });
        else if (!release.groups.length && !release.summary)
          release.summary = plain(block);
      }
      return release;
    });
}
