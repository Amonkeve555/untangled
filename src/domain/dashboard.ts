import {
  isHandled,
  isInquiry,
  isRealMail,
  isUnread,
  mailPriorities,
  mailPriority,
  senderParts,
  type MailPriority,
} from "./mail-flags";
import { waitingConversations } from "./conversations";
import { plainSubject, receivedTime } from "./mail-thread";
import { offerStatus } from "./offer";
import Decimal from "decimal.js";
import { formatMoney, quoteNet } from "./totals";
export { formatMoney, quoteNet };
import { caseHref, normalizeCaseState, orderHref } from "@/demo/case-adapter";
import { inboxHref } from "./inbox";
import {
  normalizeRuns,
  pragueDate,
  runLabel,
  runLoad,
  runStopDone,
  runStops,
  vehicleClash,
  windowConflicts,
} from "./delivery-runs";
import {
  DUE_SOON_DAYS,
  daysSince,
  dueInfo,
  nextStep,
  quoteAge,
  shortDate,
  type DueInfo,
} from "./next-step";
import type { DemoState } from "@/demo/schema";
import { invoiceState, orderNet, ordersToInvoice, sumValues } from "./billing";
export const stages = [
  ["Poptávky", "#ff692e"],
  ["Kalkulace", "#be6836"],
  ["Nabídky", "#816655"],
  ["Čeká na sklad", "#cb8e30"],
  ["Připraveno", "#76746a"],
  ["V rozvozu", "#4d6a73"],
  ["Dokončeno", "#367557"],
] as const;
export type Stage = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export interface PipelineRow {
  id: string;
  customer: string;
  subject: string;
  stage: Stage;
  net: string | null;
  href: string;
  meta: string;
  /** The order behind this row, when one exists. */
  orderId?: string;
}
export const sumNet = (rows: PipelineRow[]) =>
  rows.reduce((net, row) => net.plus(row.net ?? 0), new Decimal(0)).toString();
/** Legacy assistant category numbers map only to current React routes. */
export function destinationForTab(tab: number): string {
  return (
    (
      {
        0: "/",
        1: inboxHref(),
        2: "/orders",
        3: "/inventory",
        4: "/purchases",
        5: "/deliveries",
        6: "/settings/suppliers",
        8: "/settings",
        9: "/cases?section=calculation",
        10: "/cases",
        11: "/?view=pipeline",
      } as Record<number, string>
    )[tab] ?? "/"
  );
}
export function pipelineRows(source: DemoState): PipelineRow[] {
  return normalizedRows(normalizeCaseState(source));
}
/** Rows of a state that already went through `normalizeCaseState`. */
function normalizedRows(state: DemoState): PipelineRow[] {
  const rows: PipelineRow[] = [];
  const orderStage = (status: DemoState["orders"][number]["status"]): Stage =>
    ({
      Přijato: 1,
      "Čeká na sklad": 3,
      Připraveno: 4,
      "V rozvozu": 5,
      Dokončeno: 6,
    })[status] as Stage;
  state.mails.forEach((mail, i) => {
    if (
      isInquiry(mail) &&
      // Settled on the phone without a calculation: nothing is left to do.
      !isHandled(mail) &&
      !state.quotes.some((q) =>
        q.mailId ? q.mailId === mail.id : q.mail === i,
      )
    )
      rows.push({
        id: `E-${i + 1}`,
        customer: senderParts(mail.from).name,
        subject: mail.subject,
        stage: 0,
        net: null,
        href: inboxHref(mail.id),
        meta: mail.provider,
      });
  });
  state.quotes.forEach((quote) => {
    const order = state.orders.find((o) => o.quoteId === quote.id);
    rows.push({
      id: quote.id,
      customer: quote.customer,
      subject: quote.subject,
      stage: order
        ? orderStage(order.status)
        : quote.state === "Koncept"
          ? 1
          : 2,
      // An empty calculation has no price yet, which is not the same as zero.
      net: quote.lines.length ? quoteNet(quote) : null,
      href: caseHref(quote.id),
      meta: quote.place || "Bez místa",
      ...(order ? { orderId: order.id! } : {}),
    });
  });
  state.orders.forEach((order) => {
    if (!order.quoteId || !state.quotes.some((q) => q.id === order.quoteId))
      rows.push({
        id: order.number ?? order.id!,
        customer: order.customer || "Neznámý zákazník",
        subject: order.name,
        stage: orderStage(order.status),
        net: orderNet(state, order),
        href: orderHref(state, order.id!),
        meta: order.place || "Bez místa",
        orderId: order.id!,
      });
  });
  return rows;
}
export function dashboardSummary(state: DemoState) {
  const rows = pipelineRows(state);
  return {
    pending: waitingConversations(state).length,
    active: rows.filter((row) => row.stage < 6).length,
    lowStock: state.stock.filter((product) => product.qty < product.min).length,
    stops: (state.routeOrderIds ?? state.route).length,
    stages: stages.map((_, i) => rows.filter((row) => row.stage === i).length),
  };
}
export function filterPipeline(
  rows: PipelineRow[],
  stage: string,
  query: string,
) {
  const needle = query.toLocaleLowerCase("cs").trim();
  return rows.filter(
    (row) =>
      (stage === "all" || row.stage === Number(stage)) &&
      (!needle ||
        [row.id, row.customer, row.subject, row.meta].some((v) =>
          v.toLocaleLowerCase("cs").includes(needle),
        )),
  );
}

