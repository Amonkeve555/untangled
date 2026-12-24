import fixtures from "./fixtures.json";
import { type z } from "zod";
import { supplyProductSchema, type DemoQuote, type DemoState } from "./schema";

const productIds = [
  "larch-decking",
  "kvh-120-160",
  "osb-18",
  "spruce-panelling",
  "screw-pack",
  "delivery",
];
export const demoProducts = fixtures.catalog.map((product, index) => ({
  ...product,
  id: productIds[index],
  legacyIndex: index,
}));
export function getProducts(
  state?: DemoState,
): (z.infer<typeof supplyProductSchema> & { legacyIndex: number })[] {
  return (state?.products ?? demoProducts).map((product) => ({
    ...product,
    legacyIndex: demoProducts.findIndex((item) => item.id === product.id),
  }));
}
/** False for a company with its own catalog, where the sample goods do not exist. */
export function hasSampleCatalog(state: DemoState) {
  return getProducts(state).some((product) => product.legacyIndex >= 0);
}
export function productById(id: string, state?: DemoState) {
  const product = getProducts(state).find((product) => product.id === id);
  if (!product) throw new Error("Položka není v ceníku.");
  return product;
}
export function lineProduct(
  line: DemoQuote["lines"][number],
  state?: DemoState,
) {
  const product = getProducts(state).find((product) =>
    line.productId !== undefined
      ? product.id === line.productId
      : product.legacyIndex === line.pid,
  );
  if (!product) throw new Error("Položka nabídky už není v ceníku.");
  return product;
}
/** Canonical line reference: fixtures by legacy position, added goods by id. */
export function lineReference(product: { id: string; legacyIndex: number }) {
  return product.legacyIndex >= 0
    ? { pid: product.legacyIndex }
    : { productId: product.id };
}
const assignIds = <T extends { id?: string }>(items: T[], prefix: string) => {
  const used = new Set(items.map((item) => item.id).filter(Boolean));
  let next = 1;
  return items.map((item) => {
    if (item.id) return item;
    while (used.has(`${prefix}-${next}`)) next++;
    const id = `${prefix}-${next++}`;
    used.add(id);
    return { ...item, id };
  });
};
/** Positional fields are retained only for unmigrated modules. React commands use persistent IDs. */
export function normalizeCaseState(source: DemoState): DemoState {
  const state = structuredClone(source);
  state.quotes = state.quotes.map((quote) => {
    const linkedMailIndex = quote.mailId
      ? state.mails.findIndex((mail) => mail.id === quote.mailId)
      : quote.mail;
    if (linkedMailIndex < 0)
      throw new Error("Zdrojová zpráva už není dostupná.");
    const used = new Set(quote.lines.map((line) => line.id).filter(Boolean));
    let next = quote.lineSequence ?? 1;
    for (const existing of used) {
      const suffix = existing!.startsWith(`${quote.id}-line-`)
        ? Number(existing!.slice(`${quote.id}-line-`.length))
        : 0;
      if (Number.isSafeInteger(suffix)) next = Math.max(next, suffix + 1);
    }
    const lines = quote.lines.map((line) => {
      if (line.id) return line;
      while (used.has(`${quote.id}-line-${next}`)) next++;
      const id = `${quote.id}-line-${next++}`;
      used.add(id);
      return { ...line, id };
    });
    return {
      ...quote,
      mail: linkedMailIndex,
      mailId: state.mails[linkedMailIndex].id,
      lines,
      lineSequence: next,
      notes: quote.notes ?? "",
      events: quote.events ?? [],
      docs: quote.docs ?? [],
      version: quote.version ?? 1,
    };
  });
  state.orders = assignIds(state.orders, "demo-order").map((order) => ({
    ...order,
    number:
      order.number ??
      (/^demo-order-[0-9]+$/.test(order.id!)
        ? `Z-${1041 + Number(order.id!.slice(11))}`
        : undefined),
  }));
  state.purchases = assignIds(state.purchases, "demo-purchase");
  setRouteOrderIds(
    state,
    state.routeOrderIds ?? [
      ...new Set(state.route.map((index) => state.orders[index].id!)),
    ],
  );
  pruneDeliveryRuns(state);
  return state;
}
export function caseRecord(source: DemoState, id: string) {
  const state = normalizeCaseState(source);
  const quote = state.quotes.find((quote) => quote.id === id);
  if (!quote) return null;
  return {
    state,
    quote,
    mail: state.mails.find((mail) => mail.id === quote.mailId)!,
    order: state.orders.find((order) => order.quoteId === id),
    purchases: state.purchases.filter((purchase) => purchase.quoteId === id),
  };
}
export function orderIsPlanned(state: DemoState, id: string) {
  return state.routeOrderIds
    ? state.routeOrderIds.includes(id)
    : state.route.some((index) => state.orders[index]?.id === id);
}
export function changeRoute(state: DemoState, id: string, planned: boolean) {
  const index = state.orders.findIndex((order) => order.id === id);
  if (index < 0) throw new Error("Zakázka není dostupná.");
  const ids = (
    state.routeOrderIds ?? state.route.map((item) => state.orders[item].id!)
  ).filter((item) => item !== id);
  if (planned) ids.push(id);
  setRouteOrderIds(state, ids);
}
export const caseHref = (id: string, section = "overview") =>
  `/cases/${encodeURIComponent(id)}${section === "overview" ? "" : `?section=${encodeURIComponent(section)}`}`;

