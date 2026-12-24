import { z } from "zod";
import type { DemoState } from "@/demo/schema";
import { isWrittenInquiry } from "./mail-flags";
import { mailThread, threadKey, writtenSubject } from "./mail-thread";

/** A message read from a connected mailbox. All text is untrusted content. */
export type FetchedMail = {
  /** Stable Business Hub id derived from the mailbox and the message's own id. */
  id: string;
  fromName?: string;
  fromAddress?: string;
  subject: string;
  body: string;
  receivedAt?: string;
  attachmentCount: number;
  /** RFC 5322 Message-ID, used to thread replies. */
  messageId?: string;
  /** Where replies go (Reply-To, otherwise From). */
  replyTo?: string;
  /** Attached files (metadata only; content is downloaded on request). */
  attachments?: MailAttachment[];
};
export type MailAttachment = {
  /** IMAP body part number, e.g. "2" or "1.3". */
  part: string;
  name: string;
  size: number;
  type: string;
};
export const attachmentListSchema = z
  .array(
    z
      .object({
        part: z.string().regex(/^\d+(\.\d+){0,9}$/),
        name: z.string().min(1).max(150),
        size: z.number().int().nonnegative(),
        type: z.string().max(100),
      })
      .strict(),
  )
  .max(20);
/** Stored attachment list of a message, if it was recorded during synchronization. */
export function storedAttachments(mail: DemoState["mails"][number]) {
  const parsed = attachmentListSchema.safeParse(
    (mail as { attachments?: unknown }).attachments,
  );
  return parsed.success ? parsed.data : null;
}

export const MAIL_BODY_LIMIT = 8000;
/** Files attached to one reply: count and total size. */
export const MAX_REPLY_FILES = 5;
export const MAX_REPLY_BYTES = 10_000_000;
/** File names as sent in a reply: no paths or control characters. */
export function safeFileName(name: string) {
  const clean = name
    .replace(/[\u0000-\u001f\u007f/\\]/g, "_")
    .trim()
    .slice(0, 150);
  return clean || "příloha";
}
export const MAIL_SUBJECT_LIMIT = 300;
/** Keep the company's saved data well under the 2 MB database payload cap. */
export const MAIL_STATE_BUDGET = 1_500_000;

export const connectMailboxSchema = z
  .object({
    kind: z.literal("mail-connect"),
    address: z.email().max(320),
    label: z.string().trim().max(200).optional(),
    imapHost: z.string().trim().min(4).max(253),
    smtpHost: z.string().trim().min(4).max(253),
    smtpPort: z.union([z.literal(465), z.literal(587)]),
    username: z.string().trim().min(1).max(320),
    password: z.string().min(1).max(500),
  })
  .strict();
export const mailCommandSchema = z.discriminatedUnion("kind", [
  connectMailboxSchema,
  z
    .object({
      kind: z.literal("mail-disconnect"),
      mailboxId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
    })
    .strict(),
  z.object({ kind: z.literal("mail-sync") }).strict(),
  z
    .object({
      kind: z.literal("mail-send"),
      mailId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
      // The exact content the person reviewed; the server re-derives and compares it.
      to: z.email().max(320),
      subject: z.string().max(400),
      body: z.string().min(1).max(20000),
      /** Files the person reviewed in the dialog; they arrive with the same request. */
      attachments: z
        .array(
          z
            .object({
              name: z.string().min(1).max(150),
              size: z.number().int().nonnegative(),
              sha256: z.string().regex(/^[0-9a-f]{64}$/),
            })
            .strict(),
        )
        .max(MAX_REPLY_FILES)
        .optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("mail-offer"),
      quoteId: z.string().regex(/^[A-Za-z0-9_-]{1,120}$/),
      version: z.number().int().positive(),
      // Exactly what the person reviewed; the server derives the rest again.
      to: z.email().max(320),
      subject: z.string().max(400),
      body: z.string().trim().min(1).max(20000),
      /** Fingerprint of the reviewed document (`offerFingerprint`). */
      content: z.string().regex(/^[0-9a-f]{64}$/),
      /** Order of a reminder of an offer that already left; missing for the offer itself. */
      reminder: z.number().int().min(1).max(50).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("mail-offer-resolve"),
      quoteId: z.string().regex(/^[A-Za-z0-9_-]{1,120}$/),
      version: z.number().int().positive(),
      reminder: z.number().int().min(1).max(50).optional(),
      outcome: z.enum(["sent", "failed"]),
    })
    .strict(),
  z
    .object({
      kind: z.literal("mail-notice"),
      runId: z.string().regex(/^run-[a-zA-Z0-9_-]{1,100}$/),
      stopId: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/),
      mailboxId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
      // Exactly what the person reviewed in the dialog.
      to: z.email().max(320),
      subject: z.string().trim().min(1).max(200),
      body: z.string().min(1).max(5000),
    })
    .strict(),
  z
    .object({
      kind: z.literal("mail-notice-resolve"),
      runId: z.string().regex(/^run-[a-zA-Z0-9_-]{1,100}$/),
      stopId: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/),
      outcome: z.enum(["sent", "failed"]),
    })
    .strict(),
  z
    .object({
      kind: z.literal("mail-send-resolve"),
      mailId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
      outcome: z.enum(["sent", "failed"]),
    })
    .strict(),
  z
    .object({
      kind: z.literal("mail-delete"),
      mailId: z.string().regex(/^imap-[a-f0-9]{40}$/),
      /** Also move the message to the mailbox's Trash folder. */
      trash: z.boolean(),
      /** Delete every message of the conversation (same sender and subject). */
      conversation: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("mail-delete-many"),
      mailIds: z
        .array(z.string().regex(/^imap-[a-f0-9]{40}$/))
        .min(1)
        .max(100),
      trash: z.boolean(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("mail-sync-settings"),
      mailboxId: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
      gmailPrimaryOnly: z.boolean(),
    })
    .strict(),
]);
export type MailCommand = z.infer<typeof mailCommandSchema>;

