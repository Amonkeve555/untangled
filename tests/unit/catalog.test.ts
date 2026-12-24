import { test } from "node:test";
import assert from "node:assert/strict";
import { businessDb, secondActor } from "../helpers/business-db";
import { TeamRepository } from "../../src/server/business/team-repository";
import { toAssistantRecords } from "../../src/server/business/assistant-records";
type Payload = ReturnType<typeof toAssistantRecords>;
import { createDemoState, createEmptyState } from "../../src/demo/schema";
import { getProducts } from "../../src/demo/case-adapter";
import { applyStockEffects } from "../../src/domain/stock";
import {
  applyCatalogCommand,
  contactsSignature,
  productSignature,
  supplierSignature,
} from "../../src/domain/catalog";
import {
  applyCaseCommand,
  caseShortages,
  caseTotals,
} from "../../src/domain/cases";
import { ensureDemoQuote } from "../../src/domain/inbox";
import { offerContent } from "../../src/domain/offer";
import {
  inventoryItems,
  applyInventoryCommand,
} from "../../src/domain/inventory";
import {
  applyPurchaseCommand,
  purchaseSignature,
} from "../../src/domain/purchasing";
import { supplierRows } from "../../src/domain/suppliers";
import {
  applySettingsCommand,
  settingsSnapshotHash,
} from "../../src/domain/settings";

const supplierRequest = "11111111-1111-4111-8111-111111111111";
const productRequest = "22222222-2222-4222-8222-222222222222";
function withAdditions(state = createDemoState()) {
  state = applyCatalogCommand(state, {
    kind: "catalog-add-supplier",
    requestId: supplierRequest,
    name: "Pila Novák (fiktivní)",
    focus: "Řezivo",
    description: "Hranoly a fošny",
  });
  return applyCatalogCommand(state, {
    kind: "catalog-add-product",
    requestId: productRequest,
    name: "Hranol smrk 100 × 100",
    unit: "m",
    supplierId: `supplier-${supplierRequest}`,
    quantity: "25,5",
    minimum: "40",
    cost: "89,90",
    price: "0",
  });
}

