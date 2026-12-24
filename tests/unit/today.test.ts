import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createDemoState,
  createEmptyState,
  demoSchema,
  type DemoState,
} from "../../src/demo/schema";
import { getProducts, normalizeCaseState } from "../../src/demo/case-adapter";
import { saveCompanyProfile } from "../../src/domain/company";
import { setConversationHandled } from "../../src/domain/conversations";
import {
  attentionMails,
  dashboardFigures,
  dashboardSummary,
  operationsSummary,
  pipelineRows,
} from "../../src/domain/dashboard";
import {
  applyRunCommand,
  companyDepot,
  defaultDepot,
} from "../../src/domain/delivery-runs";
import { firstSteps, firstStepsVisible } from "../../src/domain/first-steps";
import {
  filterMails,
  isHandled,
  isUnread,
  markMailRead,
  setMailPriority,
  todoMails,
} from "../../src/domain/mail-flags";
import { filterOrders, isOrderView } from "../../src/domain/orders";
import { formatWholeMoney } from "../../src/domain/totals";
import {
  fromBusinessRecords,
  toBusinessRecords,
} from "../../src/server/business/records";

const today = "2026-12-24";
type Mail = Record<string, unknown>;
const mail = (id: string, day: string, extra: Mail = {}): Mail => ({
  id: `imap-${id}`,
  from: "Karel Veselý <karel@example.invalid>",
  provider: "Seznam",
  mailboxId: "mbx-1",
  subject: "Pergola 4 × 3 m",
  body: "",
  draft: "",
  read: true,
  receivedAt: `2026-12-${day}T09:00:00.000Z`,
  ...extra,
});
const mailboxes = [
  {
    id: "mbx-1",
    label: "Poptávky",
    address: "poptavky@example.invalid",
    provider: "Seznam",
    connection: "connected",
  },
];
const withMails = (mails: Mail[]) =>
  demoSchema.parse({ ...createEmptyState(), mailboxes, mails });
const quote = (extra: Mail = {}) => ({
  id: "N-1001",
  mail: 0,
  mailId: "imap-a",
  customer: "Karel Veselý",
  subject: "Pergola 4 × 3 m",
  place: "Brno",
  state: "Nabídka odeslána",
  lines: [{ pid: 0, qty: 2, price: 100.5, cost: 0 }],
  ...extra,
});

test("a conversation is one row that one answer finishes", () => {
  const thread = [
    mail("a", "19", { inquiry: true }),
    mail("b", "20", { subject: "Re: Pergola 4 × 3 m", priority: "normal" }),
    mail("x", "21", { subject: "Re: Pergola 4 × 3 m" }),
    mail("c", "23", { subject: "RE: Re: Pergola 4 × 3 m", read: false }),
  ];
  const other = mail("d", "24", {
    from: "Petra Malá <petra@example.invalid>",
    subject: "Faktura",
    read: false,
  });
  const state = withMails([...thread, other]);
  const rows = attentionMails(state, today);
  assert.deepEqual(
    rows.map((row) => [row.subject, row.count, row.days]),
    [
      ["Pergola 4 × 3 m", 4, 5],
      ["Faktura", 1, 0],
    ],
    "the wait counts from the oldest unanswered message",
  );
  assert.deepEqual(
    [rows[0].id, rows[0].unread, rows[0].inquiry, rows[0].priority],
    ["imap-c", true, true, "normal"],
  );
  assert.equal(dashboardSummary(state).pending, 2);

  // The reply went to the newest message; the older ones are answered with it.
  const answered = withMails([
    ...thread.slice(0, 3),
    { ...thread[3], sent: true, sentAt: "2026-12-23T12:00:00.000Z" },
    other,
  ]);
  assert.deepEqual(
    attentionMails(answered, today).map((row) => row.subject),
    ["Faktura"],
  );
  // Whatever the customer writes next starts a new wait.
  const next = withMails([
    ...answered.mails,
    mail("e", "24", { subject: "Re: Pergola 4 × 3 m", read: false }),
  ]);
  assert.deepEqual(
    attentionMails(next, today)
      .filter((row) => row.sender === "Karel Veselý")
      .map((row) => [row.id, row.count, row.days]),
    [["imap-e", 1, 0]],
  );
});

