import type { DemoState } from "@/demo/schema";
import { isAnswered, needsAttention, replySentAt } from "./mail-flags";
import { receivedTime, threadKey } from "./mail-thread";

type Mail = DemoState["mails"][number];

/** One conversation that waits for someone. */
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

const time = (value: string | null) => Date.parse(value ?? "") || 0;
/**
 * Conversations with unanswered messages. An answer (a sent reply or an offer that left)
 * covers everything the customer wrote before it, so three messages of one customer are one
 * piece of work and one reply finishes it.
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
      thread.answeredAt = Math.max(thread.answeredAt, time(offer.at));
  }
  return [...threads.values()].flatMap(
    ({ mails, quoteId, index, answeredAt }) => {
      const unanswered = mails.filter(
        (mail) =>
          !isAnswered(mail) && (!answeredAt || receivedTime(mail) > answeredAt),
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
