"use client";
import type { CaseViewProps } from "./types";
import { Button, Card } from "@/components/ui";
import { formatMoney } from "@/domain/dashboard";
import { caseTotals, quoteDocument } from "@/domain/cases";
export function CaseDocuments({
  quoteId,
  quote,
  state,
  totals,
  blocked,
  documentName,
  setDocumentName,
  run,
  ownCompany,
  label,
}: CaseViewProps) {
  return (
    <Card>
      <h3>Dokumenty a přílohy</h3>
      <div className="case-row">
        <div>
          <strong>{quote.id} / Cenová nabídka</strong>
          <small>
            Revize {quote.version ?? 1} / {formatMoney(totals.gross)} s DPH
          </small>
        </div>
        <Button
          data-action="caseDownload"
          disabled={blocked}
          onClick={() => {
            const url = URL.createObjectURL(
              new Blob([quoteDocument(quote, state, !ownCompany)], {
                type: "text/html;charset=utf-8",
              }),
            );
            const link = document.createElement("a");
            link.href = url;
            link.download = `${quote.id}${ownCompany ? "" : "-demo"}.html`;
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }}
        >
          Stáhnout HTML nabídku
        </Button>
      </div>
      {quote.docs?.map((name) => (
        <div className="case-row" key={name}>
          <div>
            <strong>{name}</strong>
            <small>Evidence názvu přílohy / bez souboru</small>
          </div>
        </div>
      ))}
      <form
        className="case-document-form"
        onSubmit={async (event) => {
          event.preventDefault();
          if (
            await run(
              { kind: "add-document", quoteId, name: documentName },
              "Název dokumentu uložen.",
            )
          )
            setDocumentName("");
        }}
      >
        <label htmlFor="docName">Název přílohy nebo dokumentu</label>
        <input
          id="docName"
          maxLength={120}
          value={documentName}
          onChange={(event) => setDocumentName(event.target.value)}
          placeholder="Například specifikace-terasy.pdf"
        />
        <Button type="submit" disabled={blocked || !documentName.trim()}>
          Přidat evidenci dokumentu
        </Button>
      </form>
      <p className="case-muted">
        Ukládají se pouze názvy příloh. HTML nabídka se vytvoří lokálně z
        uložených dat, bez nákupních cen, marže a interních poznámek.
      </p>
      {!!quote.approvedRevisions?.length && (
        <div className="case-revisions">
          <h4>{label("Schválené revize (demo)")}</h4>
          {quote.approvedRevisions.map((revision) => (
            <p key={revision.version}>
              Revize {revision.version}:{" "}
              {formatMoney(caseTotals(revision).gross)} s DPH
            </p>
          ))}
        </div>
      )}
    </Card>
  );
}
