import Decimal from "decimal.js";
import { z } from "zod";
import { demoSchema, type DemoQuote, type DemoState } from "@/demo/schema";
import { isAnswered, isRealMail } from "./mail-flags";
import { dispatchedStatuses, reservations } from "./stock";
import {
  caseRecord,
  changeRoute,
  getProducts,
  lineProduct,
  lineReference,
  orderIsPlanned,
  productById,
} from "@/demo/case-adapter";

const ExactDecimal = Decimal.clone({ precision: 40 });
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/);
const base = { quoteId: id };
export const caseCommandSchema = z.discriminatedUnion("kind", [
  z
    .object({
      ...base,
      kind: z.literal("edit-line"),
      lineId: id,
      field: z.enum(["qty", "cost", "price"]),
      value: z.string().max(30),
    })
    .strict(),
  z
    .object({ ...base, kind: z.literal("product"), lineId: id, productId: id })
    .strict(),
  z.object({ ...base, kind: z.literal("add-line"), productId: id }).strict(),
  z.object({ ...base, kind: z.literal("remove-line"), lineId: id }).strict(),
  z
    .object({ ...base, kind: z.literal("place"), value: z.string().max(300) })
    .strict(),
  // Transport distance (km) measured on Mapy.com: sets the "Doprava" line quantity.
  z
    .object({ ...base, kind: z.literal("transport"), km: z.string().max(30) })
    .strict(),
  z
    .object({ ...base, kind: z.literal("notes"), value: z.string().max(10000) })
    .strict(),
  z
    .object({ ...base, kind: z.literal("reply"), value: z.string().max(10000) })
    .strict(),
  ...(
    [
      "approve-quote",
      "revise",
      "confirm",
      "prepare-purchases",
      "approve-reply",
      "plan",
      "dispatch",
      "deliver",
    ] as const
  ).map((kind) => z.object({ ...base, kind: z.literal(kind) }).strict()),
  z
    .object({ ...base, kind: z.literal("approve-purchase"), purchaseId: id })
    .strict(),
  z.object({ ...base, kind: z.literal("receive"), purchaseId: id }).strict(),
  z
    .object({
      ...base,
      kind: z.literal("ready"),
      acknowledged: z.literal(true),
    })
    .strict(),
  z
    .object({
      ...base,
      kind: z.literal("add-document"),
      name: z.string().trim().min(1).max(120),
    })
    .strict(),
]);
export type CaseCommand = z.infer<typeof caseCommandSchema>;
const money = (value: Decimal.Value) =>
  new ExactDecimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
