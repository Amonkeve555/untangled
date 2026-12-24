import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { businessDb, workAndVatMigration } from "../helpers/business-db";
import { pdfPages } from "../helpers/pdf-text";
import { TeamRepository } from "../../src/server/business/team-repository";
import { toAssistantRecords } from "../../src/server/business/assistant-records";
import {
  createDemoState,
  createEmptyState,
  type DemoState,
} from "../../src/demo/schema";
import {
  applyCaseCommand,
  caseShortages,
  transportProduct,
  type CaseCommand,
} from "../../src/domain/cases";
import {
  applyCatalogCommand,
  productSignature,
  type CatalogCommand,
} from "../../src/domain/catalog";
import {
  companyProfile,
  saveCompanyProfile,
  type CompanyForm,
} from "../../src/domain/company";
import { deliveryTotals } from "../../src/domain/deliveries";
import { driverSheet } from "../../src/domain/driver-sheet";
import { createInquiry } from "../../src/domain/inquiries";
import { inventoryItems } from "../../src/domain/inventory";
import {
  offerContent,
  offerMessage,
  reminderMessage,
  sampleOffer,
} from "../../src/domain/offer";
import { offerPdf } from "../../src/domain/offer-pdf";
import { applyStockEffects } from "../../src/domain/stock";
import { caseTotals, vatRate } from "../../src/domain/totals";

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const now = "2026-12-24T09:00:00.000Z";
const form: CompanyForm = {
  name: "Tesařství Zkouška",
  address: "Příčná 12, Šlapanice",
  ico: "12345679",
  dic: "",
  phone: "",
  email: "",
  web: "",
  offerDays: "30",
  offerNote: "",
  vatPayer: true,
};
const service = (
  n: number,
  name: string,
  unit: "hod" | "km" | "den",
  price: string,
): CatalogCommand => ({
  kind: "catalog-add-service",
  requestId: uuid(n),
  name,
  unit,
  cost: "350",
  price,
});
const work = `product-${uuid(1)}`,
  transport = `product-${uuid(2)}`,
  board = `product-${uuid(3)}`;
type Step = CaseCommand extends infer Command
  ? Command extends unknown
    ? Omit<Command, "quoteId">
    : never
  : never;
const run = (state: DemoState, command: Step) =>
  applyCaseCommand(
    state,
    { ...command, quoteId: "N-1001" } as CaseCommand,
    now,
  );
/** An own company with work, transport and one good, and a calculation of all three. */
function company(source = createEmptyState()) {
  let state = source;
  for (const command of [
    service(1, "Montáž", "hod", "600"),
    service(2, "Doprava", "km", "18,50"),
    {
      kind: "catalog-add-product",
      requestId: uuid(3),
      name: "Prkno modřín",
      unit: "m²",
      supplierId: null,
      quantity: "30",
      minimum: "0",
      cost: "420",
      price: "700",
    },
  ] as CatalogCommand[])
    state = applyCatalogCommand(state, command);
  state = createInquiry(
    state,
    {
      channel: "Telefon",
      customer: "Eva Černá",
      phone: "",
      email: "",
      subject: "Terasa",
      place: "Brno",
      note: "",
      mailboxId: "",
    },
    { id: "a1", sample: false, now: new Date(now) },
  ).state;
  for (const productId of [board, work])
    state = run(state, { kind: "add-line", productId });
  const [boards, hours] = state.quotes[0].lines;
  state = run(state, {
    kind: "edit-line",
    lineId: boards.id!,
    field: "qty",
    value: "20",
  });
  state = run(state, {
    kind: "edit-line",
    lineId: hours.id!,
    field: "qty",
    value: "16",
  });
  return run(state, { kind: "transport", km: "42" });
}
const printed = (state: DemoState) =>
  pdfPages(offerPdf(offerContent(state, "N-1001", ""))).flat();

