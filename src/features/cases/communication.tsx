"use client";
import Link from "next/link";
import type { CaseViewProps } from "./types";
import { Button, Card } from "@/components/ui";
import { SendReply } from "@/features/mail/send-reply";
import { isAnswered, isRealMail } from "@/domain/mail-flags";
import { replyEnvelope } from "@/domain/mail-sync";
import { sentOffers } from "@/domain/offer";
import { ThreadEntries } from "@/features/mail/thread";
export function CaseCommunication({
  state,
  quoteId,
  mail,
  blocked,
  pending,
  drafts,
  field,
  action,
  report,
  sourceLink,
}: CaseViewProps) {
  // Real mail is answered only by really sending it; samples keep the demo approval.
  const real = isRealMail(mail),
    live = real && !!replyEnvelope(state, mail.id),
    answered = isAnswered(mail);
  const draft = drafts.reply ?? mail.draft;
  const offers = sentOffers(state, [mail]);
  return (
    <>
      <Card>
        <div className="case-card-heading">
          <div>
            <div className="eyebrow">ZDROJOVÁ POPTÁVKA</div>
            <h3>{mail.subject}</h3>
            <small>
              {mail.from} / {mail.provider}
            </small>
          </div>
          {sourceLink}
        </div>
        <p className="case-message">{mail.body}</p>
        <ThreadEntries
          entries={offers.map((offer) => ({ kind: "offer", offer }))}
        />
      </Card>
      <Card>
        <h3>{real && answered ? "Vaše odpověď" : "Návrh odpovědi"}</h3>
        <p className="case-muted">
          {!real
            ? "Odpověď je ukázková. Žádný skutečný e-mail nebude odeslán."
            : answered
              ? "Tento text odešel zákazníkovi."
              : live
                ? "Text před odesláním zkontrolujte. Odešle se z vaší schránky až po potvrzení."
                : "Schránka teď není připojená, proto odsud odpověď neodejde. Text si můžete připravit."}
        </p>
        <label className="sr-only" htmlFor="caseDraft">
          Návrh odpovědi zákazníkovi
        </label>
        <textarea
          id="caseDraft"
          rows={6}
          maxLength={10000}
          readOnly={real && answered}
          value={draft}
          onChange={(event) =>
            field("reply", event.target.value, {
              kind: "reply",
              quoteId,
              value: event.target.value,
            })
          }
        />
        <div className="case-actions">
          {live ? (
            <SendReply
              mailId={mail.id}
              draft={draft}
              dirty={drafts.reply !== undefined || pending > 0}
              onResult={report}
            />
          ) : real ? (
            !answered && (
              <Link className="button" href="/settings/mail">
                Připojit schránku ↗
              </Link>
            )
          ) : (
            <>
              <Button
                primary
                data-action="caseSend"
                disabled={blocked || !!mail.sent || !mail.draft.trim()}
                onClick={() =>
                  action(
                    "approve-reply",
                    "Odpověď schválena. Odeslání pouze simulováno.",
                  )
                }
              >
                {mail.sent
                  ? "Odpověď schválena (demo)"
                  : "Schválit odpověď (demo)"}
              </Button>
              <span className="case-muted">
                {mail.sent ? "Vyřízeno v ukázce" : "Čeká na odpověď"}
              </span>
            </>
          )}
        </div>
      </Card>
    </>
  );
}
