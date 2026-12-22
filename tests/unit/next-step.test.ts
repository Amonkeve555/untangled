import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createDemoState,
  demoSchema,
  type DemoState,
} from "../../src/demo/schema";
import { normalizeCaseState } from "../../src/demo/case-adapter";
import { normalizeRuns } from "../../src/domain/delivery-runs";
import {
  dayCount,
  daysSince,
  dueInfo,
  nextStep,
} from "../../src/domain/next-step";
import {
  attentionMails,
  caseSteps,
  operationsSummary,
  pipelineRows,
} from "../../src/domain/dashboard";
import { applyOrderCommand, orderSignature } from "../../src/domain/orders";
import {
  fromBusinessRecords,
  toBusinessRecords,
} from "../../src/server/business/records";

const today = "2026-12-22";
const demo = () => normalizeRuns(normalizeCaseState(createDemoState()));
const run = (id: string, date: string, stops: string[], extra = {}) => ({
  id: `run-${id}`,
  date,
  name: "",
  km: 0,
  stops,
  ...extra,
});
const sentQuote = (approvedAt: string) => ({
  id: "N-1",
  mail: 0,
  customer: "Petr Novák",
  subject: "Terasa",
  place: "Brno",
  state: "Nabídka odeslána" as const,
  version: 1,
  lines: [{ pid: 0, qty: 1, price: 100, cost: 50 }],
  approvedRevisions: [
    {
      version: 1,
      place: "Brno",
      lines: [{ pid: 0, qty: 1, price: 100, cost: 50 }],
      currency: "CZK" as const,
      taxRate: "0.21" as const,
      rounding: "line-half-up-2" as const,
      approvedAt,
      simulation: true as const,
    },
  ],
});

test("ages use Prague calendar days and Czech plurals", () => {
  // 23:30 UTC on 20 December is already 21 December in Prague.
  assert.equal(daysSince("2026-12-20T23:30:00.000Z", today), 1);
  assert.equal(daysSince("2026-12-20T22:30:00.000Z", today), 2);
  assert.equal(daysSince("2026-12-23T10:00:00.000Z", today), null);
  assert.equal(daysSince("22. 12. 2026 10:00", "x"), null);
  assert.deepEqual([1, 2, 4, 5].map(dayCount), [
    "1 den",
    "2 dny",
    "4 dny",
    "5 dní",
  ]);
});

test("a sent quotation turns into a reminder after five days", () => {
  const step = (approvedAt: string) => {
    const state = demoSchema.parse({
      ...demo(),
      quotes: [sentQuote(approvedAt)],
    });
    return caseSteps(state, today).find((item) => item.id === "N-1")!;
  };
  const fresh = step("2026-12-18T10:00:00.000Z");
  assert.deepEqual(
    [fresh.step, fresh.waiting, fresh.quoteDays],
    ["Čeká na potvrzení zákazníka", true, 4],
  );
  const old = step("2026-12-17T10:00:00.000Z");
  assert.deepEqual(
    [old.step, old.waiting, old.quoteDays],
    ["Připomenout nabídku", false, 5],
  );
});

test("the next step follows the delivery plan and the deadline", () => {
  const state = demo();
  const [first] = state.routeOrderIds!;
  const order = state.orders.find((item) => item.id === first)!;
  const label = (date: string | null, dueDate?: string) =>
    nextStep(
      { ...state, deliveryRuns: date ? [run("a", date, [first])] : [] },
      { order: { ...order, dueDate } },
      today,
    ).label;
  assert.equal(label(null), "Zařadit do trasy");
  assert.equal(label("2026-12-21"), "Přeplánovat rozvoz");
  assert.equal(label(today), "Rozvoz dnes");
  assert.match(label("2026-12-24"), /^Rozvoz 24\.\s12\.$/);
  assert.equal(label("2026-12-24", "2026-12-23"), "Rozvoz až po termínu");
  assert.match(label("2026-12-24", "2026-12-24"), /^Rozvoz 24/);
  const unplanned = { ...state, route: [], routeOrderIds: [] };
  assert.equal(
    nextStep(unplanned, { order }, today).label,
    "Naplánovat rozvoz",
  );
});