/** Keep numeric route indexes only as a projection for remaining legacy modules. */
export function setRouteOrderIds(state: DemoState, ids: string[]) {
  const indexes = ids.map((id) =>
    state.orders.findIndex((order) => order.id === id),
  );
  if (indexes.some((index) => index < 0) || new Set(ids).size !== ids.length)
    throw new Error("Plán obsahuje neplatnou zakázku.");
  state.routeOrderIds = [...ids];
  state.route = indexes;
}
export function orderHref(state: DemoState, id: string) {
  const order = state.orders.find((order) => order.id === id);
  return order?.quoteId &&
    state.quotes.some((quote) => quote.id === order.quoteId)
    ? caseHref(order.quoteId, "delivery")
    : `/orders/${encodeURIComponent(id)}`;
}

/** Orders taken out of the plan leave their dated run; delivered ones stay as history. */
export function pruneDeliveryRuns(state: DemoState) {
  if (!state.deliveryRuns) return state;
  const manual = new Set((state.manualStops ?? []).map((stop) => stop.id));
  const planned = new Set(state.routeOrderIds ?? []);
  const vehicles = new Set((state.vehicles ?? []).map((vehicle) => vehicle.id));
  state.deliveryRuns = state.deliveryRuns.map((source) => {
    const run = {
      ...source,
      stops: source.stops.filter(
        (id) =>
          manual.has(id) ||
          planned.has(id) ||
          state.orders.some(
            (order) => order.id === id && order.status === "Dokončeno",
          ),
      ),
    };
    if (run.loads)
      run.loads = Object.fromEntries(
        Object.entries(run.loads).filter(([id]) => run.stops.includes(id)),
      );
    if (run.windows)
      run.windows = Object.fromEntries(
        Object.entries(run.windows).filter(([id]) => run.stops.includes(id)),
      );
    if (run.notified)
      run.notified = Object.fromEntries(
        Object.entries(run.notified).filter(([id]) => run.stops.includes(id)),
      );
    if (run.vehicleId && !vehicles.has(run.vehicleId)) run.vehicleId = null;
    return run;
  });
  if (state.deliveryProofs) {
    // A proof belongs to a finished stop; it goes when the stop is reopened or removed.
    const done = (id: string) =>
      (state.manualStops ?? []).some((stop) => stop.id === id && stop.done) ||
      state.orders.some(
        (order) => order.id === id && order.status === "Dokončeno",
      );
    state.deliveryProofs = Object.fromEntries(
      Object.entries(state.deliveryProofs).filter(([id]) => done(id)),
    );
  }
  return state;
}
