import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemoState, demoSchema } from "../../src/demo/schema";
import { ensureDemoQuote } from "../../src/domain/inbox";
import {
  applyCaseCommand,
  caseShortages,
  caseTotals,
  parseCaseNumber,
  type CaseCommand,
} from "../../src/domain/cases";
import { caseRecord } from "../../src/demo/case-adapter";
import { offerContent } from "../../src/domain/offer";
import { offerPdf } from "../../src/domain/offer-pdf";
import { pdfPages } from "../helpers/pdf-text";
import {
  dashboardSummary,
  formatMoney,
  quoteNet,
} from "../../src/domain/dashboard";
import {
  handleCaseCommand,
  type CasePersistence,
} from "../../src/server/cases/handler";
const now = "2026-12-11T12:00:00Z";
const seed = () => ensureDemoQuote(createDemoState(), "demo-mail-1").state;
type WithoutQuoteId<T> = T extends unknown ? Omit<T, "quoteId"> : never;
const run = (
  state: ReturnType<typeof seed>,
  command: WithoutQuoteId<CaseCommand>,
) =>
  applyCaseCommand(
    state,
    { ...command, quoteId: "N-1001" } as CaseCommand,
    now,
  );

test("quote baseline and fractional line rounding use exact decimal sums and one VAT policy", () => {
  const state = seed(),
    quote = state.quotes[0];
  assert.deepEqual(caseTotals(quote), {
    subtotal: "21120.00",
    discount: "0.00",
    net: "21120.00",
    cost: "14584.00",
    vat: "4435.20",
    gross: "25555.20",
    profit: "6536.00",
    margin: "30.9",
    lineNet: ["19580.00", "700.00", "840.00"],
  });
  assert.deepEqual(caseShortages(state, quote), ["10", "2", "0"]);
  const fraction = {
    ...quote,
    lines: Array.from({ length: 3 }, () => ({
      pid: 0,
      qty: 0.3333,
      price: 0.05,
      cost: 0.02,
    })),
  };
  assert.equal(caseTotals(fraction).net, "0.06");
  assert.equal(caseTotals(fraction).vat, "0.01");
  assert.equal(caseTotals(fraction).gross, "0.07");
  assert.equal(quoteNet(fraction), "0.06");
  assert.equal(caseTotals({ ...quote, lines: [] }).margin, "0.0");
  assert.equal(
    formatMoney("900719925474099.19"),
    "900\u00a0719\u00a0925\u00a0474\u00a0099,19 Kč",
  );
  assert.equal(formatMoney("24538.8"), "24\u00a0538,80 Kč");
  assert.equal(formatMoney("24538"), "24\u00a0538 Kč");
});
test("repeated product shortages allocate stock sequentially without losing fractional quantities", () => {
  const state = seed(),
    quote = {
      ...state.quotes[0],
      lines: [
        { pid: 0, qty: 11.9999, cost: 1, price: 2 },
        { pid: 0, qty: 1, cost: 1, price: 2 },
        { pid: 5, qty: 30, cost: 1, price: 2 },
      ],
    };
  assert.deepEqual(caseShortages(state, quote), ["0", "0.9999", "0"]);
});
test("invalid quantities/currency, missing lines and zero quotes cannot be approved", () => {
  for (const value of [
    "",
    "-1",
    "0",
    "NaN",
    "Infinity",
    "1e3",
    "1.00001",
    "1000001",
  ])
    assert.throws(() => parseCaseNumber(value, true));
  assert.equal(parseCaseNumber("1,25", true), 1.25);
  const state = seed();
  state.quotes[0].lines = [];
  assert.throws(() => run(state, { kind: "approve-quote" }), /alespoň/);
  state.quotes[0].lines = [{ pid: 0, qty: 1, price: 0, cost: 0 }];
  assert.throws(() => run(state, { kind: "approve-quote" }), /kladnou/);
});
test("line IDs survive deletion and reorder and are not reused for new lines", () => {
  const state = seed();
  const first = caseRecord(state, "N-1001")!.quote.lines[0].id!;
  let next = applyCaseCommand(
    state,
    { kind: "remove-line", quoteId: "N-1001", lineId: first },
    now,
  );
  next = applyCaseCommand(
    next,
    { kind: "add-line", quoteId: "N-1001", productId: "kvh-120-160" },
    now,
  );
  assert.ok(!next.quotes[0].lines.some((line) => line.id === first));
  const selected = next.quotes[0].lines[0].id!;
  next.quotes[0].lines.reverse();
  next = applyCaseCommand(
    next,
    {
      kind: "edit-line",
      quoteId: "N-1001",
      lineId: selected,
      field: "qty",
      value: "7",
    },
    now,
  );
  assert.equal(
    next.quotes[0].lines.find((line) => line.id === selected)?.qty,
    7,
  );
  assert.equal(state.quotes[0].lines.length, 3, "source state is not mutated");
});
test("approval locks price/address, revisions preserve approved content, and acceptance is idempotent", () => {
  let state = run(seed(), { kind: "approve-quote" });
  const id = state.quotes[0].lines[0].id!;
  assert.throws(
    () =>
      applyCaseCommand(
        state,
        {
          kind: "edit-line",
          quoteId: "N-1001",
          lineId: id,
          field: "price",
          value: "1",
        },
        now,
      ),
    /uzamčená/,
  );
  assert.throws(
    () => run(state, { kind: "place", value: "Jiné místo" }),
    /uzamčená/,
  );
  state = run(state, { kind: "revise" });
  state = applyCaseCommand(
    state,
    {
      kind: "edit-line",
      quoteId: "N-1001",
      lineId: id,
      field: "price",
      value: "900",
    },
    now,
  );
  assert.equal(state.quotes[0].approvedRevisions![0].lines[0].price, 890);
  assert.throws(() => run(state, { kind: "confirm" }), /Nejprve/);
  state = run(state, { kind: "approve-quote" });
  state = run(state, { kind: "confirm" });
  state = run(state, { kind: "confirm" });
  assert.equal(
    state.orders.filter((order) => order.quoteId === "N-1001").length,
    1,
  );
  assert.equal(state.quotes[0].approvedRevisions?.length, 2);
  assert.throws(() => run(state, { kind: "revise" }), /před potvrzením/);
});
test("purchasing, manual readiness and delivery preserve the complete fictional workflow", () => {
  let state = seed();
  assert.throws(
    () => run(state, { kind: "prepare-purchases" }),
    /po potvrzení/,
  );
  state = run(state, { kind: "approve-reply" });
  state = run(state, { kind: "approve-quote" });
  state = run(state, { kind: "confirm" });
  state = run(state, { kind: "prepare-purchases" });
  state = run(state, { kind: "prepare-purchases" });
  assert.equal(state.purchases.length, 2);
  assert.throws(
    () =>
      applyCaseCommand(
        state,
        {
          kind: "receive",
          quoteId: "N-1001",
          purchaseId: state.purchases[0].id!,
        },
        now,
      ),
    /schvalte/,
  );
  assert.throws(
    () =>
      applyCaseCommand(
        state,
        { kind: "ready", quoteId: "N-1001", acknowledged: true },
        now,
      ),
    /příjem/,
  );
  for (const purchase of state.purchases) {
    state = applyCaseCommand(
      state,
      { kind: "approve-purchase", quoteId: "N-1001", purchaseId: purchase.id! },
      now,
    );
    state = applyCaseCommand(
      state,
      { kind: "receive", quoteId: "N-1001", purchaseId: purchase.id! },
      now,
    );
  }
  state = applyCaseCommand(
    state,
    { kind: "ready", quoteId: "N-1001", acknowledged: true },
    now,
  );
  assert.throws(() => run(state, { kind: "dispatch" }), /plánu/);
  assert.throws(() => run(state, { kind: "deliver" }), /zahajte/);
  state = run(state, { kind: "plan" });
  state = run(state, { kind: "plan" });
  assert.equal(state.route.length, 3);
  state = run(state, { kind: "dispatch" });
  state = run(state, { kind: "deliver" });
  state = run(state, { kind: "deliver" });
  assert.equal(
    state.orders.find((order) => order.quoteId === "N-1001")?.status,
    "Dokončeno",
  );
  assert.equal(state.route.length, 2);
  assert.equal(state.stock[0].qty, 12);
  assert.equal(dashboardSummary(state).pending, 2);
  assert.equal(dashboardSummary(state).active, 5);
});
test("communication invalidates approval; the printed offer excludes internal details", () => {
  let state = run(seed(), { kind: "approve-reply" });
  state = applyCaseCommand(
    state,
    { kind: "reply", quoteId: "N-1001", value: "Nový návrh" },
    now,
  );
  assert.equal(state.mails[0].sent, false);
  state.quotes[0].notes = "SECRET INTERNAL NOTE";
  state.quotes[0].customer = '<script>alert("x")</script>';
  const document = pdfPages(offerPdf(offerContent(state, "N-1001", "Firma")))
    .flat()
    .join("\n");
  assert.ok(document.includes('<script>alert("x")</script>'), "plain text");
  assert.ok(!document.includes("SECRET INTERNAL NOTE"));
  assert.ok(!document.includes("Nákup"));
  assert.ok(!document.includes("Marže"));
  assert.ok(document.includes("25 555,20 Kč"));
});
test("case command endpoint rejects anonymous, foreign-origin, invalid and stale mutations and rechecks CAS", async () => {
  let state = seed(),
    revision = 3,
    writes = 0,
    authenticated = true,
    conflict = false;
  const persistence: CasePersistence = {
    async read() {
      return authenticated
        ? { status: 200, data: { tenantId: "tenant-a", revision, state } }
        : { status: 401, data: null };
    },
    async save(expected, next) {
      writes++;
      assert.equal(expected, revision);
      if (conflict) return { revision: null, error: false };
      state = demoSchema.parse(next);
      return { revision: ++revision, error: false };
    },
  };
  const request = (body: unknown, origin = "https://app.test") =>
    new Request("https://app.test/api/cases", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const body = {
    revision: 3,
    command: { kind: "approve-quote", quoteId: "N-1001" },
  };
  authenticated = false;
  assert.equal(
    (await handleCaseCommand(request(body), persistence)).status,
    401,
  );
  authenticated = true;
  assert.equal(
    (await handleCaseCommand(request(body, "https://evil.test"), persistence))
      .status,
    403,
  );
  assert.equal(
    (
      await handleCaseCommand(
        request({ ...body, tenantId: "tenant-b" }),
        persistence,
      )
    ).status,
    400,
  );
  assert.equal(
    (await handleCaseCommand(request({ ...body, revision: 0 }), persistence))
      .status,
    409,
  );
  assert.equal(writes, 0);
  assert.equal(
    (await handleCaseCommand(request(body), persistence)).status,
    200,
  );
  assert.equal(state.quotes[0].state, "Nabídka odeslána");
  conflict = true;
  assert.equal(
    (
      await handleCaseCommand(
        request({ revision, command: { kind: "confirm", quoteId: "N-1001" } }),
        persistence,
      )
    ).status,
    409,
  );
  assert.equal(
    state.orders.filter((order) => order.quoteId === "N-1001").length,
    0,
  );
});

test("stable source mail links survive reordering and purchase commands cannot cross case boundaries", () => {
  let state = run(seed(), { kind: "notes", value: "Stable link" });
  state.mails.reverse();
  const record = caseRecord(state, "N-1001")!;
  assert.equal(record.mail.id, "demo-mail-1");
  assert.equal(record.quote.mail, 2);
  assert.equal(ensureDemoQuote(state, "demo-mail-1").state.quotes.length, 1);
  state = run(state, { kind: "approve-reply" });
  assert.equal(
    state.mails.find((mail) => mail.id === "demo-mail-1")!.sent,
    true,
  );
  assert.equal(
    !!state.mails.find((mail) => mail.id === "demo-mail-3")!.sent,
    false,
  );
  state = run(state, { kind: "approve-quote" });
  state = run(state, { kind: "confirm" });
  state.purchases.push({
    id: "foreign-purchase",
    quoteId: "N-other",
    name: "Test",
    qty: "1",
    supplier: "Test",
    approved: false,
  });
  assert.throws(() =>
    run(state, { kind: "approve-purchase", purchaseId: "foreign-purchase" }),
  );
});
