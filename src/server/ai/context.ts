import type { DemoState } from "@/demo/schema";
import fixtures from "@/demo/fixtures.json";
import {
  attentionMails,
  caseSteps,
  operationsSummary,
} from "@/domain/dashboard";
import { invoiceState, orderNet } from "@/domain/billing";
import { pragueDate } from "@/domain/delivery-runs";
import { inboxMails } from "@/domain/inbox";
import { isAnswered } from "@/domain/mail-flags";
import { offerStatus } from "@/domain/offer";

/** Upper bound for the serialized company context sent to the provider. */
export const MAX_CONTEXT_CHARS = 24_000;
const clip = (value: unknown, max = 300) => {
  const text = typeof value === "string" ? value : String(value ?? "");
  return text.length > max ? text.slice(0, max) + "…" : text;
};

/**
 * Builds the read-only company context for hosted AI from the already
 * authorized, tenant-scoped workspace. Deliberately excluded: supplier
 * contacts (personal data), private documents, internal approvals, mailbox
 * account metadata and anything resembling credentials.
 */
export function workspaceContext(state: DemoState, today = pragueDate()) {
  const products = new Map(
    (state.products ?? []).map((product) => [product.id, product]),
  );
  const lineLabel = (line: DemoState["quotes"][number]["lines"][number]) => {
    const product =
      line.productId !== undefined
        ? products.get(line.productId)
        : fixtures.catalog[line.pid ?? -1];
    return {
      goods: product ? clip(product.name, 120) : "neznámé zboží",
      unit: product?.unit,
      qty: line.qty,
      price: line.price,
    };
  };
  const operations = operationsSummary(state, today);
  const context = {
    // The dashboard's own ordering: what a person should handle first.
    today: {
      date: today,
      mailToHandle: attentionMails(state, today)
        .slice(0, 10)
        .map((mail) => ({
          id: mail.id,
          from: clip(mail.sender, 120),
          subject: clip(mail.subject, 160),
          priority: mail.priority ?? undefined,
          unread: mail.unread,
          inquiry: mail.inquiry,
          messages: mail.count,
          quoteId: mail.quoteId ?? undefined,
          waitingDays: mail.days ?? undefined,
        })),
      nextSteps: caseSteps(state, today)
        .slice(0, 10)
        .map((step) => ({
          id: step.id,
          customer: clip(step.customer, 120),
          subject: clip(step.subject, 160),
          step: step.step,
          waiting: step.waiting,
          deadline: step.due?.date,
        })),
      deliveries: operations.delivery.today,
      routeWarnings: operations.warnings.slice(0, 10).map((w) => clip(w, 200)),
    },
    quotes: state.quotes.slice(-60).map((quote) => ({
      id: quote.id,
      customer: clip(quote.customer, 120),
      subject: clip(quote.subject, 160),
      place: clip(quote.place, 160),
      state: offerStatus(quote),
      lines: quote.lines.slice(0, 20).map(lineLabel),
    })),
    orders: state.orders.slice(-60).map((order) => ({
      id: order.id,
      name: clip(order.name, 160),
      customer: clip(order.customer, 120),
      place: clip(order.place, 160),
      number: order.number,
      status: order.status,
      quoteId: order.quoteId,
      deadline: order.dueDate,
      netPriceCzk: orderNet(state, order) ?? undefined,
      // "due": delivered and waiting for an invoice.
      invoice: invoiceState(order),
    })),
    stock: state.stock.slice(0, 200).map((item) => ({
      name: clip(item.name, 120),
      qty: item.qty,
      min: item.min,
      unit: item.unit,
    })),
    purchases: state.purchases.slice(-60).map((purchase) => ({
      name: clip(purchase.name, 120),
      qty: clip(purchase.qty, 40),
      supplier: clip(purchase.supplier, 120),
      approved: purchase.approved,
      received: purchase.received ?? false,
    })),
    suppliers: (state.suppliers ?? []).slice(0, 100).map((supplier) => ({
      name: clip(supplier.name, 120),
      focus: clip(supplier.focus, 160),
    })),
    mails: inboxMails(state)
      .slice(-30)
      .map((mail) => ({
        id: mail.id,
        from: clip(mail.from, 120),
        subject: clip(mail.subject, 160),
        body: clip(mail.body, 400),
        answered: isAnswered(mail),
      })),
    deliveryStops: state.routeOrderIds?.length ?? state.route.length,
    deliveryKm: state.km,
  };
  let text = JSON.stringify(context);
  // Keep the newest records when trimming; never send an unbounded payload.
  while (text.length > MAX_CONTEXT_CHARS) {
    const longest = (
      ["mails", "quotes", "orders", "purchases", "stock", "suppliers"] as const
    ).reduce((a, b) => (context[a].length >= context[b].length ? a : b));
    if (!context[longest].length) break;
    context[longest].shift();
    text = JSON.stringify(context);
  }
  return text.slice(0, MAX_CONTEXT_CHARS);
}

/** The last few conversation turns, bounded, for follow-up questions. */
export function recentTurns(state: DemoState, max = 6) {
  return state.chat.slice(-max).flatMap((turn) => [
    { role: "user" as const, content: clip(turn.q, 1000) },
    { role: "assistant" as const, content: clip(turn.a, 1500) },
  ]);
}