/** Gmail: read only the Primary tab unless the owner turned it off (default on). */
export function gmailPrimaryOnly(state: DemoState, mailboxId: string) {
  const settings = (state as { mailSyncSettings?: unknown }).mailSyncSettings;
  const value =
    settings && typeof settings === "object"
      ? (settings as Record<string, { gmailPrimaryOnly?: unknown }>)[mailboxId]
          ?.gmailPrimaryOnly
      : undefined;
  return value !== false;
}
export function setGmailPrimaryOnly(
  state: DemoState,
  mailboxId: string,
  value: boolean,
): DemoState {
  if (!(state.mailboxes ?? []).some((box) => box.id === mailboxId))
    throw new Error("Schránka nebyla nalezena.");
  const current = (state as { mailSyncSettings?: unknown }).mailSyncSettings;
  return {
    ...state,
    mailSyncSettings: {
      ...(current && typeof current === "object" ? current : {}),
      [mailboxId]: { gmailPrimaryOnly: value },
    },
  } as DemoState;
}

/**
 * Deleted conversations: older messages of the same conversation that were not
 * loaded yet are not added later. Newer messages (a new reply) still arrive.
 */
const DELETED_THREADS = 200;
type DeletedThread = { key: string; until: string };
export function deletedThreads(state: DemoState): DeletedThread[] {
  const value = (state as { deletedThreads?: unknown }).deletedThreads;
  return Array.isArray(value)
    ? value.filter(
        (item): item is DeletedThread =>
          !!item &&
          typeof item.key === "string" &&
          typeof item.until === "string",
      )
    : [];
}
/** Deletes several messages at once; refuses all if any is quoted by a calculation. */
export function deleteManyMails(state: DemoState, mailIds: string[]) {
  const deleted = state.mails.filter((mail) => mailIds.includes(mail.id));
  if (!deleted.length) throw new Error("Zprávy nebyly nalezeny.");
  let next = state;
  for (const mail of deleted) {
    try {
      next = deleteMail(next, mail.id);
    } catch (error) {
      throw new Error(
        `„${mail.subject}“: ${error instanceof Error ? error.message : "nelze smazat"}`,
      );
    }
  }
  return { state: next, deleted };
}

/** Deletes the whole conversation of a message; refuses if any of it is quoted. */
export function deleteConversation(
  state: DemoState,
  mailId: string,
  now = new Date(),
): { state: DemoState; deleted: DemoState["mails"] } {
  const deleted = mailThread(state, mailId);
  if (!deleted.length) throw new Error("Zpráva nebyla nalezena.");
  let next = state;
  for (const mail of deleted) next = deleteMail(next, mail.id);
  const latest = deleted
    .map((mail) => (mail as { receivedAt?: unknown }).receivedAt)
    .filter((value): value is string => typeof value === "string")
    .sort()
    .at(-1);
  const key = threadKey(deleted[0]);
  return {
    deleted,
    state: {
      ...next,
      deletedThreads: [
        ...deletedThreads(next).filter((item) => item.key !== key),
        { key, until: latest ?? now.toISOString() },
      ].slice(-DELETED_THREADS),
    } as DemoState,
  };
}

/** Remembered so a deleted message is not synchronized again. */
const DELETED_MEMORY = 1000;
export function deletedMailIds(state: DemoState): string[] {
  const value = (state as { deletedMailIds?: unknown }).deletedMailIds;
  return Array.isArray(value)
    ? value.filter((id): id is string => typeof id === "string")
    : [];
}

