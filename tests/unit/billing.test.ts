import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemoState, type DemoState } from "../../src/demo/schema";
import { answerDemoQuestion } from "../../src/domain/assistant";
import {
  invoiceLabel,
  invoiceState,
  orderNet,
  ordersToInvoice,
  parseOrderPrice,
} from "../../src/domain/billing";
import { applyCaseCommand, type CaseCommand } from "../../src/domain/cases";
import {
  caseSteps,
  dashboardFigures,
  pipelineRows,
} from "../../src/domain/dashboard";
import { ensureDemoQuote } from "../../src/domain/inbox";
import {
  applyOrderCommand,
  orderSignature,
  type OrderCommand,
} from "../../src/domain/orders";
import {
  fromBusinessRecords,
  toBusinessRecords,
} from "../../src/server/business/records";

const now = "2026-12-24T09:00:00.000Z",
  today = "2026-12-24";
const request = "33333333-3333-4333-8333-333333333333";
const fields = { name: "Pergola", customer: "Jana Dvořáková", place: "Brno" };
const create = (netPrice?: string): OrderCommand => ({
  kind: "order-create",
  requestId: request,
  fields,
  ...(netPrice === undefined ? {} : { netPrice }),
});
const manual = `manual-order-${request}`;
const find = (state: DemoState, id: string) =>
  state.orders.find((order) => order.id === id)!;
type Change = OrderCommand extends infer Command
  ? Command extends { expected: string }
    ? Omit<Command, "orderId" | "expected">
    : never
  : never;
const change = (state: DemoState, id: string, command: Change) =>
  applyOrderCommand(
    state,
    {
      ...command,
      orderId: id,
      expected: orderSignature(state, id),
    } as OrderCommand,
    now,
  );
/** A quotation-linked order of 21 120 Kč that reached the customer. */
function delivered(): DemoState {
  let state = ensureDemoQuote(createDemoState(), "demo-mail-1").state;
  state.quotes[0].place = "Brno, Česká 1";
  for (const kind of ["approve-quote", "confirm"] as const)
    state = applyCaseCommand(state, { kind, quoteId: "N-1001" }, now);
  state = applyCaseCommand(
    state,
    { kind: "ready", quoteId: "N-1001", acknowledged: true },
    now,
  );
  for (const kind of ["plan", "dispatch", "deliver"] as const)
    state = applyCaseCommand(
      state,
      { kind, quoteId: "N-1001" } as CaseCommand,
      now,
    );
  return state;
}

test("a price is read the way people write it and stays exact", () => {
  for (const [raw, value] of [
    ["12500", "12500.00"],
    [" 12 500,5 Kč", "12500.50"],
    ["12\u00a0500.05", "12500.05"],
    ["100000000", "100000000.00"],
    ["", null],
    ["  ", null],
  ] as const)
    assert.equal(parseOrderPrice(raw), value);
  for (const raw of ["0", "-5", "12,345", "asi 5000", "1.234,50", "100000001"])
    assert.throws(() => parseOrderPrice(raw), /cen/i);
});

test("a standalone order carries its own price and counts in the pipeline", () => {
  const source = createDemoState();
  let state = applyOrderCommand(source, create("12 500,50"), now);
  assert.equal(find(state, manual).netPrice, "12500.50");
  assert.equal(orderNet(state, find(state, manual)), "12500.50");
  assert.equal(
    pipelineRows(state).find((row) => row.orderId === manual)!.net,
    "12500.50",
  );
  assert.equal(dashboardFigures(state, today).work.net, "12500.5");
  // Repeating the request creates nothing, another price is another request.
  assert.equal(
    applyOrderCommand(state, create("12 500,50"), now).orders.length,
    state.orders.length,
  );
  assert.throws(() => applyOrderCommand(state, create("13000"), now), /jinými/);
  // Requests without a price keep the payload older versions stored.
  const plain = applyOrderCommand(source, create(), now);
  assert.equal(find(plain, manual).creationPayload, JSON.stringify(fields));
  assert.equal(orderNet(plain, find(plain, manual)), null);

  state = change(state, manual, { kind: "order-price", netPrice: "9900" });
  assert.equal(find(state, manual).netPrice, "9900.00");
  assert.match(
    find(state, manual).deliveryEvents!.at(-1)!.text,
    /^Cena 9\s900 Kč bez DPH$/,
  );
  assert.throws(
    () => change(state, manual, { kind: "order-price", netPrice: "x" }),
    /cenu/,
  );
  assert.throws(
    () =>
      applyOrderCommand(state, {
        kind: "order-price",
        orderId: manual,
        expected: orderSignature(plain, manual),
        netPrice: "1",
      }),
    /změnila/,
  );
  state = change(state, manual, { kind: "order-price", netPrice: "" });
  assert.equal(find(state, manual).netPrice, undefined);
});

