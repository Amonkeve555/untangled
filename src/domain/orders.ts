import { z } from "zod";
import { demoSchema, type DemoState } from "@/demo/schema";
import {
  changeRoute,
  hasSampleCatalog,
  normalizeCaseState,
  orderIsPlanned,
} from "@/demo/case-adapter";
import { invoiceLabel, invoiceState, parseOrderPrice } from "./billing";
import { DUE_SOON_DAYS, dueInfo } from "./next-step";
import { beforeVat, formatMoney } from "./totals";
export const ordersHref = (id?: string) =>
  `/orders${id ? `/${encodeURIComponent(id)}` : ""}`;
/** Views of the order list beyond the plain states; the dashboard figures link to them. */
export const orderViews = {
  open: "Rozpracované",
  due: "Po termínu a do 2 dnů",
  invoice: "K fakturaci",
} as const;
export type OrderView = keyof typeof orderViews;
export const isOrderView = (value: string | null): value is OrderView =>
  value !== null && Object.hasOwn(orderViews, value);
export const orderViewHref = (view: OrderView) => `/orders?filter=${view}`;
/** The orders of a view or of one state; closest deadlines lead the deadline view. */
export function filterOrders(
  orders: DemoState["orders"],
  filter: string,
  today: string,
) {
  if (filter === "all") return orders;
  if (filter === "invoice")
    return orders.filter((order) => invoiceState(order) === "due");
  if (filter === "open")
    return orders.filter((order) => order.status !== "Dokončeno");
  if (filter === "due") {
    const days = (order: DemoState["orders"][number]) =>
      dueInfo(order, today)?.days ?? Infinity;
    return orders
      .filter((order) => days(order) <= DUE_SOON_DAYS)
      .sort((a, b) => days(a) - days(b));
  }
  return orders.filter((order) => order.status === filter);
}
export const orderStatuses = [
  "Přijato",
  "Čeká na sklad",
  "Připraveno",
  "V rozvozu",
  "Dokončeno",
] as const;
export function orderSignature(state: DemoState, id: string) {
  const normalized = normalizeCaseState(state);
  const order = normalized.orders.find((order) => order.id === id);
  if (!order) throw new Error("Zakázka už není dostupná.");
  return JSON.stringify([
    order.id,
    order.name,
    order.customer,
    order.place,
    order.status,
    order.quoteId ?? null,
    orderIsPlanned(normalized, id),
    order.dueDate ?? null,
    order.netPrice ?? null,
    order.invoice ?? null,
  ]);
}
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/);
const fields = z
  .object({
    name: z.string().trim().min(1).max(200),
    customer: z.string().trim().max(200),
    place: z.string().trim().max(500),
  })
  .strict();
const target = { orderId: id, expected: z.string().max(8000) };
const price = z.string().trim().max(30);
const calendarDate = z
  .string()
  .regex(/^20\d{2}-\d{2}-\d{2}$/, "Zadejte platné datum.")
  .refine((value) => {
    const date = new Date(`${value}T12:00:00Z`);
    return (
      !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
    );
  }, "Zadejte platné datum.");
