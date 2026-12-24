import Decimal from "decimal.js";
import { normalizeCaseState } from "@/demo/case-adapter";
import type { DemoQuote, DemoState } from "@/demo/schema";
import { orderNet } from "./billing";
import { waitingConversations } from "./conversations";
import { caseSteps, pipelineRows } from "./dashboard";
import {
  isHandled,
  isInquiry,
  isWrittenInquiry,
  replySentAt,
  senderParts,
} from "./mail-flags";
import { inquiryPhone } from "./inquiries";
import { replyAddress } from "./mail-sync";
import { plainSubject, receivedTime, threadKey } from "./mail-thread";
import { offerStatus } from "./offer";

type Mail = DemoState["mails"][number];
type Order = DemoState["orders"][number];

export interface CustomerConversation {
  /** Newest message; the link into the inbox. */
  mailId: string;
  subject: string;
  messages: number;
  /** Last message or reply in milliseconds, 0 when unknown. */
  at: number;
  state: "waiting" | "settled" | "none";
}
export interface Customer {
  /** One of the customer's records (`findCustomer`), so the address never gets into a link. */
  id: string;
  name: string;
  email: string | null;
  phone: string;
  /** Last place of delivery. */
  place: string;
  conversations: CustomerConversation[];
  /** Newest first. */
  quotes: DemoQuote[];
  orders: Order[];
  /** Offers the customer has and did not confirm yet. */
  openOffers: number;
  openOrders: number;
  /** Confirmed work in CZK without VAT; orders without a price add nothing. */
  net: string;
  /** Last known contact in milliseconds, 0 when no record has a time (samples). */
  lastAt: number;
}

const time = (value: unknown) =>
  typeof value === "string" ? Date.parse(value) || 0 : 0;
const nameKey = (name: string) =>
  name.trim().replace(/\s+/g, " ").toLocaleLowerCase("cs");
const latest = (times: number[]) => Math.max(0, ...times);

/**
 * Everyone with an inquiry, a calculation or an order, put together from those records; the
 * view stores nothing. Records join through explicit links (calculation → its message →
 * e-mail address). A record without an address joins an address only when exactly one uses
 * the same name, otherwise it stays on its own (docs/CUSTOMERS.md).
 */
