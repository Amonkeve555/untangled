import {
  isInquiry,
  isRealMail,
  isUnread,
  mailPriority,
  needsAttention,
  senderParts,
  type MailPriority,
} from "./mail-flags";
import Decimal from "decimal.js";
import { caseTotals } from "./cases";
import {
  caseHref,
  normalizeCaseState,
  orderHref,
  orderIsPlanned,
} from "@/demo/case-adapter";
import { inboxHref } from "./inbox";
import {
  normalizeRuns,
  pragueDate,
  runOfStop,
  runStopDone,
  runStops,
} from "./delivery-runs";
import type { DemoQuote, DemoState } from "@/demo/schema";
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
export function formatMoney(value: Decimal.Value) {
  const [whole, fraction] = new Decimal(value)
    .toFixed(2, Decimal.ROUND_HALF_UP)
    .split(".");
  const decimals = fraction.replace(/0+$/, "");
  return (
    whole.replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0") +
    (decimals ? "," + decimals : "") +
    " Kč"
  );
}
export const quoteNet = (quote: DemoQuote) =>
  new Decimal(caseTotals(quote).net).toString();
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
      net: quoteNet(quote),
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
        net: null,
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
    pending: state.mails.filter(needsAttention).length,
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
export interface AttentionMail {
  id: string;
  subject: string;
  sender: string;
  initials: string;
  provider: string;
  priority: MailPriority | null;
  unread: boolean;
  /** Marked as an inquiry by a person; fictional samples carry no mark. */
  inquiry: boolean;
  /** A fictional sample, which the demo treats as an inquiry. */
  sample: boolean;
  href: string;
}
/** Lower is more urgent: high priority, unread, normal priority, the rest, low priority. */
function mailUrgency(mail: Mail) {
  const priority = mailPriority(mail);
  if (priority === "high") return 0;
  if (isUnread(mail)) return 1;
  if (priority === "normal") return 2;
  return priority === "low" ? 4 : 3;
}
const receivedTime = (mail: Mail) => {
  const value = (mail as { receivedAt?: unknown }).receivedAt;
  return typeof value === "string" ? Date.parse(value) || 0 : 0;
};
const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((word) => word.match(/[\p{L}\p{N}]/u)?.[0] ?? "")
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toLocaleUpperCase("cs");
/**
 * Messages waiting for someone, most urgent first. Newer mail wins a tie and
 * the stored order breaks the rest, so fictional samples keep their order.
 */
export function attentionMails(state: DemoState): AttentionMail[] {
  return state.mails
    .map((mail, index) => ({ mail, index }))
    .filter(({ mail }) => needsAttention(mail))
    .sort(
      (a, b) =>
        mailUrgency(a.mail) - mailUrgency(b.mail) ||
        receivedTime(b.mail) - receivedTime(a.mail) ||
        a.index - b.index,
    )
    .map(({ mail }) => {
      const sender = senderParts(mail.from).name;
      return {
        id: mail.id,
        subject: mail.subject,
        sender,
        initials: initials(sender),
        provider: mail.provider,
        priority: mailPriority(mail),
        unread: isUnread(mail),
        inquiry: (mail as { inquiry?: unknown }).inquiry === true,
        sample: !isRealMail(mail),
        href: inboxHref(mail.id),
      };
    });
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
}
const shortDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("cs-CZ", {
    day: "numeric",
    month: "numeric",
    timeZone: "UTC",
  });
/**
 * The next step of every open case past the inquiry (inquiries are handled
 * from the inbox). Steps a person can take come first, waiting ones follow.
 */
export function caseSteps(source: DemoState, today = pragueDate()): CaseStep[] {
  const state = normalizeRuns(normalizeCaseState(source));
  const next = (row: PipelineRow): [number, string, boolean] | null => {
    if (row.stage === 1)
      return row.orderId
        ? [5, "Připravit zakázku", false]
        : [4, "Dokončit kalkulaci", false];
    if (row.stage === 2) return [9, "Čeká na potvrzení zákazníka", true];
    if (row.stage === 3) return [3, "Zajistit materiál", false];
    if (row.stage === 5) return [6, "Na cestě k zákazníkovi", true];
    if (row.stage !== 4) return null;
    if (!row.orderId || !orderIsPlanned(state, row.orderId))
      return [0, "Naplánovat rozvoz", false];
    const run = runOfStop(state, row.orderId);
    if (!run) return [2, "Zařadit do trasy", false];
    if (run.date < today) return [1, "Rozvoz po termínu", false];
    return run.date === today
      ? [7, "Rozvoz dnes", true]
      : [8, `Rozvoz ${shortDate(run.date)}`, true];
  };
  return normalizedRows(state)
    .flatMap((row, index) => {
      const step = next(row);
      return step ? [{ row, index, step }] : [];
    })
    .sort((a, b) => a.step[0] - b.step[0] || a.index - b.index)
    .map(({ row, step }) => ({
      id: row.id,
      customer: row.customer,
      subject: row.subject,
      stage: row.stage,
      net: row.net,
      href: row.href,
      step: step[1],
      waiting: step[2],
    }));
}
/** Net value of open priced cases; unpriced records stay out, as in the pipeline. */
export function openCaseValue(steps: CaseStep[]) {
  const priced = steps.filter((step) => step.net !== null);
  return priced.length
    ? priced
        .reduce((net, step) => net.plus(step.net!), new Decimal(0))
        .toString()
    : null;
}

/** Stock, delivery and purchasing figures behind the dashboard's operations strip. */
export function operationsSummary(source: DemoState, today = pragueDate()) {
  const state = normalizeRuns(normalizeCaseState(source));
  const runs = state.deliveryRuns.filter((run) => run.stops.length);
  const stopsToday = runs
    .filter((run) => run.date === today)
    .flatMap((run) => runStops(state, run));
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
        runs: runs.filter((run) => run.date === today).length,
        stops: stopsToday.length,
        done: stopsToday.filter(runStopDone).length,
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
    purchases: {
      proposed: open.filter((purchase) => !purchase.approved).length,
      awaitingReceipt: open.filter((purchase) => purchase.approved).length,
    },
  };
}