test("an offer answers its conversation until the customer writes again", () => {
  const inquiry = mail("a", "19", { inquiry: true });
  const reply = mail("b", "23", {
    subject: "Re: Pergola 4 × 3 m",
    read: false,
  });
  const offers = [
    { version: 1, at: "2026-12-21T09:00:00.000Z", via: "manual" },
  ];
  const base = { ...createDemoState(), mailboxes };
  const rows = (mails: Mail[], extra: Mail = {}) =>
    attentionMails(
      demoSchema.parse({ ...base, mails, quotes: [quote(extra)] }),
      today,
    );
  assert.equal(
    rows([inquiry])[0].quoteId,
    "N-1001",
    "approved, nobody sent it",
  );
  assert.deepEqual(rows([inquiry], { offers }), []);
  assert.deepEqual(
    rows([inquiry, reply], { offers }).map((row) => [
      row.id,
      row.count,
      row.quoteId,
    ]),
    [["imap-b", 1, "N-1001"]],
  );
});

test("one click settles a conversation without a reply until the customer writes again", () => {
  const thread = [
    mail("a", "19", { inquiry: true }),
    mail("b", "20", { subject: "Re: Pergola 4 × 3 m", priority: "high" }),
    mail("c", "23", { subject: "RE: Pergola 4 × 3 m", read: false }),
  ];
  const other = mail("d", "24", { subject: "Faktura", read: false });
  const state = withMails([...thread, other]);
  const waiting = (value: DemoState) =>
    attentionMails(value, today).map((row) => row.id);
  const inquiries = (value: DemoState) =>
    pipelineRows(value).filter((row) => row.stage === 0).length;
  assert.deepEqual(waiting(state), ["imap-c", "imap-d"]);
  assert.equal(inquiries(state), 1);

  const now = new Date("2026-12-24T10:00:00.000Z");
  const settled = setConversationHandled(state, "imap-c", true, now);
  assert.deepEqual(waiting(settled), ["imap-d"]);
  assert.equal(dashboardSummary(settled).pending, 1);
  assert.equal(inquiries(settled), 0, "no calculation will follow");
  assert.deepEqual(settled.mails.map(isHandled), [true, true, true, false]);
  assert.equal(isUnread(settled.mails[2]), false);
  assert.deepEqual(todoMails(settled.mails), []);
  const list = (value: DemoState, handled: "open" | "done") =>
    filterMails(value.mails, { handled }).map((item) => item.id);
  assert.deepEqual(list(settled, "open"), ["imap-d"]);
  assert.deepEqual(list(settled, "done"), ["imap-a", "imap-b", "imap-c"]);
  // The mark is one of the extra fields, so it needs no migration.
  assert.deepEqual(
    fromBusinessRecords(toBusinessRecords(settled)).mails,
    settled.mails,
  );

  // Only the messages known at that moment are settled.
  const next = withMails([
    ...settled.mails,
    mail("e", "24", { subject: "Re: Pergola 4 × 3 m", read: false }),
  ]);
  assert.deepEqual(
    attentionMails(next, today)
      .filter((row) => row.id !== "imap-d")
      .map((row) => [row.id, row.count, row.days]),
    [["imap-e", 1, 0]],
  );

  // Marking a settled message unread or urgent means handling it again.
  for (const again of [
    markMailRead(settled, "imap-b", false),
    setMailPriority(settled, "imap-b", "high"),
  ])
    assert.deepEqual(again.mails.map(isHandled), [true, false, true, false]);
  assert.ok(isHandled(markMailRead(settled, "imap-b", true).mails[1]));

  // Taking it back restores the conversation exactly as it was.
  assert.deepEqual(setConversationHandled(settled, "imap-a", false), state);
  assert.throws(
    () => setConversationHandled(state, "imap-gone", true),
    /není dostupná/,
  );
  // A message with a reply keeps its own mark.
  const replied = withMails([
    { ...thread[0], sent: true, sentAt: "2026-12-19T12:00:00.000Z" },
    thread[2],
  ]);
  assert.deepEqual(
    setConversationHandled(replied, "imap-c", true, now).mails.map(isHandled),
    [false, true],
  );
});

