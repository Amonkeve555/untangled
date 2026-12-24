import Decimal from "decimal.js";
import { z } from "zod";
import { demoSchema, vatRates, type DemoState } from "@/demo/schema";
import {
  demoProducts,
  lineProduct,
  normalizeCaseState,
} from "@/demo/case-adapter";
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/);
const extras = z.record(z.string(), z.unknown());
const decimal = z
  .string()
  .max(100)
  .refine((value) => {
    try {
      const n = new Decimal(value);
      return n.isFinite() && n.gte(0) && n.lte("1000000000000");
    } catch {
      return false;
    }
  });
const position = z.number().int().nonnegative();
const line = z
  .object({
    quote_id: id,
    id,
    position,
    product_id: id,
    // "hod" and "den" come with work in the price list of the next version.
    unit: z.enum(["ks", "m", "m²", "m³", "bal", "kg", "km", "hod", "den"]),
    quantity: decimal,
    cost: decimal,
    price: decimal,
    extras,
  })
  .strict();
export const businessRecordsSchema = z
  .object({
    remainder: z
      .record(z.string(), z.unknown())
      .refine((value) => !("quotes" in value) && !("orders" in value)),
    quotes: z.array(
      z
        .object({
          id,
          position,
          mail_id: id,
          customer: z.string(),
          subject: z.string(),
          place: z.string(),
          state: z.enum(["Koncept", "Nabídka odeslána", "Zakázka potvrzena"]),
          version: z.number().int().positive(),
          line_sequence: z.number().int().positive(),
          notes: z.string(),
          events: z.array(
            z.object({ text: z.string(), date: z.string() }).passthrough(),
          ),
          docs: z.array(z.string()),
          purchase_created: z.boolean(),
          extras,
        })
        .strict(),
    ),
    lines: z.array(line),
    revisions: z.array(
      z
        .object({
          quote_id: id,
          version: z.number().int().positive(),
          place: z.string(),
          approved_at: z.iso.datetime({ offset: true }),
          currency: z.literal("CZK"),
          tax_rate: z.enum(vatRates),
          rounding: z.literal("line-half-up-2"),
          simulation: z.literal(true),
        })
        .strict(),
    ),
    revision_lines: z.array(
      line.extend({ version: z.number().int().positive() }),
    ),
    orders: z.array(
      z
        .object({
          id,
          position,
          number: z.string().nullable(),
          name: z.string(),
          customer: z.string(),
          place: z.string(),
          status: z.enum([
            "Přijato",
            "Čeká na sklad",
            "Připraveno",
            "V rozvozu",
            "Dokončeno",
          ]),
          quote_id: id.nullable(),
          quote_version: z.number().int().positive().nullable(),
          creation_payload: z.string().nullable(),
          delivery_events: z.array(
            z.object({ text: z.string(), date: z.string() }),
          ),
          extras,
        })
        .strict(),
    ),
  })
  .strict();
