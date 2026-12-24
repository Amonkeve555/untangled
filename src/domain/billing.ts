import Decimal from "decimal.js";
import type { DemoState } from "@/demo/schema";
import { quoteNet } from "./totals";

/**
 * Money of orders: what an order is worth and whether a delivered one was invoiced
 * (docs/BILLING.md). Business Hub only keeps the note; it does not issue invoices.
 */
type Order = DemoState["orders"][number];

/** Highest price of one order in CZK; only a guard against a slipped digit. */
export const MAX_ORDER_PRICE = 100_000_000;

/** "12 500,50" → "12500.50". Empty text means no price. */
export function parseOrderPrice(raw: string): string | null {
  const text = raw.replace(/\s/g, "").replace(/Kč$/i, "").replace(",", ".");
  if (!text) return null;
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(text))
    throw new Error("Zadejte cenu v korunách, třeba 12500 nebo 12500,50.");
  const price = new Decimal(text);
  if (price.lte(0) || price.gt(MAX_ORDER_PRICE))
    throw new Error("Cena musí být větší než nula a nejvýš 100 000 000 Kč.");
  return price.toFixed(2);
}

/** Value of an order without VAT: from its approved offer, or the price a person entered. */
export function orderNet(state: DemoState, order: Order): string | null {
  const quote = state.quotes.find((item) => item.id === order.quoteId);
  if (quote) return quoteNet(quote);
  return order.quoteId ? null : (order.netPrice ?? null);
}

/**
 * "open": not delivered yet, "due": delivered and waiting for an invoice,
 * "invoiced", or "none" when a person decided the order is not invoiced.
 */
export type InvoiceState = "open" | "due" | "invoiced" | "none";
export function invoiceState(order: Order): InvoiceState {
  if (order.invoice) return order.invoice.none ? "none" : "invoiced";
  return order.status === "Dokončeno" ? "due" : "open";
}

const day = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("cs-CZ", {
    timeZone: "UTC",
  });
/** The invoice of an order in words. */
export function invoiceLabel(order: Order) {
  const { invoice } = order;
  if (invoice?.none) return "Nefakturuje se";
  if (invoice)
    return [
      "Vyfakturováno",
      invoice.date && day(invoice.date),
      invoice.number && `· č. ${invoice.number}`,
    ]
      .filter(Boolean)
      .join(" ");
  return invoiceState(order) === "due" ? "K fakturaci" : "Zatím ne";
}

/** Sum of values without VAT; records without a price are counted apart. */
export const sumValues = (values: (string | null)[]) => ({
  count: values.length,
  net: values
    .reduce((sum, value) => sum.plus(value ?? 0), new Decimal(0))
    .toString(),
  unpriced: values.filter((value) => value === null).length,
});
/** Delivered orders without an invoice and their value. */
export function ordersToInvoice(state: DemoState) {
  const orders = state.orders.filter((order) => invoiceState(order) === "due");
  return {
    orders,
    ...sumValues(orders.map((order) => orderNet(state, order))),
  };
}
