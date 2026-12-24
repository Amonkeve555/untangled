import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { WorkspaceScope } from "@/domain/workspace-access";
import type { DemoState } from "@/demo/schema";
import {
  connectMailbox,
  disconnectMailbox,
  mailCommandSchema,
  markReplySent,
  mergeFetchedMail,
  gmailPrimaryOnly,
  setGmailPrimaryOnly,
  storedAttachments,
  deleteMail,
  deleteConversation,
  deleteManyMails,
  deletedMailIds,
  providerLabel,
  replyEnvelope,
  type MailCommand,
} from "@/domain/mail-sync";
import {
  handleDemoCommand,
  type DemoCommandPersistence,
  type DemoCommandSnapshot,
} from "@/server/demo/command-handler";
import { MailSetupError, normalizeMailHost } from "./host";
import { friendlyImapError, type MailReader } from "./imap";
import { recordSentOffer, sendOffer } from "./offer";
import { beginResult, credentialList } from "./records";
import { openMailSecret, sealMailSecret } from "./secret";
import {
  classifySmtpError,
  MailSendError,
  type MailSender,
  type ReplyFile,
} from "./smtp";

/** Fixed RPC surface of the mail_connections migration. */
export interface MailCredentialStore {
  save(
    scope: WorkspaceScope,
    mailboxId: string,
    settings: {
      imapHost: string;
      imapPort: 993;
      smtpHost: string;
      smtpPort: 465 | 587;
      username: string;
      secret: string;
    },
  ): Promise<void>;
  beginSend(
    scope: WorkspaceScope,
    input: {
      mailId: string;
      mailboxId: string;
      payloadHash: string;
      recipient: string;
      subject: string;
    },
  ): Promise<unknown>;
  completeSend(
    scope: WorkspaceScope,
    id: number,
    outcome: "sent" | "failed" | "uncertain",
    providerMessageId: string | null,
    error: string | null,
  ): Promise<void>;
  resolveSend(
    scope: WorkspaceScope,
    mailId: string,
    outcome: "sent" | "failed",
  ): Promise<unknown>;
  listSends(scope: WorkspaceScope): Promise<unknown>;
  read(scope: WorkspaceScope): Promise<unknown>;
  status(scope: WorkspaceScope): Promise<unknown>;
  recordSync(
    scope: WorkspaceScope,
    results: { mailboxId: string; error: string | null }[],
  ): Promise<void>;
  remove(scope: WorkspaceScope, mailboxId: string): Promise<void>;
}
export type MailDependencies = {
  persistence: DemoCommandPersistence;
  credentials: MailCredentialStore;
  reader: MailReader;
  sender: MailSender;
  key: Buffer | null;
};

export const sendList = z.array(
  z.object({
    mailId: z.string(),
    status: z.enum(["sending", "sent", "failed", "uncertain"]),
    recipient: z.string(),
    createdAt: z.string(),
    completedAt: z.string().nullable(),
    error: z.string().nullable(),
  }),
);
export const statusList = z.array(
  z.object({
    mailboxId: z.string(),
    imapHost: z.string(),
    smtpHost: z.string().nullable().optional(),
    username: z.string(),
    connectedAt: z.string(),
    lastSyncAt: z.string().nullable(),
    lastError: z.string().nullable(),
  }),
);
const reply = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const scopeOf = (snapshot: DemoCommandSnapshot | null) =>
  snapshot?.selectionVersion === undefined
    ? null
    : {
        tenantId: snapshot.tenantId,
        selectionVersion: snapshot.selectionVersion,
      };

export async function handleMailStatus(deps: MailDependencies) {
  const current = await deps.persistence.read();
  const scope = scopeOf(current.data);
  if (!current.data || !scope)
    return reply(
      {
        error:
          current.status === 401 ? "Přihlaste se znovu." : "Data nelze načíst.",
      },
      current.status === 200 ? 503 : current.status,
    );
  try {
    const connections = statusList.parse(await deps.credentials.status(scope));
    const sends = sendList.parse(await deps.credentials.listSends(scope));
    return reply({ enabled: !!deps.key, connections, sends });
  } catch {
    return reply({ error: "Stav schránek nelze načíst." }, 503);
  }
}