test("catalog commands append suppliers and stocked goods with idempotent request IDs", () => {
  const legacy = createDemoState();
  assert.equal(legacy.products, undefined);
  const state = withAdditions(legacy);
  assert.equal(state.suppliers!.length, 3);
  assert.equal(state.products!.length, 7);
  assert.equal(state.stock.length, 5);
  // Materializing the legacy fixture catalog keeps existing IDs and positions.
  assert.deepEqual(
    getProducts(state)
      .slice(0, 6)
      .map((p) => [p.id, p.legacyIndex]),
    getProducts(legacy).map((p) => [p.id, p.legacyIndex]),
  );
  const item = inventoryItems(state).find((i) => i.name.startsWith("Hranol"))!;
  assert.equal(item.qty, 25.5);
  assert.equal(item.min, 40);
  assert.equal(item.low, true);
  assert.equal(item.supplier, "Pila Novák (fiktivní)");
  const supplier = supplierRows(state).find(
    (s) => s.id === `supplier-${supplierRequest}`,
  )!;
  assert.deepEqual(
    supplier.products.map((p) => p.id),
    [`product-${productRequest}`],
  );
  // Exact retry is a no-op; reused request with other content and duplicates fail.
  assert.deepEqual(withAdditions(state), state);
  assert.throws(
    () =>
      applyCatalogCommand(state, {
        kind: "catalog-add-supplier",
        requestId: supplierRequest,
        name: "Jiný",
        focus: "",
        description: "",
      }),
    /jiným obsahem/,
  );
  assert.throws(
    () =>
      applyCatalogCommand(state, {
        kind: "catalog-add-supplier",
        requestId: crypto.randomUUID(),
        name: " pila novák (FIKTIVNÍ) ",
        focus: "",
        description: "",
      }),
    /už existuje/,
  );
  for (const bad of [
    { unit: "l" },
    { quantity: "-1" },
    { cost: "1e9" },
    { supplierId: "missing-supplier" },
  ])
    assert.throws(() =>
      applyCatalogCommand(state, {
        kind: "catalog-add-product",
        requestId: crypto.randomUUID(),
        name: "Jiná položka",
        unit: "ks",
        supplierId: null,
        quantity: "1",
        minimum: "0",
        cost: "1",
        price: "0",
        ...bad,
      } as never),
    );
  // Replenishment and manual purchases work with the added entries.
  const replenished = applyInventoryCommand(state, {
    kind: "replenish",
    productId: `product-${productRequest}`,
  });
  assert.equal(replenished.purchases.at(-1)!.qty, "14.5 m");
  const manual = applyPurchaseCommand(state, {
    kind: "purchase-create",
    requestId: crypto.randomUUID(),
    productId: null,
    name: "Fošna",
    quantity: "3",
    unit: "m³",
    supplier: "Pila Novák (fiktivní)",
  });
  assert.equal(
    manual.purchases.at(-1)!.supplierId,
    `supplier-${supplierRequest}`,
  );
  assert.throws(() =>
    applyPurchaseCommand(state, {
      kind: "purchase-create",
      requestId: crypto.randomUUID(),
      productId: null,
      name: "Fošna",
      quantity: "3",
      unit: "ks",
      supplier: "Neznámý dodavatel",
    }),
  );
  // Added goods go straight into quotation lines, referenced by id.
  const quoted = applyCaseCommand(ensureDemoQuote(state, "demo-mail-1").state, {
    kind: "add-line",
    quoteId: "N-1001",
    productId: `product-${productRequest}`,
  });
  const added = quoted.quotes.at(-1)!.lines.at(-1)!;
  assert.equal(added.productId, `product-${productRequest}`);
  assert.equal(added.pid, undefined);
  // Empty companies can start their own directory and stock.
  const empty = withAdditions(createEmptyState());
  assert.equal(empty.products!.length, 1);
  assert.equal(empty.products![0].stock, 0);
  assert.equal(empty.stock.length, 1);
});

test("database accepts appended catalog entries, protects quotation items and reset removes additions", async () => {
  const { db, login, rpc } = await businessDb();
  try {
    await login();
    const repo = new TeamRepository(rpc);
    let w = await repo.load();
    assert.equal(
      (await repo.save(w.revision, withAdditions(w.state), w)).error,
      false,
    );
    w = await repo.load();
    assert.equal(w.state.suppliers!.length, 3);
    assert.equal(w.state.products!.length, 7);
    assert.equal(w.state.stock.at(-1)!.qty, 25.5);
    await db.exec("reset role");
    const row = (
      await db.query<{ stock_slot: number; cost: string; supplier_id: string }>(
        "select stock_slot,cost::text,supplier_id from public.bh_products where id=$1",
        [`product-${productRequest}`],
      )
    ).rows[0];
    assert.deepEqual(row, {
      stock_slot: 4,
      cost: "89.9",
      supplier_id: `supplier-${supplierRequest}`,
    });
    await login();
    // Quotation (fixture) catalog items keep identity even if the app check is bypassed.
    for (const mutate of [
      (s: typeof w.state) => {
        s.products!.find((p) => p.id === "osb-18")!.name = "Přejmenováno";
        s.stock[2].name = "Přejmenováno";
      },
      (s: typeof w.state) => {
        s.products = s.products!.filter((p) => p.id !== "delivery");
      },
      (s: typeof w.state) => {
        s.suppliers![0].name = " ";
      },
    ]) {
      const next = structuredClone(w.state);
      mutate(next);
      const r = await repo.save(w.revision, next, w);
      assert.equal(r.revision, null);
      assert.equal(r.error, true);
    }
    // Database rejects additions the domain would reject (unit, duplicate name).
    for (const bad of [
      (p: Payload) =>
        p.products.push({
          ...p.products.at(-1)!,
          id: "raw-unit",
          position: 7,
          stock_slot: 5,
          name: "Litr",
          stock_name: "Litr",
          unit: "l",
        }),
      (p: Payload) =>
        p.suppliers.push({
          ...p.suppliers.at(-1)!,
          id: "dup-name",
          position: 3,
        }),
    ]) {
      const payload = toAssistantRecords(w.state);
      bad(payload);
      const r = await rpc("save_team_workspace", {
        expected_tenant: w.tenantId,
        expected_selection: w.selectionVersion,
        expected_revision: w.revision,
        payload,
      });
      assert.match(
        String((r.error as { message?: string })?.message ?? r.error),
        /Invalid catalog addition/,
      );
    }
    // Another account never sees these entries.
    await login(secondActor);
    const other = await new TeamRepository(rpc).load();
    assert.equal(other.state.suppliers!.length, 2);
    assert.equal(other.state.products!.length, 6);
    await login();
    w = await repo.load();
    const reset = await applySettingsCommand(w.state, {
      kind: "demo-reset",
      acknowledged: true,
      expected: await settingsSnapshotHash(w.state),
    });
    assert.equal((await repo.save(w.revision, reset, w, true)).error, false);
    w = await repo.load();
    assert.equal(w.state.suppliers!.length, 2);
    assert.equal(w.state.products!.length, 6);
    assert.equal(w.state.stock.length, 4);
  } finally {
    await db.close();
  }
});

