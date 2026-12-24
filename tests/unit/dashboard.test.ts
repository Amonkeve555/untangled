import { test } from "node:test";
import assert from "node:assert/strict";
import completed from "../baseline/completed-workflow.json";
import {
  createDemoState,
  demoSchema,
  readDemoSnapshot,
} from "../../src/demo/schema";
import {
  dashboardSummary,
  filterPipeline,
  pipelineRows,
  quoteNet,
  sumNet,
} from "../../src/domain/dashboard";
import { answerDemoQuestion } from "../../src/features/dashboard/assistant-rules";
test("clean demo has six unrelated cases, two shortages, and two stops", () => {
  assert.deepEqual(dashboardSummary(createDemoState()), {
    pending: 3,
    active: 6,
    lowStock: 2,
    stops: 2,
    stages: [3, 0, 0, 1, 2, 0, 0],
  });
});
test("completed prototype workflow projects correctly after crossing the migration boundary", () => {
  const state = demoSchema.parse(completed);
  assert.equal(dashboardSummary(state).pending, 2);
  assert.equal(dashboardSummary(state).active, 5);
  const row = pipelineRows(state).find((row) => row.id === "N-1001");
  assert.equal(row?.stage, 6);
  assert.equal(row?.net, "21120");
  assert.equal(
    pipelineRows(state).filter((row) => row.customer === "Petr Novák").length,
    2,
  );
});
test("unpriced records stay unpriced; net values use exact decimal sums", () => {
  assert.equal(sumNet(pipelineRows(createDemoState())), "0");
  const state = demoSchema.parse(completed);
  assert.equal(
    quoteNet({
      ...state.quotes[0],
      lines: [{ pid: 0, qty: 0.1, price: 0.2, cost: 0 }],
    }),
    "0.02",
  );
});
test("Czech case-insensitive search and phase filtering work together", () => {
  const rows = pipelineRows(createDemoState());
  assert.equal(filterPipeline(rows, "all", " NOVÁK ").length, 2);
  assert.equal(filterPipeline(rows, "4", "novák").length, 1);
  assert.equal(filterPipeline(rows, "all", "neexistuje").length, 0);
});
test("invalid storage fails safely without trusting relationships or non-finite amounts", () => {
  for (const raw of [
    "{",
    "{}",
    "null",
    JSON.stringify({ ...createDemoState(), route: [1000] }),
    JSON.stringify({ ...createDemoState(), km: -1 }),
  ]) {
    assert.ok(readDemoSnapshot(raw).error);
    assert.equal(readDemoSnapshot(raw).state.mails.length, 3);
  }
  assert.equal(readDemoSnapshot(null).error, null);
});
test("rule-based assistant uses current state and cannot search or take external actions", () => {
  assert.match(
    answerDemoQuestion("Vyhledej na internetu", createDemoState()).a,
    /nemám přístup/,
  );
  assert.equal(
    answerDemoQuestion("Co mám objednat?", createDemoState()).tab,
    3,
  );
  assert.match(
    answerDemoQuestion("Kdo čeká na odpověď?", demoSchema.parse(completed)).a,
    /Stavby Morava/,
  );
});

test("assistant categories resolve only to current React routes, including empty case lists", async () => {
  const { destinationForTab } = await import("../../src/domain/dashboard");
  for (const [tab, href] of [
    [0, "/"],
    [1, "/inbox"],
    [2, "/orders"],
    [3, "/inventory"],
    [4, "/purchases"],
    [5, "/deliveries"],
    [6, "/settings/suppliers"],
    [8, "/settings"],
    [9, "/cases?section=calculation"],
    [10, "/cases"],
    [11, "/?view=pipeline"],
    [-1, "/"],
    [999, "/"],
  ] as const)
    assert.equal(destinationForTab(tab), href);
});

test("attention mail is ordered by urgency, newer first, with samples in stored order", async () => {
  const { attentionMails } = await import("../../src/domain/dashboard");
  const samples = attentionMails(createDemoState());
  assert.deepEqual(
    samples.map((mail) => [mail.subject, mail.initials, mail.sample]),
    [
      ["Poptávka – terasová prkna", "PN", true],
      ["Atypické KVH hranoly", "SM", true],
      ["Termín rozvozu", "JD", true],
    ],
  );
  assert.ok(samples.every((mail) => !mail.priority && !mail.inquiry));
  const real = (id: string, extra: Record<string, unknown>) => ({
    id: `imap-${id}`,
    from: `"Karel Veselý" <${id}@example.invalid>`,
    provider: "Gmail",
    subject: id,
    body: "",
    draft: "",
    ...extra,
  });
  const state = demoSchema.parse({
    ...createDemoState(),
    mails: [
      ...createDemoState().mails,
      real("low", { priority: "low", read: true }),
      real("answered", {
        priority: "high",
        sent: true,
        sentAt: "2026-12-21T09:00:00.000Z",
      }),
      real("read-plain", { read: true }),
      real("normal", { priority: "normal", read: true }),
      real("unread-old", {
        read: false,
        receivedAt: "2026-12-20T08:00:00.000Z",
      }),
      real("unread-new", {
        read: false,
        inquiry: true,
        receivedAt: "2026-12-21T08:00:00.000Z",
      }),
      real("high", { priority: "high", read: true }),
    ],
  });
  const mails = attentionMails(state);
  assert.deepEqual(
    mails.map((mail) => mail.subject),
    [
      "high",
      "unread-new",
      "unread-old",
      "normal",
      "Poptávka – terasová prkna",
      "Atypické KVH hranoly",
      "Termín rozvozu",
      "low",
    ],
  );
  const unread = mails[1];
  assert.equal(unread.sender, "Karel Veselý");
  assert.equal(unread.initials, "KV");
  assert.deepEqual(
    [unread.unread, unread.inquiry, unread.sample, unread.href],
    [true, true, false, "/inbox?mail=imap-unread-new"],
  );
});