export type BusinessRecords = z.infer<typeof businessRecordsSchema>;
const strip = (source: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(
    Object.entries(source).filter(([key]) => !keys.includes(key)),
  );
export function toBusinessRecords(source: DemoState): BusinessRecords {
  const state = normalizeCaseState(demoSchema.parse(source));
  const lines: BusinessRecords["lines"] = [],
    revisions: BusinessRecords["revisions"] = [],
    revisionLines: BusinessRecords["revision_lines"] = [];
  const mapLine = (
    q: string,
    l: DemoState["quotes"][number]["lines"][number],
    i: number,
    fallback: string,
  ) => ({
    quote_id: q,
    id: l.id ?? fallback,
    position: i,
    product_id: lineProduct(l, state).id,
    unit: lineProduct(l, state)
      .unit as BusinessRecords["lines"][number]["unit"],
    quantity: new Decimal(l.qty).toFixed(),
    cost: new Decimal(l.cost).toFixed(),
    price: new Decimal(l.price).toFixed(),
    extras: strip(l, ["id", "pid", "productId", "qty", "cost", "price"]),
  });
  const quotes = state.quotes.map((q, position) => {
    q.lines.forEach((l, i) =>
      lines.push(mapLine(q.id, l, i, `${q.id}-line-${i + 1}`)),
    );
    for (const r of q.approvedRevisions ?? []) {
      revisions.push({
        quote_id: q.id,
        version: r.version,
        place: r.place,
        approved_at: new Date(r.approvedAt).toISOString(),
        currency: r.currency,
        tax_rate: r.taxRate,
        rounding: r.rounding,
        simulation: r.simulation,
      });
      r.lines.forEach((l, i) =>
        revisionLines.push({
          ...mapLine(q.id, l, i, `${q.id}-revision-${r.version}-line-${i + 1}`),
          version: r.version,
        }),
      );
    }
    return {
      id: q.id,
      position,
      mail_id: q.mailId!,
      customer: q.customer,
      subject: q.subject,
      place: q.place,
      state: q.state,
      version: q.version!,
      line_sequence: q.lineSequence!,
      notes: q.notes!,
      events: q.events!,
      docs: q.docs!,
      purchase_created: q.purchaseCreated ?? false,
      extras: strip(q, [
        "id",
        "mail",
        "mailId",
        "customer",
        "subject",
        "place",
        "state",
        "lines",
        "notes",
        "events",
        "docs",
        "purchaseCreated",
        "version",
        "lineSequence",
        "approvedRevisions",
      ]),
    };
  });
  const orders = state.orders.map((o, position) => {
    const q = state.quotes.find((q) => q.id === o.quoteId);
    if (
      o.quoteId &&
      (!q ||
        q.state !== "Zakázka potvrzena" ||
        !revisions.some((r) => r.quote_id === q.id && r.version === q.version))
    )
      throw new Error(
        "Potvrzená zakázka nemá dostupnou schválenou revizi nabídky.",
      );
    return {
      id: o.id!,
      position,
      number: o.number ?? null,
      name: o.name,
      customer: o.customer,
      place: o.place,
      status: o.status,
      quote_id: o.quoteId ?? null,
      quote_version: q?.version ?? null,
      creation_payload: o.creationPayload ?? null,
      delivery_events: o.deliveryEvents ?? [],
      extras: strip(o, [
        "id",
        "number",
        "name",
        "customer",
        "place",
        "status",
        "quoteId",
        "creationPayload",
        "deliveryEvents",
      ]),
    };
  });
  return businessRecordsSchema.parse({
    remainder: strip(state, ["quotes", "orders"]),
    quotes,
    lines,
    revisions,
    revision_lines: revisionLines,
    orders,
  });
}
export function fromBusinessRecords(input: unknown): DemoState {
  const records = businessRecordsSchema.parse(input);
  const byPosition = <T extends { position: number }>(rows: T[]) =>
    [...rows].sort((a, b) => a.position - b.position);
  const line = (l: BusinessRecords["lines"][number]) => ({
    ...l.extras,
    id: l.id,
    ...(demoProducts.some((p) => p.id === l.product_id)
      ? { pid: demoProducts.findIndex((p) => p.id === l.product_id) }
      : { productId: l.product_id }),
    qty: Number(l.quantity),
    cost: Number(l.cost),
    price: Number(l.price),
  });
  const quotes = byPosition(records.quotes).map((q) => {
    const mailIndex = (records.remainder.mails as { id: string }[]).findIndex(
      (m) => m.id === q.mail_id,
    );
    if (mailIndex < 0)
      throw new Error("Zdrojový e-mail kalkulace není dostupný.");
    return {
      ...q.extras,
      id: q.id,
      mail: mailIndex,
      mailId: q.mail_id,
      customer: q.customer,
      subject: q.subject,
      place: q.place,
      state: q.state,
      version: q.version,
      lineSequence: q.line_sequence,
      notes: q.notes,
      events: q.events,
      docs: q.docs,
      purchaseCreated: q.purchase_created,
      lines: byPosition(records.lines.filter((l) => l.quote_id === q.id)).map(
        line,
      ),
      approvedRevisions: records.revisions
        .filter((r) => r.quote_id === q.id)
        .sort((a, b) => a.version - b.version)
        .map((r) => ({
          version: r.version,
          place: r.place,
          approvedAt: new Date(r.approved_at).toISOString(),
          currency: r.currency,
          taxRate: r.tax_rate,
          rounding: r.rounding,
          simulation: r.simulation,
          lines: byPosition(
            records.revision_lines.filter(
              (l) => l.quote_id === q.id && l.version === r.version,
            ),
          ).map(line),
        })),
    };
  });
  const orders = byPosition(records.orders).map((o) => ({
    ...o.extras,
    id: o.id,
    ...(o.number !== null ? { number: o.number } : {}),
    name: o.name,
    customer: o.customer,
    place: o.place,
    status: o.status,
    ...(o.quote_id !== null ? { quoteId: o.quote_id } : {}),
    ...(o.creation_payload !== null
      ? { creationPayload: o.creation_payload }
      : {}),
    deliveryEvents: o.delivery_events,
  }));
  return demoSchema.parse({ ...records.remainder, quotes, orders });
}
