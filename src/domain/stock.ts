import Decimal from "decimal.js";
import { z } from "zod";
import {
  demoSchema,
  type DemoState,
  type stockMovementSchema,
} from "@/demo/schema";
import { getProducts, lineProduct } from "@/demo/case-adapter";

/**
 * Untangle is the source of truth for stock (decision 2026-12-15):
 * a received purchase adds stock, an order's material is reserved until it
 * is dispatched, dispatch issues it, and every other balance change is a
 * recorded adjustment. Movements are append-only.
 */
export type StockMovement = z.infer<typeof stockMovementSchema>;
const Exact = Decimal.clone({ precision: 40 });
/** Recent movements kept in the workspace; the database keeps the full history. */
export const RECENT_MOVEMENTS = 200;
export const dispatchedStatuses = ["V rozvozu", "Dokončeno"];
const fmt = (v: Decimal) => v.toDecimalPlaces(4).toFixed();

type Order = DemoState["orders"][number];
/** Material demand of one order, by product id (services excluded). */
export function orderMaterial(state: DemoState, order: Order) {
  const out = new Map<string, Decimal>();
  const quote = order.quoteId
    ? state.quotes.find((q) => q.id === order.quoteId)
    : undefined;
  if (!quote) return out;
  for (const line of quote.lines) {
    const product = lineProduct(line, state);
    if (("service" in product && product.service) || product.stock === null)
      continue;
    out.set(
      product.id,
      (out.get(product.id) ?? new Exact(0)).plus(new Exact(line.qty)),
    );
  }
  return out;
}

/** Quantities held for confirmed orders that have not left the warehouse. */
export function reservations(state: DemoState, exceptQuoteId?: string) {
  const out = new Map<string, Decimal>();
  for (const order of state.orders) {
    if (dispatchedStatuses.includes(order.status)) continue;
    if (exceptQuoteId && order.quoteId === exceptQuoteId) continue;
    for (const [id, qty] of orderMaterial(state, order))
      out.set(id, (out.get(id) ?? new Exact(0)).plus(qty));
  }
  return out;
}

const stockOf = (state: DemoState, productId: string) => {
  const product = getProducts(state).find((p) => p.id === productId);
  return product && product.stock !== null
    ? { product, row: state.stock[product.stock] }
    : null;
};

/** What confirming a receipt does to the stock, said the same way on every screen. */
export function receiptNotice(
  state: DemoState,
  purchase: DemoState["purchases"][number] | undefined,
) {
  const target = purchase?.productId
    ? stockOf(state, purchase.productId)
    : null;
  return target && purchase?.quantity && target.product.unit === purchase.unit
    ? "Příjem potvrzen. Množství se přičetlo na sklad."
    : "Příjem potvrzen. Zásoba se nezměnila, protože položka není vedená ve skladu.";
}

/**
 * Derives ledger entries from the difference between two states and applies
 * receipts/issues to the balances. Called once per command, after the domain
 * command and before persistence, so every path is covered.
 */