/**
 * Removes a synchronized message from Business Hub. Messages used by a calculation stay;
 * later positional quote references are shifted so every quote keeps its message.
 */
export function deleteMail(state: DemoState, mailId: string): DemoState {
  const index = state.mails.findIndex((mail) => mail.id === mailId);
  if (index < 0) throw new Error("Zpráva nebyla nalezena.");
  if (
    state.quotes.some((quote) =>
      quote.mailId ? quote.mailId === mailId : quote.mail === index,
    )
  )
    throw new Error("Z e-mailu je vytvořená kalkulace, proto ho nelze smazat.");
  return {
    ...state,
    mails: state.mails.filter((mail) => mail.id !== mailId),
    quotes: state.quotes.map((quote) =>
      quote.mail > index ? { ...quote, mail: quote.mail - 1 } : quote,
    ),
    deletedMailIds: [...deletedMailIds(state), mailId].slice(-DELETED_MEMORY),
  } as DemoState;
}

const clip = (value: string, limit: number) =>
  value.length > limit ? `${value.slice(0, limit - 1)}…` : value;

/** Friendly provider label from the server name; open text, never an allowlist. */
export function providerLabel(imapHost: string) {
  const host = imapHost.toLowerCase();
  if (host.endsWith("seznam.cz")) return "Seznam";
  if (host.endsWith("gmail.com")) return "Gmail";
  if (host.endsWith("centrum.cz")) return "Centrum";
  return host.replace(/^(imap|mail)\./, "");
}

/** Suggested IMAP server for common Czech/global providers (user can change it). */
export function suggestImapHost(address: string) {
  const domain = address.split("@")[1]?.toLowerCase() ?? "";
  if (["seznam.cz", "email.cz", "post.cz", "spoluzaci.cz"].includes(domain))
    return "imap.seznam.cz";
  if (["gmail.com", "googlemail.com"].includes(domain)) return "imap.gmail.com";
  if (["centrum.cz", "atlas.cz", "volny.cz"].includes(domain))
    return "imap.centrum.cz";
  if (["icloud.com", "me.com", "mac.com"].includes(domain))
    return "imap.mail.me.com";
  return domain ? `imap.${domain}` : "";
}

/** Suggested SMTP server from the IMAP server name (user can change it). */
export function suggestSmtpHost(imapHost: string) {
  const host = imapHost.trim().toLowerCase();
  if (host === "imap.mail.me.com") return "smtp.mail.me.com";
  return host.startsWith("imap.") ? `smtp.${host.slice(5)}` : host;
}

/** Adds the mailbox as connected, or reconnects an existing one with the same address. */
export function connectMailbox(
  state: DemoState,
  input: { address: string; label?: string; provider: string },
  newId: string,
) {
  const mailboxes = state.mailboxes ?? [];
  const existing = mailboxes.find(
    (box) => box.address.toLowerCase() === input.address.toLowerCase(),
  );
  const mailboxId = existing?.id ?? newId;
  const box = {
    id: mailboxId,
    label: input.label?.trim() || existing?.label || input.address,
    address: input.address,
    provider: input.provider,
    connection: "connected" as const,
  };
  return {
    mailboxId,
    state: {
      ...state,
      mailboxes: existing
        ? mailboxes.map((item) => (item.id === mailboxId ? box : item))
        : [...mailboxes, box],
    },
  };
}

/** Disconnecting keeps the mailbox and its downloaded messages. */
export function disconnectMailbox(state: DemoState, mailboxId: string) {
  if (!(state.mailboxes ?? []).some((box) => box.id === mailboxId))
    throw new Error("Schránka nebyla nalezena.");
  return {
    ...state,
    mailboxes: (state.mailboxes ?? []).map((box) =>
      box.id === mailboxId
        ? { ...box, connection: "disconnected" as const }
        : box,
    ),
  };
}

/**
 * Appends new messages at the end (positions of existing messages never change, because
 * older quotes may still refer to them by position). Known ids are skipped, so repeated
 * synchronization never duplicates a message.
 */
