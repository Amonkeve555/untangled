import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemoState, demoSchema } from "../../src/demo/schema";
import { normalizeCaseState } from "../../src/demo/case-adapter";
import {
  applyDeliveryCommand,
  deliveryRows,
  deliverySignature,
  type DeliveryCommand,
} from "../../src/domain/deliveries";
import {
  runStops,
  shiftDate,
  unscheduledOrderIds,
} from "../../src/domain/delivery-runs";

const run = (
  state: ReturnType<typeof createDemoState>,
  ...commands: DeliveryCommand[]
) =>
  commands.reduce(
    (current, command) => applyDeliveryCommand(current, command),
    state,
  );
const manual = {
  id: "ms-1",
  kind: "pickup" as const,
  title: "Vyzvednout OSB desky",
  place: "Brno, Hájecká 12",
  contact: "Sklad",
  phone: "",
  note: "",
};

test("dated runs take planned orders and manual stops in driving order", () => {
  let state = normalizeCaseState(createDemoState());
  assert.deepEqual(unscheduledOrderIds(state), [
    "demo-order-1",
    "demo-order-3",
  ]);
  state = run(
    state,
    { kind: "run-create", runId: "run-a", date: "2026-12-18", name: "" },
    { kind: "run-assign", orderId: "demo-order-3", runId: "run-a" },
    { kind: "stop-save", runId: "run-a", stop: manual },
  );
  assert.deepEqual(unscheduledOrderIds(state), ["demo-order-1"]);
  assert.deepEqual(state.deliveryRuns![0].stops, ["demo-order-3", "ms-1"]);
  state = run(state, {
    kind: "run-reorder",
    runId: "run-a",
    stops: ["ms-1", "demo-order-3"],
    expected: ["demo-order-3", "ms-1"],
  });
  assert.deepEqual(
    runStops(state, state.deliveryRuns![0]).map((stop) => stop.kind),
    ["manual", "order"],
  );
  assert.throws(
    () =>
      run(state, {
        kind: "run-reorder",
        runId: "run-a",
        stops: ["demo-order-3", "ms-1"],
        expected: ["demo-order-3", "ms-1"],
      }),
    /změnila/,
  );
  state = run(state, { kind: "run-distance", runId: "run-a", value: "47,3" });
  assert.equal(state.deliveryRuns![0].km, 47.3);
  // Repeated create with the same id is a no-op.
  assert.deepEqual(
    run(state, {
      kind: "run-create",
      runId: "run-a",
      date: "2026-12-18",
      name: "",
    }),
    state,
  );
  assert.doesNotThrow(() => demoSchema.parse(state));
});

test("removing an order from the plan also removes it from its run; delivered stays as history", () => {
  let state = run(
    normalizeCaseState(createDemoState()),
    { kind: "run-create", runId: "run-a", date: "2026-12-18", name: "Brno" },
    { kind: "run-assign", orderId: "demo-order-1", runId: "run-a" },
  );
  const row = deliveryRows(state).find((row) => row.id === "demo-order-1")!;
  state = run(state, {
    kind: "delivery-remove",
    orderId: row.id,
    expected: deliverySignature(row.order),
  });
  assert.deepEqual(state.deliveryRuns![0].stops, []);
  // Re-adding to the plan does not silently restore the old run.
  const again = deliveryRows(state).find((row) => row.id === "demo-order-1")!;
  if (again.canPlan) {
    state = run(state, {
      kind: "delivery-add",
      orderId: again.id,
      expected: deliverySignature(again.order),
    });
    assert.deepEqual(state.deliveryRuns![0].stops, []);
    assert.ok(unscheduledOrderIds(state).includes("demo-order-1"));
  }
});

test("manual stops: done stops are locked, run delete returns orders to unscheduled", () => {
  let state = run(
    normalizeCaseState(createDemoState()),
    { kind: "run-create", runId: "run-a", date: "2026-12-18", name: "" },
    { kind: "run-assign", orderId: "demo-order-3", runId: "run-a" },
    { kind: "stop-save", runId: "run-a", stop: manual },
    { kind: "stop-done", stopId: "ms-1", done: true },
  );
  assert.throws(
    () =>
      run(state, {
        kind: "stop-save",
        runId: "run-a",
        stop: { ...manual, title: "X" },
      }),
    /Hotovou/,
  );
  assert.throws(
    () => run(state, { kind: "stop-remove", stopId: "ms-1" }),
    /historii/,
  );
  state = run(
    state,
    { kind: "stop-done", stopId: "ms-1", done: false },
    { kind: "run-delete", runId: "run-a" },
  );
  assert.deepEqual(state.deliveryRuns, []);
  assert.deepEqual(state.manualStops, []);
  assert.ok(unscheduledOrderIds(state).includes("demo-order-3"));
});