test("an empty company can build its own supplier directory and stock", async () => {
  const { db, login, rpc } = await businessDb();
  try {
    await login();
    const repo = new TeamRepository(rpc);
    const home = await repo.load();
    const id = crypto.randomUUID();
    assert.equal(
      (
        await rpc("create_empty_workspace", {
          expected_tenant: home.tenantId,
          expected_selection: home.selectionVersion,
          request_id: id,
          workspace_name: "Prázdná firma",
          confirmed: true,
        })
      ).error,
      null,
    );
    await rpc("switch_team", {
      expected_tenant: home.tenantId,
      expected_selection: home.selectionVersion,
      target_tenant: id,
    });
    let w = await repo.load();
    const onlySupplier = applyCatalogCommand(w.state, {
      kind: "catalog-add-supplier",
      requestId: crypto.randomUUID(),
      name: "První dodavatel",
      focus: "",
      description: "",
    });
    assert.equal((await repo.save(w.revision, onlySupplier, w)).error, false);
    w = await repo.load();
    assert.equal(w.state.suppliers!.length, 1);
    assert.equal(w.state.products!.length, 0);
    assert.equal(
      (await repo.save(w.revision, withAdditions(w.state), w)).error,
      false,
    );
    w = await repo.load();
    assert.equal(w.state.suppliers!.length, 2);
    assert.equal(inventoryItems(w.state)[0].qty, 25.5);
  } finally {
    await db.close();
  }
});

