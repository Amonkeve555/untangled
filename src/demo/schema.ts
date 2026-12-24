import { z } from "zod";
import fixtures from "./fixtures.json";
/** VAT rates of a calculation; the first is the usual one, "0" is a company outside VAT. */
export const vatRates = ["0.21", "0.12", "0"] as const;
const nonnegative = z.number().finite().nonnegative();
const integer = z.number().int().nonnegative();
const orderStatus = z.enum([
  "Přijato",
  "Čeká na sklad",
  "Připraveno",
  "V rozvozu",
  "Dokončeno",
]);
// Passthrough preserves older fictional snapshots until the normalized data migration.
export const mailProviderSchema = z.string().trim().min(1).max(120);
export const mailboxSchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
    label: z.string().trim().min(1).max(200),
    address: z.email().max(320),
    provider: mailProviderSchema,
    connection: z.enum(["disconnected", "connected"]),
  })
  .strict();
const mail = z
  .object({
    id: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,100}$/)
      .optional(),
    from: z.string(),
    provider: mailProviderSchema,
    recipientAddress: z.email().max(320).optional(),
    mailboxId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,100}$/)
      .optional(),
    subject: z.string(),
    body: z.string(),
    draft: z.string(),
    sent: z.boolean().optional(),
    order: z.boolean().optional(),
  })
  .passthrough();
const order = z
  .object({
    id: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,120}$/)
      .optional(),
    name: z.string(),
    customer: z.string(),
    place: z.string(),
    status: orderStatus,
    quoteId: z.string().optional(),
    number: z
      .string()
      .regex(/^Z-[0-9]+$/)
      .optional(),
    creationPayload: z.string().max(8000).optional(),
    /** Agreed delivery deadline (calendar date); stored with the order's extra fields. */
    dueDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    /** Agreed price of a standalone order in CZK without VAT; a linked order takes it from its offer. */
    netPrice: z
      .string()
      .regex(/^\d{1,9}\.\d{2}$/)
      .optional(),
    /** Note that the order was invoiced elsewhere, or (`none`) that it is not invoiced at all. */
    invoice: z
      .object({
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        number: z.string().max(60).optional(),
        none: z.boolean().optional(),
      })
      .passthrough()
      .optional(),
    deliveryEvents: z
      .array(z.object({ text: z.string(), date: z.string() }))
      .optional(),
  })
  .passthrough();
const line = z
  .object({
    id: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,120}$/)
      .optional(),
    // Fixture goods keep their legacy position; goods added later are referenced by id.
    pid: integer.max(fixtures.catalog.length - 1).optional(),
    productId: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,120}$/)
      .optional(),
    qty: nonnegative,
    cost: nonnegative,
    price: nonnegative,
  })
  .passthrough()
  .refine(
    (line) => (line.pid === undefined) !== (line.productId === undefined),
    {
      message: "Položka nabídky musí odkazovat na jedno zboží.",
    },
  );
/**
 * Details of the company printed on offers. Checked loosely so a load never fails;
 * the form validates the format (`src/domain/company.ts`).
 */
export const companyProfileSchema = z
  .object({
    name: z.string().max(200).optional(),
    address: z.string().max(300).optional(),
    ico: z.string().max(20).optional(),
    dic: z.string().max(20).optional(),
    phone: z.string().max(40).optional(),
    email: z.string().max(320).optional(),
    web: z.string().max(200).optional(),
    /** Days an offer stays valid. */
    offerDays: z.number().int().min(1).max(365).optional(),
    /** Text under the prices, e.g. delivery time and payment terms. */
    offerNote: z.string().max(2000).optional(),
    /** Picture from `companyLogos`; the picture itself is stored only once. */
    logoId: z.string().max(64).optional(),
    /** False for a company that does not pay VAT; missing means it does. */
    vatPayer: z.boolean().optional(),
  })
  .passthrough();
/** One version of an offer that left for the customer, as it was sent. */
export const offerRecordSchema = z
  .object({
    version: z.number().int().positive(),
    at: z.string().max(40),
    /** "mail": sent from the application, "manual": the person sent it another way. */
    via: z.string().max(20),
    to: z.string().max(320).optional(),
    body: z.string().max(20000).optional(),
    file: z.string().max(150).optional(),
    validUntil: z.string().max(10).optional(),
    /** The company details printed on that document. */
    supplier: companyProfileSchema.optional(),
    /** Later e-mails asking the customer about this offer, oldest first. */
    reminders: z
      .array(
        z
          .object({
            at: z.string().max(40),
            to: z.string().max(320).optional(),
            body: z.string().max(20000).optional(),
          })
          .passthrough(),
      )
      .max(50)
      .optional(),
  })
  .passthrough();