test("invalid inputs are rejected", () => {
  const state = normalizeCaseState(createDemoState());
  assert.throws(() =>
    run(state, {
      kind: "run-assign",
      orderId: "demo-order-1",
      runId: "run-missing",
    }),
  );
  assert.throws(() =>
    run(
      state,
      { kind: "run-create", runId: "run-a", date: "2026-12-18", name: "" },
      { kind: "stop-save", runId: "run-a", stop: { ...manual, place: " " } },
    ),
  );
  assert.throws(() =>
    demoSchema.parse({
      ...state,
      deliveryRuns: [
        { id: "run-a", date: "2026-12-18", name: "", km: 0, stops: ["x"] },
        { id: "run-b", date: "2026-12-18", name: "", km: 0, stops: ["x"] },
      ],
    }),
  );
  assert.equal(shiftDate("2026-12-31", 1), "2027-01-01");
});

test("dated runs and manual stops survive a real database save and reload", async () => {
  const { businessDb } = await import("../helpers/business-db");
  const { TeamRepository } =
    await import("../../src/server/business/team-repository");
  const { db, login, rpc } = await businessDb();
  try {
    await login();
    const repo = new TeamRepository(rpc);
    const w = await repo.load();
    const planned = normalizeCaseState(w.state).routeOrderIds!;
    const commands: DeliveryCommand[] = [
      { kind: "run-create", runId: "run-db", date: "2026-12-18", name: "Brno" },
      { kind: "stop-save", runId: "run-db", stop: manual },
    ];
    if (planned[0])
      commands.splice(1, 0, {
        kind: "run-assign",
        orderId: planned[0],
        runId: "run-db",
      });
    const next = run(w.state, ...commands);
    const saved = await repo.save(w.revision, next, w, false, w.state);
    assert.equal(saved.error, false);
    const again = await repo.load();
    assert.deepEqual(again.state.deliveryRuns, next.deliveryRuns);
    assert.deepEqual(again.state.manualStops, next.manualStops);
  } finally {
    await db.close();
  }
});

test("vehicles, driver and loads: capacity warning, clash and cleanup", async () => {
  const { runLoad, vehicleClash } =
    await import("../../src/domain/delivery-runs");
  const vehicle = {
    id: "veh-1",
    name: "Avia",
    plate: "1B2 3456",
    capacityKg: 1500,
  };
  let state = run(
    normalizeCaseState(createDemoState()),
    { kind: "vehicle-save", vehicle },
    { kind: "run-create", runId: "run-a", date: "2026-12-18", name: "" },
    { kind: "run-create", runId: "run-b", date: "2026-12-18", name: "" },
    { kind: "run-assign", orderId: "demo-order-3", runId: "run-a" },
    { kind: "stop-save", runId: "run-a", stop: manual },
    {
      kind: "run-crew",
      runId: "run-a",
      vehicleId: "veh-1",
      driver: " Jan ",
      driverPhone: "600",
    },
    {
      kind: "run-crew",
      runId: "run-b",
      vehicleId: "veh-1",
      driver: "",
      driverPhone: "",
    },
    {
      kind: "run-load",
      runId: "run-a",
      stopId: "demo-order-3",
      value: "1200,5",
    },
    { kind: "run-load", runId: "run-a", stopId: "ms-1", value: "400" },
  );
  const a = state.deliveryRuns!.find((r) => r.id === "run-a")!;
  assert.equal(a.driver, "Jan");
  const load = runLoad(state, a);
  assert.equal(load.kg, 1600.5);
  assert.equal(load.over, true);
  assert.equal(load.missing, 0);
  assert.equal(vehicleClash(state, a).length, 1);
  assert.throws(
    () =>
      run(state, {
        kind: "run-load",
        runId: "run-a",
        stopId: "ms-1",
        value: "-1",
      }),
    /hmotnost/i,
  );
  assert.throws(() =>
    run(state, {
      kind: "run-crew",
      runId: "run-a",
      vehicleId: "veh-x",
      driver: "",
      driverPhone: "",
    }),
  );
  // Clearing a load, removing a stop and removing the vehicle clean up references.
  state = run(
    state,
    { kind: "run-load", runId: "run-a", stopId: "ms-1", value: "" },
    { kind: "stop-remove", stopId: "ms-1" },
    { kind: "vehicle-remove", vehicleId: "veh-1" },
  );
  const after = state.deliveryRuns!.find((r) => r.id === "run-a")!;
  assert.deepEqual(after.loads, { "demo-order-3": 1200.5 });
  assert.equal(after.vehicleId, null);
  assert.deepEqual(state.vehicles, []);
});

