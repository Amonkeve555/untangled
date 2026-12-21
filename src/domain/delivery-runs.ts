import { z } from "zod";
import { deliveryOrigin } from "./mapy";
import {
  demoSchema,
  manualStopSchema,
  vehicleSchema,
  type DemoState,
} from "@/demo/schema";
import {
  getProducts,
  lineProduct,
  normalizeCaseState,
} from "@/demo/case-adapter";
import { parseCaseNumber } from "./cases";

export type DeliveryRun = NonNullable<DemoState["deliveryRuns"]>[number];
export type ManualStop = NonNullable<DemoState["manualStops"]>[number];
export type Vehicle = NonNullable<DemoState["vehicles"]>[number];

/**
 * Weight of an order from its quote lines and the product weights (kg per
 * unit). Services are skipped; `missing` lists goods without a weight.
 */
export function orderWeight(state: DemoState, quoteId: string | undefined) {
  const quote = state.quotes.find((quote) => quote.id === quoteId);
  if (!quote) return null;
  let kg = 0;
  const missing: string[] = [];
  for (const line of quote.lines) {
    let product;
    try {
      product = lineProduct(line, state);
    } catch {
      continue;
    }
    if (product.service) continue;
    const perUnit = state.productWeights?.[product.id];
    if (perUnit === undefined) missing.push(product.name);
    else kg += perUnit * line.qty;
  }
  return { kg: Math.round(kg * 10) / 10, missing };
}

/**
 * Load of one stop: the kilograms entered by hand win, otherwise an order's
 * weight computed from its goods (only when every item has a weight).
 */
export function stopLoad(
  state: DemoState,
  run: DeliveryRun,
  stopId: string,
): { kg: number; auto: boolean } | null {
  const entered = run.loads?.[stopId];
  if (entered !== undefined) return { kg: entered, auto: false };
  const order = state.orders.find((order) => order.id === stopId);
  const weight = order ? orderWeight(state, order.quoteId) : null;
  return weight && !weight.missing.length
    ? { kg: weight.kg, auto: true }
    : null;
}

/** Goods that can carry a weight (no services), for the weights list. */
export const weighedProducts = (state: DemoState) =>
  getProducts(state).filter((product) => !product.service);

/** Load of a route (entered or computed per stop) and the vehicle's limit (0 = not set). */
export function runLoad(state: DemoState, run: DeliveryRun) {
  const vehicle = state.vehicles?.find((v) => v.id === run.vehicleId) ?? null;
  const loads = run.stops.map((id) => stopLoad(state, run, id));
  const kg = loads.reduce((sum, load) => sum + (load?.kg ?? 0), 0);
  const capacity = vehicle?.capacityKg ?? 0;
  return {
    vehicle,
    kg: Math.round(kg * 10) / 10,
    capacity,
    over: capacity > 0 && kg > capacity,
    missing: loads.filter((load) => !load).length,
  };
}
/** Other routes on the same day that use the same vehicle. */
export function vehicleClash(state: DemoState, run: DeliveryRun) {
  if (!run.vehicleId) return [];
  return (state.deliveryRuns ?? []).filter(
    (other) =>
      other.id !== run.id &&
      other.date === run.date &&
      other.vehicleId === run.vehicleId,
  );
}
export const manualStopKinds = {
  delivery: "Závoz",
  pickup: "Vyzvednutí",
  other: "Jiná zastávka",
} as const;

