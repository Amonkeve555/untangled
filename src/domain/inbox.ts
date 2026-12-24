import fixtures from "@/demo/fixtures.json";
import type { DemoState } from "@/demo/schema";
import { getProducts } from "@/demo/case-adapter";
import {
  isAnswered,
  isRealMail,
  isWrittenInquiry,
  senderParts,
} from "./mail-flags";
import { draftTaxRate } from "./totals";
export type InboxProvider = string;
export const inboxHref = (mailId?: string) =>
  "/inbox" + (mailId ? `?mail=${encodeURIComponent(mailId)}` : "");
/** Messages of the inbox: everything except inquiries written down by hand. */
export const inboxMails = (state: DemoState) =>
  state.mails.filter((mail) => !isWrittenInquiry(mail));
export function filterMails(
  state: DemoState,
  provider: InboxProvider,
  mailboxId?: string,
) {
  return inboxMails(state).filter(
    (mail) =>
      (provider === "Vše" || mail.provider === provider) &&
      (!mailboxId || mail.mailboxId === mailboxId),
  );
}
function mailIndex(state: DemoState, id: string) {
  const index = state.mails.findIndex((mail) => mail.id === id);
  if (index < 0)
    throw new Error("Zpráva už není dostupná. Obnovte seznam e-mailů.");
  return index;
}
export function mailRecipient(
  state: DemoState,
  mail: DemoState["mails"][number],
) {
  return (
    mail.recipientAddress ??
    state.mailboxes?.find((box) => box.id === mail.mailboxId)?.address
  );
}
export function inboxRecipients(state: DemoState) {
  return [
    ...new Set([
      ...(state.mailboxes ?? []).map((box) => box.address),
      ...inboxMails(state)
        .map((mail) => mailRecipient(state, mail))
        .filter((address): address is string => !!address),
    ]),
  ];
}
export function filterRecipientMails(
  state: DemoState,
  address?: string,
  unassigned = false,
) {
  return inboxMails(state).filter((mail) =>
    unassigned
      ? !mailRecipient(state, mail)
      : !address || mailRecipient(state, mail) === address,
  );
}
export function editDemoReply(
  state: DemoState,
  id: string,
  draft: string,
): DemoState {
  const index = mailIndex(state, id);
  const current = state.mails[index];
  if (isRealMail(current) && isAnswered(current) && current.draft !== draft)
    throw new Error("Odpověď už byla odeslána, text nejde změnit.");
  return {
    ...state,
    mails: state.mails.map((mail, i) =>
      i === index
        ? { ...mail, draft, sent: mail.draft === draft ? mail.sent : false }
        : mail,
    ),
  };
}
export function approveDemoReply(
  state: DemoState,
  id: string,
  draft: string,
): DemoState {
  if (!draft.trim()) throw new Error("Před schválením napište odpověď.");
  // Marking real mail as answered without sending would hide a waiting customer.
  if (isRealMail(state.mails[mailIndex(state, id)]))
    throw new Error(
      "Odpověď na skutečný e-mail se jen neschvaluje, musí se odeslat ze schránky.",
    );
  const next = editDemoReply(state, id, draft);
  return {
    ...next,
    mails: next.mails.map((mail) =>
      mail.id === id ? { ...mail, sent: true } : mail,
    ),
  };
}
/** Sample inquiries come with prepared lines: [fixture position, quantity]. */
const samplePresets: Record<string, [number, number][]> = {
  "demo-mail-1": [
    [0, 22],
    [4, 2],
    [5, 42],
  ],
  "demo-mail-2": [[1, 20]],
};
/**
 * The calculation of an inquiry, created on first use. Only samples come with lines; for a
 * real or written down inquiry the person fills them in from the company's own goods.
 */
export function ensureDemoQuote(state: DemoState, id: string) {
  const index = mailIndex(state, id),
    existing = state.quotes.findIndex((quote) =>
      quote.mailId ? quote.mailId === id : quote.mail === index,
    );
  if (existing >= 0) return { state, quoteIndex: existing };
  const mail = state.mails[index];
  const goods = new Set(
    getProducts(state).map((product) => product.legacyIndex),
  );
  const preset =
    isRealMail(mail) || isWrittenInquiry(mail)
      ? []
      : (samplePresets[id] ?? [[5, 10]]).filter(([pid]) => goods.has(pid));
  const used = new Set(state.quotes.map((quote) => quote.id));
  let sequence = 1001;
  while (used.has(`N-${sequence}`)) sequence++;
  const taxRate = draftTaxRate(state);
  const quote = {
    id: `N-${sequence}`,
    mail: index,
    customer: senderParts(mail.from).name,
    subject: mail.subject,
    place: id === "demo-mail-1" ? "Brno" : "",
    state: "Koncept" as const,
    ...(taxRate ? { taxRate } : {}),
    lines: preset.map(([pid, qty]) => ({
      pid,
      qty,
      price: fixtures.catalog[pid].price,
      cost: fixtures.catalog[pid].cost,
    })),
  };
  // Positional quote.mail is confined to this prototype compatibility boundary.
  return {
    state: { ...state, quotes: [...state.quotes, quote] },
    quoteIndex: state.quotes.length,
  };
}