test("suppliers carry several editable contacts, persisted in their own table", async () => {
  const contacts = [
    {
      name: "Jan Novák",
      role: "obchod",
      phone: "+420 601 000 111",
      email: "jan@example.test",
    },
    { name: "Eva Malá", role: "", phone: "", email: "eva@example.test" },
  ];
  let state = applyCatalogCommand(createDemoState(), {
    kind: "catalog-add-supplier",
    requestId: supplierRequest,
    name: "Pila Novák (fiktivní)",
    focus: "",
    description: "",
    contacts,
  });
  const id = `supplier-${supplierRequest}`;
  const supplier = () => state.suppliers!.find((s) => s.id === id)!;
  assert.deepEqual(supplier().contacts, [
    { id: `contact-${supplierRequest}-1`, ...contacts[0] },
    {
      id: `contact-${supplierRequest}-2`,
      name: "Eva Malá",
      email: "eva@example.test",
    },
  ]);
  assert.throws(() =>
    applyCatalogCommand(state, {
      kind: "catalog-add-supplier",
      requestId: crypto.randomUUID(),
      name: "Jiný",
      focus: "",
      description: "",
      contacts: [{ name: "X", role: "", phone: "", email: "neplatny" }],
    }),
  );
  // Edit: keep one, change it, add a new one to a fixture supplier too.
  const expected = contactsSignature(supplier().contacts);
  const edit = {
    kind: "catalog-set-supplier-contacts" as const,
    requestId: crypto.randomUUID(),
    supplierId: id,
    expected,
    contacts: [
      {
        id: `contact-${supplierRequest}-2`,
        name: "Eva Malá",
        role: "účetní",
        phone: "",
        email: "eva@example.test",
      },
      { name: "Petr Dvořák", role: "", phone: "777 123 456", email: "" },
    ],
  };
  state = applyCatalogCommand(state, edit);
  assert.equal(supplier().contacts!.length, 2);
  assert.equal(supplier().contacts![0].role, "účetní");
  assert.deepEqual(applyCatalogCommand(state, edit), state);
  assert.throws(
    () =>
      applyCatalogCommand(state, {
        ...edit,
        requestId: crypto.randomUUID(),
        contacts: [],
      }),
    /změnily/,
  );
  state = applyCatalogCommand(state, {
    kind: "catalog-set-supplier-contacts",
    requestId: crypto.randomUUID(),
    supplierId: "supplier-a",
    expected: contactsSignature(),
    contacts: [{ name: "Fiktivní obchodník", role: "", phone: "", email: "" }],
  });

  const { db, login, rpc } = await businessDb();
  try {
    await login();
    const repo = new TeamRepository(rpc);
    let w = await repo.load();
    const next = structuredClone(w.state);
    next.suppliers = state.suppliers;
    assert.equal((await repo.save(w.revision, next, w)).error, false);
    w = await repo.load();
    assert.deepEqual(w.state.suppliers, state.suppliers);
    await db.exec("reset role");
    assert.equal(
      (
        await db.query<{ n: number }>(
          "select count(*)::int n from public.bh_supplier_contacts",
        )
      ).rows[0].n,
      3,
    );
    await login();
    // Older application payloads without contacts keep stored contacts.
    const legacy = toAssistantRecords(w.state) as Record<string, unknown>;
    delete legacy.supplier_contacts;
    const saved = await rpc("save_team_workspace", {
      expected_tenant: w.tenantId,
      expected_selection: w.selectionVersion,
      expected_revision: w.revision,
      payload: legacy,
    });
    assert.equal(saved.error, null);
    w = await repo.load();
    assert.equal(
      w.state.suppliers!.find((s) => s.id === id)!.contacts!.length,
      2,
    );
    // Database rejects malformed contacts even if the app check is bypassed.
    const bad = toAssistantRecords(w.state);
    bad.supplier_contacts[0].email = "not-an-email";
    const r = await rpc("save_team_workspace", {
      expected_tenant: w.tenantId,
      expected_selection: w.selectionVersion,
      expected_revision: w.revision,
      payload: bad,
    });
    assert.ok(r.error);
    // Other tenants cannot read them.
    await login(secondActor);
    await new TeamRepository(rpc).load();
    assert.equal(
      (
        await db.query<{ n: number }>(
          "select count(*)::int n from public.bh_supplier_contacts",
        )
      ).rows[0].n,
      0,
    );
    await login();
    const reset = await applySettingsCommand(w.state, {
      kind: "demo-reset",
      acknowledged: true,
      expected: await settingsSnapshotHash(w.state),
    });
    assert.equal((await repo.save(w.revision, reset, w, true)).error, false);
    w = await repo.load();
    assert.ok(w.state.suppliers!.every((s) => !s.contacts));
  } finally {
    await db.close();
  }
});