export function applyStockEffects(
  before: DemoState,
  after: DemoState,
  now = new Date().toISOString(),
): DemoState {
  const state = structuredClone(after);
  const known = new Set((before.stockMovements ?? []).map((m) => m.id));
  const movements = [...(state.stockMovements ?? [])];
  const has = new Set(movements.map((m) => m.id));
  const push = (m: Omit<StockMovement, "at" | "balance">, balance: Decimal) => {
    if (has.has(m.id)) return;
    has.add(m.id);
    movements.push({ ...m, balance: fmt(balance), at: now });
  };

  // 1. Direct balance edits (product edit, manual count) become adjustments
  //    unless the command already recorded a movement explaining them.
  for (const product of getProducts(state)) {
    const current = stockOf(state, product.id),
      was = stockOf(before, product.id);
    if (!current || !was) continue; // new goods start with an opening balance
    const recorded = movements
      .filter((m) => !known.has(m.id) && m.productId === product.id)
      .reduce((sum, m) => sum.plus(m.quantity), new Exact(0));
    const diff = new Exact(current.row.qty).minus(was.row.qty).minus(recorded);
    if (!diff.isZero())
      push(
        {
          id: `adjust-${crypto.randomUUID()}`,
          productId: product.id,
          kind: "adjustment",
          quantity: fmt(diff),
          note: "Úprava stavu u zboží",
        },
        new Exact(current.row.qty),
      );
  }

  // 2. Receipts: a purchase newly marked as received adds its quantity.
  for (const purchase of state.purchases) {
    const old = before.purchases.find((p) => p.id === purchase.id);
    if (!purchase.received || old?.received || !purchase.id) continue;
    if (!purchase.productId || !purchase.quantity) continue;
    const target = stockOf(state, purchase.productId);
    if (!target || target.product.unit !== purchase.unit) continue;
    const balance = new Exact(target.row.qty).plus(purchase.quantity);
    target.row.qty = balance.toNumber();
    push(
      {
        id: `receipt-${purchase.id}`,
        productId: purchase.productId,
        kind: "receipt",
        quantity: fmt(new Exact(purchase.quantity)),
        purchaseId: purchase.id,
      },
      balance,
    );
  }

  // 3. Issues: an order leaving the warehouse takes its material out.
  for (const order of state.orders) {
    const old = before.orders.find((o) => o.id === order.id);
    if (
      !order.id ||
      !dispatchedStatuses.includes(order.status) ||
      !old ||
      dispatchedStatuses.includes(old.status)
    )
      continue;
    for (const [productId, qty] of orderMaterial(state, order)) {
      const target = stockOf(state, productId)!;
      const balance = new Exact(target.row.qty).minus(qty);
      if (balance.lt(0))
        throw new Error(
          `Na skladě chybí ${fmt(balance.neg()).replace(".", ",")} ${target.product.unit} – ${target.product.name}. Nejdřív zapište příjem nebo opravte stav skladu.`,
        );
      target.row.qty = balance.toNumber();
      push(
        {
          id: `issue-${order.id}-${productId}`,
          productId,
          kind: "issue",
          quantity: fmt(qty.neg()),
          orderId: order.id,
        },
        balance,
      );
    }
  }

  if (movements.length === (state.stockMovements ?? []).length) return after;
  state.stockMovements = movements.slice(-RECENT_MOVEMENTS);
  return demoSchema.parse(state);
}

const counted = z
  .string()
  .trim()
  .transform((v) => v.replace(",", "."))
  .pipe(z.string().regex(/^\d{1,12}(?:\.\d{1,4})?$/));
export const stockAdjustSchema = z
  .object({
    kind: z.literal("stock-adjust"),
    requestId: z.string().uuid(),
    productId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
    counted,
    note: z.string().trim().min(1).max(200),
  })
  .strict();
export type StockAdjustCommand = z.infer<typeof stockAdjustSchema>;

/** Manual count (inventura) with a reason; replay of the same request is a no-op. */
export function adjustStock(source: DemoState, input: StockAdjustCommand) {
  const command = stockAdjustSchema.parse(input);
  const id = `adjust-${command.requestId}`;
  if (source.stockMovements?.some((m) => m.id === id)) return source;
  const state = structuredClone(source);
  const target = stockOf(state, command.productId);
  if (!target)
    throw new Error("Tato položka nemá evidovanou skladovou zásobu.");
  const next = new Exact(command.counted);
  const diff = next.minus(target.row.qty);
  if (diff.isZero()) throw new Error("Stav skladu se nemění.");
  target.row.qty = next.toNumber();
  state.stockMovements = [
    ...(state.stockMovements ?? []),
    {
      id,
      productId: command.productId,
      kind: "adjustment" as const,
      quantity: fmt(diff),
      balance: fmt(next),
      at: new Date().toISOString(),
      note: command.note,
    },
  ].slice(-RECENT_MOVEMENTS);
  return demoSchema.parse(state);
}

export const movementLabels: Record<StockMovement["kind"], string> = {
  receipt: "Příjem",
  issue: "Výdej",
  adjustment: "Úprava",
};