/** RFC 6266 file name for the download header (ASCII fallback + UTF-8 name). */
function contentDisposition(name: string) {
  const ascii = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]|["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/**
 * Attachments are read from the mailbox on request (never stored by Business Hub): without
 * `part` the list, with `part` the file as a forced download.
 */
/** Stored Message-ID and received time help the IMAP server find a message fast. */
function locateHint(mail: object) {
  const { messageId, receivedAt } = mail as {
    messageId?: unknown;
    receivedAt?: unknown;
  };
  return {
    ...(typeof messageId === "string" ? { messageId } : {}),
    ...(typeof receivedAt === "string" ? { receivedAt } : {}),
  };
}

export async function handleMailAttachment(
  request: Request,
  deps: MailDependencies,
) {
  const url = new URL(request.url);
  const mailId = url.searchParams.get("mail") ?? "";
  const part = url.searchParams.get("part");
  if (
    !/^imap-[a-f0-9]{40}$/.test(mailId) ||
    (part && !/^\d+(\.\d+){0,9}$/.test(part))
  )
    return reply({ error: "Neplatný požadavek." }, 400);
  const current = await deps.persistence.read();
  const scope = scopeOf(current.data);
  if (!current.data || !scope)
    return reply(
      {
        error:
          current.status === 401 ? "Přihlaste se znovu." : "Data nelze načíst.",
      },
      current.status === 200 ? 503 : current.status,
    );
  if (current.data.role === "viewer")
    return reply(
      { error: "Přílohy může otevřít vlastník nebo pracovník." },
      403,
    );
  if (!deps.key)
    return reply({ error: "Připojení e-mailu není na serveru zapnuté." }, 400);
  const mail = current.data.state.mails.find((item) => item.id === mailId);
  if (!mail?.mailboxId) return reply({ error: "Zpráva nebyla nalezena." }, 404);
  if (!part) {
    const stored = storedAttachments(mail);
    if (stored) return reply({ attachments: stored });
  }
  let credential;
  try {
    credential = credentialList
      .parse(await deps.credentials.read(scope))
      .find((item) => item.mailboxId === mail.mailboxId);
  } catch {
    return reply({ error: "Schránku nelze načíst." }, 503);
  }
  if (!credential) return reply({ error: "Schránka není připojená." }, 409);
  const settings = {
    imapHost: credential.imapHost,
    username: credential.username,
    password: openMailSecret(
      deps.key,
      scope.tenantId,
      credential.mailboxId,
      credential.secret,
    ),
  };
  try {
    if (!part) {
      const listed = await deps.reader.listAttachments(
        settings,
        credential.mailboxId,
        mailId,
        locateHint(mail),
      );
      if (!listed) return reply({ error: "Zpráva už ve schránce není." }, 404);
      return reply({ attachments: listed });
    }
    const file = await deps.reader.downloadAttachment(
      settings,
      credential.mailboxId,
      mailId,
      part,
      locateHint(mail),
    );
    if (!file) return reply({ error: "Příloha už ve schránce není." }, 404);
    // Untrusted content: always a download, never rendered by the browser.
    return new Response(file.stream, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": contentDisposition(file.name),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'",
      },
    });
  } catch (error) {
    return reply(
      {
        error:
          error instanceof MailSetupError
            ? error.message
            : friendlyImapError(error),
      },
      502,
    );
  }
}

/**
 * Connect, disconnect and synchronize run through the ordinary command path: same-origin,
 * company selection and revision checks, and one CAS save of the inbox records.
 */