test("deadlines are set, changed and cleared, and guarded against stale edits", () => {
  let state: DemoState = demo();
  const id = state.orders[0].id!;
  const due = (
    dueDate: string | null,
    expected = orderSignature(state, id),
  ) => ({ kind: "order-due" as const, orderId: id, expected, dueDate });
  const before = orderSignature(state, id);
  state = applyOrderCommand(state, due("2026-12-24"));
  const order = () => state.orders.find((item) => item.id === id)!;
  assert.equal(order().dueDate, "2026-12-24");
  assert.match(order().deliveryEvents!.at(-1)!.text, /24\.\s12\.\s2026/);
  assert.throws(
    () => applyOrderCommand(state, due("2026-12-30", before)),
    /změnila/,
  );
  for (const bad of ["2026-02-30", "24. 12. 2026", "1999-01-01", ""])
    assert.throws(() => applyOrderCommand(state, due(bad)));
  state = applyOrderCommand(state, due(null));
  assert.equal(order().dueDate, undefined);
  assert.equal(order().deliveryEvents!.at(-1)!.text, "Termín dodání zrušen");
  order().status = "Dokončeno";
  assert.throws(() => applyOrderCommand(state, due("2026-12-24")), /dokončené/);
});

test("a deadline survives the cloud record round trip without a new column", () => {
  const source = demo();
  source.orders[0].dueDate = "2026-12-24";
  const records = toBusinessRecords(source);
  assert.equal(records.orders[0].extras.dueDate, "2026-12-24");
  assert.equal(fromBusinessRecords(records).orders[0].dueDate, "2026-12-24");
});

test("passed and close deadlines lead the list and read naturally", () => {
  const state = demo();
  const names = state.orders.map((order) => order.name);
  const last = caseSteps(state, today).at(-1)!;
  const order = state.orders.find((item) => item.name === last.subject)!;
  assert.ok(names.includes(order.name));
  order.dueDate = "2026-12-20";
  const first = caseSteps(state, today)[0];
  assert.deepEqual(
    [first.subject, first.due?.label, first.due?.tone],
    [order.name, "Po termínu 2 dny", "late"],
  );
  const info = (dueDate: string) => dueInfo({ ...order, dueDate }, today);
  assert.equal(info(today)?.label, "Termín dnes");
  assert.equal(info("2026-12-24")?.tone, "soon");
  assert.equal(info("2026-12-25")?.tone, "later");
  assert.equal(dueInfo({ ...order, status: "Dokončeno" }, today), null);
});

test("an inquiry waiting for days moves ahead of newer unread mail", () => {
  const real = (id: string, receivedAt: string, extra = {}) => ({
    id: `imap-${id}`,
    from: `Karel Veselý <${id}@example.invalid>`,
    provider: "Gmail",
    subject: id,
    body: "",
    draft: "",
    receivedAt,
    ...extra,
  });
  const state = demoSchema.parse({
    ...createDemoState(),
    mails: [
      real("unread", "2026-12-22T08:00:00.000Z", { read: false }),
      real("inquiry-2", "2026-12-20T08:00:00.000Z", {
        read: true,
        inquiry: true,
      }),
      real("inquiry-6", "2026-12-16T08:00:00.000Z", {
        read: true,
        inquiry: true,
      }),
      real("high", "2026-12-22T09:00:00.000Z", {
        read: true,
        priority: "high",
      }),
    ],
  });
  assert.deepEqual(
    attentionMails(state, today).map((mail) => [mail.subject, mail.days]),
    [
      ["high", 0],
      ["inquiry-6", 6],
      ["inquiry-2", 2],
      ["unread", 0],
    ],
  );
  assert.equal(
    pipelineRows(state).find((row) => row.subject === "inquiry-2")?.customer,
    "Karel Veselý",
  );
});

test("today's route problems come from the planner's rules", () => {
  const base = demo();
  const [first, second] = base.routeOrderIds!;
  const state = {
    ...base,
    vehicles: [{ id: "veh-a", name: "Avia", plate: "", capacityKg: 3000 }],
    deliveryRuns: [
      run("a", today, [first, second], {
        vehicleId: "veh-a",
        loads: { [first]: 3500 },
        windows: {
          [first]: { from: "10:00", to: "12:00" },
          [second]: { from: "08:00", to: "09:00" },
        },
      }),
      run("b", today, ["ms-x"], { vehicleId: "veh-a" }),
    ],
    manualStops: [
      {
        id: "ms-x",
        kind: "pickup" as const,
        title: "Pila",
        place: "Tvarožná",
        contact: "",
        phone: "",
        note: "",
        done: false,
      },
    ],
  };
  const warnings = operationsSummary(
    demoSchema.parse(state),
    today,
  ).warnings.map((text) => text.replace(/\s/g, " "));
  assert.deepEqual(warnings, [
    "Trasa 1: Avia veze 3 500 kg, unese 3 000 kg",
    "Trasa 1: hmotnost chybí u 1 z 2 zastávek",
    "Avia je dnes na více trasách",
    "Trasa 1: časy zastávek na sebe nevycházejí (1×)",
    "Trasa 2: hmotnost chybí u 1 z 1 zastávek",
  ]);
  assert.deepEqual(operationsSummary(state, "2026-12-23").warnings, []);
});