/** Demo policy: round each line to CZK cents, then calculate document VAT on the line sum. */
export function caseTotals(quote: Pick<DemoQuote, "lines">) {
  const net = quote.lines.reduce(
    (sum, line) =>
      sum.plus(money(new ExactDecimal(line.qty).times(line.price))),
    new ExactDecimal(0),
  );
  const cost = quote.lines.reduce(
    (sum, line) => sum.plus(money(new ExactDecimal(line.qty).times(line.cost))),
    new ExactDecimal(0),
  );
  const vat = money(net.times("0.21"));
  const profit = net.minus(cost);
  return {
    net: net.toFixed(2),
    cost: cost.toFixed(2),
    vat: vat.toFixed(2),
    gross: net.plus(vat).toFixed(2),
    profit: profit.toFixed(2),
    margin: net.isZero() ? "0.0" : profit.dividedBy(net).times(100).toFixed(1),
    lineNet: quote.lines.map((line) =>
      money(new ExactDecimal(line.qty).times(line.price)).toFixed(2),
    ),
  };
}
/** Shortage per line against stock not reserved for other orders. */
export function caseShortages(state: DemoState, quote: DemoQuote) {
  const remaining = new Map<string, Decimal>();
  const order = state.orders.find((o) => o.quoteId === quote.id);
  // Dispatched material has already been issued from stock.
  if (order && dispatchedStatuses.includes(order.status))
    return quote.lines.map(() => "0");
  const reserved = reservations(state, quote.id);
  return quote.lines.map((line) => {
    const product = lineProduct(line, state);
    if ("service" in product && product.service) return "0";
    const available =
      remaining.get(product.id) ??
      ExactDecimal.max(
        new ExactDecimal(
          product.stock === null ? 0 : state.stock[product.stock].qty,
        ).minus(reserved.get(product.id) ?? 0),
        0,
      );
    remaining.set(product.id, ExactDecimal.max(available.minus(line.qty), 0));
    return ExactDecimal.max(
      new ExactDecimal(line.qty).minus(available),
      0,
    ).toString();
  });
}
/** The per-km transport item: the demo "Doprava" or any service priced per km. */
export function transportProduct(state: DemoState) {
  const products = getProducts(state);
  return (
    products.find((product) => product.id === "delivery") ??
    products.find(
      (product) =>
        product.unit.trim().toLowerCase() === "km" &&
        "service" in product &&
        !!product.service,
    ) ??
    products.find((product) => product.unit.trim().toLowerCase() === "km") ??
    null
  );
}
export function parseCaseNumber(raw: string, quantity = false) {
  const text = raw.trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,4})?$/.test(text))
    throw new Error(
      "Zadejte platné číslo, nejvýše se čtyřmi desetinnými místy.",
    );
  const number = new ExactDecimal(text);
  if (number.gt(1000000) || (quantity ? number.lte(0) : number.lt(0)))
    throw new Error(
      quantity
        ? "Množství musí být větší než nula a nejvýše 1 000 000."
        : "Cena musí být od nuly do 1 000 000 Kč.",
    );
  return number.toNumber();
}
function seal(quote: DemoQuote, now: string) {
  const version = quote.version ?? 1;
  if (quote.approvedRevisions?.some((revision) => revision.version === version))
    return;
  quote.approvedRevisions = [
    ...(quote.approvedRevisions ?? []),
    {
      version,
      place: quote.place,
      lines: structuredClone(quote.lines),
      currency: "CZK",
      taxRate: "0.21",
      rounding: "line-half-up-2",
      approvedAt: now,
      simulation: true,
    },
  ];
}
function assertQuote(quote: DemoQuote) {
  if (!quote.lines.length) throw new Error("Přidejte alespoň jednu položku.");
  for (const line of quote.lines) {
    parseCaseNumber(String(line.qty), true);
    parseCaseNumber(String(line.price));
    parseCaseNumber(String(line.cost));
  }
  if (new ExactDecimal(caseTotals(quote).net).lte(0))
    throw new Error("Nabídka musí mít kladnou cenu.");
}
/** Only fictional state changes; no connector, provider, email or supplier action is executed. */
export function applyCaseCommand(
  source: DemoState,
  input: CaseCommand,
  now = new Date().toISOString(),
): DemoState {
  const command = caseCommandSchema.parse(input);
  const record = caseRecord(source, command.quoteId);
  if (!record) throw new Error("Zakázka už není dostupná.");
  const { state, quote, mail, order } = record;
  const log = (text: string) => {
    quote.events = [
      ...(quote.events ?? []),
      {
        text,
        date: new Date(now).toLocaleString("cs-CZ", {
          timeZone: "Europe/Prague",
        }),
      },
    ];
  };
  const editable = [
    "edit-line",
    "product",
    "add-line",
    "remove-line",
    "place",
    "transport",
  ].includes(command.kind);
  if (editable && quote.state !== "Koncept")
    throw new Error(
      "Schválená nabídka je uzamčená. Nejprve vytvořte novou revizi.",
    );
  switch (command.kind) {
    case "edit-line": {
      const line = quote.lines.find((line) => line.id === command.lineId);
      if (!line) throw new Error("Položka už není dostupná.");
      line[command.field] = parseCaseNumber(
        command.value,
        command.field === "qty",
      );
      break;
    }
    case "product": {
      const line = quote.lines.find((line) => line.id === command.lineId);
      if (!line) throw new Error("Položka už není dostupná.");
      const product = productById(command.productId, state);
      delete line.pid;
      delete line.productId;
      Object.assign(line, {
        ...lineReference(product),
        price: product.price,
        cost: product.cost,
      });
      break;
    }
    case "add-line": {
      const product = productById(command.productId, state);
      let number = quote.lineSequence ?? 1;
      while (
        quote.lines.some((line) => line.id === `${quote.id}-line-${number}`)
      )
        number++;
      quote.lines.push({
        id: `${quote.id}-line-${number}`,
        ...lineReference(product),
        qty: 1,
        price: product.price,
        cost: product.cost,
      });
      quote.lineSequence = number + 1;
      break;
    }
    case "remove-line": {
      if (!quote.lines.some((line) => line.id === command.lineId))
        throw new Error("Položka už není dostupná.");
      quote.lines = quote.lines.filter((line) => line.id !== command.lineId);
      break;
    }
    case "place":
      quote.place = command.value.trim();
      break;
    case "transport": {
      const km = parseCaseNumber(command.km);
      if (km <= 0 || km > 10000)
        throw new Error("Vzdálenost dopravy musí být mezi 0 a 10 000 km.");
      const product = transportProduct(state);
      if (!product)
        throw new Error(
          "V ceníku chybí položka dopravy s jednotkou km. Přidejte ji v Nastavení → Zboží.",
        );
      const existing = quote.lines.find((line) => {
        try {
          return lineProduct(line, state).id === product.id;
        } catch {
          return false;
        }
      });
      if (existing) existing.qty = km;
      else {
        let number = quote.lineSequence ?? 1;
        while (
          quote.lines.some((line) => line.id === `${quote.id}-line-${number}`)
        )
          number++;
        quote.lines.push({
          id: `${quote.id}-line-${number}`,
          ...lineReference(product),
          qty: km,
          price: product.price,
          cost: product.cost,
        });
        quote.lineSequence = number + 1;
      }
      log(`Doprava ${String(km).replace(".", ",")} km podle Mapy.com`);
      break;
    }
    case "notes":
      quote.notes = command.value;
      break;
    case "reply":
      if (mail.draft === command.value) break;
      if (isRealMail(mail) && isAnswered(mail))
        throw new Error("Odpověď už byla odeslána, text nejde změnit.");
      mail.sent = false;
      mail.draft = command.value;
      break;
    case "approve-reply":
      if (isRealMail(mail))
        throw new Error(
          "Odpověď na skutečný e-mail se jen neschvaluje, musí se odeslat ze schránky.",
        );
      if (!mail.draft.trim())
        throw new Error("Před schválením napište odpověď.");
      if (!mail.sent) {
        mail.sent = true;
        log("Odpověď schválena (demo)");
      }
      break;
    case "approve-quote":
      if (quote.state === "Nabídka odeslána") return state;
      if (quote.state !== "Koncept")
        throw new Error("Nabídka již byla potvrzena.");
      assertQuote(quote);
      seal(quote, now);
      quote.state = "Nabídka odeslána";
      log("Nabídka schválena (demo)");
      break;
    case "revise":
      if (quote.state !== "Nabídka odeslána" || order)
        throw new Error("Novou revizi lze vytvořit před potvrzením zakázky.");
      seal(quote, now);
      quote.version = (quote.version ?? 1) + 1;
      quote.state = "Koncept";
      log(`Vytvořena revize ${quote.version} (demo)`);
      break;
    case "confirm":
      if (order && quote.state === "Zakázka potvrzena") return state;
      if (quote.state !== "Nabídka odeslána" || order)
        throw new Error("Nejprve schvalte aktuální nabídku.");
      assertQuote(quote);
      seal(quote, now);
      quote.state = "Zakázka potvrzena";
      state.orders.push({
        id: `order-${quote.id}`,
        name: `${quote.id} – ${quote.subject}`,
        customer: quote.customer,
        place: quote.place,
        status: caseShortages(state, quote).some((n) =>
          new ExactDecimal(n).gt(0),
        )
          ? "Čeká na sklad"
          : "Připraveno",
        quoteId: quote.id,
      });
      log("Zákazník potvrdil nabídku (demo)");
      break;
    case "prepare-purchases": {
      if (quote.state !== "Zakázka potvrzena" || !order)
        throw new Error("Nákup připravte až po potvrzení zakázky.");
      if (quote.purchaseCreated) return state;
      const shortages = caseShortages(state, quote);
      quote.lines.forEach((line, index) => {
        if (new ExactDecimal(shortages[index]).lte(0)) return;
        const product = lineProduct(line, state);
        state.purchases.push({
          id: `purchase-${line.id}`,
          productId: product.id,
          lineId: line.id,
          quantity: Number(shortages[index]),
          unit: product.unit,
          name: `${product.name} · ${quote.id}`,
          qty: `${shortages[index]} ${product.unit}`,
          supplier: product.supplier,
          approved: false,
          quoteId: quote.id,
        });
      });
      quote.purchaseCreated = true;
      log("Připraveny nákupní objednávky (demo)");
      break;
    }
    case "approve-purchase":
    case "receive": {
      if (quote.state !== "Zakázka potvrzena" || !order)
        throw new Error("Nákup schvalujte až u potvrzené zakázky.");
      const purchase = record.purchases.find(
        (purchase) => purchase.id === command.purchaseId,
      );
      if (!purchase) throw new Error("Nákup nepatří k této zakázce.");
      if (command.kind === "approve-purchase") {
        if (!purchase.approved) {
          purchase.approved = true;
          log(`Nákup schválen (demo): ${purchase.name}`);
        }
      } else {
        if (!purchase.approved) throw new Error("Nejprve schvalte nákup.");
        if (!purchase.received) {
          purchase.received = true;
          log(`Příjem potvrzen (demo): ${purchase.name}`);
        }
      }
      break;
    }
    case "ready":
      if (!order || quote.state !== "Zakázka potvrzena")
        throw new Error("Zakázka není potvrzená.");
      if (["Připraveno", "V rozvozu", "Dokončeno"].includes(order.status))
        return state;
      if (record.purchases.some((p) => !p.received))
        throw new Error("Nejprve potvrďte příjem propojených nákupů.");
      order.status = "Připraveno";
      log("Materiál ručně ověřen (demo)");
      break;
    case "plan":
      if (
        !order ||
        order.status !== "Připraveno" ||
        !quote.place.trim() ||
        order.place.trim() !== quote.place.trim()
      )
        throw new Error("Pro plánování ověřte materiál a místo dodání.");
      if (!orderIsPlanned(state, order.id!)) {
        changeRoute(state, order.id!, true);
        log("Přidáno do plánu rozvozu (demo)");
      }
      break;
    case "dispatch":
      if (order?.status === "V rozvozu") return state;
      if (
        !order ||
        order.status !== "Připraveno" ||
        !orderIsPlanned(state, order.id!) ||
        !quote.place.trim() ||
        order.place.trim() !== quote.place.trim()
      )
        throw new Error(
          "Nejprve připravte zakázku a přidejte ji do plánu rozvozu.",
        );
      order.status = "V rozvozu";
      log("Rozvoz zahájen (demo)");
      break;
    case "deliver":
      if (order?.status === "Dokončeno") return state;
      if (!order || order.status !== "V rozvozu")
        throw new Error("Nejprve zahajte rozvoz.");
      order.status = "Dokončeno";
      changeRoute(state, order.id!, false);
      log("Doručení potvrzeno (demo)");
      break;
    case "add-document":
      if (!quote.docs?.includes(command.name)) {
        quote.docs = [...(quote.docs ?? []), command.name];
        log("Přidána evidence dokumentu");
      }
      break;
  }
  return demoSchema.parse(state);
}
const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ]!,
  );