const quote = z
  .object({
    id: z.string(),
    mail: integer,
    customer: z.string(),
    subject: z.string(),
    place: z.string(),
    state: z.enum(["Koncept", "Nabídka odeslána", "Zakázka potvrzena"]),
    lines: z.array(line),
    mailId: z.string().optional(),
    notes: z.string().max(10000).optional(),
    events: z
      .array(z.object({ text: z.string(), date: z.string() }).passthrough())
      .optional(),
    docs: z.array(z.string()).optional(),
    purchaseCreated: z.boolean().optional(),
    version: z.number().int().positive().optional(),
    lineSequence: z.number().int().positive().optional(),
    /** VAT when it is not the usual 21 % (`vatRate`); approving seals it with the revision. */
    taxRate: z.string().max(10).optional(),
    /** Discount per version, "percent" or "amount" in CZK without VAT (`discountOf`). */
    discounts: z
      .array(
        z
          .object({
            version: z.number().int().positive(),
            kind: z.string().max(20),
            value: z.string().regex(/^\d{1,9}(\.\d{1,4})?$/),
          })
          .passthrough(),
      )
      .max(200)
      .optional(),
    /** Offers that left for the customer; stored with the quotation's extra fields. */
    offers: z.array(offerRecordSchema).max(200).optional(),
    approvedRevisions: z
      .array(
        z.object({
          version: z.number().int().positive(),
          place: z.string(),
          lines: z.array(line),
          currency: z.literal("CZK"),
          taxRate: z.enum(vatRates),
          rounding: z.literal("line-half-up-2"),
          approvedAt: z.string(),
          simulation: z.literal(true),
        }),
      )
      .optional(),
  })
  .passthrough();
export const supplyProductSchema = z.object({
  id: z.string(),
  name: z.string(),
  unit: z.string(),
  price: nonnegative,
  cost: nonnegative,
  stock: integer.max(999).nullable(),
  service: z.boolean().optional(),
  supplier: z.string(),
  supplierId: z.string().optional(),
});
// Stored contacts are checked loosely so a load never fails; commands validate format strictly.
export const supplierContactSchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,120}$/),
    name: z.string().min(1).max(200),
    role: z.string().max(100).optional(),
    phone: z.string().max(40).optional(),
    email: z.string().max(320).optional(),
  })
  .strict();
export const supplySupplierSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  focus: z.string(),
  contacts: z
    .array(supplierContactSchema)
    .max(20)
    .refine((v) => new Set(v.map((c) => c.id)).size === v.length)
    .optional(),
});
const signedDecimal = z
  .string()
  .max(40)
  .regex(/^-?\d{1,13}(?:\.\d{1,4})?$/);
/** One stock ledger entry; the balance is the product's quantity after it. */
export const stockMovementSchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/),
    productId: z.string().regex(/^[A-Za-z0-9_-]{1,120}$/),
    kind: z.enum(["receipt", "issue", "adjustment"]),
    quantity: signedDecimal,
    balance: signedDecimal,
    at: z.string().max(40),
    purchaseId: z.string().max(120).optional(),
    orderId: z.string().max(120).optional(),
    note: z.string().max(200).optional(),
  })
  .strict();
const chatId = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/);
export const assistantTurnSchema = z
  .object({
    id: chatId.optional(),
    q: z.string(),
    a: z.string(),
    tab: integer.max(11),
  })
  .passthrough();
function assignChatIds(turns: z.infer<typeof assistantTurnSchema>[]) {
  const used = new Set(turns.map((turn) => turn.id).filter(Boolean));
  let sequence = 1;
  return turns.map((turn) => {
    if (turn.id) return turn;
    while (used.has(`demo-turn-${sequence}`)) sequence++;
    const id = `demo-turn-${sequence++}`;
    used.add(id);
    return { ...turn, id };
  });
}
const stopId = z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/);
/** A dated delivery route; stops are order IDs or manual stop IDs, in driving order. */
export const deliveryRunSchema = z
  .object({
    id: z.string().regex(/^run-[a-zA-Z0-9_-]{1,100}$/),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    name: z.string().max(60),
    km: nonnegative,
    stops: z.array(stopId).max(100),
    /** Departure point of this route when it differs from the company's. */
    origin: z.string().trim().max(200).optional(),
    vehicleId: z
      .string()
      .regex(/^veh-[a-zA-Z0-9_-]{1,100}$/)
      .nullable()
      .optional(),
    driver: z.string().max(120).optional(),
    driverPhone: z.string().max(40).optional(),
    /** Load per stop in kilograms, entered by hand. */
    loads: z.record(stopId, nonnegative).optional(),
    /** Agreed delivery time window per stop ("HH:MM"). */
    windows: z
      .record(
        stopId,
        z
          .object({
            from: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
            to: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
          })
          .strict()
          .refine((window) => window.from < window.to),
      )
      .optional(),
    /** When the customer was told about the delivery (ISO time), set by hand. */
    notified: z.record(stopId, z.string().max(40)).optional(),
  })
  .strict();