test("work and transport have a price, no stock and a place in calculations", () => {
  const state = company();
  const [montage, , goods] = state.products!;
  assert.deepEqual(montage, {
    id: work,
    name: "Montáž",
    unit: "hod",
    price: 600,
    cost: 350,
    stock: null,
    service: true,
    supplier: "",
  });
  assert.deepEqual([state.stock.length, goods.stock], [1, 0]);
  assert.deepEqual(
    inventoryItems(state).map((item) => item.name),
    ["Prkno modřín"],
    "the stock page lists only goods",
  );
  const [quote] = state.quotes;
  assert.deepEqual(
    quote.lines.map((line) => [line.productId, line.qty, line.price]),
    [
      [board, 20, 700],
      [work, 16, 600],
      [transport, 42, 18.5],
    ],
  );
  assert.deepEqual(caseShortages(state, quote), ["0", "0", "0"]);
  assert.equal(caseTotals(quote).net, "24377.00");
  assert.ok(printed(state).includes("16 hod"));
  // The driver loads and hands over goods only; the route costs what the price list says.
  const ordered = run(run(state, { kind: "approve-quote" }), {
    kind: "confirm",
  });
  const stops = [ordered.orders[0].id!];
  const sheet = driverSheet(
    {
      ...ordered,
      route: [0],
      routeOrderIds: stops,
      deliveryRuns: [
        { id: "run-a", date: "2026-12-24", name: "", km: 42, stops },
      ],
    },
    "run-a",
  )!;
  assert.deepEqual(
    sheet.stops[0].goods.map((item) => item.name),
    ["Prkno modřín"],
  );
  assert.equal(
    deliveryTotals(42, transportProduct(state)!.price).net,
    "777.00",
  );

  // The same request again is the same item, another one of that name is refused.
  const again = service(1, "Montáž", "hod", "600");
  assert.equal(applyCatalogCommand(state, again), state);
  assert.throws(
    () => applyCatalogCommand(state, service(9, " montáž ", "hod", "1")),
    /už existuje/,
  );
  assert.throws(
    () => applyCatalogCommand(state, service(9, "Lak", "l" as "hod", "1")),
    Error,
  );
  const edit = (id: string, change = {}, source = state) =>
    applyCatalogCommand(source, {
      kind: "catalog-edit-service",
      productId: id,
      expected: productSignature(
        source,
        source.products!.find((p) => p.id === id)!,
      ),
      name: "Montáž",
      unit: "hod",
      cost: "0",
      price: "650",
      ...change,
    });
  const dearer = edit(work);
  assert.equal(dearer.products![0].price, 650);
  assert.equal(
    dearer.quotes[0].lines[1].price,
    600,
    "calculations keep theirs",
  );
  assert.throws(() => edit(work, { name: "Práce" }), /používají nabídky/);
  assert.throws(() => edit(work, { expected: "[]" }), /mezitím změnila/);
  assert.throws(() => edit(board), /není dostupná/);
  const remove = (source: DemoState, id: string) =>
    applyCatalogCommand(source, {
      kind: "catalog-delete-product",
      productId: id,
      expected: productSignature(
        source,
        source.products!.find((p) => p.id === id)!,
      ),
    });
  assert.throws(() => remove(state, work), /používají nabídky/);
  const extra = applyCatalogCommand(state, service(4, "Zaměření", "den", "0"));
  assert.deepEqual(remove(extra, `product-${uuid(4)}`).stock, state.stock);
  // The sample company's own transport stays fixed.
  assert.throws(() => remove(createDemoState(), "delivery"), Error);
});

test("one calculation has one VAT rate, sealed with its version", () => {
  let state = company();
  assert.equal(vatRate(state.quotes[0]), "0.21");
  state = run(state, { kind: "tax-rate", rate: "0.12" });
  assert.deepEqual(
    [caseTotals(state.quotes[0]).vat, caseTotals(state.quotes[0]).gross],
    ["2925.24", "27302.24"],
  );
  assert.equal(
    run(state, { kind: "tax-rate", rate: "0.21" }).quotes[0].taxRate,
    undefined,
    "the usual rate needs no field",
  );
  state = run(state, { kind: "approve-quote" });
  assert.equal(state.quotes[0].approvedRevisions![0].taxRate, "0.12");
  assert.throws(
    () => run(state, { kind: "tax-rate", rate: "0.21" }),
    /uzamčená/,
  );
  assert.ok(printed(state).includes("DPH 12 %"));
  assert.match(
    offerMessage(offerContent(state, "N-1001", "")),
    /27\s302,24\sKč včetně DPH/,
  );
  state = run(state, { kind: "revise" });
  assert.equal(
    vatRate(state.quotes[0]),
    "0.12",
    "a new version keeps the rate",
  );
});