test("the figures on top count money and deadlines of real work", () => {
  const demo = normalizeCaseState(createDemoState());
  assert.deepEqual(dashboardFigures(demo, today), {
    work: { count: 3, net: "0", unpriced: 3 },
    offers: { count: 0, net: "0", unpriced: 0, days: 0 },
    deadlines: { late: 0, soon: 0, next: null },
    invoices: { count: 0, net: "0", unpriced: 0 },
  });
  const orders = demo.orders;
  Object.assign(orders[0], { netPrice: "1000.50", dueDate: "2026-12-20" });
  Object.assign(orders[1], { netPrice: "2000.00", dueDate: "2026-12-26" });
  orders[2].dueDate = "2027-01-15";
  const done = {
    ...orders[2],
    id: "done",
    netPrice: "500.00",
    dueDate: "2026-12-01",
    status: "Dokončeno" as const,
  };
  orders.push(done);
  const sent = {
    offers: [{ version: 1, at: "2026-12-18T09:00:00.000Z", via: "mail" }],
  };
  const state = demoSchema.parse({
    ...demo,
    mails: [
      ...demo.mails,
      ...["a", "b"].map((id) => mail(id, "17", { mailboxId: undefined })),
    ],
    quotes: [
      quote({ mail: demo.mails.length, ...sent }),
      // Approved, but the customer does not have it: no money on the way yet.
      quote({ id: "N-1002", mail: demo.mails.length + 1, mailId: "imap-b" }),
    ],
  });
  assert.deepEqual(dashboardFigures(state, today), {
    work: { count: 3, net: "3000.5", unpriced: 1 },
    offers: { count: 1, net: "201", unpriced: 0, days: 6 },
    deadlines: { late: 1, soon: 1, next: "2026-12-26" },
    invoices: { count: 1, net: "500", unpriced: 0 },
  });
  // Every figure opens the list it was counted from.
  const names = (view: string) =>
    filterOrders(state.orders, view, today).map((order) => order.id);
  assert.equal(names("open").length, 3);
  assert.deepEqual(names("due"), [orders[0].id, orders[1].id]);
  assert.deepEqual(names("invoice"), ["done"]);
  assert.deepEqual(names("Dokončeno"), ["done"]);
  assert.ok(isOrderView("due") && !isOrderView("toString"));

  assert.equal(formatWholeMoney("1234567.5"), "1\u00a0234\u00a0568 Kč");
  assert.equal(formatWholeMoney("12345678"), "12,3 mil. Kč");
});

test("today's unfinished routes lead straight to the driver mode", () => {
  const demo = normalizeCaseState(createDemoState());
  const [first, second] = demo.routeOrderIds!;
  const run = (
    id: string,
    date: string,
    stops: string[],
    extra: Mail = {},
  ) => ({
    id: `run-${id}`,
    date,
    name: "",
    km: 0,
    stops,
    ...extra,
  });
  const state = demoSchema.parse({
    ...demo,
    deliveryRuns: [
      run("a", today, [first], { driver: "Pepa", name: "Brno sever" }),
      run("b", "2026-12-28", [second]),
    ],
  });
  assert.deepEqual(operationsSummary(state, today).delivery.today.open, [
    { id: "run-a", label: "Brno sever", driver: "Pepa", stops: 1, done: 0 },
  ]);
});

test("first steps are ticked by the data and leave when done or hidden", () => {
  const done = (state: DemoState) => firstSteps(state).map((step) => step.done);
  let state = createEmptyState();
  assert.deepEqual(done(state), [false, false, false, false]);
  state = saveCompanyProfile(state, {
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
  });
  assert.deepEqual(done(state), [true, false, false, false]);
  assert.equal(firstStepsVisible(state), true);
  const hidden = { ...state, firstStepsHidden: true };
  assert.equal(firstStepsVisible(hidden), false);
  assert.equal(
    fromBusinessRecords(toBusinessRecords(hidden)).firstStepsHidden,
    true,
  );
  const ready = demoSchema.parse({
    ...createDemoState(),
    products: getProducts(),
    companyProfile: state.companyProfile,
    mailboxes,
    mails: [mail("a", "17")],
    quotes: [quote()],
  });
  assert.deepEqual(done(ready), [true, true, true, true]);
  assert.equal(firstStepsVisible(ready), false);
});

test("routes start at the company's address unless it chose another place", () => {
  let state: DemoState = createDemoState();
  assert.equal(companyDepot(state), "Sivice", "the sample yard");
  state = { ...state, companyProfile: { address: "Příčná 12, Šlapanice" } };
  assert.equal(companyDepot(state), "Příčná 12, Šlapanice");
  const depot = (value: string) =>
    applyRunCommand(state, { kind: "run-depot", value }, today);
  state = depot("Brno, Sklad 5");
  assert.equal(companyDepot(state), "Brno, Sklad 5");
  assert.equal(defaultDepot(state), "Příčná 12, Šlapanice");
  state = depot("Příčná 12, Šlapanice");
  assert.equal(state.deliveryDepot, undefined, "back to following the address");
});
