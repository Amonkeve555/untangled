import { z } from "zod";
import { demoSchema, type DemoState } from "@/demo/schema";
import {
  caseHref,
  getProducts,
  normalizeCaseState,
  productById,
} from "@/demo/case-adapter";
import { applyCaseCommand, parseCaseNumber } from "./cases";
import { inventoryHref, quantity } from "./inventory";
export const purchaseHref = (id?: string) =>
  `/purchases${id ? `?purchase=${encodeURIComponent(id)}` : ""}`;
export const demoSuppliers = [
  "Dodavatel A – dřevo",
  "Dodavatel B – stavebniny",
] as const;
/** Units for manual proposals and user-added stock items. */
export const materialUnits = ["ks", "m", "m²", "m³", "bal", "kg"] as const;
export type MaterialUnit = (typeof materialUnits)[number];
/** Current directory names; legacy snapshots fall back to the fixed fixture labels. */
export const supplierNames = (state: DemoState) =>
  state.suppliers?.map((supplier) => supplier.name) ?? [...demoSuppliers];
export type PurchaseStatus = "proposed" | "approved" | "received";
export type Purchase = DemoState["purchases"][number];
/** Optimistic payload comparison for local edits as well as cloud revision CAS. Not an external approval token. */
export const purchaseSignature = (purchase: Purchase) =>
  JSON.stringify([
    purchase.id,
    purchase.name,
    purchase.qty,
    purchase.supplier,
    purchase.productId,
    purchase.quantity,
    purchase.unit,
    purchase.quoteId,
    purchase.lineId,
    purchase.source,
  ]);
export function purchaseRows(source: DemoState) {
  const state = normalizeCaseState(source);
  const rows = state.purchases.map((purchase) => {
    const product = getProducts(state).find(
      (product) =>
        product.id === purchase.productId &&
        !("service" in product && product.service),
    );
    const linkedMaterial = !!product && purchase.unit === product.unit;
    const quote = state.quotes.find((quote) => quote.id === purchase.quoteId);
    const origin = purchase.quoteId
      ? "case"
      : purchase.source === "stock-minimum"
        ? "stock"
        : "manual";
    const order = state.orders.find(
      (order) => order.quoteId === purchase.quoteId,
    );
    return {
      purchase,
      quantityLabel:
        purchase.quantity !== undefined && purchase.unit
          ? `${quantity(purchase.quantity)} ${purchase.unit}`
          : purchase.qty,
      id: purchase.id!,
      origin,
      quote,
      materialHref: product ? inventoryHref(product.id) : null,
      sourceHref:
        origin === "case"
          ? quote
            ? caseHref(quote.id, "purchasing")
            : null
          : origin === "stock" && product
            ? inventoryHref(product.id)
            : null,
      sourceLabel:
        origin === "case"
          ? `Zakázka ${purchase.quoteId}`
          : origin === "stock"
            ? "Doplnění skladu"
            : "Ruční návrh",
      status: (purchase.received
        ? "received"
        : purchase.approved
          ? "approved"
          : "proposed") as PurchaseStatus,
      linkedMaterial,
      actionable:
        origin !== "case" ||
        (!!quote && quote.state === "Zakázka potvrzena" && !!order),
    };
  });
  return rows.map((row) => ({
    ...row,
    overlaps:
      !row.purchase.received && row.linkedMaterial
        ? rows
            .filter(
              (other) =>
                other.id !== row.id &&
                !other.purchase.received &&
                other.linkedMaterial &&
                other.purchase.productId === row.purchase.productId &&
                other.purchase.unit === row.purchase.unit,
            )
            .map((other) => ({
              id: other.id,
              name: other.purchase.name,
              qty: other.quantityLabel,
              sourceLabel: other.sourceLabel,
              supplier: other.purchase.supplier,
            }))
        : [],
  }));
}
export type PurchaseRow = ReturnType<typeof purchaseRows>[number];
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/);
const manual = z
  .object({
    kind: z.literal("purchase-create"),
    requestId: z.string().uuid(),
    productId: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,100}$/)
      .nullable(),
    name: z.string().trim().min(1).max(200),
    quantity: z.string().max(30),
    unit: z.enum(materialUnits),
    supplier: z.string().trim().min(1).max(200),
  })
  .strict();
export const purchaseCommandSchema = z.discriminatedUnion("kind", [
  manual,
  z
    .object({
      kind: z.literal("purchase-approve"),
      purchaseId: id,
      expected: z.string().max(8000),
    })
    .strict(),
  z
    .object({
      kind: z.literal("purchase-receive"),
      purchaseId: id,
      expected: z.string().max(8000),
    })
    .strict(),
]);
export type PurchaseCommand = z.infer<typeof purchaseCommandSchema>;
export type ManualPurchaseCommand = z.infer<typeof manual>;
export function applyPurchaseCommand(
  source: DemoState,
  input: PurchaseCommand,
): DemoState {
  const command = purchaseCommandSchema.parse(input);
  const state = normalizeCaseState(source);
  if (command.kind === "purchase-create") {
    const product = command.productId
      ? productById(command.productId, source)
      : null;
    if (product && "service" in product && product.service)
      throw new Error("Nákup služby není v této ukázce dostupný.");
    if (product && product.unit !== command.unit)
      throw new Error("Jednotka neodpovídá materiálu.");
    const supplier = state.suppliers?.find(
      (item) => item.name === command.supplier,
    );
    if (!supplierNames(state).includes(command.supplier))
      throw new Error("Vybraný dodavatel není v adresáři.");
    const amount = parseCaseNumber(command.quantity, true);
    const creationKey = JSON.stringify([
      product?.id ?? null,
      product?.name ?? command.name,
      amount,
      command.unit,
      command.supplier,
    ]);
    const recordId = `manual-${command.requestId}`;
    const existing = state.purchases.find(
      (purchase) => purchase.id === recordId,
    );
    if (existing) {
      if (existing.creationKey !== creationKey)
        throw new Error(
          "Návrh s tímto označením už má jiný obsah. Obnovte formulář.",
        );
      return state;
    }
    state.purchases.push({
      id: recordId,
      source: "manual",
      creationKey,
      name: product?.name ?? command.name,
      ...(product ? { productId: product.id } : {}),
      quantity: amount,
      unit: command.unit,
      qty: `${amount} ${command.unit}`,
      supplier: command.supplier,
      ...(supplier ? { supplierId: supplier.id } : {}),
      approved: false,
    });
    return demoSchema.parse(state);
  }
  const purchase = state.purchases.find(
    (purchase) => purchase.id === command.purchaseId,
  );
  if (!purchase) throw new Error("Nákup už není dostupný.");
  if (purchaseSignature(purchase) !== command.expected)
    throw new Error("Nákup se změnil. Zkontrolujte jeho aktuální obsah.");
  if (purchase.quoteId)
    return applyCaseCommand(state, {
      kind:
        command.kind === "purchase-approve" ? "approve-purchase" : "receive",
      quoteId: purchase.quoteId,
      purchaseId: purchase.id!,
    });
  if (
    !purchase.name.trim() ||
    !purchase.qty.trim() ||
    !purchase.supplier.trim()
  )
    throw new Error("Nákup nemá vyplněné údaje.");
  if (command.kind === "purchase-approve") purchase.approved = true;
  else {
    if (!purchase.approved) throw new Error("Nejprve schvalte nákup.");
    purchase.received = true;
  }
  return demoSchema.parse(state);
}
