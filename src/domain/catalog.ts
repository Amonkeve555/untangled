import Decimal from "decimal.js";
import { z } from "zod";
import { demoSchema, type DemoState } from "@/demo/schema";
import { getProducts } from "@/demo/case-adapter";
import { supplierDirectory } from "./suppliers";
import { materialUnits } from "./purchasing";

/** Units accepted for user-added stock items (also enforced by the database writer). */
export const catalogUnits = materialUnits;
/** Units of work, transport and other services, which have no stock (same enforcement). */
export const serviceUnits = [
  "hod",
  "den",
  "km",
  "ks",
  "m",
  "m²",
  "m³",
] as const;
const amount = z
  .string()
  .trim()
  .max(30)
  .regex(/^\d{1,12}([.,]\d{1,4})?$/, "Zadejte nezáporné číslo.");
const supplierId = z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/);
/** Contact as typed in the form: blank optional fields are dropped, at least name is required. */
const contactInput = z
  .object({
    id: supplierId.optional(),
    name: z.string().trim().min(1, "Vyplňte jméno kontaktu.").max(200),
    role: z.string().trim().max(100),
    phone: z
      .string()
      .trim()
      .max(40)
      .regex(/^(\+?[0-9 ()/-]{3,40})?$/, "Telefon obsahuje nepovolené znaky."),
    email: z.union([z.literal(""), z.email("Neplatný e-mail.").max(320)]),
  })
  .strict();
export type ContactInput = z.infer<typeof contactInput>;
export type SupplierContact = NonNullable<
  NonNullable<DemoState["suppliers"]>[number]["contacts"]
>[number];
export const contactsSignature = (contacts: SupplierContact[] = []) =>
  JSON.stringify(
    contacts.map((c) => [
      c.id,
      c.name,
      c.role ?? "",
      c.phone ?? "",
      c.email ?? "",
    ]),
  );
function toContacts(
  inputs: ContactInput[],
  requestId: string,
): SupplierContact[] {
  return inputs.map((c, index) => ({
    id: c.id ?? `contact-${requestId}-${index + 1}`,
    name: c.name,
    ...(c.role ? { role: c.role } : {}),
    ...(c.phone ? { phone: c.phone } : {}),
    ...(c.email ? { email: c.email } : {}),
  }));
}
type Supplier = NonNullable<DemoState["suppliers"]>[number];
type Product = NonNullable<DemoState["products"]>[number];
/** Reviewed version of a supplier's own fields (contacts have their own signature). */
export const supplierSignature = (s: Supplier) =>
  JSON.stringify([s.id, s.name, s.focus, s.description]);
/** Reviewed version of a product, including its stock snapshot. */
export const productSignature = (state: DemoState, p: Product) => {
  const stock = p.stock === null ? null : state.stock[p.stock];
  return JSON.stringify([
    p.id,
    p.name,
    p.unit,
    p.price,
    p.cost,
    p.supplierId ?? p.supplier,
    stock?.qty ?? null,
    stock?.min ?? null,
  ]);
};
/**
 * Fixture items are the seeded quotation catalog; any other item becomes fixed once a quote
 * line or an approved revision uses it, because documents show its live name and unit.
 */
export const isQuotationProduct = (state: DemoState, id: string) => {
  const product = getProducts(state).find((p) => p.id === id);
  if (!product) return false;
  if (product.legacyIndex >= 0) return true;
  return state.quotes.some((quote) =>
    [quote.lines, ...(quote.approvedRevisions ?? []).map((r) => r.lines)].some(
      (lines) => lines.some((line) => line.productId === id),
    ),
  );
};
const linkedToSupplier = (
  item: { supplier: string; supplierId?: string },
  supplier: Supplier,
) =>
  item.supplierId
    ? item.supplierId === supplier.id
    : item.supplier === supplier.name;
/** Approved (simulated) purchases are immutable, so their supplier/material links block edits. */
export const supplierBlockers = (state: DemoState, supplier: Supplier) =>
  state.purchases.filter((p) => p.approved && linkedToSupplier(p, supplier));
export const productBlockers = (state: DemoState, productId: string) =>
  state.purchases.filter((p) => p.approved && p.productId === productId);