test("suppliers and goods can be edited and deleted while approved purchases and quotations stay intact", async () => {
  const { db, login, rpc } = await businessDb();
  try {
    await login();
    const repo = new TeamRepository(rpc);
    let w = await repo.load();
    let state = withAdditions(w.state);
    const supplierId = `supplier-${supplierRequest}`;
    const productId = `product-${productRequest}`;
    const supplier = () => state.suppliers!.find((s) => s.id === supplierId)!;
    const product = () => state.products!.find((p) => p.id === productId)!;
    // An unapproved proposal for the added item and supplier follows a rename.
    state = applyInventoryCommand(state, { kind: "replenish", productId });
    state = applyCatalogCommand(state, {
      kind: "catalog-edit-supplier",
      supplierId,
      expected: supplierSignature(supplier()),
      name: "Pila Nová (fiktivní)",
      focus: "Řezivo",
      description: "",
    });
    assert.equal(product().supplier, "Pila Nová (fiktivní)");
    const proposal = state.purchases.find((p) => p.productId === productId)!;
    assert.equal(proposal.supplier, "Pila Nová (fiktivní)");
    state = applyCatalogCommand(state, {
      kind: "catalog-edit-product",
      productId,
      expected: productSignature(state, product()),
      name: "Hranol smrk 120 × 120",
      unit: "m",
      supplierId,
      quantity: "30",
      minimum: "10",
      cost: "95",
      price: "120",
    });
    assert.equal(state.stock[product().stock!].qty, 30);
    assert.equal(state.stock[product().stock!].name, "Hranol smrk 120 × 120");
    // Fixture prices and suppliers are editable, names/units are not.
    const osb = state.products!.find((p) => p.id === "osb-18")!;
    const osbEdit = {
      kind: "catalog-edit-product" as const,
      productId: "osb-18",
      expected: productSignature(state, osb),
      name: osb.name,
      unit: "ks" as const,
      supplierId,
      quantity: "100",
      minimum: "20",
      cost: "360",
      price: "540",
    };
    assert.throws(
      () => applyCatalogCommand(state, { ...osbEdit, name: "Jiný název" }),
      /nabídky/,
    );
    state = applyCatalogCommand(state, osbEdit);
    assert.equal(
      (await repo.save(w.revision, applyStockEffects(w.state, state), w)).error,
      false,
    );
    w = await repo.load();
    assert.deepEqual(w.state.products, state.products);
    assert.deepEqual(w.state.stock, state.stock);
    assert.deepEqual(w.state.suppliers, state.suppliers);
    // Stale edits fail; deleting a fixture product is refused.
    assert.throws(
      () =>
        applyCatalogCommand(w.state, {
          kind: "catalog-delete-product",
          productId,
          expected: "stale",
        }),
      /změnila/,
    );
    assert.throws(() =>
      applyCatalogCommand(w.state, {
        kind: "catalog-delete-product",
        productId: "osb-18",
        expected: productSignature(w.state, osb),
      }),
    );
    // A second stocked item shifts its slot after the first one is deleted.
    state = applyCatalogCommand(w.state, {
      kind: "catalog-add-product",
      requestId: crypto.randomUUID(),
      name: "Fošna (fiktivní)",
      unit: "m³",
      supplierId: null,
      quantity: "2",
      minimum: "1",
      cost: "5000",
      price: "0",
    });
    assert.equal(
      (await repo.save(w.revision, applyStockEffects(w.state, state), w)).error,
      false,
    );
    w = await repo.load();
    const current = w.state.products!.find((p) => p.id === productId)!;
    state = applyCatalogCommand(w.state, {
      kind: "catalog-delete-product",
      productId,
      expected: productSignature(w.state, current),
    });
    assert.equal(state.stock.length, 5);
    assert.equal(
      state.products!.find((p) => p.name === "Fošna (fiktivní)")!.stock,
      4,
    );
    // The unapproved proposal stays as unresolved text.
    assert.equal(
      state.purchases.find((p) => p.id === proposal.id)!.name,
      "Hranol smrk 100 × 100",
    );
    state = applyCatalogCommand(state, {
      kind: "catalog-delete-supplier",
      supplierId,
      expected: supplierSignature(
        state.suppliers!.find((s) => s.id === supplierId)!,
      ),
    });
    assert.equal(state.products!.find((p) => p.id === "osb-18")!.supplier, "");
    assert.equal(
      (await repo.save(w.revision, applyStockEffects(w.state, state), w)).error,
      false,
    );
    w = await repo.load();
    assert.equal(w.state.suppliers!.length, 2);
    assert.equal(w.state.products!.length, 7);
    assert.equal(w.state.stock.length, 5);
    assert.equal(
      inventoryItems(w.state).find((i) => i.name === "Fošna (fiktivní)")!.qty,
      2,
    );
    // Approved purchases block renaming and deleting their supplier.
    const fixture = w.state.suppliers!.find((s) => s.id === "supplier-b")!;
    state = applyPurchaseCommand(w.state, {
      kind: "purchase-create",
      requestId: crypto.randomUUID(),
      productId: null,
      name: "Fiktivní materiál",
      quantity: "1",
      unit: "ks",
      supplier: fixture.name,
    });
    const created = state.purchases.at(-1)!;
    state = applyPurchaseCommand(state, {
      kind: "purchase-approve",
      purchaseId: created.id!,
      expected: purchaseSignature(created),
    });
    for (const command of [
      {
        kind: "catalog-delete-supplier" as const,
        supplierId: "supplier-b",
        expected: supplierSignature(fixture),
      },
      {
        kind: "catalog-edit-supplier" as const,
        supplierId: "supplier-b",
        expected: supplierSignature(fixture),
        name: "Nový název",
        focus: fixture.focus,
        description: fixture.description,
      },
    ])
      assert.throws(
        () => applyCatalogCommand(state, command),
        /schválené nákupy/,
      );
    // The database enforces the same rule if the app check is bypassed.
    assert.equal(
      (await repo.save(w.revision, applyStockEffects(w.state, state), w)).error,
      false,
    );
    w = await repo.load();
    const bypass = structuredClone(w.state);
    bypass.suppliers = bypass.suppliers!.filter((s) => s.id !== "supplier-b");
    for (const p of bypass.products!)
      if (p.supplierId === "supplier-b") {
        p.supplier = "";
        delete p.supplierId;
      }
    assert.equal((await repo.save(w.revision, bypass, w)).revision, null);
  } finally {
    await db.close();
  }
});