/** Calendar date in Prague, YYYY-MM-DD. */
export function pragueDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Prague",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
export function formatRunDate(date: string) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("cs-CZ", {
    weekday: "long",
    day: "numeric",
    month: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Drops run stops that no longer exist: orders taken out of the plan (unless
 * delivered, which stay as history) and unknown ids.
 */
export function normalizeRuns(state: DemoState) {
  const manual = new Set((state.manualStops ?? []).map((stop) => stop.id));
  const planned = new Set(state.routeOrderIds ?? []);
  const keep = (id: string) => {
    if (manual.has(id)) return true;
    const order = state.orders.find((order) => order.id === id);
    return !!order && (planned.has(id) || order.status === "Dokončeno");
  };
  const runs = (state.deliveryRuns ?? []).map((run) => ({
    ...run,
    stops: run.stops.filter(keep),
  }));
  return { ...state, deliveryRuns: runs };
}

export type RunStop =
  | {
      kind: "order";
      id: string;
      order: DemoState["orders"][number];
    }
  | { kind: "manual"; id: string; stop: ManualStop };

export function runStops(state: DemoState, run: DeliveryRun): RunStop[] {
  return run.stops.flatMap((id): RunStop[] => {
    const stop = state.manualStops?.find((stop) => stop.id === id);
    if (stop) return [{ kind: "manual", id, stop }];
    const order = state.orders.find((order) => order.id === id);
    return order ? [{ kind: "order", id, order }] : [];
  });
}
export const runPlace = (stop: RunStop) =>
  stop.kind === "manual" ? stop.stop.place : stop.order.place;
export const runStopDone = (stop: RunStop) =>
  stop.kind === "manual" ? stop.stop.done : stop.order.status === "Dokončeno";

/** Planned orders that are not in any dated run yet. */
export function unscheduledOrderIds(source: DemoState) {
  const state = normalizeRuns(normalizeCaseState(source));
  const scheduled = new Set(state.deliveryRuns.flatMap((run) => run.stops));
  return state.routeOrderIds!.filter((id) => !scheduled.has(id));
}
export function runOfStop(state: DemoState, id: string) {
  return state.deliveryRuns?.find((run) => run.stops.includes(id));
}
export function runLabel(run: DeliveryRun, runs: DeliveryRun[]) {
  if (run.name.trim()) return run.name.trim();
  const sameDay = runs.filter((other) => other.date === run.date);
  return sameDay.length > 1 ? `Trasa ${sameDay.indexOf(run) + 1}` : "Trasa";
}

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/);
const runId = z.string().regex(/^run-[a-zA-Z0-9_-]{1,100}$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const manualInput = manualStopSchema.omit({ done: true });
export const runCommandSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("run-create"),
      runId,
      date,
      name: z.string().max(60),
    })
    .strict(),
  z
    .object({
      kind: z.literal("run-update"),
      runId,
      date,
      name: z.string().max(60),
    })
    .strict(),
  z.object({ kind: z.literal("run-delete"), runId }).strict(),
  z
    .object({
      kind: z.literal("run-assign"),
      orderId: id,
      runId: runId.nullable(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("run-reorder"),
      runId,
      stops: z.array(id).max(100),
      expected: z.array(id).max(100),
    })
    .strict(),
  z
    .object({
      kind: z.literal("run-distance"),
      runId,
      value: z.string().max(30),
    })
    .strict(),
  z.object({ kind: z.literal("stop-save"), runId, stop: manualInput }).strict(),
  z
    .object({
      kind: z.literal("run-crew"),
      runId,
      vehicleId: z
        .string()
        .regex(/^veh-[a-zA-Z0-9_-]{1,100}$/)
        .nullable(),
      driver: z.string().max(120),
      driverPhone: z.string().max(40),
    })
    .strict(),
  z
    .object({
      kind: z.literal("run-load"),
      runId,
      stopId: id,
      value: z.string().max(30),
    })
    .strict(),
  z
    .object({
      kind: z.literal("delivery-weight"),
      productId: z.string().max(120),
      value: z.string().max(30),
    })
    .strict(),
  z
    .object({
      kind: z.literal("run-window"),
      runId,
      stopId: id,
      from: z.string().max(5),
      to: z.string().max(5),
    })
    .strict(),
  z
    .object({
      kind: z.literal("run-notified"),
      runId,
      stopId: id,
      notified: z.boolean(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("run-origin"),
      runId,
      value: z.string().max(200),
    })
    .strict(),
  z
    .object({ kind: z.literal("run-depot"), value: z.string().max(200) })
    .strict(),
  z
    .object({ kind: z.literal("vehicle-save"), vehicle: vehicleSchema })
    .strict(),
  z
    .object({
      kind: z.literal("vehicle-remove"),
      vehicleId: z.string().regex(/^veh-[a-zA-Z0-9_-]{1,100}$/),
    })
    .strict(),
  z
    .object({
      kind: z.literal("stop-remove"),
      stopId: z.string().regex(/^ms-[a-zA-Z0-9_-]{1,100}$/),
    })
    .strict(),
  z
    .object({
      kind: z.literal("stop-done"),
      stopId: z.string().regex(/^ms-[a-zA-Z0-9_-]{1,100}$/),
      done: z.boolean(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("stop-proof"),
      stopId: id,
      receivedBy: z.string().max(120),
      note: z.string().max(500),
      documentIds: z.array(z.uuid()).max(5),
    })
    .strict(),
]);
export type RunCommand = z.infer<typeof runCommandSchema>;
const runCommandKinds = new Set<string>(
  runCommandSchema.options.map((option) => option.shape.kind.value),
);
export const isRunCommand = (command: {
  kind: string;
}): command is RunCommand => runCommandKinds.has(command.kind);

const inTransit = (state: DemoState, ids: string[]) =>
  ids.some(
    (id) =>
      state.orders.find((order) => order.id === id)?.status === "V rozvozu",
  );

export function applyRunCommand(
  source: DemoState,
  input: RunCommand,
  now = new Date().toISOString(),
): DemoState {
  const command = runCommandSchema.parse(input);
  const state = normalizeRuns(normalizeCaseState(source));
  const runs = state.deliveryRuns,
    manual = state.manualStops ?? [];
  const find = (id: string) => {
    const run = runs.find((run) => run.id === id);
    if (!run) throw new Error("Trasa už neexistuje. Obnovte stránku.");
    return run;
  };
  const vehicles = state.vehicles ?? [];
  const done = (next: DemoState) =>
    demoSchema.parse({
      ...next,
      deliveryRuns: runs,
      manualStops: manual,
      ...(next.vehicles || vehicles.length ? { vehicles } : {}),
    });
  switch (command.kind) {
    case "run-create": {
      const existing = runs.find((run) => run.id === command.runId);
      if (existing) {
        if (existing.date !== command.date)
          throw new Error("Trasa s tímto označením už existuje.");
        return done(state);
      }
      if (runs.length >= 300)
        throw new Error("Smažte starší trasy, než založíte další.");
      runs.push({
        id: command.runId,
        date: command.date,
        name: command.name.trim(),
        km: 0,
        stops: [],
      });
      return done(state);
    }
    case "run-update": {
      const run = find(command.runId);
      run.date = command.date;
      run.name = command.name.trim();
      return done(state);
    }
    case "run-delete": {
      const run = find(command.runId);
      const stops = runStops(state, run);
      if (inTransit(state, run.stops))
        throw new Error("Trasu s probíhajícím rozvozem nelze smazat.");
      if (stops.some((stop) => stop.kind === "order" && runStopDone(stop)))
        throw new Error(
          "Trasa obsahuje doručené zakázky a zůstává v historii.",
        );
      runs.splice(runs.indexOf(run), 1);
      const removed = new Set(run.stops);
      return demoSchema.parse({
        ...state,
        deliveryRuns: runs,
        manualStops: manual.filter((stop) => !removed.has(stop.id)),
      });
    }
    case "run-assign": {
      if (!state.routeOrderIds!.includes(command.orderId))
        throw new Error("Zakázka není v plánu rozvozu.");
      if (inTransit(state, [command.orderId]))
        throw new Error("Rozváženou zakázku nelze přesunout do jiné trasy.");
      const target = command.runId ? find(command.runId) : null;
      if (target?.stops.includes(command.orderId)) return done(state);
      if (target && target.stops.length >= 100)
        throw new Error("Trasa má nejvýš 100 zastávek.");
      for (const run of runs)
        run.stops = run.stops.filter((id) => id !== command.orderId);
      target?.stops.push(command.orderId);
      return done(state);
    }
    case "run-reorder": {
      const run = find(command.runId);
      if (
        new Set(command.stops).size !== command.stops.length ||
        command.stops.length !== run.stops.length ||
        command.stops.some((id) => !run.stops.includes(id))
      )
        throw new Error("Pořadí musí obsahovat stejné zastávky právě jednou.");
      if (JSON.stringify(run.stops) === JSON.stringify(command.stops))
        return done(state);
      if (JSON.stringify(run.stops) !== JSON.stringify(command.expected))
        throw new Error("Trasa se změnila. Zkontrolujte aktuální zastávky.");
      if (inTransit(state, run.stops))
        throw new Error("Během rozvozu nelze měnit pořadí zastávek.");
      run.stops = [...command.stops];
      return done(state);
    }
    case "run-distance": {
      try {
        find(command.runId).km = parseCaseNumber(command.value);
      } catch {
        throw new Error(
          "Zadejte vzdálenost od 0 do 1 000 000 km, nejvýše se čtyřmi desetinnými místy.",
        );
      }
      return done(state);
    }
    case "run-crew": {
      const run = find(command.runId);
      if (
        command.vehicleId &&
        !vehicles.some((vehicle) => vehicle.id === command.vehicleId)
      )
        throw new Error("Vozidlo už neexistuje. Obnovte stránku.");
      run.vehicleId = command.vehicleId;
      run.driver = command.driver.trim();
      run.driverPhone = command.driverPhone.trim();
      return done(state);
    }
    case "run-load": {
      const run = find(command.runId);
      if (!run.stops.includes(command.stopId))
        throw new Error("Zastávka už v trase není.");
      const loads = { ...run.loads };
      if (!command.value.trim()) delete loads[command.stopId];
      else {
        let kg: number;
        try {
          kg = parseCaseNumber(command.value);
        } catch {
          throw new Error("Zadejte hmotnost v kg jako nezáporné číslo.");
        }
        if (kg > 100000) throw new Error("Hmotnost je příliš vysoká.");
        loads[command.stopId] = kg;
      }
      run.loads = loads;
      return done(state);
    }
    case "delivery-weight": {
      const product = weighedProducts(state).find(
        (product) => product.id === command.productId,
      );
      if (!product) throw new Error("Zboží už v ceníku není.");
      const weights = { ...state.productWeights };
      if (!command.value.trim()) delete weights[product.id];
      else {
        let kg: number;
        try {
          kg = parseCaseNumber(command.value);
        } catch {
          throw new Error("Zadejte hmotnost v kg jako nezáporné číslo.");
        }
        if (kg > 100000) throw new Error("Hmotnost je příliš vysoká.");
        weights[product.id] = kg;
      }
      return done({ ...state, productWeights: weights });
    }
    case "run-window": {
      const run = find(command.runId);
      if (!run.stops.includes(command.stopId))
        throw new Error("Zastávka už v trase není.");
      const windows = { ...run.windows };
      const from = command.from.trim(),
        to = command.to.trim();
      if (!from && !to) delete windows[command.stopId];
      else {
        const time = /^([01]\d|2[0-3]):[0-5]\d$/;
        if (!time.test(from) || !time.test(to))
          throw new Error("Zadejte čas od i do ve tvaru 9:00.");
        if (from >= to) throw new Error("Čas „do“ musí být po čase „od“.");
        windows[command.stopId] = { from, to };
      }
      run.windows = windows;
      return done(state);
    }
    case "run-notified": {
      const run = find(command.runId);
      if (!run.stops.includes(command.stopId))
        throw new Error("Zastávka už v trase není.");
      const notified = { ...run.notified };
      if (command.notified) notified[command.stopId] = now;
      else delete notified[command.stopId];
      run.notified = notified;
      return done(state);
    }
    case "run-origin": {
      const run = find(command.runId);
      const value = command.value.trim();
      if (value && value !== companyDepot(state)) run.origin = value;
      else delete run.origin;
      return done(state);
    }
    case "run-depot": {
      const value = command.value.trim();
      const next = { ...state };
      if (value && value !== deliveryOrigin) next.deliveryDepot = value;
      else delete next.deliveryDepot;
      return done(next);
    }
    case "vehicle-save": {
      const vehicle = vehicleSchema.parse(command.vehicle);
      const existing = vehicles.find((item) => item.id === vehicle.id);
      if (existing) Object.assign(existing, vehicle);
      else {
        if (vehicles.length >= 50) throw new Error("Nejvýš 50 vozidel.");
        vehicles.push(vehicle);
      }
      return done(state);
    }
    case "vehicle-remove": {
      const index = vehicles.findIndex((item) => item.id === command.vehicleId);
      if (index < 0) return done(state);
      vehicles.splice(index, 1);
      for (const run of runs)
        if (run.vehicleId === command.vehicleId) run.vehicleId = null;
      return done(state);
    }
    case "stop-save": {
      const run = find(command.runId);
      const existing = manual.find((stop) => stop.id === command.stop.id);
      if (existing?.done) throw new Error("Hotovou zastávku už nelze upravit.");
      const stop = manualStopSchema.parse({
        ...command.stop,
        done: false,
      });
      if (existing) {
        Object.assign(existing, stop);
        if (!run.stops.includes(stop.id)) {
          for (const other of runs)
            other.stops = other.stops.filter((id) => id !== stop.id);
          run.stops.push(stop.id);
        }
      } else {
        if (run.stops.length >= 100)
          throw new Error("Trasa má nejvýš 100 zastávek.");
        manual.push(stop);
        run.stops.push(stop.id);
      }
      return done(state);
    }
    case "stop-remove": {
      const stop = manual.find((stop) => stop.id === command.stopId);
      if (!stop) return done(state);
      if (stop.done)
        throw new Error("Hotová zastávka zůstává v historii trasy.");
      for (const run of runs)
        run.stops = run.stops.filter((id) => id !== stop.id);
      manual.splice(manual.indexOf(stop), 1);
      return done(state);
    }
    case "stop-done": {
      const stop = manual.find((stop) => stop.id === command.stopId);
      if (!stop) throw new Error("Zastávka už neexistuje. Obnovte stránku.");
      stop.done = command.done;
      return done(state);
    }
    case "stop-proof": {
      const finished =
        manual.some((stop) => stop.id === command.stopId && stop.done) ||
        state.orders.some(
          (order) =>
            order.id === command.stopId && order.status === "Dokončeno",
        );
      if (!finished)
        throw new Error("Potvrzení lze doplnit jen u doručené zastávky.");
      const receivedBy = command.receivedBy.trim(),
        note = command.note.trim(),
        documentIds = [...new Set(command.documentIds)];
      const proofs = { ...state.deliveryProofs };
      if (!receivedBy && !note && !documentIds.length)
        delete proofs[command.stopId];
      else proofs[command.stopId] = { receivedBy, note, at: now, documentIds };
      return done({ ...state, deliveryProofs: proofs });
    }
  }
}

/** "9:00" / "9" / "09.00" → "09:00"; empty stays empty; anything else is returned as typed. */
export function normalizeTime(value: string) {
  const match = value.trim().match(/^(\d{1,2})(?:[:.](\d{2}))?$/);
  if (!match) return value.trim();
  return `${match[1].padStart(2, "0")}:${match[2] ?? "00"}`;
}
/** Stops whose time window starts before the previous stop's window ends can't follow route order. */
export function windowConflicts(run: DeliveryRun) {
  const conflicts: string[] = [];
  let latestStart = "";
  for (const id of run.stops) {
    const window = run.windows?.[id];
    if (!window) continue;
    if (latestStart && window.to <= latestStart) conflicts.push(id);
    if (window.from > latestStart) latestStart = window.from;
  }
  return conflicts;
}

/** Where the company's routes start by default (Settings → Rozvozy), else the demo yard. */
export const companyDepot = (state: DemoState) =>
  state.deliveryDepot?.trim() || deliveryOrigin;
/** Departure point of one route: its own, else the company default. */
export const runOrigin = (state: DemoState, run: DeliveryRun) =>
  run.origin?.trim() || companyDepot(state);