export function mergeFetchedMail(
  state: DemoState,
  mailboxId: string,
  fetched: FetchedMail[],
) {
  const box = (state.mailboxes ?? []).find((item) => item.id === mailboxId);
  if (!box) throw new Error("Schránka nebyla nalezena.");
  const known = new Set(state.mails.map((mail) => mail.id));
  const threads = deletedThreads(state);
  const skipped: string[] = [];
  let size = JSON.stringify(state).length;
  let added = 0,
    full = false;
  const mails = [...state.mails];
  const ordered = [...fetched].sort((a, b) =>
    (a.receivedAt ?? "").localeCompare(b.receivedAt ?? ""),
  );
  for (const item of ordered) {
    if (known.has(item.id)) continue;
    const from = item.fromAddress
      ? item.fromName && item.fromName !== item.fromAddress
        ? `${item.fromName} <${item.fromAddress}>`
        : item.fromAddress
      : item.fromName || "Neznámý odesílatel";
    const mail = {
      id: item.id,
      from: clip(from, 320),
      provider: box.provider,
      mailboxId: box.id,
      recipientAddress: box.address,
      subject: clip(
        item.subject.trim() || "(bez předmětu)",
        MAIL_SUBJECT_LIMIT,
      ),
      body: clip(item.body, MAIL_BODY_LIMIT),
      draft: "",
      read: false,
      ...(item.receivedAt ? { receivedAt: item.receivedAt } : {}),
      ...(item.attachmentCount
        ? { attachmentCount: item.attachmentCount }
        : {}),
      // Kept so a reply goes to the requested address and joins the same conversation.
      ...(item.messageId ? { messageId: clip(item.messageId, 300) } : {}),
      ...(item.replyTo ? { replyTo: item.replyTo } : {}),
      ...(item.attachments?.length
        ? { attachments: item.attachments.slice(0, 20) }
        : {}),
    };
    // An older message of a conversation the person deleted: remember it as deleted.
    const deletedThread = threads.find((item) => item.key === threadKey(mail));
    if (
      deletedThread &&
      (!item.receivedAt || item.receivedAt <= deletedThread.until)
    ) {
      known.add(item.id);
      skipped.push(item.id);
      continue;
    }
    const cost = JSON.stringify(mail).length * 2;
    if (size + cost > MAIL_STATE_BUDGET) {
      full = true;
      break;
    }
    size += cost;
    known.add(item.id);
    mails.push(mail);
    added++;
  }
  const next = skipped.length
    ? ({
        ...state,
        deletedMailIds: [...deletedMailIds(state), ...skipped].slice(
          -DELETED_MEMORY,
        ),
      } as DemoState)
    : state;
  return { state: { ...next, mails }, added, full, skipped: skipped.length };
}

const emailPattern = /<([^<>\s@]+@[^<>\s@]+)>\s*$/;
/** The reply address of a message: explicit Reply-To/From address, else the one in "Name <a@b>". */
export function replyAddress(mail: DemoState["mails"][number]) {
  const explicit = (mail as { replyTo?: unknown }).replyTo;
  const candidate =
    typeof explicit === "string"
      ? explicit
      : (mail.from.match(emailPattern)?.[1] ?? mail.from.trim());
  return z.email().max(320).safeParse(candidate).success ? candidate : null;
}

export const connectedMailboxes = (state: DemoState) =>
  (state.mailboxes ?? []).filter((box) => box.connection === "connected");

export type ReplyEnvelope = {
  mailboxId: string;
  from: string;
  to: string;
  subject: string;
  inReplyTo?: string;
};
/**
 * Recipient and subject of a reply are fixed by the original message, never free text. An
 * inquiry written down by hand has no message to reply to: it starts a new conversation from
 * its mailbox, or from the first connected one.
 */
export function replyEnvelope(
  state: DemoState,
  mailId: string,
): ReplyEnvelope | null {
  const mail = state.mails.find((item) => item.id === mailId);
  if (!mail) return null;
  const connected = connectedMailboxes(state);
  const written = isWrittenInquiry(mail);
  const box =
    connected.find((item) => item.id === mail.mailboxId) ??
    (written ? connected[0] : undefined);
  const to = replyAddress(mail);
  if (!box || !to) return null;
  if (written)
    return {
      mailboxId: box.id,
      from: box.address,
      to,
      subject: writtenSubject(mail),
    };
  const messageId = (mail as { messageId?: unknown }).messageId;
  return {
    mailboxId: box.id,
    from: box.address,
    to,
    subject: /^\s*re:/i.test(mail.subject)
      ? mail.subject.trim()
      : `Re: ${mail.subject.trim()}`.slice(0, 400),
    ...(typeof messageId === "string" ? { inReplyTo: messageId } : {}),
  };
}

/** Marks the message answered with exactly the sent text. */
export function markReplySent(
  state: DemoState,
  mailId: string,
  body: string,
  sentAt: string,
  files: { name: string; size: number }[] = [],
) {
  return {
    ...state,
    mails: state.mails.map((mail) =>
      mail.id === mailId
        ? {
            ...mail,
            draft: body,
            sent: true,
            sentAt,
            ...(files.length ? { sentAttachments: files } : {}),
          }
        : mail,
    ),
  };
}
