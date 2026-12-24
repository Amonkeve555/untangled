import { jpegInfo } from "./logo";
import fonts from "./pdf-fonts.json";

/**
 * A small PDF writer for printed documents: A4 pages with text, lines, boxes and JPEG
 * pictures, in the workspace font. The same input always gives the same bytes, in the browser and on the
 * server. Positions are in points from the top left corner of the page.
 *
 * `pdf-fonts.json` comes from `scripts/build-pdf-fonts.py`: the Manrope font (SIL Open Font
 * License, see docs/OFFERS.md) with a glyph and a width for every character it can print.
 */
export const PAGE = { width: 595.28, height: 841.89 };
export type PdfFont = keyof typeof fonts;
/** Red, green and blue from 0 to 1. */
export type PdfColor = readonly [number, number, number];
export interface PdfTextStyle {
  font?: PdfFont;
  size?: number;
  color?: PdfColor;
  /** Where `x` is: the start, the middle or the end of the text. */
  align?: "left" | "center" | "right";
}

const glyphs = Object.fromEntries(
  (Object.keys(fonts) as PdfFont[]).map((name) => [
    name,
    new Map(
      [...fonts[name].characters].map((character, index) => [
        character,
        { id: fonts[name].glyphs[index], width: fonts[name].widths[index] },
      ]),
    ),
  ]),
) as Record<PdfFont, Map<string, { id: number; width: number }>>;

/** Composed accents and no emoji; the font has ©, ® and ™, which Unicode counts among them. */
const clean = (text: string) =>
  text
    .normalize("NFC")
    .replace(/\p{Extended_Pictographic}|[\u200d\ufe0f]/gu, (character) =>
      glyphs.regular.has(character) ? character : "",
    );
/** Characters to draw: plain spaces, "?" for letters the font lacks. */
const printable = (text: string, font: PdfFont) =>
  [...clean(text).replace(/\s/gu, " ")].map((character) =>
    glyphs[font].has(character) ? character : "?",
  );
const number = (value: number) => String(Math.round(value * 100) / 100);
const hex = (value: number, digits = 4) =>
  value.toString(16).toUpperCase().padStart(digits, "0");
/** UTF-16BE text string for document properties. */
const property = (text: string) =>
  `<FEFF${Array.from({ length: text.length }, (_, index) => hex(text.charCodeAt(index))).join("")}>`;
const latin = (text: string) =>
  Uint8Array.from(text, (character) => character.charCodeAt(0));