test("a company outside VAT has one final price and says so", () => {
  const taxed = run(company(), { kind: "tax-rate", rate: "0.12" });
  const outside = saveCompanyProfile(taxed, { ...form, vatPayer: false });
  assert.equal(outside.quotes[0].taxRate, "0", "drafts follow the company");
  assert.deepEqual(
    [caseTotals(outside.quotes[0]).vat, caseTotals(outside.quotes[0]).gross],
    ["0.00", "24377.00"],
  );
  assert.throws(
    () => run(outside, { kind: "tax-rate", rate: "0.12" }),
    /není plátcem/,
  );
  const lines = printed(outside);
  assert.ok(lines.includes("Dodavatel není plátcem DPH."));
  assert.ok(lines.includes("Celkem"));
  for (const line of lines.filter((line) => /DPH/.test(line)))
    assert.equal(line, "Dodavatel není plátcem DPH.");
  const content = offerContent(outside, "N-1001", "");
  for (const text of [offerMessage(content), reminderMessage(content, now)]) {
    assert.match(text, /24\s377\sKč/);
    assert.doesNotMatch(text, /DPH/);
  }
  assert.ok(
    pdfPages(
      offerPdf(sampleOffer(companyProfile({ vatPayer: false }, "Firma"))),
    )
      .flat()
      .includes("Dodavatel není plátcem DPH."),
  );
  // A new calculation starts without VAT too.
  const next = createInquiry(
    outside,
    {
      channel: "Telefon",
      customer: "Petr",
      phone: "",
      email: "",
      subject: "Plot",
      place: "",
      note: "",
      mailboxId: "",
    },
    { id: "a2", sample: false },
  ).state;
  assert.equal(next.quotes[1].taxRate, "0");

  // Approved prices stay what the customer got, only the next version follows the company.
  let state = run(outside, { kind: "approve-quote" });
  state = saveCompanyProfile(state, form);
  assert.equal(vatRate(state.quotes[0]), "0");
  assert.equal(offerContent(state, "N-1001", "").vatRate, "0");
  state = run(state, { kind: "revise" });
  assert.equal(vatRate(state.quotes[0]), "0.21");
  assert.equal(
    saveCompanyProfile(outside, form).quotes[0].taxRate,
    undefined,
    "back to the usual rate",
  );
});

/** Creates an own company in the database and returns its repository. */
async function ownCompany(options?: Parameters<typeof businessDb>[0]) {
  const { db, login, rpc } = await businessDb(options);
  await login();
  const repo = new TeamRepository(rpc);
  const demo = await repo.load();
  const created = await rpc("create_empty_workspace", {
    expected_tenant: demo.tenantId,
    expected_selection: demo.selectionVersion,
    request_id: uuid(100),
    workspace_name: "Tesařství Zkouška",
    confirmed: true,
  });
  assert.equal(created.error, null);
  await rpc("switch_team", {
    expected_tenant: demo.tenantId,
    expected_selection: demo.selectionVersion,
    target_tenant: uuid(100),
  });
  return { db, rpc, login, repo, w: await repo.load() };
}

