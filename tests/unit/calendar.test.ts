import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemoState, demoSchema } from "../../src/demo/schema";
import { normalizeCaseState } from "../../src/demo/case-adapter";
import { calendarWeek, mondayOf, weekNumber } from "../../src/domain/calendar";

const today = "2026-12-24";

test("weeks start on Monday and carry the usual ISO number", () => {
  for (const day of ["2026-12-21", "2026-12-24", "2026-12-27"])
    assert.equal(mondayOf(day), "2026-12-21");
  assert.equal(mondayOf("2027-01-01"), "2026-12-28");
  for (const [date, week] of [
    ["2026-12-24", 52],
    // The year has 53 weeks and the last one reaches into January.
    ["2026-12-31", 53],
    ["2027-01-03", 53],
    ["2027-01-04", 1],
    ["2026-01-01", 1],
    ["2024-12-30", 1],
    ["2021-01-03", 53],
    // Around the changes to and from summer time.
    ["2026-03-29", 13],
    ["2026-03-30", 14],
    ["2026-10-25", 43],
    ["2026-10-26", 44],
  ] as const)
    assert.equal(weekNumber(date), week, date);
});

test("the week shows deadlines and routes together and what does not fit", () => {
  const demo = normalizeCaseState(createDemoState());
  const [first, second, third] = demo.orders;
  const order = (id: string, extra: object) => ({
    ...third,
    id,
    name: id,
    quoteId: undefined,
    ...extra,
  });
  const run = (id: string, date: string, stops: string[], extra = {}) => ({
    id: `run-${id}`,
    date,
    name: "",
    km: 0,
    stops,
    ...extra,
  });
  const state = demoSchema.parse({
    ...demo,
    vehicles: [{ id: "veh-1", name: "Dodávka", plate: "", capacityKg: 800 }],
    orders: [
      { ...first, dueDate: "2026-12-23", status: "V rozvozu" },
      { ...second, dueDate: "2026-12-28" },
      { ...third, dueDate: undefined },
      order("old", { dueDate: "2026-12-11" }),
      order("older", { dueDate: "2026-12-04" }),
      order("delivered", { dueDate: "2026-12-22", status: "Dokončeno" }),
      order("free", { dueDate: undefined }),
    ],
    route: [],
    routeOrderIds: [first.id, third.id],
    deliveryRuns: [
      run("a", "2026-12-24", [first.id!, "delivered"], {
        driver: "Pepa",
        vehicleId: "veh-1",
      }),
      run("b", "2026-12-24", [], { name: "Brno" }),
      run("c", "2026-12-29", [third.id!]),
    ],
    mails: [
      ...demo.mails,
      { ...demo.mails[0], id: "imap-x", subject: "Plot", order: undefined },
    ],
    quotes: [
      {
        id: "N-1001",
        mail: demo.mails.length,
        mailId: "imap-x",
        customer: "Eva Černá",
        subject: "Plot",
        place: "Brno",
        state: "Nabídka odeslána",
        lines: [{ pid: 0, qty: 1, price: 100, cost: 50 }],
        offers: [
          {
            version: 1,
            at: "2026-12-01T09:00:00.000Z",
            via: "mail",
            validUntil: "2026-12-27",
          },
        ],
      },
    ],
  });
  const week = calendarWeek(state, "2026-12-26", today);
  assert.equal(week.monday, "2026-12-21");
  assert.deepEqual(
    week.days.map((day) => [
      day.date.slice(8),
      day.runs.length,
      day.deadlines.length,
      day.offers.length,
    ]),
    [
      ["21", 0, 0, 0],
      ["22", 0, 1, 0],
      ["23", 0, 1, 0],
      ["24", 2, 0, 0],
      ["25", 0, 0, 0],
      ["26", 0, 0, 0],
      ["27", 0, 0, 1],
    ],
  );
  const thursday = week.days[3].runs;
  assert.deepEqual(
    thursday.map(({ label, driver, vehicle, stops, done, href }) => [
      label,
      driver,
      vehicle,
      stops,
      done,
      href,
    ]),
    [
      [
        "Trasa 1",
        "Pepa",
        "Dodávka",
        2,
        1,
        "/deliveries?day=2026-12-24&run=run-a",
      ],
      ["Brno", "", "", 0, 0, "/deliveries?day=2026-12-24&run=run-b"],
    ],
  );
  const [delivered] = week.days[1].deadlines,
    [late] = week.days[2].deadlines;
  assert.deepEqual(
    [delivered.delivery, delivered.warn, delivered.done, delivered.due],
    ["Doručeno", false, true, null],
  );
  // The route comes a day after the deadline.
  assert.match(late.delivery, /^Rozvoz až 24\.\s12\.$/);
  assert.deepEqual([late.warn, late.due!.tone], [true, "late"]);
  assert.deepEqual(
    week.overdue.map((item) => item.id),
    ["older", "old"],
  );
  assert.deepEqual(
    week.undated.map((item) => item.id),
    ["free"],
    "an order with a route has its place already",
  );

  const next = calendarWeek(state, "2026-12-28", today);
  assert.deepEqual(
    [next.days[0].deadlines[0].delivery, next.days[0].deadlines[0].warn],
    ["Bez rozvozu", true],
  );
  assert.equal(next.days[1].runs[0].label, "Trasa");
});