test("added goods work in quote calculations and stay fixed once quotes use them", async () => {
  const { db, login, rpc } = await businessDb();
  try {
    await login();
    const repo = new TeamRepository(rpc);
    let w = await repo.load();
    const productId = `product-${productRequest}`;
    let state = withAdditions(w.state);
    state = ensureDemoQuote(state, "demo-mail-1").state;
    const quoteId = state.quotes.at(-1)!.id;
    state = applyCaseCommand(state, { kind: "add-line", quoteId, productId });
    let quote = state.quotes.find((q) => q.id === quoteId)!;
    const line = quote.lines.at(-1)!;
    assert.deepEqual(
      { productId: line.productId, price: line.price, cost: line.cost },
      { productId, price: 0, cost: 89.9 },
    );
    state = applyCaseCommand(state, {
      kind: "edit-line",
      quoteId,
      lineId: line.id!,
      field: "price",
      value: "150",
    });
    state = applyCaseCommand(state, {
      kind: "edit-line",
      quoteId,
      lineId: line.id!,
      field: "qty",
      value: "30",
    });
    quote = state.quotes.find((q) => q.id === quoteId)!;
    // 30 needed, 25.5 in stock: shortage 4.5; the line totals 30 × 150.
    assert.equal(caseShortages(state, quote).at(-1), "4.5");
    assert.equal(caseTotals(quote).lineNet.at(-1), "4500.00");
    assert.equal(
      offerContent(state, quoteId, "").lines.at(-1)!.name,
      "Hranol smrk 100 × 100",
    );
    // Switching a fixture line to the added good and back keeps one reference.
    const first = quote.lines[0];
    let swapped = applyCaseCommand(state, {
      kind: "product",
      quoteId,
      lineId: first.id!,
      productId,
    });
    assert.equal(swapped.quotes.at(-1)!.lines[0].pid, undefined);
    swapped = applyCaseCommand(swapped, {
      kind: "product",
      quoteId,
      lineId: first.id!,
      productId: "osb-18",
    });
    assert.equal(swapped.quotes.at(-1)!.lines[0].productId, undefined);
    assert.equal(swapped.quotes.at(-1)!.lines[0].pid, 2);
    // Persisted lines round-trip through the database with the product's unit.
    assert.equal(
      (await repo.save(w.revision, applyStockEffects(w.state, state), w)).error,
      false,
    );
    w = await repo.load();
    assert.deepEqual(
      w.state.quotes.find((q) => q.id === quoteId)!.lines,
      quote.lines,
    );
    const stored = await db.query<{ unit: string }>(
      "select unit from public.bh_quote_lines where product_id=$1",
      [productId],
    );
    assert.deepEqual(stored.rows, [{ unit: "m" }]);
    // Goods used in a quote keep their name and unit and cannot be deleted.
    const product = w.state.products!.find((p) => p.id === productId)!;
    const edit = {
      kind: "catalog-edit-product" as const,
      productId,
      expected: productSignature(w.state, product),
      name: product.name,
      unit: "m" as const,
      supplierId: null,
      quantity: "25",
      minimum: "10",
      cost: "90",
      price: "120",
    };
    for (const command of [
      { ...edit, name: "Jiný hranol" },
      { ...edit, unit: "ks" as const },
      {
        kind: "catalog-delete-product" as const,
        productId,
        expected: edit.expected,
      },
    ])
      assert.throws(() => applyCatalogCommand(w.state, command), /nabídky/);
    // Prices stay editable.
    state = applyCatalogCommand(w.state, edit);
    assert.equal(state.products!.find((p) => p.id === productId)!.price, 120);
    // The database keeps line units equal to the product unit and refuses to delete
    // goods that lines use, even when the app checks are bypassed.
    const raw = async (change: (payload: Payload) => void) => {
      const payload = toAssistantRecords(w.state);
      change(payload);
      return rpc("save_team_workspace", {
        expected_tenant: w.tenantId,
        expected_selection: w.selectionVersion,
        expected_revision: w.revision,
        payload,
      });
    };
    for (const change of [
      (payload: Payload) => {
        payload.products.find((p) => p.id === productId)!.unit = "ks";
      },
      (payload: Payload) => {
        payload.lines.find((l) => l.product_id === productId)!.unit = "ks";
      },
      (payload: Payload) => {
        payload.products = payload.products.filter((p) => p.id !== productId);
      },
    ])
      assert.ok((await raw(change)).error);
    state = applyCaseCommand(w.state, { kind: "approve-quote", quoteId });
    state = applyCaseCommand(state, { kind: "revise", quoteId });
    state = applyCaseCommand(state, {
      kind: "remove-line",
      quoteId,
      lineId: line.id!,
    });
    assert.equal(
      (await repo.save(w.revision, applyStockEffects(w.state, state), w)).error,
      false,
    );
    w = await repo.load();
    assert.equal(
      w.state.quotes
        .find((q) => q.id === quoteId)!
        .approvedRevisions!.at(-1)!
        .lines.at(-1)!.productId,
      productId,
    );
    // Still protected through the approved revision alone.
    assert.throws(
      () =>
        applyCatalogCommand(w.state, {
          ...edit,
          expected: productSignature(
            w.state,
            w.state.products!.find((p) => p.id === productId)!,
          ),
          name: "Jiný hranol",
        }),
      /nabídky/,
    );
    for (const field of ["name", "unit"] as const) {
      const bypass = structuredClone(w.state);
      const changed = bypass.products!.find((p) => p.id === productId)!;
      changed[field] = field === "name" ? "Jiný hranol" : "ks";
      bypass.stock[changed.stock!][field] = changed[field];
      assert.equal((await repo.save(w.revision, bypass, w)).revision, null);
    }
    const rename = await raw((payload) => {
      const row = payload.products.find((p) => p.id === productId)!;
      Object.assign(row, { name: "Jiný hranol", stock_name: "Jiný hranol" });
    });
    assert.match(
      String((rename.error as { message?: string })?.message),
      /Invalid catalog change/,
    );
  } finally {
    await db.close();
  }
});
