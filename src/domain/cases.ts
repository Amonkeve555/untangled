import Decimal from "decimal.js";
import { z } from "zod";
import {
  demoSchema,
  vatRates,
  type DemoQuote,
  type DemoState,
} from "@/demo/schema";
import { isAnswered, isLiveId, isRealMail } from "./mail-flags";
import { recordOffer, recordReminder } from "./offer";
import { MAX_PROPOSED_LINES } from "./quote-proposal";
import { caseTotals, discountOf, draftTaxRate, vatRate } from "./totals";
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

export { caseTotals };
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
  // Several reviewed lines at once, e.g. from an AI proposal; prices come from the catalogue.
  z
    .object({
      ...base,
      kind: z.literal("add-lines"),
      lines: z
        .array(z.object({ productId: id, qty: z.string().max(30) }).strict())
        .min(1)
        .max(MAX_PROPOSED_LINES),
    })
    .strict(),
  z.object({ ...base, kind: z.literal("remove-line"), lineId: id }).strict(),
  z
    .object({ ...base, kind: z.literal("place"), value: z.string().max(300) })
    .strict(),
  // Transport distance (km) measured on Mapy.com: sets the "Doprava" line quantity.
  z
    .object({
      ...base,
      kind: z.literal("customer"),
      value: z.string().trim().min(1, "Vyplňte zákazníka.").max(200),
    })
    .strict(),
  // The person handed the approved version over another way than by e-mail from here.
  z
    .object({
      ...base,
      kind: z.literal("offer-sent"),
      version: z.number().int().positive(),
    })
    .strict(),
  // The person reminded the customer of the offer another way, for example on the phone.
  z
    .object({
      ...base,
      kind: z.literal("offer-reminded"),
      version: z.number().int().positive(),
      reminder: z.number().int().min(1).max(50),
    })
    .strict(),
  z
    .object({ ...base, kind: z.literal("transport"), km: z.string().max(30) })
    .strict(),
  // One VAT rate for the whole calculation; a company outside VAT has nothing to choose.
  z
    .object({
      ...base,
      kind: z.literal("tax-rate"),
      rate: z.enum(["0.21", "0.12"]),
    })
    .strict(),
  // Discount on the whole calculation; an empty value removes it.
  z
    .object({
      ...base,
      kind: z.literal("discount"),
      unit: z.enum(["percent", "amount"]),
      value: z.string().max(30),
    })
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
/** The field is stored only when it differs from the usual rate. */
export function setTaxRate(quote: DemoQuote, rate: string | undefined) {
  if (rate) quote.taxRate = rate;
  else delete quote.taxRate;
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
      taxRate: vatRate(quote),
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
/** Appends goods with their catalogue prices under an ID no other line ever had. */
function addLine(
  quote: DemoQuote,
  product: ReturnType<typeof productById>,
  qty: number,
) {
  let number = quote.lineSequence ?? 1;
  while (quote.lines.some((line) => line.id === `${quote.id}-line-${number}`))
    number++;
  quote.lines.push({
    id: `${quote.id}-line-${number}`,
    ...lineReference(product),
    qty,
    price: product.price,
    cost: product.cost,
  });
  quote.lineSequence = number + 1;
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
  // Steps of a real offer are real, the same steps of a sample one are a demo.
  const demo = isLiveId(quote.mailId) ? "" : " (demo)";
  const editable = [
    "customer",
    "edit-line",
    "product",
    "add-line",
    "add-lines",
    "remove-line",
    "place",
    "transport",
    "discount",
    "tax-rate",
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
    case "add-line":
      addLine(quote, productById(command.productId, state), 1);
      break;
    case "add-lines":
      for (const line of command.lines)
        addLine(
          quote,
          productById(line.productId, state),
          parseCaseNumber(line.qty, true),
        );
      break;
    case "remove-line": {
      if (!quote.lines.some((line) => line.id === command.lineId))
        throw new Error("Položka už není dostupná.");
      quote.lines = quote.lines.filter((line) => line.id !== command.lineId);
      break;
    }
    case "place":
      quote.place = command.value.trim();
      break;
    case "customer":
      if (quote.approvedRevisions?.length)
        throw new Error(
          "Zákazníka jde změnit jen před prvním schválením nabídky.",
        );
      quote.customer = command.value;
      break;
    case "offer-sent":
      return demoSchema.parse(
        recordOffer(
          state,
          quote.id,
          { version: command.version, at: now, via: "manual" },
          "",
        ),
      );
    case "offer-reminded":
      return demoSchema.parse(
        recordReminder(state, quote.id, {
          version: command.version,
          reminder: command.reminder,
          at: now,
        }),
      );
    case "transport": {
      const km = parseCaseNumber(command.km);
      if (km <= 0 || km > 10000)
        throw new Error("Vzdálenost dopravy musí být mezi 0 a 10 000 km.");
      const product = transportProduct(state);
      if (!product)
        throw new Error(
          "V ceníku chybí doprava za kilometr. Přidejte ji ve Skladu mezi práce a služby.",
        );
      const existing = quote.lines.find((line) => {
        try {
          return lineProduct(line, state).id === product.id;
        } catch {
          return false;
        }
      });
      if (existing) existing.qty = km;
      else addLine(quote, product, km);
      log(`Doprava ${String(km).replace(".", ",")} km podle Mapy.com`);
      break;
    }
    case "tax-rate":
      if (state.companyProfile?.vatPayer === false)
        throw new Error("Firma není plátcem DPH, nabídka je bez daně.");
      setTaxRate(
        quote,
        command.rate === vatRates[0] ? undefined : command.rate,
      );
      break;
    case "discount": {
      const version = quote.version ?? 1;
      const value = command.value.trim()
        ? new ExactDecimal(parseCaseNumber(command.value))
        : new ExactDecimal(0);
      if (command.unit === "percent" && value.gte(100))
        throw new Error("Sleva musí být menší než 100 %.");
      quote.discounts = [
        ...(quote.discounts ?? []).filter((item) => item.version !== version),
        ...(value.isZero()
          ? []
          : [{ version, kind: command.unit, value: value.toFixed() }]),
      ];
      if (!quote.discounts.length) delete quote.discounts;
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
      log(`Nabídka schválena${demo}`);
      break;
    case "revise": {
      if (quote.state !== "Nabídka odeslána" || order)
        throw new Error("Novou revizi lze vytvořit před potvrzením zakázky.");
      seal(quote, now);
      const discount = discountOf(quote);
      quote.version = (quote.version ?? 1) + 1;
      quote.state = "Koncept";
      // The new version starts with the same prices, so also with the same discount.
      if (discount)
        quote.discounts!.push({ ...discount, version: quote.version });
      // The company may have become a VAT payer, or stopped being one, in the meantime.
      setTaxRate(quote, draftTaxRate(state, quote.taxRate));
      log(`Vytvořena revize ${quote.version}${demo}`);
      break;
    }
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
      log(`Zákazník potvrdil nabídku${demo}`);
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
