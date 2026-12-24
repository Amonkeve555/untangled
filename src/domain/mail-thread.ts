import type { DemoState } from "@/demo/schema";
import { isWrittenInquiry, senderParts } from "./mail-flags";

type Mail = DemoState["mails"][number];

/** "Re: Fwd: Odp: Poptávka" → "poptávka". */
export function normalizeSubject(subject: string) {
  let value = subject.trim();
  const prefix = /^(re|fw|fwd|odp|odpověď|př|tr|aw|wg)\s*(\[\d+\])?\s*:\s*/i;
  while (prefix.test(value)) value = value.replace(prefix, "");
  return value.replace(/\s+/g, " ").toLowerCase();
}

/** Subject without "Re:" and "Fwd:", with its original letters. */
export function plainSubject(subject: string) {
  const kept = normalizeSubject(subject).length;
  return (kept && subject.replace(/\s+/g, " ").trim().slice(-kept)) || subject;
}

/** Subject of e-mails that answer an inquiry nobody sent by e-mail. */
export const writtenSubject = (mail: Pick<Mail, "subject">) =>
  `Cenová nabídka: ${mail.subject.trim()}`.slice(0, 400);

/**
 * Same conversation: same mailbox, same counterpart and the same subject without Re:/Fwd:.
 * An inquiry written down by hand joins the replies to the offer sent for it.
 */
export function threadKey(mail: Mail) {
  const sender = senderParts(mail.from);
  if (isWrittenInquiry(mail))
    return mail.mailboxId && sender.address
      ? [
          mail.mailboxId,
          sender.address.toLowerCase(),
          normalizeSubject(writtenSubject(mail)),
        ].join("\n")
      : mail.id!;
  return [
    mail.mailboxId ?? mail.recipientAddress ?? "",
    (sender.address ?? sender.name).toLowerCase(),
    normalizeSubject(mail.subject),
  ].join("\n");
}

/** When the message arrived in milliseconds, 0 when it is unknown (samples). */
export const receivedTime = (mail: Mail) => {
  const value = (mail as { receivedAt?: unknown }).receivedAt;
  return typeof value === "string" ? Date.parse(value) || 0 : 0;
};

/** Every message of the conversation, oldest first (stored order breaks ties). */
export function mailThread(state: DemoState, mailId: string): Mail[] {
  const mail = state.mails.find((item) => item.id === mailId);
  if (!mail) return [];
  const key = threadKey(mail);
  return state.mails
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => threadKey(item) === key)
    .sort(
      (a, b) =>
        receivedTime(a.item) - receivedTime(b.item) || a.index - b.index,
    )
    .map(({ item }) => item);
}

/** Thread sizes for the list badge. */
export function threadSizes(state: DemoState) {
  const sizes = new Map<string, number>();
  for (const mail of state.mails) {
    const key = threadKey(mail);
    sizes.set(key, (sizes.get(key) ?? 0) + 1);
  }
  return (mail: Mail) => sizes.get(threadKey(mail)) ?? 1;
}

const quoteStart = [
  /^>/,
  /^(On|Dne)\s.+(wrote|napsal\(a\)|napsala?|napísal\(a\)):?\s*$/i,
  /^-{2,}\s*(Original Message|Původní zpráva|Původní e-mail|Forwarded message|Přeposlaná zpráva)/i,
  /^(Od|From):\s.+/i,
  /^_{10,}$/,
];

/** Splits the new text of a message from the quoted history below it. */
export function splitQuoted(body: string) {
  const lines = body.split("\n");
  const index = lines.findIndex(
    (line, position) =>
      position > 0 && quoteStart.some((pattern) => pattern.test(line.trim())),
  );
  if (index < 0) return { text: body, quoted: "" };
  const text = lines.slice(0, index).join("\n").trimEnd();
  return text
    ? { text, quoted: lines.slice(index).join("\n") }
    : { text: body, quoted: "" };
}
