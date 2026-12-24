import { base64Bytes, jpegInfo } from "./logo";
import { offerDay, type OfferContent } from "./offer";
import { PAGE, PdfWriter, type PdfColor } from "./pdf-writer";
import { hasVat, vatLabel } from "./totals";

const INK: PdfColor = [0.11, 0.11, 0.12],
  MUTED: PdfColor = [0.38, 0.38, 0.41],
  RULE: PdfColor = [0.82, 0.82, 0.84],
  SHADE: PdfColor = [0.955, 0.955, 0.96],
  MARK: PdfColor = [0.72, 0.3, 0.04];
const LEFT = 48,
  RIGHT = PAGE.width - 48,
  BOTTOM = PAGE.height - 64;
/** Largest printed size of the logo. */
const LOGO = { width: 150, height: 52 };
/** Right edges of the number columns; the item name takes what is left of them. */
const COLUMNS = { quantity: 348, price: 440, net: RIGHT - 8 };

/** Unit prices may have up to four decimals, amounts are rounded to two. */
const money = (value: string, decimals = 2) =>
  `${Number(value).toLocaleString("cs-CZ", { minimumFractionDigits: 2, maximumFractionDigits: decimals })} Kč`;
const amount = (value: number) =>
  value.toLocaleString("cs-CZ", { maximumFractionDigits: 4 });

