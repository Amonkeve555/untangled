"use client";
import type { CaseViewProps } from "./types";
import { Button, Card } from "@/components/ui";
import { useDemoRepository } from "@/demo/repository";
import { caseTotals, formatGross, vatRate } from "@/domain/totals";
import { offerContent } from "@/domain/offer";
import { BillingCard } from "@/features/orders/billing";
import { CompanyDocuments } from "@/features/settings/documents";
import { downloadOffer } from "./offer-file";
export function CaseDocuments({
  quoteId,
  quote,
  order,
  state,
  totals,
  blocked,
  documentName,
  setDocumentName,
  run,
  report,
  label,
}: CaseViewProps) {
  const { workspaceName, cloud } = useDemoRepository();
  return (
    <>
      {order && <BillingCard order={order} state={state} disabled={blocked} />}
      <Card>
        <h3>{cloud ? "Nabídka" : "Dokumenty a přílohy"}</h3>
        <div className="case-row">
          <div>
            <strong>{quote.id} / Cenová nabídka</strong>
            <small>
              Revize {quote.version ?? 1} /{" "}
              {formatGross(totals.gross, vatRate(quote))}
            </small>
          </div>
          <Button
            data-action="caseDownload"
            disabled={blocked}
            onClick={() =>
              void downloadOffer(
                offerContent(state, quoteId, workspaceName ?? "Dřevo Smutný"),
              ).catch(() =>
                report({
                  error: "Nabídku se nepodařilo připravit. Zkuste to znovu.",
                }),
              )
            }
          >
            Stáhnout nabídku v PDF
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
        {/* Signed-in companies keep real files; the local sample only writes names down. */}
        {!cloud && (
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
        )}
        <p className="case-muted">
          {cloud
            ? "V nabídce nejsou nákupní ceny, marže ani interní poznámky."
            : "Ukládají se pouze názvy příloh. V nabídce nejsou nákupní ceny, marže ani interní poznámky."}
          {cloud &&
            !order &&
            " Soubory k zakázce přidáte, jakmile ji zákazník potvrdí."}
        </p>
        {!!quote.approvedRevisions?.length && (
          <div className="case-revisions">
            <h4>{label("Schválené revize (demo)")}</h4>
            {quote.approvedRevisions.map((revision) => (
              <p key={revision.version}>
                Revize {revision.version}:{" "}
                {formatGross(
                  caseTotals({ ...revision, discounts: quote.discounts }).gross,
                  revision.taxRate,
                )}
              </p>
            ))}
          </div>
        )}
      </Card>
      {order?.id && <CompanyDocuments orderId={order.id} />}
    </>
  );
}
