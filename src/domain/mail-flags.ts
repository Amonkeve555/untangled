import type { DemoState } from "@/demo/schema";

/** Personal triage marks on a message. They change nothing outside Business Hub. */
export const mailPriorities = ["high", "normal", "low"] as const;
export type MailPriority = (typeof mailPriorities)[number];
export const priorityLabels: Record<MailPriority, string> = {
  high: "Vysoká",
  normal: "Střední",
  low: "Nízká",
};

type Mail = DemoState["mails"][number];

/**
 * Settled without a reply, for example on the phone. The mark belongs to the message, so
 * whatever the customer writes later waits again (`setConversationHandled`).
 */
export function isHandled(mail: Mail) {
  return typeof (mail as { handledAt?: unknown }).handledAt === "string";
}

/** The message without the settled mark: someone wants to handle it again. */
export function reopenMail(mail: Mail): Mail {
  const open: Mail & { handledAt?: unknown } = { ...mail };
  delete open.handledAt;
  return open;
}

/** New mail from a connected mailbox starts unread; samples, settled and older mail count as read. */
export function isUnread(mail: Mail) {
  return (mail as { read?: unknown }).read === false && !isHandled(mail);
}

export function mailPriority(mail: Mail): MailPriority | null {
  const value = (mail as { priority?: unknown }).priority;
  return mailPriorities.includes(value as MailPriority)
    ? (value as MailPriority)
    : null;
}

function updateMail(
  state: DemoState,
  id: string,
  change: (mail: Mail) => Mail,
): DemoState {
  if (!state.mails.some((mail) => mail.id === id))
    throw new Error("Zpráva nebyla nalezena.");
  return {
    ...state,
    mails: state.mails.map((mail) => (mail.id === id ? change(mail) : mail)),
  };
}

export function markMailRead(state: DemoState, id: string, read: boolean) {
  return updateMail(state, id, (mail) => ({
    ...(read ? mail : reopenMail(mail)),
    read,
  }));
}

export function setMailPriority(
  state: DemoState,
  id: string,
  priority: MailPriority | null,
) {
  return updateMail(state, id, (mail) => {
    if (priority) return { ...reopenMail(mail), priority };
    const next: Mail & { priority?: MailPriority } = { ...mail };
    delete next.priority;
    return next;
  });
}

/** Messages to handle, most urgent first; the original order breaks ties. */
export function todoMails(mails: Mail[]) {
  const rank = (mail: Mail) => mailPriorities.indexOf(mailPriority(mail)!);
  return mails
    .filter((mail) => mailPriority(mail) && !isHandled(mail))
    .sort((a, b) => rank(a) - rank(b));
}

export const isRealMailId = (id: string | undefined) =>
  !!id?.startsWith("imap-");
/** Mail read from a connected mailbox (as opposed to fictional samples). */
export const isRealMail = (mail: Mail) => isRealMailId(mail.id);
/**
 * An inquiry a person wrote down after a call or a visit (src/domain/inquiries.ts). It is
 * kept with the messages, so calculations have one kind of source, but no mailbox has it.
 */
export const isWrittenInquiry = (mail: Pick<Mail, "id">) =>
  /^(demo-)?manual-/.test(mail.id ?? "");
/** Work for a real customer, received or written down, as opposed to the fictional samples. */
export const isLiveId = (id: string | undefined) =>
  isRealMailId(id) || !!id?.startsWith("manual-");

/**
 * Not every real e-mail is an inquiry: it enters the pipeline only once someone marks it
 * (or creates a calculation from it). Fictional samples keep their original behavior.
 */
export function isInquiry(mail: Mail) {
  const value = (mail as { inquiry?: unknown }).inquiry;
  return typeof value === "boolean" ? value : !isRealMail(mail);
}

export function setMailInquiry(state: DemoState, id: string, inquiry: boolean) {
  return updateMail(state, id, (mail) => ({ ...mail, inquiry }));
}

/** When the reply left the connected mailbox; only a confirmed send records it. */
export function replySentAt(mail: Mail) {
  const value = (mail as { sentAt?: unknown }).sentAt;
  return typeof value === "string" ? value : null;
}

/**
 * A sample counts as answered once its reply is approved. Real mail only after the reply
 * was really sent: an approval flag without a send time means nobody wrote back.
 */
export function isAnswered(mail: Mail) {
  return !!mail.sent && (!isRealMail(mail) || replySentAt(mail) !== null);
}

/** Waiting for someone: unanswered samples; real mail when unread, an inquiry or marked to handle. */
export function needsAttention(mail: Mail) {
  if (isAnswered(mail) || isHandled(mail) || isWrittenInquiry(mail))
    return false;
  return isRealMail(mail)
    ? isUnread(mail) || isInquiry(mail) || mailPriority(mail) !== null
    : true;
}

/** Splits "Name <address>" for display; the stored text stays as received. */
export function senderParts(from: string) {
  const match = from.match(/^\s*"?([^"<]*?)"?\s*<([^<>\s]+@[^<>\s]+)>\s*$/);
  if (match)
    return {
      name: match[1].trim() || match[2],
      address: match[2] as string | null,
    };
  return from.includes("@") && !from.includes(" ")
    ? { name: from, address: from as string | null }
    : { name: from, address: null as string | null };
}

/** List filters; "all" (or a missing value) does not filter. */
export type MailFilters = {
  priority?: "all" | MailPriority | "none";
  read?: "all" | "unread" | "read";
  /** Done = a reply was sent, or the message was settled without one. */
  handled?: "all" | "open" | "done";
  inquiry?: "all" | "yes" | "no";
  /** Free text matched against the subject and the sender (name or address). */
  search?: string;
};
/** Lower case without diacritics, so "smutny" finds "Smutný". */
const fold = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export function filterMails<T extends Mail>(mails: T[], filters: MailFilters) {
  const words = fold(filters.search ?? "")
    .split(/\s+/)
    .filter(Boolean);
  return mails.filter((mail) => {
    if (words.length) {
      const haystack = fold(`${mail.subject} ${mail.from}`);
      if (!words.every((word) => haystack.includes(word))) return false;
    }
    const priority = mailPriority(mail);
    if (filters.priority && filters.priority !== "all") {
      if (
        filters.priority === "none" ? priority : priority !== filters.priority
      )
        return false;
    }
    if (filters.read === "unread" && !isUnread(mail)) return false;
    if (filters.read === "read" && isUnread(mail)) return false;
    if (filters.handled && filters.handled !== "all") {
      const done = isAnswered(mail) || isHandled(mail);
      if (done !== (filters.handled === "done")) return false;
    }
    if (filters.inquiry === "yes" && !isInquiry(mail)) return false;
    if (filters.inquiry === "no" && isInquiry(mail)) return false;
    return true;
  });
}
export const activeFilterCount = (filters: MailFilters) =>
  Object.values(filters).filter((value) => value && value !== "all").length;