test("case steps put actions before waiting and follow the delivery plan", async () => {
  const { caseSteps, dashboardFigures } =
    await import("../../src/domain/dashboard");
  const { normalizeCaseState } = await import("../../src/demo/case-adapter");
  const today = "2026-12-22";
  const demo = normalizeCaseState(createDemoState());
  assert.deepEqual(
    caseSteps(demo, today).map((step) => [
      step.subject,
      step.step,
      step.waiting,
    ]),
    [
      ["Terasová prkna", "Zařadit do trasy", false],
      ["OSB desky", "Zařadit do trasy", false],
      ["KVH hranoly", "Zajistit materiál", false],
    ],
  );
  const [first, second] = demo.routeOrderIds!;
  const run = (id: string, date: string, stops: string[]) => ({
    id: `run-${id}`,
    date,
    name: "",
    km: 0,
    stops,
  });
  const planned = caseSteps(
    {
      ...demo,
      deliveryRuns: [
        run("late", "2026-12-21", [first]),
        run("soon", "2026-12-24", [second]),
      ],
    },
    today,
  );
  assert.deepEqual(
    planned.map((step) => [step.subject, step.waiting]),
    [
      ["Terasová prkna", false],
      ["KVH hranoly", false],
      ["OSB desky", true],
    ],
  );
  assert.equal(planned[0].step, "Přeplánovat rozvoz");
  assert.match(planned[2].step, /^Rozvoz 24\.\s12\.$/);
  assert.equal(
    caseSteps(
      { ...demo, deliveryRuns: [run("now", today, [first])] },
      today,
    ).find((step) => step.subject === "Terasová prkna")?.step,
    "Rozvoz dnes",
  );
  assert.equal(
    caseSteps({ ...demo, route: [], routeOrderIds: [] }, today)[0].step,
    "Naplánovat rozvoz",
  );
  const lines = [{ pid: 0, qty: 2, price: 100.5, cost: 0 }];
  const quoted = caseSteps(
    {
      ...demo,
      quotes: [
        {
          id: "N-1",
          mail: 0,
          customer: "Petr Novák",
          subject: "Koncept",
          place: "Brno",
          state: "Koncept",
          lines,
        },
        {
          id: "N-2",
          mail: 1,
          customer: "Stavby Morava",
          subject: "Odeslaná",
          place: "",
          state: "Nabídka odeslána",
          lines,
        },
      ],
    },
    today,
  );
  assert.deepEqual(
    quoted
      .filter((step) => step.net !== null)
      .map((step) => [step.id, step.step, step.waiting, step.net]),
    [
      ["N-1", "Dokončit kalkulaci", false, "201"],
      ["N-2", "Čeká na potvrzení zákazníka", true, "201"],
    ],
  );
  assert.equal(quoted.at(-1)?.id, "N-2");
  // A delivered case stays until it is invoiced and no longer counts as work in progress.
  const delivered = demoSchema.parse(completed);
  const open = caseSteps(delivered, today);
  assert.equal(open.find((step) => step.id === "N-1001")?.step, "Vyfakturovat");
  assert.equal(dashboardFigures(delivered, today).invoices.net, "21120");
  delivered.orders.find((order) => order.quoteId === "N-1001")!.invoice = {
    date: today,
  };
  const done = caseSteps(delivered, today);
  assert.ok(!done.some((step) => step.id === "N-1001"));
  assert.ok(done.every((step) => step.stage > 0 && step.stage < 6));
});

test("operations summary names shortages and counts today's route and open purchases", async () => {
  const { operationsSummary } = await import("../../src/domain/dashboard");
  const { normalizeCaseState } = await import("../../src/demo/case-adapter");
  const today = "2026-12-22";
  const demo = normalizeCaseState(createDemoState());
  assert.deepEqual(operationsSummary(demo, today), {
    lowStock: ["Terasové prkno modřín", "KVH 120 × 160"],
    delivery: {
      planned: 2,
      unscheduled: 2,
      today: { runs: 0, stops: 0, done: 0, open: [] },
      next: null,
    },
    purchases: { proposed: 0, awaitingReceipt: 0 },
    warnings: [],
  });
  const [first, second] = demo.routeOrderIds!;
  const purchase = (id: string, extra: Record<string, boolean>) => ({
    id,
    name: id,
    qty: "1 ks",
    supplier: "Dodavatel A – dřevo",
    approved: false,
    ...extra,
  });
  const busy = operationsSummary(
    {
      ...demo,
      orders: demo.orders.map((order) =>
        order.id === first ? { ...order, status: "Dokončeno" } : order,
      ),
      deliveryRuns: [
        { id: "run-a", date: today, name: "", km: 0, stops: [first] },
        { id: "run-empty", date: today, name: "", km: 0, stops: [] },
        { id: "run-b", date: "2026-12-29", name: "", km: 0, stops: [] },
        { id: "run-c", date: "2026-12-24", name: "", km: 0, stops: [second] },
      ],
      purchases: [
        purchase("p1", {}),
        purchase("p2", { approved: true }),
        purchase("p3", { approved: true, received: true }),
      ],
    },
    today,
  );
  assert.deepEqual(
    busy.delivery.today,
    { runs: 1, stops: 1, done: 1, open: [] },
    "a finished route is not offered to the driver",
  );
  assert.equal(busy.delivery.unscheduled, 0);
  assert.equal(busy.delivery.next?.date, "2026-12-24");
  assert.equal(busy.delivery.next?.stops, 1);
  assert.deepEqual(busy.purchases, { proposed: 1, awaitingReceipt: 1 });
});