test("the database keeps work, both VAT rates and offers without VAT, and guards them", async () => {
  const { db, rpc, repo, w: empty } = await ownCompany();
  try {
    let w = empty;
    const save = async (state: DemoState) => {
      const result = await repo.save(
        w.revision,
        applyStockEffects(w.state, state),
        w,
      );
      assert.equal(result.error, false);
      w = await repo.load();
      return w.state;
    };
    let state = await save(company(w.state));
    assert.deepEqual(state.products, company().products);
    state = await save(run(state, { kind: "tax-rate", rate: "0.12" }));
    state = await save(run(state, { kind: "approve-quote" }));
    assert.equal(vatRate(state.quotes[0]), "0.12");
    state = await save(
      saveCompanyProfile(run(state, { kind: "revise" }), {
        ...form,
        vatPayer: false,
      }),
    );
    state = await save(run(state, { kind: "approve-quote" }));
    assert.deepEqual(
      state.quotes[0].approvedRevisions!.map((item) => item.taxRate),
      ["0.12", "0"],
    );
    state = await save(run(state, { kind: "confirm" }));
    assert.equal(state.orders[0].status, "Připraveno");
    assert.equal(caseTotals(state.quotes[0]).gross, "24377.00");

    // Checks hold even when the application is bypassed.
    type Payload = ReturnType<typeof toAssistantRecords>;
    const raw = async (change: (payload: Payload) => void) => {
      const payload = JSON.parse(
        JSON.stringify(toAssistantRecords(w.state)),
      ) as Payload;
      change(payload);
      return rpc("save_team_workspace", {
        expected_tenant: w.tenantId,
        expected_selection: w.selectionVersion,
        expected_revision: w.revision,
        payload,
      });
    };
    const product = (payload: Payload, id: string) =>
      payload.products.find((item) => item.id === id)!;
    const refused: ((payload: Payload) => void)[] = [
      // An approved rate is as fixed as the approved prices.
      (payload) => (payload.revisions[0].tax_rate = "0.21"),
      (payload) =>
        payload.revisions.push({
          ...payload.revisions[1],
          version: 3,
          tax_rate: "0.15" as "0.12",
        }),
      // A service never gets stock and never turns into goods or back.
      (payload) =>
        Object.assign(product(payload, work), {
          stock_slot: 7,
          stock_name: "Montáž",
          stock_quantity: "1",
          stock_minimum: "0",
        }),
      (payload) => (product(payload, work).service = false),
      (payload) =>
        payload.products.push({
          ...product(payload, work),
          id: "product-x",
          name: "Lak",
          unit: "l",
          position: 9,
        }),
    ];
    for (const change of refused) assert.ok((await raw(change)).error);
    assert.equal((await raw(() => {})).error, null, "the same data still save");
    const { rows } = await db.query<{ unit: string; tax: string }>(
      "select (select unit from public.bh_quote_lines where product_id=$1) as unit, (select string_agg(tax_rate::text,',' order by version) from public.bh_quote_revisions) as tax",
      [work],
    );
    assert.deepEqual(rows, [{ unit: "hod", tax: "0.12,0" }]);
  } finally {
    await db.close();
  }
});

test("without the migration nothing of it is saved, and installing it changes no stored row", async () => {
  const { db, login, repo, w } = await ownCompany({ workAndVat: false });
  try {
    // The older database refuses the whole save, so nothing is half stored.
    const refused = await repo.save(w.revision, company(w.state), w);
    assert.equal(refused.revision, null);
    assert.deepEqual((await repo.load()).state, w.state);

    // Data of the version before: goods, a sealed offer with 21 % and its order.
    const goods: CatalogCommand = {
      kind: "catalog-add-product",
      requestId: uuid(3),
      name: "Prkno modřín",
      unit: "m²",
      supplierId: null,
      quantity: "30",
      minimum: "0",
      cost: "420",
      price: "700",
    };
    let state = applyCatalogCommand(w.state, goods);
    state = createInquiry(
      state,
      {
        channel: "Telefon",
        customer: "Eva Černá",
        phone: "",
        email: "",
        subject: "Terasa",
        place: "Brno",
        note: "",
        mailboxId: "",
      },
      { id: "a1", sample: false, now: new Date(now) },
    ).state;
    state = run(state, { kind: "add-line", productId: board });
    state = run(run(state, { kind: "approve-quote" }), { kind: "confirm" });
    assert.equal(
      (await repo.save(w.revision, applyStockEffects(w.state, state), w)).error,
      false,
    );
    const before = await repo.load();
    const tables = async () => {
      await db.exec("reset role");
      const rows: Record<string, unknown> = {};
      for (const table of [
        "bh_products",
        "bh_quotes",
        "bh_quote_lines",
        "bh_quote_revisions",
        "bh_quote_revision_lines",
        "bh_orders",
        "bh_stock_movements",
      ])
        rows[table] = (
          await db.query(`select * from public.${table} order by 1,2,3`)
        ).rows;
      return rows;
    };
    const stored = await tables();
    await db.exec(
      await readFile(
        new URL(
          `../../supabase/migrations/${workAndVatMigration}`,
          import.meta.url,
        ),
        "utf8",
      ),
    );
    assert.deepEqual(await tables(), stored);
    await login();
    const after = await repo.load();
    assert.deepEqual(after.state, before.state);
    // The same company can use the new parts at once.
    const added = applyCatalogCommand(
      after.state,
      service(1, "Montáž", "hod", "600"),
    );
    assert.equal((await repo.save(after.revision, added, after)).error, false);
    assert.equal((await repo.load()).state.products!.at(-1)!.unit, "hod");
  } finally {
    await db.close();
  }
});
