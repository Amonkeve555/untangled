import type { DemoQuote, DemoState } from "@/demo/schema";
import {
  isAnswered,
  isHandled,
  needsAttention,
  reopenMail,
  replySentAt,
} from "./mail-flags";
import { mailThread, receivedTime, threadKey } from "./mail-thread";
import { offerSent } from "./offer";

type Mail = DemoState["mails"][number];

/** One conversation that waits for someone. */
/**
 * The calculation a message belongs to: its own, else one made from another message of the
 * conversation that the customer has not confirmed yet. After the confirmation a new message
 * may ask for something else, so it can start its own calculation.
 */
export function conversationQuote(state: DemoState, mailId: string) {
  const source = (quote: DemoQuote) =>
    quote.mailId ?? state.mails[quote.mail]?.id;
  const thread = new Set(mailThread(state, mailId).map((mail) => mail.id));
  return (
    state.quotes.find((quote) => source(quote) === mailId) ??
    state.quotes.findLast(
      (quote) =>
        quote.state !== "Zakázka potvrzena" && thread.has(source(quote)),
    ) ??
    null
  );
}

export interface WaitingConversation {
  /** Messages that need someone, oldest first. */
  mails: Mail[];
  /** Everything the customer wrote since the last answer, read or not. */
  messages: number;
  /** The newest calculation made from the conversation. */
  quoteId: string | null;
  /** Position of its first message in the stored order. */
  index: number;
}

/**
 * Settles every message the conversation has now, or takes that back. Only the mark
 * changes, so an unread message put back is unread again.
 */
export function setConversationHandled(
  state: DemoState,
  mailId: string,
  handled: boolean,
  now = new Date(),
): DemoState {
  const ids = new Set(mailThread(state, mailId).map((mail) => mail.id));
  if (!ids.size)
    throw new Error("Zpráva už není dostupná. Obnovte seznam e-mailů.");
  return {
    ...state,
    mails: state.mails.map((mail) => {
      if (!ids.has(mail.id) || isHandled(mail) === handled) return mail;
      if (!handled) return reopenMail(mail);
      return isAnswered(mail)
        ? mail
        : { ...mail, handledAt: now.toISOString() };
    }),
  };
}

const time = (value: string | null | undefined) => Date.parse(value ?? "") || 0;

/**
 * When either side last wrote or spoke about the offer, in milliseconds; 0 when no record
 * has a time (samples). An answer of the customer counts, so nobody chases someone who has
 * just written.
 */
export function lastContact(state: DemoState, quote: DemoQuote) {
  const sent = offerSent(quote);
  const mailId = quote.mailId ?? state.mails[quote.mail]?.id ?? "";
  return Math.max(
    0,
    time(sent?.at),
    time(sent?.reminders?.at(-1)?.at),
    ...mailThread(state, mailId).flatMap((mail) => [
      receivedTime(mail),
      time(replySentAt(mail)),
    ]),
  );
}

/**
 * Conversations with unanswered messages. An answer (a sent reply, an offer that left or its
 * reminder) covers everything the customer wrote before it, so three messages of one customer
 * are one piece of work and one reply finishes it.
 */
export function waitingConversations(state: DemoState): WaitingConversation[] {
  const threads = new Map<
    string,
    WaitingConversation & { answeredAt: number }
  >();
  const threadOf = new Map<string, string>();
  state.mails.forEach((mail, index) => {
    const key = threadKey(mail);
    const thread = threads.get(key) ?? {
      mails: [],
      messages: 0,
      quoteId: null,
      index,
      answeredAt: 0,
    };
    thread.mails.push(mail);
    if (isAnswered(mail))
      thread.answeredAt = Math.max(thread.answeredAt, time(replySentAt(mail)));
    threads.set(key, thread);
    threadOf.set(mail.id, key);
  });
  for (const quote of state.quotes) {
    const thread = threads.get(threadOf.get(quote.mailId ?? "") ?? "");
    if (!thread) continue;
    thread.quoteId = quote.id;
    for (const offer of quote.offers ?? [])
      thread.answeredAt = Math.max(
        thread.answeredAt,
        time(offer.at),
        time(offer.reminders?.at(-1)?.at),
      );
  }
  return [...threads.values()].flatMap(
    ({ mails, quoteId, index, answeredAt }) => {
      const unanswered = mails.filter(
        (mail) =>
          !isAnswered(mail) &&
          !isHandled(mail) &&
          (!answeredAt || receivedTime(mail) > answeredAt),
      );
      const waiting = unanswered
        .filter(needsAttention)
        .sort((a, b) => receivedTime(a) - receivedTime(b));
      return waiting.length
        ? [{ mails: waiting, messages: unanswered.length, quoteId, index }]
        : [];
    },
  );
}