/** Printable offer. A sample one says so; an own company's offer is a real document. */
export function quoteDocument(
  quote: DemoQuote,
  state?: DemoState,
  sample = true,
) {
  const title = `${escapeHtml(quote.id)}${sample ? " – DEMO" : ""}`;
  const totals = caseTotals(quote);
  const rows = quote.lines
    .map((line, index) => {
      const product = lineProduct(line, state);
      return `<tr><td>${escapeHtml(product.name)}</td><td>${line.qty} ${escapeHtml(product.unit)}</td><td>${totals.lineNet[index]} Kč</td></tr>`;
    })
    .join("");
  return `<!doctype html><html lang="cs"><meta charset="utf-8"><title>${title}</title><h1>Cenová nabídka ${title}</h1><p>${escapeHtml(quote.customer)} · ${escapeHtml(quote.subject)}</p><p>Místo dodání: ${escapeHtml(quote.place)}</p><table border="1" cellpadding="8"><tr><th>Položka</th><th>Množství</th><th>Cena bez DPH</th></tr>${rows}</table><p>Bez DPH: ${totals.net} Kč · DPH 21 %: ${totals.vat} Kč</p><h2>Celkem: ${totals.gross} Kč</h2><p>Revize ${quote.version ?? 1}.${sample ? " Fiktivní ukázka, nezávazná." : ""}</p></html>`;
}