const productFields = {
  name: z.string().trim().min(1).max(200),
  unit: z.enum(catalogUnits),
  supplierId: supplierId.nullable(),
  quantity: amount,
  minimum: amount,
  cost: amount,
  price: amount,
};
const serviceFields = {
  name: z.string().trim().min(1).max(200),
  unit: z.enum(serviceUnits),
  cost: amount,
  price: amount,
};
const supplierFields = {
  name: z.string().trim().min(1).max(200),
  focus: z.string().trim().max(200),
  description: z.string().trim().max(1000),
};
export const catalogCommandSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("catalog-edit-supplier"),
      supplierId,
      expected: z.string().max(10000),
      ...supplierFields,
    })
    .strict(),
  z
    .object({
      kind: z.literal("catalog-delete-supplier"),
      supplierId,
      expected: z.string().max(10000),
    })
    .strict(),
  z
    .object({
      kind: z.literal("catalog-edit-product"),
      productId: supplierId,
      expected: z.string().max(10000),
      ...productFields,
    })
    .strict(),
  z
    .object({
      kind: z.literal("catalog-delete-product"),
      productId: supplierId,
      expected: z.string().max(10000),
    })
    .strict(),
  z
    .object({
      kind: z.literal("catalog-add-supplier"),
      requestId: z.string().uuid(),
      name: z.string().trim().min(1).max(200),
      focus: z.string().trim().max(200),
      description: z.string().trim().max(1000),
      contacts: z
        .array(contactInput.omit({ id: true }))
        .max(20)
        .default([]),
    })
    .strict(),
  z
    .object({
      kind: z.literal("catalog-set-supplier-contacts"),
      requestId: z.string().uuid(),
      supplierId,
      expected: z.string().max(100000),
      contacts: z.array(contactInput).max(20),
    })
    .strict(),
  z
    .object({
      kind: z.literal("catalog-add-service"),
      requestId: z.string().uuid(),
      ...serviceFields,
    })
    .strict(),
  z
    .object({
      kind: z.literal("catalog-edit-service"),
      productId: supplierId,
      expected: z.string().max(10000),
      ...serviceFields,
    })
    .strict(),
  z
    .object({
      kind: z.literal("catalog-add-product"),
      requestId: z.string().uuid(),
      name: z.string().trim().min(1).max(200),
      unit: z.enum(catalogUnits),
      supplierId: supplierId.nullable(),
      quantity: amount,
      minimum: amount,
      cost: amount,
      price: amount,
    })
    .strict(),
]);
export type CatalogCommand = z.input<typeof catalogCommandSchema>;
const decimal = (value: string) => new Decimal(value.replace(",", "."));
const key = (text: string) => text.trim().toLocaleLowerCase("cs");
const pick = <T extends object, K extends keyof T>(o: T, keys: K[]) =>
  Object.fromEntries(keys.map((k) => [k, o[k]])) as Pick<T, K>;

/** Two items with one name and unit could not be told apart in a calculation. */
const assertFreeName = (
  state: DemoState,
  item: { name: string; unit: string },
  id = "",
) => {
  if (
    getProducts(state).some(
      (p) =>
        p.id !== id && key(p.name) === key(item.name) && p.unit === item.unit,
    )
  )
    throw new Error("Položka s tímto názvem a jednotkou už existuje.");
};

/**
 * Appends a fictional supplier or stocked item. Existing entries are never edited.
 * Request-bound IDs make retries idempotent; a reused request ID with other content fails.
 */
