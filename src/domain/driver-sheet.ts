import type { DemoState } from "@/demo/schema";
import { lineProduct, normalizeCaseState } from "@/demo/case-adapter";
import {
  formatRunDate,
  normalizeRuns,
  runLabel,
  runLoad,
  runOrigin,
  runStops,
  stopLoad,
  type DeliveryRun,
} from "./delivery-runs";

const kindLabels = {
  delivery: "Ruční závoz",
  pickup: "Vyzvednutí",
  other: "Jiná zastávka",
} as const;

export type SheetStop = {
  id: string;
  kind: string;
  title: string;
  place: string;
  contact: string;
  phone: string;
  note: string;
  reference: string;
  goods: { name: string; qty: number; unit: string }[];
  kg: number | null;
  done: boolean;
  navigateUrl: string;
  proof: NonNullable<DemoState["deliveryProofs"]>[string] | null;
  /** Agreed time window, e.g. "9:00–11:00", or "". */
  window: string;
};

/** Mapy.com search link for one address; opens the app on a phone. */
export const mapySearchUrl = (place: string) =>
  `https://mapy.com/fnc/v1/search?${new URLSearchParams({ query: place })}`;

/** Czech phone text to a tel: link target, or null when it has no digits. */
export function telHref(phone: string) {
  const compact = phone.replace(/[^\d+]/g, "");
  return /\d{3,}/.test(compact) ? `tel:${compact}` : null;
}

/** What the driver loads and hands over; work and transport of the offer are not goods. */
function orderGoods(state: DemoState, quoteId: string | undefined) {
  const quote = state.quotes.find((quote) => quote.id === quoteId);
  return (quote?.lines ?? []).flatMap((line) => {
    try {
      const product = lineProduct(line, state);
      return product.service
        ? []
        : [{ name: product.name, qty: line.qty, unit: product.unit }];
    } catch {
      return [];
    }
  });
}

/** Everything a driver needs for one dated route, in driving order. */
export function driverSheet(source: DemoState, runId: string) {
  const state = normalizeRuns(normalizeCaseState(source));
  const runs: DeliveryRun[] = state.deliveryRuns ?? [];
  const run = runs.find((run) => run.id === runId);
  if (!run) return null;
  const load = runLoad(state, run);
  const stops = runStops(state, run).map((stop): SheetStop => {
    const kg = stopLoad(state, run, stop.id)?.kg ?? null;
    const slot = run.windows?.[stop.id];
    const window = slot
      ? `${slot.from.replace(/^0(\d)/, "$1")}–${slot.to.replace(/^0(\d)/, "$1")}`
      : "";
    if (stop.kind === "manual")
      return {
        id: stop.id,
        kind: kindLabels[stop.stop.kind],
        title: stop.stop.title,
        place: stop.stop.place,
        contact: stop.stop.contact,
        phone: stop.stop.phone,
        note: stop.stop.note,
        reference: "",
        goods: [],
        kg,
        done: stop.stop.done,
        navigateUrl: mapySearchUrl(stop.stop.place),
        proof: state.deliveryProofs?.[stop.id] ?? null,
        window,
      };
    const order = stop.order;
    return {
      id: stop.id,
      kind: "Zakázka",
      title: order.customer,
      place: order.place,
      contact: "",
      phone: "",
      note: order.name,
      reference: [order.number, order.quoteId].filter(Boolean).join(" · "),
      goods: orderGoods(state, order.quoteId),
      kg,
      done: order.status === "Dokončeno",
      navigateUrl: mapySearchUrl(order.place),
      proof: state.deliveryProofs?.[stop.id] ?? null,
      window,
    };
  });
  return {
    run,
    title: runLabel(run, runs),
    date: formatRunDate(run.date),
    origin: runOrigin(state, run),
    vehicle: load.vehicle,
    driver: run.driver?.trim() ?? "",
    driverPhone: run.driverPhone?.trim() ?? "",
    km: run.km,
    kg: load.kg,
    missingLoads: load.missing,
    stops,
  };
}
export type DriverSheet = NonNullable<ReturnType<typeof driverSheet>>;

/** Delivery note (dodací list) for one order: goods without prices, plus the proof if any. */
export function deliveryNote(source: DemoState, orderId: string) {
  const state = normalizeRuns(normalizeCaseState(source));
  const order = state.orders.find((order) => order.id === orderId);
  if (!order) return null;
  const run = (state.deliveryRuns ?? []).find((run) =>
    run.stops.includes(orderId),
  );
  return {
    orderId,
    number: order.number ?? "",
    quoteId: order.quoteId ?? "",
    name: order.name,
    customer: order.customer,
    place: order.place,
    status: order.status,
    date: run ? formatRunDate(run.date) : "",
    goods: orderGoods(state, order.quoteId),
    kg: run?.loads?.[orderId] ?? null,
    proof: state.deliveryProofs?.[orderId] ?? null,
  };
}
export type DeliveryNote = NonNullable<ReturnType<typeof deliveryNote>>;