export const orderCommandSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("order-create"),
      requestId: z.string().uuid(),
      fields,
      /** Agreed price without VAT as typed; empty when it is not known yet. */
      netPrice: price.optional(),
    })
    .strict(),
  z.object({ kind: z.literal("order-edit"), ...target, fields }).strict(),
  z.object({ kind: z.literal("order-wait"), ...target }).strict(),
  z
    .object({
      kind: z.literal("order-ready"),
      ...target,
      acknowledged: z.literal(true),
    })
    .strict(),
  // The deadline applies to standalone and quotation-linked orders alike.
  z
    .object({
      kind: z.literal("order-due"),
      ...target,
      dueDate: calendarDate.nullable(),
    })
    .strict(),
  // Standalone orders only; a linked order takes its price from the approved offer.
  z
    .object({ kind: z.literal("order-price"), ...target, netPrice: price })
    .strict(),
  // A note that the invoice was issued elsewhere; null takes it back.
  z
    .object({
      kind: z.literal("order-invoice"),
      ...target,
      invoice: z
        .union([
          z
            .object({
              date: calendarDate,
              number: z.string().trim().max(60).optional(),
            })
            .strict(),
          z.object({ none: z.literal(true) }).strict(),
        ])
        .nullable(),
    })
    .strict(),
]);
export type OrderCommand = z.infer<typeof orderCommandSchema>;
export function applyOrderCommand(
  source: DemoState,
  input: OrderCommand,
  now = new Date().toISOString(),
): DemoState {
  const command = orderCommandSchema.parse(input),
    state = normalizeCaseState(source);
  const date = new Date(now).toLocaleString("cs-CZ", {
    timeZone: "Europe/Prague",
  });
  if (command.kind === "order-create") {
    const orderId = `manual-order-${command.requestId}`;
    const netPrice = parseOrderPrice(command.netPrice ?? "");
    const payload = JSON.stringify(
      netPrice ? { ...command.fields, netPrice } : command.fields,
    );
    const existing = state.orders.find((order) => order.id === orderId);
    if (existing) {
      if (existing.creationPayload !== payload)
        throw new Error("Požadavek na vytvoření už byl použit s jinými údaji.");
      return state;
    }
    // The sample company continues after its fictional Z-1041..; an own company starts at Z-1.
    const floor = state.orders.length && hasSampleCatalog(state) ? 1041 : 0;
    const max = state.orders.reduce(
      (max, order) => Math.max(max, Number(order.number?.slice(2)) || floor),
      floor,
    );
    state.orders.push({
      id: orderId,
      number: `Z-${max + 1}`,
      ...command.fields,
      ...(netPrice ? { netPrice } : {}),
      status: "Přijato",
      creationPayload: payload,
      deliveryEvents: [{ date, text: "Samostatná zakázka vytvořena (demo)" }],
    });
    return demoSchema.parse(state);
  }
  const order = state.orders.find((order) => order.id === command.orderId);
  if (!order) throw new Error("Zakázka už není dostupná.");
  const current = orderSignature(state, command.orderId) === command.expected;
  // The history of a linked order is shown with its calculation.
  const quote = state.quotes.find((item) => item.id === order.quoteId);
  const log = (text: string) => {
    if (quote) quote.events = [...(quote.events ?? []), { date, text }];
    else
      order.deliveryEvents = [...(order.deliveryEvents ?? []), { date, text }];
    return demoSchema.parse(state);
  };
  if (["order-due", "order-price", "order-invoice"].includes(command.kind)) {
    if (!current)
      throw new Error(
        "Zakázka se změnila. Zkontrolujte aktuální údaje a stav.",
      );
  }
  if (command.kind === "order-due") {
    if (order.status === "Dokončeno")
      throw new Error("U dokončené zakázky už termín nelze změnit.");
    if ((order.dueDate ?? null) === command.dueDate) return state;
    if (command.dueDate) order.dueDate = command.dueDate;
    else delete order.dueDate;
    return log(
      command.dueDate
        ? `Termín dodání nastaven na ${new Date(`${command.dueDate}T12:00:00Z`).toLocaleDateString("cs-CZ", { timeZone: "UTC" })}`
        : "Termín dodání zrušen",
    );
  }
  if (command.kind === "order-price") {
    if (order.quoteId)
      throw new Error("Cena této zakázky se bere z její nabídky.");
    if (order.invoice?.date)
      throw new Error("Zakázka je vyfakturovaná, cenu už nejde změnit.");
    const netPrice = parseOrderPrice(command.netPrice);
    if ((order.netPrice ?? null) === netPrice) return state;
    if (netPrice) order.netPrice = netPrice;
    else delete order.netPrice;
    return log(
      netPrice
        ? `Cena ${formatMoney(netPrice)}${beforeVat(state)}`
        : "Cena zrušena",
    );
  }
  if (command.kind === "order-invoice") {
    const { invoice } = command;
    if (JSON.stringify(order.invoice ?? null) === JSON.stringify(invoice))
      return state;
    if (!invoice) {
      delete order.invoice;
      return log("Fakturace vrácená mezi nevyřízené");
    }
    order.invoice =
      "none" in invoice
        ? invoice
        : {
            date: invoice.date,
            ...(invoice.number ? { number: invoice.number } : {}),
          };
    return log(invoiceLabel(order));
  }
  if (order.quoteId)
    throw new Error("Zakázku s nabídkou spravujte v jejím detailu kalkulace.");
  if (!current)
    throw new Error("Zakázka se změnila. Zkontrolujte aktuální údaje a stav.");
  if (order.status === "V rozvozu" || order.status === "Dokončeno")
    throw new Error("Probíhající nebo dokončenou zakázku nelze takto měnit.");
  if (command.kind === "order-edit") {
    if (
      JSON.stringify([order.name, order.customer, order.place]) ===
      JSON.stringify([
        command.fields.name,
        command.fields.customer,
        command.fields.place,
      ])
    )
      return state;
    if (orderIsPlanned(state, order.id!))
      throw new Error("Před úpravou údajů odeberte zakázku z plánu rozvozu.");
    Object.assign(order, command.fields);
  } else if (command.kind === "order-ready") {
    if (order.status === "Připraveno") return state;
    order.status = "Připraveno";
  } else {
    if (order.status === "Čeká na sklad") return state;
    order.status = "Čeká na sklad";
    changeRoute(state, order.id!, false);
  }
  return log(
    command.kind === "order-edit"
      ? "Údaje zakázky upraveny (demo)"
      : command.kind === "order-ready"
        ? "Materiál ručně ověřen (demo)"
        : "Zakázka čeká na materiál (demo)",
  );
}