/** Rows a dashboard list shows before it links to the full screen. */
export const DASHBOARD_LIST_LIMIT = 5;

type Mail = DemoState["mails"][number];
/** A conversation waiting for someone. */
export interface AttentionMail {
  /** Its newest unanswered message; the inbox shows the rest around it. */
  id: string;
  subject: string;
  sender: string;
  initials: string;
  provider: string;
  /** Messages in the conversation since the last answer. */
  count: number;
  /** The strongest priority given to any of them. */
  priority: MailPriority | null;
  unread: boolean;
  /** Marked as an inquiry by a person; fictional samples carry no mark. */
  inquiry: boolean;
  /** A fictional sample, which the demo treats as an inquiry. */
  sample: boolean;
  /** Calculation made from the conversation. */
  quoteId: string | null;
  /** Calendar days since the oldest unanswered message; null for samples without a date. */
  days: number | null;
  href: string;
}
/** An inquiry waiting this many days moves ahead of newer unread mail. */
export const INQUIRY_WAITING_DAYS = 2;
const markedInquiry = (mail: Mail) =>
  (mail as { inquiry?: unknown }).inquiry === true;
const mailAge = (mail: Mail, today: string) =>
  daysSince((mail as { receivedAt?: unknown }).receivedAt, today);
/**
 * Lower is more urgent: high priority, an inquiry waiting for days, unread,
 * normal priority, the rest, low priority.
 */
function mailUrgency({ priority, unread, inquiry, days }: AttentionMail) {
  if (priority === "high") return 0;
  if (priority === "low") return unread ? 2 : 5;
  if (inquiry && (days ?? 0) >= INQUIRY_WAITING_DAYS) return 1;
  if (unread) return 2;
  return priority === "normal" ? 3 : 4;
}
const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((word) => word.match(/[\p{L}\p{N}]/u)?.[0] ?? "")
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toLocaleUpperCase("cs");
/**
 * Conversations waiting for someone, one row each, most urgent first. The one with the
 * newest message wins a tie (among waiting inquiries the one waiting longest does) and
 * the stored order breaks the rest, so fictional samples keep their order.
 */