export function customers(source: DemoState): Customer[] {
  const state = normalizeCaseState(source);
  const groups = new Map<
    string,
    {
      mails: Mail[];
      quotes: DemoQuote[];
      orders: Order[];
      email: string | null;
    }
  >();
  const group = (key: string, email: string | null = null) => {
    const found = groups.get(key) ?? {
      mails: [],
      quotes: [],
      orders: [],
      email,
    };
    groups.set(key, found);
    return found;
  };
  const addressesOf = new Map<string, Set<string>>();
  const remember = (name: string, address: string) => {
    const key = nameKey(name);
    if (key)
      addressesOf.set(key, (addressesOf.get(key) ?? new Set()).add(address));
  };
  /** The group of a name: its only known address, else the name itself. */
  const byName = (name: string) => {
    const [address, another] = addressesOf.get(nameKey(name)) ?? [];
    return address && !another
      ? group(address, address)
      : group(`name:${nameKey(name)}`);
  };
  const address = (mail: Mail) => replyAddress(mail)?.toLowerCase() ?? null;
  const mails = new Map(state.mails.map((mail) => [mail.id!, mail]));
  const quoted = new Set(state.quotes.map((quote) => quote.mailId));

  // Addresses first, so records without one find them regardless of their order.
  for (const mail of state.mails) {
    const from = address(mail);
    if (!from || !(isInquiry(mail) || quoted.has(mail.id))) continue;
    group(from, from);
    remember(senderParts(mail.from).name, from);
  }
  for (const quote of state.quotes) {
    const from = address(mails.get(quote.mailId!)!);
    if (from) remember(quote.customer, from);
  }
  for (const mail of state.mails) {
    const from = address(mail);
    // Someone who only wrote, and nobody marked it as an inquiry, is not a customer.
    if (from) groups.get(from)?.mails.push(mail);
    else if (isInquiry(mail) || quoted.has(mail.id))
      byName(senderParts(mail.from).name).mails.push(mail);
  }
  const ofQuote = new Map<string, ReturnType<typeof group>>();
  for (const quote of state.quotes) {
    const from = address(mails.get(quote.mailId!)!);
    const found = from ? group(from, from) : byName(quote.customer);
    found.quotes.unshift(quote);
    ofQuote.set(quote.id, found);
  }
  for (const order of state.orders) {
    const found =
      ofQuote.get(order.quoteId ?? "") ??
      (nameKey(order.customer) ? byName(order.customer) : null);
    found?.orders.unshift(order);
  }

  const waiting = new Set(
    waitingConversations(state).map(({ mails }) => threadKey(mails[0])),
  );
  return [...groups.values()]
    .filter(
      ({ mails, quotes, orders }) =>
        mails.length + quotes.length + orders.length,
    )
    .map(({ mails, quotes, orders, email }) => {
      const threads = new Map<string, Mail[]>();
      for (const mail of mails) {
        if (isWrittenInquiry(mail)) continue;
        const key = threadKey(mail);
        threads.set(key, [...(threads.get(key) ?? []), mail]);
      }
      const conversations = [...threads]
        .map(([key, thread]): CustomerConversation => {
          const newest = thread.reduce((a, b) =>
            receivedTime(b) >= receivedTime(a) ? b : a,
          );
          return {
            mailId: newest.id!,
            subject: plainSubject(newest.subject),
            messages: thread.length,
            at: latest(
              thread.flatMap((mail) => [
                receivedTime(mail),
                time(replySentAt(mail)),
              ]),
            ),
            state: waiting.has(key)
              ? "waiting"
              : thread.some((mail) => mail.sent || isHandled(mail))
                ? "settled"
                : "none",
          };
        })
        .sort((a, b) => b.at - a.at);
      const written = mails.filter(isWrittenInquiry).reverse();
      const names = [
        ...quotes.map((quote) => quote.customer),
        ...orders.map((order) => order.customer),
        ...mails.map((mail) => senderParts(mail.from).name),
      ];
      return {
        id: quotes.at(-1)?.id ?? orders.at(-1)?.id ?? mails[0].id!,
        name: names.find((name) => name.trim()) ?? "Bez jména",
        email,
        phone: written.map(inquiryPhone).find(Boolean) ?? "",
        place:
          [...quotes, ...orders].map(({ place }) => place).find(Boolean) ?? "",
        conversations,
        quotes,
        orders,
        openOffers: quotes.filter(
          (quote) => offerStatus(quote) === "Nabídka odeslána",
        ).length,
        openOrders: orders.filter((order) => order.status !== "Dokončeno")
          .length,
        net: orders
          .reduce(
            (sum, order) => sum.plus(orderNet(state, order) ?? 0),
            new Decimal(0),
          )
          .toString(),
        lastAt: latest([
          ...conversations.map(({ at }) => at),
          ...written.map(receivedTime),
          ...quotes.flatMap((quote) => [
            ...(quote.approvedRevisions ?? []).map((item) =>
              time(item.approvedAt),
            ),
            ...(quote.offers ?? []).flatMap((offer) => [
              time(offer.at),
              ...(offer.reminders ?? []).map(({ at }) => time(at)),
            ]),
          ]),
          ...orders.map((order) => time(order.invoice?.date)),
        ]),
      };
    })
    .sort((a, b) => b.lastAt - a.lastAt || a.name.localeCompare(b.name, "cs"));
}

/** Calculations and orders of a customer, newest first, with the next step of open ones. */
export function customerWork(source: DemoState, customer: Customer) {
  const state = normalizeCaseState(source);
  const steps = new Map(caseSteps(source).map((step) => [step.id, step]));
  const orders = new Map(
    customer.orders.map((order) => [order.number ?? order.id!, order]),
  );
  const quotes = new Map(customer.quotes.map((quote) => [quote.id, quote]));
  return pipelineRows(state)
    .filter((row) => quotes.has(row.id) || orders.has(row.id))
    .reverse()
    .map((row) => {
      const quote = quotes.get(row.id);
      const order = quote
        ? customer.orders.find((item) => item.quoteId === quote.id)
        : orders.get(row.id);
      return {
        id: row.id,
        title: row.subject,
        href: row.href,
        net: row.net,
        state: order?.status ?? (quote ? offerStatus(quote) : ""),
        step: steps.get(row.id) ?? null,
      };
    });
}

/** The customer a record belongs to; any of its records works as a link. */
export const findCustomer = (list: Customer[], recordId: string) =>
  list.find(
    ({ id, quotes, orders, conversations }) =>
      id === recordId ||
      quotes.some((quote) => quote.id === recordId) ||
      orders.some((order) => order.id === recordId) ||
      conversations.some(({ mailId }) => mailId === recordId),
  ) ?? null;

export const customersHref = (recordId?: string) =>
  recordId ? `/customers/${encodeURIComponent(recordId)}` : "/customers";

/** Lower case without diacritics, so "dvorak" finds "Dvořák". */
const fold = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export function searchCustomers(list: Customer[], query: string) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return list.filter((customer) => {
    const text = fold(
      [
        customer.name,
        customer.email,
        customer.phone,
        customer.phone.replace(/\s/g, ""),
        customer.place,
        ...customer.quotes.flatMap(({ id, subject }) => [id, subject]),
        ...customer.orders.flatMap(({ number, name }) => [number, name]),
      ].join(" "),
    );
    return words.every((word) => text.includes(word));
  });
}