export function applyCatalogCommand(
  source: DemoState,
  input: CatalogCommand,
): DemoState {
  const command = catalogCommandSchema.parse(input);
  const state = structuredClone(source);
  // Legacy local snapshots rely on the fixture fallback; materialize it before appending.
  state.suppliers ??= supplierDirectory.map((s) => ({ ...s }));
  state.products ??= getProducts(source).map((product) => {
    const { legacyIndex, ...rest } = product;
    void legacyIndex;
    return rest;
  });
  if (command.kind === "catalog-add-supplier") {
    const id = `supplier-${command.requestId}`;
    const existing = state.suppliers.find((s) => s.id === id);
    if (existing) {
      if (existing.name !== command.name)
        throw new Error("Požadavek už byl použit s jiným obsahem.");
      return source;
    }
    if (state.suppliers.some((s) => key(s.name) === key(command.name)))
      throw new Error("Dodavatel s tímto názvem už existuje.");
    const contacts = toContacts(command.contacts, command.requestId);
    state.suppliers.push({
      id,
      name: command.name,
      focus: command.focus,
      description: command.description,
      ...(contacts.length ? { contacts } : {}),
    });
    return demoSchema.parse(state);
  }
  if (command.kind === "catalog-edit-supplier") {
    const supplier = state.suppliers.find((s) => s.id === command.supplierId);
    if (!supplier) throw new Error("Dodavatel už není dostupný.");
    const target = {
      ...supplier,
      ...pick(command, ["name", "focus", "description"]),
    };
    if (supplierSignature(supplier) === supplierSignature(target))
      return source;
    if (supplierSignature(supplier) !== command.expected)
      throw new Error("Dodavatel se mezitím změnil. Obnovte stránku.");
    if (
      state.suppliers.some(
        (s) => s.id !== supplier.id && key(s.name) === key(command.name),
      )
    )
      throw new Error("Dodavatel s tímto názvem už existuje.");
    if (command.name !== supplier.name) {
      if (supplierBlockers(state, supplier).length)
        throw new Error(
          "Název nelze změnit: dodavatel má schválené nákupy, které se už nemění.",
        );
      for (const item of [...state.purchases, ...state.products])
        if (linkedToSupplier(item, supplier)) {
          item.supplier = command.name;
          item.supplierId = supplier.id;
        }
    }
    Object.assign(supplier, target);
    return demoSchema.parse(state);
  }
  if (command.kind === "catalog-delete-supplier") {
    const supplier = state.suppliers.find((s) => s.id === command.supplierId);
    if (!supplier) return source;
    if (supplierSignature(supplier) !== command.expected)
      throw new Error("Dodavatel se mezitím změnil. Obnovte stránku.");
    if (supplierBlockers(state, supplier).length)
      throw new Error(
        "Dodavatele nelze smazat: má schválené nákupy, které se už nemění.",
      );
    // Unapproved purchases keep the supplier as plain text; goods lose the link.
    for (const purchase of state.purchases)
      if (linkedToSupplier(purchase, supplier)) delete purchase.supplierId;
    for (const product of state.products)
      if (linkedToSupplier(product, supplier)) {
        product.supplier = "";
        delete product.supplierId;
      }
    state.suppliers = state.suppliers.filter((s) => s.id !== supplier.id);
    return demoSchema.parse(state);
  }
  if (command.kind === "catalog-edit-product") {
    const product = state.products.find((p) => p.id === command.productId);
    if (!product) throw new Error("Položka už není dostupná.");
    if (product.service) throw new Error("Práce a služby se upravují zvlášť.");
    const quoted = isQuotationProduct(state, product.id);
    if (
      quoted &&
      (command.name !== product.name || command.unit !== product.unit)
    )
      throw new Error(
        "Název a jednotku této položky používají nabídky, proto je nelze změnit.",
      );
    const supplier = command.supplierId
      ? state.suppliers.find((s) => s.id === command.supplierId)
      : null;
    if (command.supplierId && !supplier)
      throw new Error("Vybraný dodavatel už není dostupný.");
    const draft = structuredClone(state);
    const next = draft.products!.find((p) => p.id === product.id)!;
    // Items without stock evidence (fixture) keep it unknown; quantity fields are ignored.
    const stock = next.stock === null ? null : draft.stock[next.stock];
    Object.assign(next, {
      name: command.name,
      unit: command.unit,
      price: decimal(command.price).toNumber(),
      cost: decimal(command.cost).toNumber(),
      supplier: supplier?.name ?? "",
    });
    if (supplier) next.supplierId = supplier.id;
    else delete next.supplierId;
    if (stock)
      Object.assign(stock, {
        name: command.name,
        unit: command.unit,
        qty: decimal(command.quantity).toNumber(),
        min: decimal(command.minimum).toNumber(),
      });
    if (productSignature(state, product) === productSignature(draft, next))
      return source;
    if (productSignature(state, product) !== command.expected)
      throw new Error("Položka se mezitím změnila. Obnovte stránku.");
    assertFreeName(draft, next, next.id);
    if (
      command.unit !== product.unit &&
      state.purchases.some((p) => p.productId === product.id)
    )
      throw new Error(
        "Jednotku nelze změnit: položka už je v nákupních návrzích.",
      );
    return demoSchema.parse(draft);
  }
  if (command.kind === "catalog-delete-product") {
    const product = state.products.find((p) => p.id === command.productId);
    if (!product) return source;
    if (productSignature(state, product) !== command.expected)
      throw new Error("Položka se mezitím změnila. Obnovte stránku.");
    if (isQuotationProduct(state, product.id))
      throw new Error("Tuto položku používají nabídky, nelze ji smazat.");
    if (productBlockers(state, product.id).length)
      throw new Error(
        "Položku nelze smazat: je ve schválených nákupech, které se už nemění.",
      );
    if (
      state.stockMovements?.some(
        (m) => m.productId === product.id && m.kind !== "adjustment",
      )
    )
      throw new Error(
        "Položku nelze smazat: má na skladě příjmy nebo výdeje zakázek.",
      );
    // Remaining proposals keep the material as unresolved text.
    const slot = product.stock;
    state.products = state.products.filter((p) => p.id !== product.id);
    if (state.stockMovements)
      state.stockMovements = state.stockMovements.filter(
        (m) => m.productId !== product.id,
      );
    if (slot !== null) {
      state.stock.splice(slot, 1);
      for (const p of state.products)
        if (p.stock !== null && p.stock > slot) p.stock -= 1;
    }
    return demoSchema.parse(state);
  }
  if (command.kind === "catalog-set-supplier-contacts") {
    const supplier = state.suppliers.find((s) => s.id === command.supplierId);
    if (!supplier) throw new Error("Dodavatel už není dostupný.");
    const known = new Set((supplier.contacts ?? []).map((c) => c.id));
    if (command.contacts.some((c) => c.id && !known.has(c.id)))
      throw new Error("Kontakty se mezitím změnily. Obnovte stránku.");
    const next = toContacts(command.contacts, command.requestId);
    // An exact retry of an already saved edit is a no-op.
    if (contactsSignature(supplier.contacts) === contactsSignature(next))
      return source;
    if (contactsSignature(supplier.contacts) !== command.expected)
      throw new Error("Kontakty se mezitím změnily. Obnovte stránku.");
    if (next.length) supplier.contacts = next;
    else delete supplier.contacts;
    return demoSchema.parse(state);
  }
  if (command.kind === "catalog-edit-service") {
    const service = state.products.find((p) => p.id === command.productId);
    if (!service?.service) throw new Error("Položka už není dostupná.");
    if (
      isQuotationProduct(state, service.id) &&
      (command.name !== service.name || command.unit !== service.unit)
    )
      throw new Error(
        "Název a jednotku této položky používají nabídky, proto je nelze změnit.",
      );
    const next = {
      ...service,
      name: command.name,
      unit: command.unit,
      price: decimal(command.price).toNumber(),
      cost: decimal(command.cost).toNumber(),
    };
    if (productSignature(state, service) === productSignature(state, next))
      return source;
    if (productSignature(state, service) !== command.expected)
      throw new Error("Položka se mezitím změnila. Obnovte stránku.");
    assertFreeName(state, next, next.id);
    state.products = state.products.map((p) => (p === service ? next : p));
    return demoSchema.parse(state);
  }
  const id = `product-${command.requestId}`;
  const existing = state.products.find((p) => p.id === id);
  if (existing) {
    if (existing.name !== command.name || existing.unit !== command.unit)
      throw new Error("Požadavek už byl použit s jiným obsahem.");
    return source;
  }
  assertFreeName(state, command);
  if (command.kind === "catalog-add-service") {
    state.products.push({
      id,
      name: command.name,
      unit: command.unit,
      price: decimal(command.price).toNumber(),
      cost: decimal(command.cost).toNumber(),
      stock: null,
      service: true,
      supplier: "",
    });
    return demoSchema.parse(state);
  }
  const supplier = command.supplierId
    ? state.suppliers.find((s) => s.id === command.supplierId)
    : null;
  if (command.supplierId && !supplier)
    throw new Error("Vybraný dodavatel už není dostupný.");
  const values = {
    quantity: decimal(command.quantity),
    minimum: decimal(command.minimum),
    cost: decimal(command.cost),
    price: decimal(command.price),
  };
  state.products.push({
    id,
    name: command.name,
    unit: command.unit,
    price: values.price.toNumber(),
    cost: values.cost.toNumber(),
    stock: state.stock.length,
    supplier: supplier?.name ?? "",
    ...(supplier ? { supplierId: supplier.id } : {}),
  });
  state.stock.push({
    name: command.name,
    qty: values.quantity.toNumber(),
    min: values.minimum.toNumber(),
    unit: command.unit,
  });
  return demoSchema.parse(state);
}