export const vehicleSchema = z
  .object({
    id: z.string().regex(/^veh-[a-zA-Z0-9_-]{1,100}$/),
    name: z.string().trim().min(1).max(80),
    plate: z.string().max(20),
    capacityKg: nonnegative,
  })
  .strict();
/** Proof of delivery for a finished stop: who took it, a note and photos. */
export const deliveryProofSchema = z
  .object({
    receivedBy: z.string().trim().max(120),
    note: z.string().max(500),
    /** ISO time when the proof was last saved. */
    at: z.string().max(40),
    /** Private company documents (photos, signed notes) by id. */
    documentIds: z.array(z.uuid()).max(5),
  })
  .strict();
/** A stop without an order: a drop-off, a pickup or another errand. */
export const manualStopSchema = z
  .object({
    id: z.string().regex(/^ms-[a-zA-Z0-9_-]{1,100}$/),
    kind: z.enum(["delivery", "pickup", "other"]),
    title: z.string().trim().min(1).max(120),
    place: z.string().trim().min(1).max(200),
    contact: z.string().max(120),
    phone: z.string().max(40),
    note: z.string().max(500),
    done: z.boolean(),
  })
  .strict();
export const demoSchema = z
  .object({
    mailboxes: z.array(mailboxSchema).optional(),
    products: z
      .array(supplyProductSchema)
      .max(500)
      .refine((v) => new Set(v.map((p) => p.id)).size === v.length)
      .optional(),
    suppliers: z
      .array(supplySupplierSchema)
      .max(200)
      .refine((v) => new Set(v.map((s) => s.id)).size === v.length)
      .optional(),
    mails: z.array(mail),
    orders: z.array(order),
    stockMovements: z.array(stockMovementSchema).max(1000).optional(),
    stock: z
      .array(
        z
          .object({
            name: z.string(),
            qty: nonnegative,
            min: nonnegative,
            unit: z.string(),
          })
          .passthrough(),
      )
      .max(500),
    purchases: z.array(
      z
        .object({
          name: z.string(),
          qty: z.string(),
          supplier: z.string(),
          supplierId: z.string().optional(),
          approved: z.boolean(),
          id: z
            .string()
            .regex(/^[a-zA-Z0-9_-]{1,120}$/)
            .optional(),
          quantity: nonnegative.optional(),
          unit: z.string().optional(),
          productId: z.string().optional(),
          lineId: z.string().optional(),
          quoteId: z.string().optional(),
          received: z.boolean().optional(),
        })
        .passthrough(),
    ),
    km: nonnegative,
    route: z.array(integer),
    routeOrderIds: z
      .array(z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/))
      .optional(),
    chat: z.array(assistantTurnSchema),
    quotes: z.array(quote),
    deliveryRuns: z.array(deliveryRunSchema).max(300).optional(),
    manualStops: z.array(manualStopSchema).max(1000).optional(),
    vehicles: z.array(vehicleSchema).max(50).optional(),
    companyProfile: companyProfileSchema.optional(),
    /** Small JPEG pictures (base64) for offers, see `src/domain/logo.ts`. */
    companyLogos: z
      .array(
        z
          .object({ id: z.string().max(64), data: z.string().max(100_000) })
          .passthrough(),
      )
      .max(10)
      .optional(),
    /** The owner hid the first steps card on the dashboard. */
    firstStepsHidden: z.boolean().optional(),
    /** Company yard where delivery routes start and end by default. */
    deliveryDepot: z.string().trim().max(200).optional(),
    deliveryProofs: z.record(stopId, deliveryProofSchema).optional(),
    /** Kilograms per unit of a catalog product, used to compute route loads. */
    productWeights: z
      .record(z.string().max(120), z.number().nonnegative().max(100000))
      .optional(),
  })
  .passthrough()
  .superRefine((state, ctx) => {
    const runIds = (state.deliveryRuns ?? []).map((run) => run.id),
      runStops = (state.deliveryRuns ?? []).flatMap((run) => run.stops),
      manualIds = (state.manualStops ?? []).map((stop) => stop.id);
    if (
      new Set(runIds).size !== runIds.length ||
      new Set(runStops).size !== runStops.length ||
      new Set(manualIds).size !== manualIds.length ||
      manualIds.some((id) => !runStops.includes(id)) ||
      new Set((state.vehicles ?? []).map((v) => v.id)).size !==
        (state.vehicles ?? []).length
    )
      ctx.addIssue({ code: "custom", message: "Invalid delivery runs" });
    if (state.stock.length === 0 || state.products?.length === 0) {
      // Work and services have no stock, so a company with nothing else has none either.
      if (
        state.stock.length !== 0 ||
        !state.products ||
        state.products.some((product) => !product.service) ||
        (state.products.length === 0 &&
          state.quotes.some(
            (q) =>
              q.lines.length ||
              q.approvedRevisions?.some((r) => r.lines.length),
          ))
      )
        ctx.addIssue({
          code: "custom",
          message: "Explicit empty catalog required",
        });
    }
    // Legacy snapshots without products use the fixed four-slot fixture catalog.
    const slots = state.products
      ? state.products.flatMap((p) => (p.stock === null ? [] : [p.stock]))
      : state.stock.length
        ? [0, 1, 2, 3]
        : [];
    if (
      new Set(slots).size !== slots.length ||
      slots.length !== state.stock.length ||
      slots.some((slot) => slot >= state.stock.length)
    )
      ctx.addIssue({ code: "custom", message: "Invalid stock relationship" });
    const mailboxIds = (state.mailboxes ?? []).map((box) => box.id);
    if (
      new Set(mailboxIds).size !== mailboxIds.length ||
      state.mails.some((m) => m.mailboxId && !mailboxIds.includes(m.mailboxId))
    )
      ctx.addIssue({ code: "custom", message: "Invalid mailbox relationship" });
    if (
      state.route.some((index) => index >= state.orders.length) ||
      state.quotes.some((q) => q.mail >= state.mails.length)
    ) {
      ctx.addIssue({ code: "custom", message: "Invalid demo relationship" });
    }
    if (
      state.routeOrderIds &&
      (new Set(state.routeOrderIds).size !== state.routeOrderIds.length ||
        state.routeOrderIds.some(
          (id) => !state.orders.some((order) => order.id === id),
        ))
    )
      ctx.addIssue({
        code: "custom",
        message: "Invalid stable route relationship",
      });
    const orderQuotes = state.orders
      .map((order) => order.quoteId)
      .filter(Boolean);
    if (new Set(orderQuotes).size !== orderQuotes.length)
      ctx.addIssue({ code: "custom", message: "Duplicate order relationship" });
    for (const quote of state.quotes) {
      const ids = quote.lines.map((line) => line.id).filter(Boolean);
      if (new Set(ids).size !== ids.length)
        ctx.addIssue({ code: "custom", message: "Duplicate line ID" });
    }
    for (const items of [state.orders, state.purchases]) {
      const ids = items.map((item) => item.id).filter(Boolean);
      if (new Set(ids).size !== ids.length)
        ctx.addIssue({ code: "custom", message: "Duplicate record ID" });
    }
    if (new Set(state.quotes.map((q) => q.id)).size !== state.quotes.length) {
      ctx.addIssue({ code: "custom", message: "Duplicate quotation ID" });
    }
  })
  .transform((state) => ({
    ...state,
    chat: assignChatIds(state.chat),
    mails: state.mails.map((message, index) => ({
      ...message,
      id: message.id ?? `demo-mail-${index + 1}`,
    })),
  }))
  .superRefine((state, ctx) => {
    if (
      new Set(state.mails.map((message) => message.id)).size !==
      state.mails.length
    )
      ctx.addIssue({ code: "custom", message: "Duplicate mail ID" });
    if (new Set(state.chat.map((turn) => turn.id)).size !== state.chat.length)
      ctx.addIssue({ code: "custom", message: "Duplicate assistant turn ID" });
    for (const quote of state.quotes) {
      if (quote.mailId && !state.mails.some((mail) => mail.id === quote.mailId))
        ctx.addIssue({
          code: "custom",
          message: "Invalid stable mail relationship",
        });
    }
  });
export type DemoState = z.infer<typeof demoSchema>;
export type DemoQuote = DemoState["quotes"][number];
export function createDemoState(): DemoState {
  return demoSchema.parse(structuredClone(fixtures.initial));
}
export function createEmptyState(): DemoState {
  return demoSchema.parse({
    mailboxes: [],
    products: [],
    suppliers: [],
    mails: [],
    orders: [],
    stock: [],
    purchases: [],
    km: 0,
    route: [],
    routeOrderIds: [],
    chat: [],
    quotes: [],
  });
}
export function readDemoSnapshot(raw: string | null): {
  state: DemoState;
  error: string | null;
} {
  if (!raw) return { state: createDemoState(), error: null };
  try {
    return { state: demoSchema.parse(JSON.parse(raw)), error: null };
  } catch {
    return {
      state: createDemoState(),
      error:
        "Uložená ukázková data nelze načíst. Zobrazujeme výchozí ukázku; původní záznam zůstal zachován.",
    };
  }
}