export class PdfWriter {
  private pages: string[][] = [];
  private current = 0;
  private used: Record<PdfFont, Map<string, { id: number; width: number }>> = {
    regular: new Map(),
    bold: new Map(),
  };
  private images: Uint8Array[] = [];
  constructor(
    private properties: { title: string; author: string; created: Date },
  ) {}
  get pageCount() {
    return this.pages.length;
  }
  addPage() {
    this.pages.push([]);
    this.current = this.pages.length - 1;
  }
  /** Continue drawing on an existing page, e.g. to add page numbers at the end. */
  goToPage(index: number) {
    this.current = index;
  }
  private draw(operators: string) {
    this.pages[this.current].push(operators);
  }
  width(text: string, size = 10, font: PdfFont = "regular") {
    return (
      (printable(text, font).reduce(
        (sum, character) => sum + glyphs[font].get(character)!.width,
        0,
      ) *
        size) /
      1000
    );
  }
  /** Lines that fit into `width`; words longer than a line are broken. */
  wrap(text: string, width: number, size = 10, font: PdfFont = "regular") {
    const lines: string[] = [];
    for (const paragraph of clean(text).split(/\r?\n/)) {
      let line = "";
      for (let word of paragraph.split(/\s+/).filter(Boolean)) {
        if (line && this.width(`${line} ${word}`, size, font) <= width) {
          line += ` ${word}`;
          continue;
        }
        if (line) lines.push(line);
        while (this.width(word, size, font) > width) {
          let end = [...word].length - 1;
          const characters = [...word];
          while (
            end > 1 &&
            this.width(characters.slice(0, end).join(""), size, font) > width
          )
            end--;
          lines.push(characters.slice(0, end).join(""));
          word = characters.slice(end).join("");
        }
        line = word;
      }
      lines.push(line);
    }
    return lines;
  }
  /** `y` is the baseline of the text. */
  text(text: string, x: number, y: number, style: PdfTextStyle = {}) {
    const {
      font = "regular",
      size = 10,
      color = [0, 0, 0],
      align = "left",
    } = style;
    const characters = printable(text, font);
    if (!characters.length) return;
    const shift =
      align === "left"
        ? 0
        : this.width(text, size, font) / (align === "center" ? 2 : 1);
    const codes = characters.map((character) => {
      const glyph = glyphs[font].get(character)!;
      this.used[font].set(character, glyph);
      return hex(glyph.id);
    });
    this.draw(
      `BT /${font} ${number(size)} Tf ${color.map(number).join(" ")} rg ${number(x - shift)} ${number(PAGE.height - y)} Td <${codes.join("")}> Tj ET`,
    );
  }
  line(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    { width = 0.5, color = [0, 0, 0] as PdfColor } = {},
  ) {
    this.draw(
      `${number(width)} w ${color.map(number).join(" ")} RG ${number(x1)} ${number(PAGE.height - y1)} m ${number(x2)} ${number(PAGE.height - y2)} l S`,
    );
  }
  box(x: number, y: number, width: number, height: number, color: PdfColor) {
    this.draw(
      `${color.map(number).join(" ")} rg ${number(x)} ${number(PAGE.height - y - height)} ${number(width)} ${number(height)} re f`,
    );
  }
  /** A JPEG with its top left corner at `x`, `y`. The file goes into the document as it is. */
  image(jpeg: Uint8Array, x: number, y: number, width: number, height: number) {
    this.images.push(jpeg);
    this.draw(
      `q ${number(width)} 0 0 ${number(height)} ${number(x)} ${number(PAGE.height - y - height)} cm /Im${this.images.length} Do Q`,
    );
  }
  toBytes(): Uint8Array<ArrayBuffer> {
    const parts: Uint8Array[] = [];
    const offsets: number[] = [];
    let length = 0;
    const write = (data: string | Uint8Array) => {
      const bytes = typeof data === "string" ? latin(data) : data;
      parts.push(bytes);
      length += bytes.length;
    };
    const object = (id: number, dictionary: string, stream?: Uint8Array) => {
      offsets[id] = length;
      write(`${id} 0 obj\n${dictionary}\n`);
      if (stream) {
        write("stream\n");
        write(stream);
        write("\nendstream\n");
      }
      write("endobj\n");
    };
    const names = (Object.keys(fonts) as PdfFont[]).filter(
      (name) => this.used[name].size,
    );
    // Fixed numbers: 1 catalogue, 2 page tree, 3 properties, then five per font, two per page
    // and one per picture.
    const fontId = (name: PdfFont) => 4 + names.indexOf(name) * 5;
    const pageId = (index: number) => 4 + names.length * 5 + index * 2;
    const imageId = (index: number) => pageId(this.pages.length) + index;
    write("%PDF-1.7\n%\u00e2\u00e3\u00cf\u00d3\n");
    object(1, "<< /Type /Catalog /Pages 2 0 R /Lang (cs-CZ) >>");
    object(
      2,
      `<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map((_, index) => `${pageId(index)} 0 R`).join(" ")}] >>`,
    );
    const created = `(D:${this.properties.created
      .toISOString()
      .replace(/\D/g, "")
      .slice(0, 14)}Z)`;
    object(
      3,
      `<< /Title ${property(this.properties.title)} /Author ${property(this.properties.author)} /Producer (Untangle) /CreationDate ${created} /ModDate ${created} >>`,
    );
    for (const name of names) {
      const font = fonts[name],
        id = fontId(name);
      const characters = [...this.used[name]].sort(
        ([, a], [, b]) => a.id - b.id,
      );
      object(
        id,
        `<< /Type /Font /Subtype /Type0 /BaseFont /${font.name} /Encoding /Identity-H /DescendantFonts [${id + 1} 0 R] /ToUnicode ${id + 4} 0 R >>`,
      );
      object(
        id + 1,
        `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${font.name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${id + 2} 0 R /DW 1000 /W [${characters.map(([, glyph]) => `${glyph.id} [${glyph.width}]`).join(" ")}] /CIDToGIDMap /Identity >>`,
      );
      object(
        id + 2,
        `<< /Type /FontDescriptor /FontName /${font.name} /Flags 4 /FontBBox [${font.bbox.join(" ")}] /ItalicAngle 0 /Ascent ${font.ascent} /Descent ${font.descent} /CapHeight ${font.capHeight} /StemV ${font.stemV} /FontFile2 ${id + 3} 0 R >>`,
      );
      const file = Uint8Array.from(atob(font.file), (character) =>
        character.charCodeAt(0),
      );
      object(
        id + 3,
        `<< /Length ${file.length} /Length1 ${font.length} /Filter /FlateDecode >>`,
        file,
      );
      const blocks: string[] = [];
      for (let start = 0; start < characters.length; start += 100) {
        const block = characters.slice(start, start + 100);
        blocks.push(
          `${block.length} beginbfchar\n${block
            .map(
              ([character, glyph]) =>
                `<${hex(glyph.id)}> <${Array.from({ length: character.length }, (_, index) => hex(character.charCodeAt(index))).join("")}>`,
            )
            .join("\n")}\nendbfchar`,
        );
      }
      // Lets people search and copy the text of the document.
      const unicode = latin(
        `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${blocks.join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`,
      );
      object(id + 4, `<< /Length ${unicode.length} >>`, unicode);
    }
    const pictures = this.images.length
      ? ` /XObject << ${this.images.map((_, index) => `/Im${index + 1} ${imageId(index)} 0 R`).join(" ")} >>`
      : "";
    const resources = `<< /Font << ${names.map((name) => `/${name} ${fontId(name)} 0 R`).join(" ")} >>${pictures} >>`;
    this.pages.forEach((page, index) => {
      const content = latin(page.join("\n"));
      object(
        pageId(index),
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources ${resources} /Contents ${pageId(index) + 1} 0 R >>`,
      );
      object(pageId(index) + 1, `<< /Length ${content.length} >>`, content);
    });
    this.images.forEach((file, index) => {
      const { width, height, gray } = jpegInfo(file)!;
      object(
        imageId(index),
        `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /${gray ? "DeviceGray" : "DeviceRGB"} /BitsPerComponent 8 /Filter /DCTDecode /Length ${file.length} >>`,
        file,
      );
    });
    const start = length;
    const count = offsets.length;
    write(
      `xref\n0 ${count}\n0000000000 65535 f \n${offsets
        .slice(1)
        .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
        .join(
          "",
        )}trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${start}\n%%EOF\n`,
    );
    const bytes = new Uint8Array(length);
    let position = 0;
    for (const part of parts) {
      bytes.set(part, position);
      position += part.length;
    }
    return bytes;
  }
}
