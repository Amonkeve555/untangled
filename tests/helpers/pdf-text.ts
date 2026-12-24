import fonts from "../../src/domain/pdf-fonts.json";

const characters = Object.fromEntries(
  (["regular", "bold"] as const).map((name) => [
    name,
    new Map(
      [...fonts[name].characters].map((character, index) => [
        fonts[name].glyphs[index],
        character,
      ]),
    ),
  ]),
);

/** Text of every page of a document from `PdfWriter`, one line per drawn text. */
export function pdfPages(bytes: Uint8Array) {
  const source = Buffer.from(bytes).toString("latin1");
  return [...source.matchAll(/\/Contents (\d+) 0 R/g)].map(([, id]) => {
    const start = source.indexOf(`\n${id} 0 obj\n`);
    const content = source.slice(start, source.indexOf("endstream", start));
    return [
      ...content.matchAll(/BT \/(regular|bold) [^<]*<([0-9A-F]+)> Tj ET/g),
    ].map(([, font, codes]) =>
      codes
        .match(/.{4}/g)!
        .map((code) => characters[font].get(parseInt(code, 16)))
        .join(""),
    );
  });
}

/** Checks the cross-reference table: every entry has to point at its object. */
export function brokenPdfReferences(bytes: Uint8Array) {
  const source = Buffer.from(bytes).toString("latin1");
  const start = Number(source.match(/startxref\n(\d+)\n%%EOF\n$/)?.[1]);
  const entries = source
    .slice(start)
    .match(/^\d{10} \d{5} [fn] $/gm)!
    .slice(1);
  return entries.filter(
    (entry, index) =>
      !source.startsWith(`${index + 1} 0 obj\n`, Number(entry.slice(0, 10))),
  );
}
