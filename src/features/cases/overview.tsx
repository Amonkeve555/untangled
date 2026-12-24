"use client";
import type { CaseViewProps } from "./types";
import { Button, Card } from "@/components/ui";
import { invoiceState } from "@/domain/billing";
import { isWrittenInquiry } from "@/domain/mail-flags";
import { offerStatus } from "@/domain/offer";
export function CaseOverview({
  quoteId,
  quote,
  mail,
  order,
  locked,
  ready,
  drafts,
  next,
  go,
  field,
  ownCompany,
  label,
}: CaseViewProps) {
  return (
    <>
      <Card>
        <div className="eyebrow">DALŠÍ KROK</div>
        <h3>
          {order?.status === "Dokončeno"
            ? "Zakázka je dokončena"
            : "Vše důležité na jednom místě"}
        </h3>
        <p>
          {!locked
            ? "Zkontrolujte položky, ceny a místo dodání před schválením nabídky."
            : !order
              ? offerStatus(quote) === "Nabídka schválena"
                ? "Nabídka je schválená, ale zákazník ji ještě nemá. Pošlete ji v části Kalkulace."
                : "Nabídka je uzamčená. Zaznamenejte potvrzení zákazníka, nebo připravte novou revizi."
              : !ready
                ? "Ověřte materiál a propojené nákupy před plánováním doručení."
                : invoiceState(order) === "due"
                  ? "Zákazník má doručeno. Vystavte fakturu a poznamenejte si ji v části Dokumenty."
                  : order.status === "Dokončeno"
                    ? "Doručeno a vyřízeno. Nabídku a přílohy najdete v části Dokumenty."
                    : "Materiál je připravený. Průběh doručení najdete v sekci Rozvoz."}
        </p>
        <Button primary onClick={() => go(next.section)}>
          {next.label} ↗
        </Button>
      </Card>
      <Card>
        <h3>Historie zakázky</h3>
        <ol className="case-history">
          <li>
            <span className="history-dot" />
            <div>
              <strong>Poptávka přijata</strong>
              <small>
                {isWrittenInquiry(mail) && `${mail.provider} · `}
                {mail.subject}
              </small>
            </div>
          </li>
          {quote.events?.map((event, index) => (
            <li key={`${event.date}-${index}`}>
              <span className="history-dot" />
              <div>
                <strong>{label(event.text)}</strong>
                <small>{event.date}</small>
              </div>
            </li>
          ))}
        </ol>
        {!quote.events?.length && (
          <p className="case-muted">
            Další akce se zde zaznamenají po úspěšném uložení.
          </p>
        )}
      </Card>
      <Card>
        <h3>Interní poznámky</h3>
        <label className="sr-only" htmlFor="caseNote">
          Interní poznámky
        </label>
        <textarea
          id="caseNote"
          rows={5}
          maxLength={10000}
          placeholder="Dohody se zákazníkem, specifikace…"
          value={drafts.notes ?? quote.notes ?? ""}
          onChange={(event) =>
            field("notes", event.target.value, {
              kind: "notes",
              quoteId,
              value: event.target.value,
            })
          }
        />
        <small className="case-muted">
          {ownCompany
            ? "Jen pro vás a kolegy."
            : "Pouze pro tuto fiktivní zakázku."}{" "}
          Nezobrazí se v nabídce pro zákazníka.
        </small>
      </Card>
    </>
  );
}