/** The offer as an A4 document. The same content always gives the same file. */
export function offerPdf(content: OfferContent) {
  const title = `Cenová nabídka ${content.number}`;
  const taxed = hasVat(content.vatRate);
  const pdf = new PdfWriter({
    title,
    author: content.supplier.name,
    created: new Date(`${content.issued}T12:00:00Z`),
  });
  let y = 0;
  const label = (text: string, x: number, at: number) =>
    pdf.text(text, x, at, { size: 8, color: MUTED });

  pdf.addPage();
  y = 60;
  if (content.mark) {
    pdf.box(LEFT, 28, RIGHT - LEFT, 20, [0.99, 0.94, 0.88]);
    pdf.text(content.mark, LEFT + 8, 41.5, {
      size: 9,
      font: "bold",
      color: MARK,
    });
    y = 78;
  }
  const picture = content.logo ? base64Bytes(content.logo) : null;
  const size = picture && jpegInfo(picture);
  if (size) {
    const scale = Math.min(LOGO.width / size.width, LOGO.height / size.height);
    pdf.image(picture, LEFT, y - 18, size.width * scale, size.height * scale);
    y += size.height * scale + 16;
  }
  const top = y;
  pdf.text(title, LEFT, y + 4, { font: "bold", size: 20, color: INK });
  if (content.version > 1)
    pdf.text(`Revize ${content.version}`, LEFT, y + 21, {
      size: 10,
      color: MUTED,
    });
  label("Datum vystavení", RIGHT - 190, top - 8);
  pdf.text(offerDay(content.issued), RIGHT, top - 8, {
    size: 10,
    color: INK,
    align: "right",
  });
  label("Platí do", RIGHT - 190, top + 8);
  pdf.text(offerDay(content.validUntil), RIGHT, top + 8, {
    size: 10,
    font: "bold",
    color: INK,
    align: "right",
  });
  y += 44;
  pdf.line(LEFT, y, RIGHT, y, { color: RULE });
  y += 20;

  // Supplier on the left, customer on the right.
  const half = (RIGHT - LEFT) / 2 - 12;
  const party = (heading: string, name: string, lines: string[], x: number) => {
    let at = y;
    label(heading, x, at);
    at += 16;
    for (const line of pdf.wrap(name, half, 12, "bold")) {
      pdf.text(line, x, at, { size: 12, font: "bold", color: INK });
      at += 15;
    }
    for (const text of lines.filter(Boolean))
      for (const line of pdf.wrap(text, half, 10)) {
        pdf.text(line, x, at, { size: 10, color: INK });
        at += 14;
      }
    return at;
  };
  const { supplier, customer } = content;
  const ends = [
    party(
      "Dodavatel",
      supplier.name,
      [
        supplier.address,
        [
          supplier.ico && `IČO ${supplier.ico}`,
          supplier.dic && `DIČ ${supplier.dic}`,
        ]
          .filter(Boolean)
          .join(" · "),
        [supplier.phone, supplier.email].filter(Boolean).join(" · "),
        supplier.web,
      ],
      LEFT,
    ),
    party(
      "Zákazník",
      customer.name,
      [customer.email, content.place && `Místo dodání: ${content.place}`],
      LEFT + half + 24,
    ),
  ];
  y = Math.max(...ends) + 10;
  for (const line of pdf.wrap(content.subject, RIGHT - LEFT, 12, "bold")) {
    pdf.text(line, LEFT, y + 8, { size: 12, font: "bold", color: INK });
    y += 16;
  }
  y += 8;

  const header = () => {
    pdf.box(LEFT, y, RIGHT - LEFT, 22, SHADE);
    const at = y + 14.5;
    label("Položka", LEFT + 8, at);
    for (const [text, x] of [
      ["Množství", COLUMNS.quantity],
      ["Cena za jednotku", COLUMNS.price],
      [taxed ? "Celkem bez DPH" : "Celkem", COLUMNS.net],
    ] as const)
      pdf.text(text, x, at, { size: 8, color: MUTED, align: "right" });
    y += 22;
  };
  const room = (height: number, table = false) => {
    if (y + height <= BOTTOM) return;
    pdf.addPage();
    y = 56;
    if (table) header();
  };
  header();
  for (const line of content.lines) {
    const names = pdf.wrap(line.name, COLUMNS.quantity - LEFT - 80, 10);
    const height = names.length * 14 + 12;
    room(height, true);
    names.forEach((text, index) =>
      pdf.text(text, LEFT + 8, y + 17 + index * 14, { size: 10, color: INK }),
    );
    const number = { size: 10, color: INK, align: "right" as const };
    pdf.text(
      `${amount(line.quantity)} ${line.unit}`,
      COLUMNS.quantity,
      y + 17,
      number,
    );
    pdf.text(money(line.price, 4), COLUMNS.price, y + 17, number);
    pdf.text(money(line.net), COLUMNS.net, y + 17, number);
    y += height;
    pdf.line(LEFT, y, RIGHT, y, { color: RULE });
  }

  room(content.discount ? 128 : 96);
  y += 24;
  const sum = (text: string, value: string, strong = false) => {
    const style = {
      size: strong ? 13 : 10,
      font: strong ? ("bold" as const) : ("regular" as const),
      color: INK,
    };
    pdf.text(text, COLUMNS.price - 96, y, style);
    pdf.text(money(value), COLUMNS.net, y, { ...style, align: "right" });
    y += strong ? 22 : 16;
  };
  if (content.discount) {
    sum("Cena před slevou", content.discount.subtotal);
    sum(content.discount.label, `-${content.discount.amount}`);
  }
  if (taxed) {
    sum("Celkem bez DPH", content.net);
    sum(vatLabel(content.vatRate), content.vat);
  }
  pdf.line(COLUMNS.price - 96, y - 7, RIGHT, y - 7, { color: RULE });
  y += 10;
  sum(taxed ? "Celkem s DPH" : "Celkem", content.gross, true);
  if (!taxed) {
    pdf.text("Dodavatel není plátcem DPH.", COLUMNS.price - 96, y - 4, {
      size: 9,
      color: MUTED,
    });
    y += 14;
  }

  if (content.note) {
    y += 8;
    for (const line of pdf.wrap(content.note, RIGHT - LEFT, 10)) {
      room(14);
      pdf.text(line, LEFT, y, { size: 10, color: INK });
      y += 14;
    }
  }

  for (let index = 0; index < pdf.pageCount; index++) {
    pdf.goToPage(index);
    const at = PAGE.height - 34;
    pdf.line(LEFT, at - 14, RIGHT, at - 14, { color: RULE });
    label(`${title} · ${supplier.name}`, LEFT, at);
    pdf.text(`Strana ${index + 1} z ${pdf.pageCount}`, RIGHT, at, {
      size: 8,
      color: MUTED,
      align: "right",
    });
  }
  return pdf.toBytes();
}
