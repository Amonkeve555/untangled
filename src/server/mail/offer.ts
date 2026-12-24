import { createHash } from "node:crypto";
import type { DemoState } from "@/demo/schema";
import type { WorkspaceScope } from "@/domain/workspace-access";
import {
  offerContent,
  offerFileName,
  offerFingerprint,
  offerSent,
  recordOffer,
  sendableOffer,
} from "@/domain/offer";
import { offerPdf } from "@/domain/offer-pdf";
import { replyEnvelope, type MailCommand } from "@/domain/mail-sync";
import type { MailDependencies } from "./handler";
import { beginResult, credentialList } from "./records";
import { openMailSecret } from "./secret";
import { classifySmtpError, MailSendError } from "./smtp";

const sha256 = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
/**
 * Ledger key of one approved version of an offer. The ledger accepts messages that do not
 * reply to a received one only under a "notice-" key (migration delivery_notice_send).
 */
export const offerKey = (
  quoteId: string,
  version: number,
  approvedAt: string,
) => `notice-${sha256(["offer", quoteId, version, approvedAt]).slice(0, 40)}`;

type Input<Kind extends MailCommand["kind"]> = {
  scope: WorkspaceScope;
  state: DemoState;
  command: Extract<MailCommand, { kind: Kind }>;
  workspaceName: string;
};

/**
 * Sends the reviewed offer as a reply in the inquiry's conversation. The server builds the
 * document from the approved version itself and refuses anything that differs from what the
 * person saw. The send is reserved first, so one version never goes out twice.
 */
export async function sendOffer(
  deps: MailDependencies,
  {
    key,
    scope,
    state,
    command,
    workspaceName,
  }: Input<"mail-offer"> & { key: Buffer },
): Promise<{ state: DemoState; report: Record<string, unknown> }> {
  const { quote, mail, approvedAt } = sendableOffer(
    state,
    command.quoteId,
    command.version,
  );
  if (offerSent(quote))
    throw new Error("Tato verze nabídky už zákazníkovi odešla.");
  const envelope = replyEnvelope(state, mail.id);
  if (!envelope)
    throw new Error(
      "Nabídku nejde odeslat z aplikace: schránka není připojená, nebo u poptávky chybí adresa.",
    );
  const content = offerContent(state, quote.id, workspaceName);
  if (
    command.to !== envelope.to ||
    command.subject !== envelope.subject ||
    command.content !== (await offerFingerprint(content))
  )
    throw new Error("Nabídka se mezitím změnila. Zkontrolujte ji znovu.");
  const credential = credentialList
    .parse(await deps.credentials.read(scope))
    .find((item) => item.mailboxId === envelope.mailboxId);
  if (!credential?.smtpHost || !credential.smtpPort)
    throw new Error(
      "Schránka nemá nastavené odesílání. Připojte ji v Nastavení znovu.",
    );
  const file = {
    name: offerFileName(content),
    content: Buffer.from(offerPdf(content)),
  };
  const at = new Date().toISOString();
  const sent = () =>
    recordOffer(
      state,
      quote.id,
      {
        version: command.version,
        at,
        via: "mail",
        to: envelope.to,
        body: command.body,
        file: { name: file.name, size: file.content.length },
      },
      workspaceName,
    );
  const begun = beginResult.parse(
    await deps.credentials.beginSend(scope, {
      mailId: offerKey(quote.id, command.version, approvedAt),
      mailboxId: envelope.mailboxId,
      payloadHash: sha256([
        envelope.mailboxId,
        envelope.to,
        envelope.subject,
        envelope.inReplyTo ?? "",
        command.body,
        command.content,
      ]),
      recipient: envelope.to,
      subject: envelope.subject,
    }),
  );
  if (begun.status === "sent") {
    // It left earlier and only the save after it failed: record it, never send again.
    if (!begun.sameContent)
      throw new Error("Tato verze nabídky už odešla s jiným textem.");
    return { state: sent(), report: { send: "sent", repeated: true } };
  }
  if (begun.status === "limit")
    throw new Error("Denní limit 100 odeslaných e-mailů je vyčerpán.");
  if (begun.status !== "new" || begun.id === undefined)
    throw new Error(
      "Předchozí odeslání nabídky nemá potvrzený výsledek. Zkontrolujte složku Odeslané ve své schránce a výsledek potvrďte.",
    );
  const box = (state.mailboxes ?? []).find(
    (item) => item.id === envelope.mailboxId,
  );
  try {
    const login = {
      username: credential.username,
      password: openMailSecret(
        key,
        scope.tenantId,
        envelope.mailboxId,
        credential.secret,
      ),
    };
    const message = await deps.sender.send(
      {
        ...login,
        smtpHost: credential.smtpHost,
        smtpPort: credential.smtpPort,
      },
      { ...envelope, fromName: box?.label },
      command.body,
      [file],
    );
    await deps.credentials.completeSend(
      scope,
      begun.id,
      "sent",
      message.messageId,
      null,
    );
    // A copy in the Sent folder is helpful but never blocks the result.
    const copied = await deps.reader
      .appendSent({ ...login, imapHost: credential.imapHost }, message.raw)
      .catch(() => false);
    return { state: sent(), report: { send: "sent", copiedToSent: copied } };
  } catch (error) {
    const failure =
      error instanceof MailSendError ? error : classifySmtpError(error);
    await deps.credentials
      .completeSend(scope, begun.id, failure.outcome, null, failure.message)
      .catch(() => {});
    throw new Error(failure.message);
  }
}

/** The owner looked into the Sent folder and says what happened to an uncertain send. */
export async function recordSentOffer(
  deps: MailDependencies,
  { scope, state, command, workspaceName }: Input<"mail-offer-resolve">,
): Promise<DemoState> {
  const { quote, mail, approvedAt } = sendableOffer(
    state,
    command.quoteId,
    command.version,
  );
  try {
    await deps.credentials.resolveSend(
      scope,
      offerKey(quote.id, command.version, approvedAt),
      command.outcome,
    );
  } catch {
    throw new Error("Není co potvrzovat. Obnovte stránku.");
  }
  if (command.outcome === "failed") return state;
  return recordOffer(
    state,
    quote.id,
    {
      version: command.version,
      at: new Date().toISOString(),
      via: "mail",
      to: replyEnvelope(state, mail.id)?.to,
    },
    workspaceName,
  );
}
