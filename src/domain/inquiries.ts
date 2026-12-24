import { z } from "zod";
import { demoSchema, type DemoState } from "@/demo/schema";
import { ensureDemoQuote } from "./inbox";
import { isWrittenInquiry, senderParts } from "./mail-flags";
import { connectedMailboxes, replyAddress } from "./mail-sync";

/** How an inquiry without an e-mail reached the company. */
export const inquiryChannels = ["Telefon", "Osobně", "Jinak"] as const;

const contact = {
  phone: z.string().trim().max(40),
  email: z
    .string()
    .trim()
    .max(320)
    .refine((value) => !value || z.email().safeParse(value).success, {
      message: "Zkontrolujte e-mail zákazníka.",
    }),
  /** What the customer said. The AI reads it like a message, the offer never shows it. */
  note: z.string().trim().max(10000),
  /** Company mailbox the offer leaves from; without it the first connected one. */
  mailboxId: z.string().max(100),
};
export const inquirySchema = z.object({
  ...contact,
  customer: z.string().trim().min(1, "Vyplňte zákazníka.").max(200),
  subject: z.string().trim().min(1, "Napište, co zákazník poptává.").max(200),
  place: z.string().trim().max(300),
  channel: z.enum(inquiryChannels),
});
export type InquiryForm = z.input<typeof inquirySchema>;
const contactSchema = z.object(contact);
export type InquiryContact = z.input<typeof contactSchema>;

/** The first problem of a form in words; the forms show one message at a time. */
function checked<Output>(schema: z.ZodType<Output>, input: unknown): Output {
  const result = schema.safeParse(input);
  if (!result.success)
    throw new Error(result.error.issues[0]?.message ?? "Zkontrolujte údaje.");
  return result.data;
}
function contactFields(
  state: DemoState,
  name: string,
  { email, phone, note, mailboxId }: z.output<typeof contactSchema>,
) {
  const box = connectedMailboxes(state).find((item) => item.id === mailboxId);
  return {
    from: email ? `${name} <${email}>` : name,
    body: note,
    ...(email ? { replyTo: email } : {}),
    ...(phone ? { phone } : {}),
    ...(box ? { mailboxId: box.id, recipientAddress: box.address } : {}),
  };
}

/**
 * Writes down an inquiry that did not come by e-mail and opens its calculation. The inquiry
 * is stored like a message (`isWrittenInquiry`), so every calculation keeps one kind of
 * source and the database needs no change. A sample company gets sample records.
 */
export function createInquiry(
  state: DemoState,
  input: InquiryForm,
  { id, sample, now = new Date() }: { id: string; sample: boolean; now?: Date },
): { state: DemoState; quoteId: string } {
  const form = checked(inquirySchema, input);
  // The sender is stored as "Name <address>", so these marks cannot be in the name.
  const name = form.customer.replace(/[<>"]/g, " ").replace(/\s+/g, " ").trim();
  const mail = {
    id: `${sample ? "demo-" : ""}manual-${id}`,
    ...contactFields(state, name || "Zákazník", form),
    provider: form.channel,
    subject: form.subject,
    draft: "",
    read: true,
    inquiry: true,
    receivedAt: now.toISOString(),
  };
  // A repeated save after a lost answer opens what the first one stored.
  const known = state.mails.some((item) => item.id === mail.id);
  const opened = ensureDemoQuote(
    known ? state : { ...state, mails: [...state.mails, mail] },
    mail.id,
  );
  const quote = opened.state.quotes[opened.quoteIndex];
  if (known) return { state: opened.state, quoteId: quote.id };
  return {
    quoteId: quote.id,
    state: demoSchema.parse({
      ...opened.state,
      quotes: opened.state.quotes.map((item) =>
        item === quote
          ? {
              ...item,
              mailId: mail.id,
              customer: form.customer,
              place: form.place,
            }
          : item,
      ),
    }),
  };
}

export function inquiryPhone(mail: DemoState["mails"][number]) {
  const phone = (mail as { phone?: unknown }).phone;
  return typeof phone === "string" ? phone : "";
}
/** Contact and note of an inquiry written down by hand, ready for its form. */
export function inquiryContact(mail: DemoState["mails"][number]) {
  return {
    email: replyAddress(mail) ?? "",
    phone: inquiryPhone(mail),
    note: mail.body,
    mailboxId: mail.mailboxId ?? "",
  };
}

/** Corrects the contact or the note; what already left for the customer stays as it was. */
export function editInquiry(
  state: DemoState,
  mailId: string,
  input: InquiryContact,
): DemoState {
  const mail = state.mails.find((item) => item.id === mailId);
  if (!mail || !isWrittenInquiry(mail))
    throw new Error("Kontakt jde změnit jen u poptávky založené ručně.");
  const form = checked(contactSchema, input);
  const kept: Record<string, unknown> = { ...mail };
  for (const field of ["replyTo", "phone", "mailboxId", "recipientAddress"])
    delete kept[field];
  return demoSchema.parse({
    ...state,
    mails: state.mails.map((item) =>
      item === mail
        ? {
            ...kept,
            ...contactFields(state, senderParts(mail.from).name, form),
          }
        : item,
    ),
  });
}