test("a delivered order waits for its invoice until a person notes it", () => {
  let state: DemoState = delivered();
  const id = "order-N-1001";
  assert.equal(orderNet(state, find(state, id)), "21120");
  assert.equal(invoiceState(find(state, id)), "due");
  assert.equal(invoiceLabel(find(state, id)), "K fakturaci");
  assert.deepEqual(
    [ordersToInvoice(state).orders.length, ordersToInvoice(state).net],
    [1, "21120"],
  );
  const step = () => caseSteps(state, today).find((row) => row.id === "N-1001");
  assert.deepEqual([step()?.step, step()?.waiting], ["Vyfakturovat", false]);
  assert.match(
    answerDemoQuestion("Co mám vyfakturovat?", state, today).a,
    /K fakturaci: 1[\s\S]*Celkem 21\s120 Kč bez DPH\./,
  );
  assert.throws(
    () => change(state, id, { kind: "order-price", netPrice: "1" }),
    /z její nabídky/,
  );

  state = change(state, id, {
    kind: "order-invoice",
    invoice: { date: "2026-12-24", number: " 2026-015 " },
  });
  assert.deepEqual(find(state, id).invoice, {
    date: "2026-12-24",
    number: "2026-015",
  });
  assert.match(
    invoiceLabel(find(state, id)),
    /^Vyfakturováno 24\.\s12\.\s2026 · č\. 2026-015$/,
  );
  assert.match(state.quotes[0].events!.at(-1)!.text, /^Vyfakturováno/);
  assert.equal(step(), undefined);
  assert.match(
    answerDemoQuestion("faktury", state, today).a,
    /K fakturaci: nic/,
  );
  assert.throws(() =>
    change(state, id, { kind: "order-invoice", invoice: { date: "zítra" } }),
  );

  state = change(state, id, { kind: "order-invoice", invoice: null });
  assert.equal(step()?.step, "Vyfakturovat");
  state = change(state, id, { kind: "order-invoice", invoice: { none: true } });
  assert.equal(invoiceLabel(find(state, id)), "Nefakturuje se");
  assert.equal(step(), undefined);
  // The note and the price survive the database without a new column.
  state = applyOrderCommand(state, create("700"), now);
  const loaded = fromBusinessRecords(toBusinessRecords(state));
  assert.deepEqual(find(loaded, id).invoice, { none: true });
  assert.equal(find(loaded, manual).netPrice, "700.00");
});

test("an invoice issued before delivery is remembered and locks the price", () => {
  let state = applyOrderCommand(createDemoState(), create("5000"), now);
  assert.equal(invoiceState(find(state, manual)), "open");
  assert.equal(invoiceLabel(find(state, manual)), "Zatím ne");
  state = change(state, manual, {
    kind: "order-invoice",
    invoice: { date: "2026-12-20" },
  });
  assert.throws(
    () => change(state, manual, { kind: "order-price", netPrice: "6000" }),
    /vyfakturovaná/,
  );
  assert.equal(
    caseSteps(state, today).find((row) => row.subject === "Pergola")?.step,
    "Připravit zakázku",
    "the work itself still has its next step",
  );
  find(state, manual).status = "Dokončeno";
  assert.equal(invoiceState(find(state, manual)), "invoiced");
  assert.ok(
    !caseSteps(state, today).some((row) => row.subject === "Pergola"),
    "delivered and already invoiced",
  );
  delete find(state, manual).invoice;
  delete find(state, manual).netPrice;
  assert.deepEqual(
    [ordersToInvoice(state).net, ordersToInvoice(state).unpriced],
    ["0", 1],
  );
  assert.match(
    answerDemoQuestion("faktury", state, today).a,
    /bez zadané ceny: 1/,
  );
});