export async function handleMailCommand(
  request: Request,
  deps: MailDependencies,
  /** Files uploaded with a reply (multipart request), checked against the command. */
  files: ReplyFile[] = [],
) {
  let snapshot: DemoCommandSnapshot | null = null;
  let after: (() => Promise<string | null>) | null = null;
  let report: Record<string, unknown> = {};
  const persistence: DemoCommandPersistence = {
    read: async () => {
      const current = await deps.persistence.read();
      snapshot = current.data;
      return current;
    },
    save: deps.persistence.save,
  };
  const apply = async (
    state: DemoCommandSnapshot["state"],
    command: MailCommand,
  ) => {
    const scope = scopeOf(snapshot);
    if (!snapshot || !scope)
      throw new Error("Připojení schránky vyžaduje přihlášení k firmě.");
    if (!deps.key)
      throw new Error(
        "Připojení e-mailu zatím není na serveru zapnuté. Kontaktujte správce.",
      );
    const key = deps.key;
    if (command.kind === "mail-connect") {
      if (snapshot.role !== "owner")
        throw new Error("Schránku může připojit jen vlastník firmy.");
      const imapHost = normalizeMailHost(command.imapHost);
      if (!imapHost) throw new Error("Neplatný název serveru.");
      const settings = {
        imapHost,
        username: command.username,
        password: command.password,
      };
      const smtpHost = normalizeMailHost(command.smtpHost);
      if (!smtpHost) throw new Error("Neplatný název serveru pro odesílání.");
      try {
        await deps.reader.verify(settings);
      } catch (error) {
        throw new MailSetupError(friendlyImapError(error));
      }
      try {
        await deps.sender.verify({
          smtpHost,
          smtpPort: command.smtpPort,
          username: command.username,
          password: command.password,
        });
      } catch (error) {
        const reason = classifySmtpError(error).message;
        throw new MailSetupError(
          `Čtení funguje, ale odesílání ne: ${reason.replace(" E-mail nebyl odeslán.", "")}`,
        );
      }
      const connected = connectMailbox(
        state,
        {
          address: command.address,
          label: command.label,
          provider: providerLabel(imapHost),
        },
        `mbx-${randomUUID().replaceAll("-", "").slice(0, 16)}`,
      );
      after = async () => {
        await deps.credentials.save(scope, connected.mailboxId, {
          imapHost,
          imapPort: 993,
          smtpHost,
          smtpPort: command.smtpPort,
          username: command.username,
          secret: sealMailSecret(
            key,
            scope.tenantId,
            connected.mailboxId,
            command.password,
          ),
        });
        return null;
      };
      report = { mailboxId: connected.mailboxId };
      return connected.state;
    }
    if (command.kind === "mail-disconnect") {
      if (snapshot.role !== "owner")
        throw new Error("Schránku může odpojit jen vlastník firmy.");
      const next = disconnectMailbox(state, command.mailboxId);
      after = async () => {
        await deps.credentials.remove(scope, command.mailboxId);
        return null;
      };
      return next;
    }
    if (command.kind === "mail-sync-settings") {
      if (snapshot.role !== "owner")
        throw new Error("Nastavení schránky mění jen vlastník firmy.");
      return setGmailPrimaryOnly(
        state,
        command.mailboxId,
        command.gmailPrimaryOnly,
      );
    }
    if (command.kind === "mail-delete-many") {
      // Checked first, so nothing is moved on the server for a message that must stay.
      const { state: next, deleted } = deleteManyMails(state, command.mailIds);
      if (!command.trash) {
        report = { trash: "skipped", deleted: deleted.length };
        return next;
      }
      const credentials = credentialList.parse(
        await deps.credentials.read(scope),
      );
      let moved = 0;
      for (const mailboxId of new Set(deleted.map((mail) => mail.mailboxId))) {
        const credential = credentials.find(
          (item) => item.mailboxId === mailboxId,
        );
        if (!credential)
          throw new Error(
            "Schránka není připojená. Smažte zprávy jen z aplikace.",
          );
        let outcome: Awaited<ReturnType<MailReader["moveConversationToTrash"]>>;
        try {
          outcome = await deps.reader.moveConversationToTrash(
            {
              imapHost: credential.imapHost,
              username: credential.username,
              password: openMailSecret(
                key,
                scope.tenantId,
                credential.mailboxId,
                credential.secret,
              ),
            },
            credential.mailboxId,
            deleted
              .filter((mail) => mail.mailboxId === mailboxId)
              .map((mail) => ({ mailId: mail.id, hint: locateHint(mail) })),
            { gmailThread: false },
          );
        } catch (error) {
          throw new Error(friendlyImapError(error));
        }
        if (outcome === "no-trash")
          throw new Error(
            "Schránka nemá složku Koš. Smažte zprávy jen z aplikace.",
          );
        moved += outcome.moved;
      }
      report = { trash: "moved", deleted: deleted.length, moved };
      return next;
    }
    if (command.kind === "mail-delete") {
      const mail = state.mails.find((item) => item.id === command.mailId);
      if (!mail) throw new Error("Zpráva nebyla nalezena.");
      // Checked first, so nothing is moved on the server for a message that must stay.
      const conversation = command.conversation
        ? deleteConversation(state, mail.id)
        : null;
      const next = conversation
        ? conversation.state
        : deleteMail(state, mail.id);
      if (command.trash && conversation) {
        const credential = credentialList
          .parse(await deps.credentials.read(scope))
          .find((item) => item.mailboxId === mail.mailboxId);
        if (!credential)
          throw new Error(
            "Schránka není připojená. Smažte zprávu jen z aplikace.",
          );
        let outcome: Awaited<ReturnType<MailReader["moveConversationToTrash"]>>;
        try {
          outcome = await deps.reader.moveConversationToTrash(
            {
              imapHost: credential.imapHost,
              username: credential.username,
              password: openMailSecret(
                key,
                scope.tenantId,
                credential.mailboxId,
                credential.secret,
              ),
            },
            credential.mailboxId,
            conversation.deleted
              .filter((item) => item.mailboxId === credential.mailboxId)
              .map((item) => ({ mailId: item.id, hint: locateHint(item) })),
          );
        } catch (error) {
          throw new Error(friendlyImapError(error));
        }
        if (outcome === "no-trash")
          throw new Error(
            "Schránka nemá složku Koš. Smažte zprávu jen z aplikace.",
          );
        report = {
          trash: outcome.moved ? "moved" : "missing",
          deleted: conversation.deleted.length,
          moved: outcome.moved,
        };
        return next;
      }
      if (command.trash) {
        const credential = credentialList
          .parse(await deps.credentials.read(scope))
          .find((item) => item.mailboxId === mail.mailboxId);
        if (!credential)
          throw new Error(
            "Schránka není připojená. Smažte zprávu jen z aplikace.",
          );
        let outcome: Awaited<ReturnType<MailReader["moveToTrash"]>>;
        try {
          outcome = await deps.reader.moveToTrash(
            {
              imapHost: credential.imapHost,
              username: credential.username,
              password: openMailSecret(
                key,
                scope.tenantId,
                credential.mailboxId,
                credential.secret,
              ),
            },
            credential.mailboxId,
            mail.id,
            locateHint(mail),
          );
        } catch (error) {
          throw new Error(friendlyImapError(error));
        }
        if (outcome === "no-trash")
          throw new Error(
            "Schránka nemá složku Koš. Smažte zprávu jen z aplikace.",
          );
        report = { trash: outcome };
      } else
        report = {
          trash: "skipped",
          ...(conversation ? { deleted: conversation.deleted.length } : {}),
        };
      return next;
    }
    if (command.kind === "mail-send-resolve") {
      if (snapshot.role !== "owner")
        throw new Error("Výsledek odeslání potvrzuje vlastník firmy.");
      const mail = state.mails.find((item) => item.id === command.mailId);
      if (!mail) throw new Error("Zpráva nebyla nalezena.");
      let resolved: unknown;
      try {
        resolved = await deps.credentials.resolveSend(
          scope,
          command.mailId,
          command.outcome,
        );
      } catch {
        throw new Error("Není co potvrzovat. Obnovte stránku.");
      }
      report = { resolved };
      return command.outcome === "sent"
        ? markReplySent(state, mail.id, mail.draft, new Date().toISOString())
        : state;
    }
    if (command.kind === "mail-offer") {
      if (snapshot.role !== "owner" && snapshot.role !== "operator")
        throw new Error("Pro odesílání nemáte oprávnění.");
      const result = await sendOffer(deps, {
        key,
        scope,
        state,
        command,
        workspaceName: snapshot.workspaceName ?? "",
      });
      report = result.report;
      return result.state;
    }
    if (command.kind === "mail-offer-resolve") {
      if (snapshot.role !== "owner")
        throw new Error("Výsledek odeslání potvrzuje vlastník firmy.");
      const next = await recordSentOffer(deps, {
        scope,
        state,
        command,
        workspaceName: snapshot.workspaceName ?? "",
      });
      report = { resolved: command.outcome };
      return next;
    }
    if (command.kind === "mail-notice-resolve") {
      if (snapshot.role !== "owner")
        throw new Error("Výsledek odeslání potvrzuje vlastník firmy.");
      const target = noticeTarget(state, command.runId, command.stopId);
      try {
        await deps.credentials.resolveSend(scope, target.key, command.outcome);
      } catch {
        throw new Error("Není co potvrzovat. Obnovte stránku.");
      }
      report = { resolved: command.outcome };
      return command.outcome === "sent"
        ? markNoticeSent(
            state,
            command.runId,
            command.stopId,
            new Date().toISOString(),
          )
        : state;
    }
    if (command.kind === "mail-notice") {
      if (snapshot.role !== "owner" && snapshot.role !== "operator")
        throw new Error("Pro odesílání nemáte oprávnění.");
      const target = noticeTarget(state, command.runId, command.stopId);
      const box = (state.mailboxes ?? []).find(
        (item) => item.id === command.mailboxId,
      );
      if (!box || box.connection !== "connected" || !box.address)
        throw new Error("Schránka pro odeslání není připojená.");
      const credential = credentialList
        .parse(await deps.credentials.read(scope))
        .find((item) => item.mailboxId === box.id);
      if (!credential?.smtpHost || !credential.smtpPort)
        throw new Error(
          "Schránka nemá nastavené odesílání. Připojte ji v Nastavení znovu.",
        );
      const envelope = {
        mailboxId: box.id,
        from: box.address,
        to: command.to,
        subject: command.subject.trim(),
      };
      const payloadHash = createHash("sha256")
        .update(
          JSON.stringify([
            envelope.mailboxId,
            envelope.to,
            envelope.subject,
            command.body,
          ]),
        )
        .digest("hex");
      const begun = beginResult.parse(
        await deps.credentials.beginSend(scope, {
          mailId: target.key,
          mailboxId: box.id,
          payloadHash,
          recipient: envelope.to,
          subject: envelope.subject,
        }),
      );
      const now = new Date().toISOString();
      if (begun.status === "sent") {
        if (!begun.sameContent)
          throw new Error(
            "Avízo na tento termín už bylo odesláno s jiným textem.",
          );
        report = { send: "sent", repeated: true };
        return markNoticeSent(state, command.runId, command.stopId, now);
      }
      if (begun.status === "limit")
        throw new Error("Denní limit 100 odeslaných e-mailů je vyčerpán.");
      if (begun.status !== "new" || begun.id === undefined)
        throw new Error(
          "Předchozí odeslání avíza nemá potvrzený výsledek. Zkontrolujte složku Odeslané ve své schránce a výsledek potvrďte.",
        );
      const sendId = begun.id;
      try {
        const password = openMailSecret(
          key,
          scope.tenantId,
          box.id,
          credential.secret,
        );
        const sent = await deps.sender.send(
          {
            smtpHost: credential.smtpHost,
            smtpPort: credential.smtpPort,
            username: credential.username,
            password,
          },
          { ...envelope, fromName: box.label },
          command.body,
          [],
        );
        await deps.credentials.completeSend(
          scope,
          sendId,
          "sent",
          sent.messageId,
          null,
        );
        let copied = false;
        try {
          copied = await deps.reader.appendSent(
            {
              imapHost: credential.imapHost,
              username: credential.username,
              password,
            },
            sent.raw,
          );
        } catch {}
        report = { send: "sent", copiedToSent: copied };
        return markNoticeSent(state, command.runId, command.stopId, now);
      } catch (error) {
        const failure =
          error instanceof MailSendError ? error : classifySmtpError(error);
        await deps.credentials
          .completeSend(scope, sendId, failure.outcome, null, failure.message)
          .catch(() => {});
        throw new Error(failure.message);
      }
    }
    if (command.kind === "mail-send") {
      if (snapshot.role !== "owner" && snapshot.role !== "operator")
        throw new Error("Pro odesílání nemáte oprávnění.");
      const mail = state.mails.find((item) => item.id === command.mailId);
      if (!mail) throw new Error("Zpráva nebyla nalezena.");
      const envelope = replyEnvelope(state, mail.id);
      if (!envelope)
        throw new Error(
          "Na tuto zprávu nelze odpovědět ze skutečné schránky (schránka není připojená nebo chybí adresa odesílatele).",
        );
      // Approval is bound to exactly what the person reviewed.
      if (
        command.to !== envelope.to ||
        command.subject !== envelope.subject ||
        command.body !== mail.draft ||
        !command.body.trim()
      )
        throw new Error(
          "Text, adresát nebo předmět se mezitím změnil. Zkontrolujte odpověď znovu.",
        );
      const credentials = credentialList.parse(
        await deps.credentials.read(scope),
      );
      const credential = credentials.find(
        (c) => c.mailboxId === envelope.mailboxId,
      );
      if (!credential?.smtpHost || !credential.smtpPort)
        throw new Error(
          "Schránka nemá nastavené odesílání. Připojte ji v Nastavení znovu.",
        );
      // The uploaded files must be exactly the ones listed in the reviewed command.
      const declared = command.attachments ?? [];
      const uploaded = files.map((file) => ({
        name: file.name,
        size: file.content.length,
        sha256: createHash("sha256").update(file.content).digest("hex"),
      }));
      if (JSON.stringify(declared) !== JSON.stringify(uploaded))
        throw new Error(
          "Přílohy se mezitím změnily. Zkontrolujte odpověď znovu.",
        );
      const payloadHash = createHash("sha256")
        .update(
          JSON.stringify([
            envelope.mailboxId,
            envelope.to,
            envelope.subject,
            envelope.inReplyTo ?? "",
            command.body,
            ...(uploaded.length ? [uploaded.map((file) => file.sha256)] : []),
          ]),
        )
        .digest("hex");
      const sentFiles = uploaded.map(({ name, size }) => ({ name, size }));
      const begun = beginResult.parse(
        await deps.credentials.beginSend(scope, {
          mailId: mail.id,
          mailboxId: envelope.mailboxId,
          payloadHash,
          recipient: envelope.to,
          subject: envelope.subject,
        }),
      );
      const now = new Date().toISOString();
      if (begun.status === "sent") {
        // Already delivered earlier (e.g. the page save failed afterwards): record, never resend.
        if (!begun.sameContent)
          throw new Error("Na tuto zprávu už byla odeslána jiná odpověď.");
        report = { send: "sent", repeated: true };
        return markReplySent(state, mail.id, command.body, now, sentFiles);
      }
      if (begun.status === "limit")
        throw new Error("Denní limit 100 odeslaných e-mailů je vyčerpán.");
      if (begun.status !== "new" || begun.id === undefined)
        throw new Error(
          "Předchozí odeslání této odpovědi nemá potvrzený výsledek. Zkontrolujte složku Odeslané ve své schránce a výsledek potvrďte.",
        );
      const sendId = begun.id;
      const box = (state.mailboxes ?? []).find(
        (b) => b.id === envelope.mailboxId,
      );
      let sent: { messageId: string; raw: Buffer };
      try {
        const password = openMailSecret(
          key,
          scope.tenantId,
          envelope.mailboxId,
          credential.secret,
        );
        sent = await deps.sender.send(
          {
            smtpHost: credential.smtpHost,
            smtpPort: credential.smtpPort,
            username: credential.username,
            password,
          },
          { ...envelope, fromName: box?.label },
          command.body,
          files,
        );
        await deps.credentials.completeSend(
          scope,
          sendId,
          "sent",
          sent.messageId,
          null,
        );
        // A copy in the Sent folder is helpful but never blocks the result.
        let copied = false;
        try {
          copied = await deps.reader.appendSent(
            {
              imapHost: credential.imapHost,
              username: credential.username,
              password,
            },
            sent.raw,
          );
        } catch {}
        report = { send: "sent", copiedToSent: copied };
        return markReplySent(state, mail.id, command.body, now, sentFiles);
      } catch (error) {
        const failure =
          error instanceof MailSendError ? error : classifySmtpError(error);
        await deps.credentials
          .completeSend(scope, sendId, failure.outcome, null, failure.message)
          .catch(() => {});
        throw new Error(failure.message);
      }
    }
    // Synchronize every connected mailbox; one failing mailbox does not stop the others.
    const credentials = credentialList.parse(
      await deps.credentials.read(scope),
    );
    const connected = (state.mailboxes ?? []).filter(
      (box) => box.connection === "connected",
    );
    if (!connected.length) throw new Error("Není připojená žádná schránka.");
    const known = new Set([
      ...state.mails.map((mail) => mail.id),
      ...deletedMailIds(state),
    ]);
    const results = await Promise.all(
      connected.map(async (box) => {
        const credential = credentials.find((c) => c.mailboxId === box.id);
        if (!credential)
          return {
            mailboxId: box.id,
            error: "Chybí přihlašovací údaje. Připojte schránku znovu.",
            fetched: [],
          };
        try {
          const password = openMailSecret(
            key,
            scope.tenantId,
            box.id,
            credential.secret,
          );
          const fetched = await deps.reader.fetchRecent(
            {
              imapHost: credential.imapHost,
              username: credential.username,
              password,
            },
            box.id,
            known,
            { gmailPrimaryOnly: gmailPrimaryOnly(state, box.id) },
          );
          return { mailboxId: box.id, error: null, fetched };
        } catch (error) {
          return {
            mailboxId: box.id,
            error: friendlyImapError(error),
            fetched: [],
          };
        }
      }),
    );
    let next = state,
      added = 0,
      skipped = 0,
      full = false;
    for (const result of results) {
      const merged = mergeFetchedMail(next, result.mailboxId, result.fetched);
      next = merged.state;
      added += merged.added;
      skipped += merged.skipped;
      full ||= merged.full;
    }
    const summary = results.map(({ mailboxId, error }) => ({
      mailboxId,
      error,
    }));
    after = async () => {
      await deps.credentials.recordSync(scope, summary);
      return null;
    };
    report = { added, full, results: summary };
    // Nothing new: keep the saved revision so open windows are not made stale.
    // Skipped older messages of deleted conversations are saved as deleted too.
    return added || skipped ? next : state;
  };
  const response = await handleDemoCommand(
    request,
    persistence,
    mailCommandSchema,
    apply,
    { stockEffects: false, skipUnchanged: true },
  );
  if (!response.ok) return response;
  const body = await response.json();
  const finish = after as (() => Promise<string | null>) | null;
  if (finish)
    try {
      await finish();
    } catch {
      return reply(
        {
          ...body,
          ...report,
          error:
            "Změna se uložila, ale stav připojení se nepodařilo potvrdit. Zkuste to znovu.",
        },
        200,
      );
    }
  return reply({ ...body, ...report });
}

/**
 * Ledger key of a delivery notice: one per route, stop, date and time window,
 * so a changed term can be announced again but the same one never twice.
 */
export function noticeKey(
  runId: string,
  stopId: string,
  date: string,
  window: { from: string; to: string } | undefined,
) {
  return `notice-${createHash("sha256")
    .update(
      JSON.stringify([
        runId,
        stopId,
        date,
        window?.from ?? "",
        window?.to ?? "",
      ]),
    )
    .digest("hex")
    .slice(0, 40)}`;
}
function noticeTarget(state: DemoState, runId: string, stopId: string) {
  const run = state.deliveryRuns?.find((item) => item.id === runId);
  if (!run || !run.stops.includes(stopId))
    throw new Error("Zastávka už v trase není. Obnovte stránku.");
  return {
    run,
    key: noticeKey(run.id, stopId, run.date, run.windows?.[stopId]),
  };
}
function markNoticeSent(
  state: DemoState,
  runId: string,
  stopId: string,
  at: string,
): DemoState {
  return {
    ...state,
    deliveryRuns: state.deliveryRuns?.map((run) =>
      run.id === runId
        ? { ...run, notified: { ...run.notified, [stopId]: at } }
        : run,
    ),
  };
}