export function attentionMails(
  state: DemoState,
  today = pragueDate(),
): AttentionMail[] {
  return waitingConversations(state)
    .map(({ mails, messages, quoteId, index }) => {
      const newest = mails.at(-1)!;
      const sender = senderParts(newest.from).name;
      const row: AttentionMail = {
        id: newest.id,
        subject: plainSubject(newest.subject),
        sender,
        initials: initials(sender),
        provider: newest.provider,
        count: messages,
        priority:
          mailPriorities.find((priority) =>
            mails.some((mail) => mailPriority(mail) === priority),
          ) ?? null,
        unread: mails.some(isUnread),
        inquiry: mails.some(markedInquiry),
        sample: !isRealMail(newest),
        quoteId,
        days: mailAge(mails[0], today),
        href: inboxHref(newest.id),
      };
      const rank = mailUrgency(row);
      return {
        row,
        rank,
        // Among waiting inquiries the longest wait leads, elsewhere the latest news.
        order: rank === 1 ? receivedTime(mails[0]) : -receivedTime(newest),
        index,
      };
    })
    .sort((a, b) => a.rank - b.rank || a.order - b.order || a.index - b.index)
    .map(({ row }) => row);
}

export interface CaseStep {
  id: string;
  customer: string;
  subject: string;
  stage: Stage;
  net: string | null;
  href: string;
  /** What happens next, in the words of the workspace. */
  step: string;
  /** Nothing to do right now: the customer, the stock or the road decides. */
  waiting: boolean;
  /** Delivery deadline of the order, when one is set. */
  due: DueInfo | null;
  /** Days a sent quotation has been without an answer. */
  quoteDays: number | null;
}
/**
 * The next step of every case past the inquiry (inquiries are handled from the
 * inbox) until it is delivered and invoiced. Cases with a passed or close deadline
 * come first, then steps a person can take, then waiting ones.
 */
export function caseSteps(source: DemoState, today = pragueDate()): CaseStep[] {
  const state = normalizeRuns(normalizeCaseState(source));
  const quotes = new Map(state.quotes.map((quote) => [quote.id, quote]));
  const orders = new Map(state.orders.map((order) => [order.id!, order]));
  return normalizedRows(state)
    .filter(
      (row) =>
        row.stage > 0 &&
        (row.stage < 6 ||
          (!!row.orderId && invoiceState(orders.get(row.orderId)!) === "due")),
    )
    .map((row, index) => {
      const quote = quotes.get(row.id);
      const order = row.orderId ? orders.get(row.orderId) : undefined;
      const due = dueInfo(order, today);
      return {
        row,
        index,
        due,
        step: nextStep(state, { quote, order }, today),
        quoteDays: quote && !order ? quoteAge(quote, today) : null,
        urgent: due && due.days <= DUE_SOON_DAYS ? due.days : Infinity,
      };
    })
    .sort(
      (a, b) =>
        (a.urgent === b.urgent ? 0 : a.urgent - b.urgent) ||
        a.step.rank - b.step.rank ||
        (a.due?.days ?? Infinity) - (b.due?.days ?? Infinity) ||
        a.index - b.index,
    )
    .map(({ row, step, due, quoteDays }) => ({
      id: row.id,
      customer: row.customer,
      subject: row.subject,
      stage: row.stage,
      net: row.net,
      href: row.href,
      step: step.label,
      waiting: step.waiting,
      due,
      quoteDays,
    }));
}
/** Money and deadlines on top of the dashboard; every figure links to the list behind it. */
export function dashboardFigures(source: DemoState, today = pragueDate()) {
  const state = normalizeCaseState(source);
  const open = state.orders.filter((order) => order.status !== "Dokončeno");
  // Offers the customer has and did not confirm yet; approved ones nobody sent stay out.
  const offers = state.quotes.filter(
    (quote) => offerStatus(quote) === "Nabídka odeslána",
  );
  const deadlines = open
    .flatMap((order) => dueInfo(order, today) ?? [])
    .sort((a, b) => a.days - b.days);
  const { count, net, unpriced } = ordersToInvoice(state);
  return {
    work: sumValues(open.map((order) => orderNet(state, order))),
    offers: {
      ...sumValues(offers.map(quoteNet)),
      /** The longest wait for an answer in days. */
      days: Math.max(0, ...offers.map((quote) => quoteAge(quote, today) ?? 0)),
    },
    deadlines: {
      late: deadlines.filter((due) => due.days < 0).length,
      soon: deadlines.filter(
        (due) => due.days >= 0 && due.days <= DUE_SOON_DAYS,
      ).length,
      next: deadlines.find((due) => due.days >= 0)?.date ?? null,
    },
    invoices: { count, net, unpriced },
  };
}

