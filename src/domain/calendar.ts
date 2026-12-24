import { normalizeCaseState, orderHref, caseHref } from "@/demo/case-adapter";
import type { DemoState } from "@/demo/schema";
import { pragueDate, shiftDate } from "./dates";
import { deliveriesHref } from "./deliveries";
import {
  normalizeRuns,
  runLabel,
  runOfStop,
  runStopDone,
  runStops,
} from "./delivery-runs";
import { dueInfo, shortDate, type DueInfo } from "./next-step";
import { offerSent, offerStatus } from "./offer";

export interface CalendarRun {
  id: string;
  label: string;
  driver: string;
  vehicle: string;
  stops: number;
  done: number;
  href: string;
}
export interface CalendarOrder {
  id: string;
  title: string;
  customer: string;
  href: string;
  /** Null when the order is delivered or has no deadline. */
  due: DueInfo | null;
  /** Where the delivery stands, in words. */
  delivery: string;
  /** The delivery does not meet the deadline, or nobody planned it yet. */
  warn: boolean;
  done: boolean;
}
export interface CalendarDay {
  date: string;
  runs: CalendarRun[];
  deadlines: CalendarOrder[];
  /** Offers waiting for an answer whose validity ends that day. */
  offers: { id: string; customer: string; href: string }[];
}

/** Monday of the week with the given date. */
export function mondayOf(date: string) {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return shiftDate(date, -((day + 6) % 7));
}
/** ISO week number, the one people use when they say “52. týden”. */
export function weekNumber(date: string) {
  const thursday = shiftDate(mondayOf(date), 3);
  const firstThursday = shiftDate(mondayOf(`${thursday.slice(0, 4)}-01-04`), 3);
  return (
    Math.round(
      (Date.parse(thursday) - Date.parse(firstThursday)) / (7 * 86_400_000),
    ) + 1
  );
}

/**
 * One week of deadlines and dated routes. Everything is derived from the orders and the
 * delivery plan; the calendar itself stores nothing.
 */
export function calendarWeek(
  source: DemoState,
  date: string,
  today = pragueDate(),
) {
  const state = normalizeRuns(normalizeCaseState(source));
  const monday = mondayOf(date);
  const orders = state.orders.map((order) => {
    const run = runOfStop(state, order.id!);
    const done = order.status === "Dokončeno";
    const late = !!run && !!order.dueDate && run.date > order.dueDate;
    const entry: CalendarOrder = {
      id: order.id!,
      title: order.name,
      customer: order.customer,
      href: orderHref(state, order.id!),
      due: dueInfo(order, today),
      delivery: done
        ? "Doručeno"
        : run
          ? `Rozvoz ${late ? "až " : ""}${shortDate(run.date)}`
          : "Bez rozvozu",
      warn: !done && (late || !run),
      done,
    };
    return { date: order.dueDate, planned: !!run, entry };
  });
  const days = Array.from({ length: 7 }, (_, index): CalendarDay => {
    const date = shiftDate(monday, index);
    return {
      date,
      runs: state.deliveryRuns
        .filter((run) => run.date === date)
        .map((run) => {
          const stops = runStops(state, run);
          return {
            id: run.id,
            label: runLabel(run, state.deliveryRuns),
            driver: run.driver ?? "",
            vehicle:
              state.vehicles?.find(({ id }) => id === run.vehicleId)?.name ??
              "",
            stops: stops.length,
            done: stops.filter(runStopDone).length,
            href: `${deliveriesHref()}?day=${date}&run=${encodeURIComponent(run.id)}`,
          };
        }),
      deadlines: orders
        .filter((order) => order.date === date)
        .map(({ entry }) => entry),
      offers: state.quotes
        .filter(
          (quote) =>
            offerStatus(quote) === "Nabídka odeslána" &&
            offerSent(quote)?.validUntil === date,
        )
        .map((quote) => ({
          id: quote.id,
          customer: quote.customer,
          href: caseHref(quote.id, "calculation"),
        })),
    };
  });
  const open = orders.filter(({ entry }) => !entry.done);
  return {
    monday,
    days,
    /** Unfinished orders whose deadline passed before this week. */
    overdue: open
      .filter((order) => order.date && order.date < monday)
      .sort((a, b) => a.date!.localeCompare(b.date!))
      .map(({ entry }) => entry),
    /** Unfinished orders the calendar cannot place: no deadline and no route. */
    undated: open
      .filter((order) => !order.date && !order.planned)
      .map(({ entry }) => entry),
  };
}