test("company departure point and per-run override", async () => {
  const { companyDepot, runOrigin } =
    await import("../../src/domain/delivery-runs");
  const { driverSheet } = await import("../../src/domain/driver-sheet");
  let state = run(normalizeCaseState(createDemoState()), {
    kind: "run-create",
    runId: "run-a",
    date: "2026-12-18",
    name: "",
  });
  const current = () => state.deliveryRuns!.find((r) => r.id === "run-a")!;
  assert.equal(companyDepot(state), "Sivice");
  assert.equal(runOrigin(state, current()), "Sivice");
  state = run(state, { kind: "run-depot", value: "  Blansko, Svitavská 5 " });
  assert.equal(state.deliveryDepot, "Blansko, Svitavská 5");
  assert.equal(runOrigin(state, current()), "Blansko, Svitavská 5");
  state = run(state, {
    kind: "run-origin",
    runId: "run-a",
    value: "Brno, Hájecká 12",
  });
  assert.equal(runOrigin(state, current()), "Brno, Hájecká 12");
  assert.equal(driverSheet(state, "run-a")?.origin, "Brno, Hájecká 12");
  // Same as the company default or empty: the run follows the company again.
  state = run(state, {
    kind: "run-origin",
    runId: "run-a",
    value: "Blansko, Svitavská 5",
  });
  assert.equal(current().origin, undefined);
  state = run(state, { kind: "run-depot", value: "" });
  assert.equal(state.deliveryDepot, undefined);
  assert.equal(runOrigin(state, current()), "Sivice");
  assert.ok(demoSchema.safeParse(state).success);
  assert.throws(() =>
    run(state, { kind: "run-depot", value: "x".repeat(201) }),
  );
  assert.throws(() =>
    run(state, { kind: "run-origin", runId: "nope", value: "Brno" }),
  );
});

test("product weights compute order loads; entered kilograms win", async () => {
  const { runLoad, stopLoad, orderWeight } =
    await import("../../src/domain/delivery-runs");
  const { driverSheet } = await import("../../src/domain/driver-sheet");
  const { ensureDemoQuote } = await import("../../src/domain/inbox");
  const { getProducts, lineProduct } =
    await import("../../src/demo/case-adapter");
  const { applyCaseCommand } = await import("../../src/domain/cases");
  let base = ensureDemoQuote(createDemoState(), "demo-mail-1").state;
  for (const kind of ["approve-quote", "confirm"] as const)
    base = applyCaseCommand(base, { kind, quoteId: "N-1001" });
  base = normalizeCaseState(base);
  const quote = base.quotes.find((quote) => quote.id === "N-1001")!;
  const order = base.orders.find((order) => order.quoteId === "N-1001")!;
  assert.ok(order.id);
  const products = getProducts(base);
  const goods = quote.lines
    .map((line) => lineProduct(line, base))
    .filter((product) => !product.service);
  const service = products.find((product) => product.service)!;
  assert.ok(goods.length >= 2);
  let state = normalizeCaseState(base);
  assert.equal(orderWeight(state, "N-1001")!.missing.length, goods.length);
  // Weights for all goods but one: still incomplete, so no computed load.
  state = run(
    state,
    ...goods.slice(1).map((product): DeliveryCommand => ({
      kind: "delivery-weight",
      productId: product.id,
      value: "2,5",
    })),
  );
  assert.deepEqual(orderWeight(state, "N-1001")!.missing, [goods[0].name]);
  state = run(state, {
    kind: "delivery-weight",
    productId: goods[0].id,
    value: "12",
  });
  const expected =
    Math.round(
      quote.lines.reduce((sum, line) => {
        const product = goods.find(
          (item) => item.id === lineProduct(line, base).id,
        );
        return product
          ? sum + line.qty * (product === goods[0] ? 12 : 2.5)
          : sum;
      }, 0) * 10,
    ) / 10;
  assert.deepEqual(orderWeight(state, "N-1001"), {
    kg: expected,
    missing: [],
  });
  {
    state = run(
      state,
      { kind: "run-create", runId: "run-w", date: "2026-12-22", name: "" },
      {
        kind: "stop-save",
        runId: "run-w",
        stop: { ...manual, id: "ms-w" },
      },
    );
    const withOrder = structuredClone(state);
    const target = withOrder.deliveryRuns!.find((r) => r.id === "run-w")!;
    target.stops = [order.id!, "ms-w"];
    assert.deepEqual(stopLoad(withOrder, target, order.id!), {
      kg: expected,
      auto: true,
    });
    assert.equal(stopLoad(withOrder, target, "ms-w"), null);
    assert.equal(runLoad(withOrder, target).missing, 1);
    target.loads = { [order.id!]: 7 };
    assert.deepEqual(stopLoad(withOrder, target, order.id!), {
      kg: 7,
      auto: false,
    });
    assert.equal(runLoad(withOrder, target).kg, 7);
    // The sheet reads the same per-stop load (unplanned orders are pruned there).
    target.loads = { ...target.loads, "ms-w": 3 };
    assert.equal(
      driverSheet(withOrder, "run-w")!.stops.find((stop) => stop.id === "ms-w")!
        .kg,
      3,
    );
  }
  // Empty value clears; services and unknown goods are refused.
  state = run(state, {
    kind: "delivery-weight",
    productId: goods[0].id,
    value: "",
  });
  assert.equal(state.productWeights![goods[0].id], undefined);
  for (const command of [
    { kind: "delivery-weight", productId: service.id, value: "1" },
    { kind: "delivery-weight", productId: "nope", value: "1" },
    { kind: "delivery-weight", productId: goods[0].id, value: "-1" },
  ] as DeliveryCommand[])
    assert.throws(() => run(state, command));
  assert.ok(demoSchema.safeParse(state).success);
});
