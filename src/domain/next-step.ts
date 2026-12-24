import { orderIsPlanned } from "@/demo/case-adapter";
import type { DemoQuote, DemoState } from "@/demo/schema";
import { invoiceState } from "./billing";
import { lastContact } from "./conversations";
import { runOfStop } from "./delivery-runs";
import { isRealOffer, offerSent } from "./offer";

/** A sent quotation without an answer turns into a reminder after this many days. */
export const QUOTE_REMINDER_DAYS = 5;
/** Deadlines this close (or past) move a case to the top of the dashboard. */
export const DUE_SOON_DAYS = 2;

type Order = DemoState["orders"][number];
const pragueDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Prague",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const dayNumber = (date: string) =>
  Math.round(Date.parse(`${date}T12:00:00Z`) / 86_400_000);
/** Whole calendar days from `from` to `to` (YYYY-MM-DD); negative when `to` is earlier. */
export const daysBetween = (from: string, to: string) =>
  dayNumber(to) - dayNumber(from);
/** Calendar days in Prague since a stored timestamp, or null when it is unknown or in the future. */
export function daysSince(timestamp: unknown, today: string) {
  const time = typeof timestamp === "string" ? Date.parse(timestamp) : NaN;
  if (Number.isNaN(time)) return null;
  const days = daysBetween(pragueDay.format(new Date(time)), today);
  return days < 0 ? null : days;
}
/** Czech plural of days: 1 den, 2–4 dny, 5+ dní. */
export const dayCount = (days: number) =>
  `${days} ${days === 1 ? "den" : days >= 2 && days <= 4 ? "dny" : "dní"}`;
export const shortDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("cs-CZ", {
    day: "numeric",
    month: "numeric",
    timeZone: "UTC",
  });

/** Days since the customer got the current offer; approving a sample stands for sending it. */
export function quoteAge(quote: DemoQuote, today: string) {
  if (quote.state !== "Nabídka odeslána") return null;
  if (isRealOffer(quote)) return daysSince(offerSent(quote)?.at, today);
  const revision = quote.approvedRevisions?.find(
    (item) => item.version === (quote.version ?? 1),
  );
  return daysSince(revision?.approvedAt, today);
}

/** The offer waits and nobody has written for long enough, see `lastContact`. */
export function reminderDue(state: DemoState, quote: DemoQuote, today: string) {
  const long = (days: number | null) => (days ?? 0) >= QUOTE_REMINDER_DAYS;
  // The conversation is read only for the few offers that are old enough.
  if (!long(quoteAge(quote, today))) return false;
  const contact = lastContact(state, quote);
  return !contact || long(daysSince(new Date(contact).toISOString(), today));
}

export interface DueInfo {
  date: string;
  /** Days left; negative when the deadline has passed. */
  days: number;
  label: string;
  tone: "late" | "soon" | "later";
}
/** The delivery deadline of an unfinished order, in words. */
export function dueInfo(
  order: Order | undefined,
  today: string,
): DueInfo | null {
  if (!order?.dueDate || order.status === "Dokončeno") return null;
  const days = daysBetween(today, order.dueDate);
  return {
    date: order.dueDate,
    days,
    label:
      days < 0
        ? `Po termínu ${dayCount(-days)}`
        : days === 0
          ? "Termín dnes"
          : `Termín ${shortDate(order.dueDate)}`,
    tone: days <= 0 ? "late" : days <= DUE_SOON_DAYS ? "soon" : "later",
  };
}

export interface NextStep {
  label: string;
  /** Nothing to do right now: the customer, the stock or the road decides. */
  waiting: boolean;
  /** Section of the case detail where the step happens. */
  section: "calculation" | "purchasing" | "delivery" | "documents";
  /** Lower comes first on the dashboard. */
  rank: number;
}
/**
 * The one next step of a case, shared by the dashboard and both order details.
 * Expects a state normalized by `normalizeRuns(normalizeCaseState(state))`.
 */
export function nextStep(
  state: DemoState,
  { quote, order }: { quote?: DemoQuote; order?: Order },
  today: string,
): NextStep {
  const step = (
    rank: number,
    label: string,
    section: NextStep["section"],
    waiting = false,
  ): NextStep => ({ rank, label, section, waiting });
  if (!order) {
    if (quote?.state !== "Nabídka odeslána")
      return step(6, "Dokončit kalkulaci", "calculation");
    // Approved prices do not help a customer who has not seen them yet.
    if (isRealOffer(quote) && !offerSent(quote))
      return step(5, "Odeslat nabídku", "calculation");
    return reminderDue(state, quote, today)
      ? step(5, "Připomenout nabídku", "calculation")
      : step(12, "Čeká na potvrzení zákazníka", "calculation", true);
  }
  // Work that is done and not invoiced is the easiest money to forget.
  if (invoiceState(order) === "due")
    return step(8, "Vyfakturovat", "documents");
  if (order.status === "Dokončeno")
    return step(13, "Zobrazit dokumenty", "documents", true);
  if (order.status === "V rozvozu")
    return step(9, "Na cestě k zákazníkovi", "delivery", true);
  if (order.status === "Přijato")
    return step(7, "Připravit zakázku", "purchasing");
  if (order.status === "Čeká na sklad")
    return step(4, "Zajistit materiál", "purchasing");
  if (!orderIsPlanned(state, order.id!))
    return step(0, "Naplánovat rozvoz", "delivery");
  const run = runOfStop(state, order.id!);
  if (!run) return step(3, "Zařadit do trasy", "delivery");
  if (run.date < today) return step(1, "Přeplánovat rozvoz", "delivery");
  if (order.dueDate && run.date > order.dueDate)
    return step(2, "Rozvoz až po termínu", "delivery");
  return run.date === today
    ? step(10, "Rozvoz dnes", "delivery", true)
    : step(11, `Rozvoz ${shortDate(run.date)}`, "delivery", true);
}
