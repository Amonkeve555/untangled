"use client";
import Link from "next/link";
import { useState } from "react";
import type { CaseViewProps } from "./types";
import { Button } from "@/components/ui";
import { useDemoRepository } from "@/demo/repository";
import { missingCompanyDetails } from "@/domain/company";
import { pragueDate } from "@/domain/dates";
import { isWrittenInquiry } from "@/domain/mail-flags";
import { replyAddress, replyEnvelope } from "@/domain/mail-sync";
import { reminderDue } from "@/domain/next-step";
import { offerContent, offerDay, offerSent } from "@/domain/offer";
import { downloadOffer } from "./offer-file";
import { OfferSend } from "./offer-send";

/**
 * The offer of a real inquiry: approve the prices, send the document and note the answer.
 * Approving never sends anything; sending has its own review.
 */
export function OfferPanel({
  state,
  quoteId,
  quote,
  mail,
  blocked,
  action,
  run,
  report,
  go,
}: CaseViewProps) {
  const repository = useDemoRepository();
  const [preparing, setPreparing] = useState(false);
  const version = quote.version ?? 1;
  const approved = quote.state !== "Koncept",
    confirmed = quote.state === "Zakázka potvrzena";
  const sent = offerSent(quote);
  const waits = !!sent && quote.state === "Nabídka odeslána";
  const reminders = sent?.reminders ?? [];
  const remindNow = waits && reminderDue(state, quote, pragueDate());
  const live = !!replyEnvelope(state, mail.id);
  const missing = missingCompanyDetails(state);
  const canSend = repository.role === "owner" || repository.role === "operator";
  const download = async () => {
    setPreparing(true);
    try {
      await downloadOffer(
        offerContent(state, quoteId, repository.workspaceName ?? ""),
      );
    } catch {
      report({ error: "Nabídku se nepodařilo připravit. Zkuste to znovu." });
    } finally {
      setPreparing(false);
    }
  };
  const time = (at: string) =>
    new Date(at).toLocaleString("cs-CZ", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Europe/Prague",
    });
  return (
    <div className="offer-panel">
      <p>
        {!approved
          ? "Schválením se ceny této revize uzamknou. Zákazníkovi se tím nic neodešle."
          : sent
            ? `${sent.via === "mail" ? "Odešla" : "Předaná mimo aplikaci"} ${time(sent.at)}${sent.to ? ` na ${sent.to}` : ""}.${sent.validUntil ? ` Platí do ${offerDay(sent.validUntil)}.` : ""}${reminders.length ? ` Připomenutá ${time(reminders.at(-1)!.at)}.` : ""}`
            : "Nabídka je schválená, zákazníkovi zatím neodešla."}
      </p>
      {!sent && missing.length > 0 && (
        <p className="offer-missing">
          Na nabídce zatím chybí {missing.join(", ")}.{" "}
          <Link href="/settings/company">Doplnit údaje firmy ↗</Link>
        </p>
      )}
      <div className="case-actions">
        {!approved && (
          <Button
            primary
            disabled={blocked}
            data-action="qsend"
            onClick={() =>
              action(
                "approve-quote",
                "Nabídka je schválená. Teď ji pošlete zákazníkovi.",
              )
            }
          >
            Schválit nabídku
          </Button>
        )}
        {approved && !sent && !confirmed && live && canSend && (
          <OfferSend
            quoteId={quoteId}
            mailId={mail.id}
            disabled={blocked}
            onSent={(to) => report({ notice: `Nabídka odešla na ${to}.` })}
          />
        )}
        {waits && live && canSend && (
          <OfferSend
            // Every reminder starts with a fresh text.
            key={reminders.length}
            quoteId={quoteId}
            mailId={mail.id}
            disabled={blocked}
            primary={remindNow}
            reminder={{ order: reminders.length + 1, sentAt: sent.at }}
            onSent={(to) => report({ notice: `Připomínka odešla na ${to}.` })}
          />
        )}
        {remindNow && (
          <Button
            disabled={blocked}
            onClick={() =>
              run(
                {
                  kind: "offer-reminded",
                  quoteId,
                  version,
                  reminder: reminders.length + 1,
                },
                "Zapsáno, že jste nabídku připomněli.",
              )
            }
          >
            Připomněl(a) jsem ji jinak
          </Button>
        )}
        {quote.state === "Nabídka odeslána" && (
          <Button
            primary={!!sent && !(remindNow && live && canSend)}
            disabled={blocked}
            data-action="qconfirm"
            onClick={() => action("confirm", "Zakázka je vytvořená.")}
          >
            Zákazník potvrdil – vytvořit zakázku
          </Button>
        )}
        {confirmed && (
          <Button onClick={() => go("purchasing")}>
            Zkontrolovat materiál a nákup
          </Button>
        )}
        <Button
          disabled={blocked || preparing || !quote.lines.length}
          data-action="offerDownload"
          onClick={() => void download()}
        >
          {preparing
            ? "Připravuji PDF…"
            : approved
              ? "Stáhnout PDF"
              : "Náhled v PDF"}
        </Button>
        {quote.state === "Nabídka odeslána" && (
          <>
            {!sent && (
              <Button
                disabled={blocked}
                onClick={() =>
                  run(
                    { kind: "offer-sent", quoteId, version },
                    "Zapsáno, že nabídku zákazník má.",
                  )
                }
              >
                Předal(a) jsem ji jinak
              </Button>
            )}
            <Button
              disabled={blocked}
              onClick={() =>
                action("revise", "Nová revize je připravená k úpravám.")
              }
            >
              Vytvořit novou revizi
            </Button>
          </>
        )}
      </div>
      {approved &&
        !sent &&
        !confirmed &&
        !live &&
        (isWrittenInquiry(mail) && !replyAddress(mail) ? (
          <p className="case-muted">
            E-mail zákazníka tu chybí. Doplňte ho u poptávky v části Komunikace,
            nebo nabídku předejte jinak.
          </p>
        ) : (
          <p className="case-muted">
            Z aplikace nabídka odejde, až bude připojená firemní schránka.{" "}
            <Link href="/settings/mail">Připojit schránku ↗</Link>
          </p>
        ))}
    </div>
  );
}