const kilograms = (value: number) => `${value.toLocaleString("cs-CZ")} kg`;
/**
 * Problems on today's unfinished routes, computed by the delivery planner's own
 * rules. Expects a state normalized by `normalizeRuns(normalizeCaseState(state))`.
 */
export function routeWarnings(state: DemoState, today = pragueDate()) {
  const all = state.deliveryRuns ?? [];
  const clashes = new Set<string>();
  return all
    .filter(
      (run) =>
        run.date === today &&
        run.stops.length > 0 &&
        !runStops(state, run).every(runStopDone),
    )
    .flatMap((run) => {
      const label = run.name || runLabel(run, all);
      const load = runLoad(state, run);
      const messages: string[] = [];
      if (load.over)
        messages.push(
          `${label}: ${load.vehicle!.name} veze ${kilograms(load.kg)}, unese ${kilograms(load.capacity)}`,
        );
      if (load.capacity > 0 && load.missing)
        messages.push(
          `${label}: hmotnost chybí u ${load.missing} z ${run.stops.length} zastávek`,
        );
      if (vehicleClash(state, run).length && !clashes.has(run.vehicleId!)) {
        clashes.add(run.vehicleId!);
        messages.push(
          `${load.vehicle?.name ?? "Stejné auto"} je dnes na více trasách`,
        );
      }
      const conflicts = windowConflicts(run).length;
      if (conflicts)
        messages.push(
          `${label}: časy zastávek na sebe nevycházejí (${conflicts}×)`,
        );
      return messages;
    });
}

/** Stock, delivery and purchasing figures behind the dashboard's operations strip. */
export function operationsSummary(source: DemoState, today = pragueDate()) {
  const state = normalizeRuns(normalizeCaseState(source));
  const runs = state.deliveryRuns.filter((run) => run.stops.length);
  const runsToday = runs
    .filter((run) => run.date === today)
    .map((run) => {
      const stops = runStops(state, run);
      return {
        id: run.id,
        label: run.name || runLabel(run, state.deliveryRuns),
        driver: run.driver ?? "",
        stops: stops.length,
        done: stops.filter(runStopDone).length,
      };
    });
  const upcoming = runs
    .filter((run) => run.date > today)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  const scheduled = new Set(state.deliveryRuns.flatMap((run) => run.stops));
  const open = state.purchases.filter((purchase) => !purchase.received);
  return {
    lowStock: state.stock
      .filter((product) => product.qty < product.min)
      .map((product) => product.name),
    delivery: {
      planned: state.routeOrderIds!.length,
      unscheduled: state.routeOrderIds!.filter((id) => !scheduled.has(id))
        .length,
      today: {
        runs: runsToday.length,
        stops: runsToday.reduce((sum, run) => sum + run.stops, 0),
        done: runsToday.reduce((sum, run) => sum + run.done, 0),
        /** Routes somebody still drives today. */
        open: runsToday.filter((run) => run.done < run.stops),
      },
      next: upcoming
        ? {
            date: upcoming.date,
            label: shortDate(upcoming.date),
            stops: runs
              .filter((run) => run.date === upcoming.date)
              .reduce((count, run) => count + run.stops.length, 0),
          }
        : null,
    },
    warnings: routeWarnings(state, today),
    purchases: {
      proposed: open.filter((purchase) => !purchase.approved).length,
      awaitingReceipt: open.filter((purchase) => purchase.approved).length,
    },
  };
}
