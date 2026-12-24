"use client";
import Link from "next/link";
import { purchaseHref } from "@/domain/purchasing";
import { inventoryHref } from "@/domain/inventory";
import type { CaseViewProps } from "./types";
import { Button, Card } from "@/components/ui";
import { lineProduct } from "@/demo/case-adapter";
import { receiptNotice } from "@/domain/stock";
export function CasePurchasing({
  state,
  quoteId,
  quote,
  order,
  purchases,
  shortages,
  blocked,
  ready,
  verified,
  setVerified,
  run,
  action,
  ownCompany,
  label,
}: CaseViewProps) {
  return (
    <>
      <Card>
        <h3>Materiál a dostupnost</h3>
        {quote.lines.map((line, index) => {
          const product = lineProduct(line, state);
          return "service" in product && product.service ? null : (
            <div className="case-row" key={line.id}>
              <div>
                <strong>
                  <Link href={inventoryHref(product.id)}>{product.name}</Link>
                </strong>
                <small>
                  Požadováno: {line.qty} {product.unit}
                </small>
              </div>
              <span
                className={`case-availability ${Number(shortages[index]) > 0 ? "short" : ""}`}
              >
                {Number(shortages[index]) > 0
                  ? `Chybí ${shortages[index]} ${product.unit}`
                  : "Skladem"}
              </span>
            </div>
          );
        })}
        <p className="case-muted">
          Nedostatek počítá se zásobou, kterou nedrží jiné zakázky. Příjem
          nákupu navýší sklad a odeslání zakázky materiál odepíše.
        </p>
        {!quote.purchaseCreated && (
          <Button
            primary
            data-action="qbuy"
            disabled={blocked || !order}
            onClick={() =>
              action(
                "prepare-purchases",
                "Nákupní návrhy připraveny. Žádné skutečné objednávky nebyly odeslány.",
              )
            }
          >
            Připravit nákup chybějících položek
          </Button>
        )}
        {!order && (
          <p className="case-muted">
            Nejprve potvrďte nabídku v části Kalkulace.
          </p>
        )}
      </Card>
      <Card>
        <h3>Propojené nákupy</h3>
        {purchases.map((purchase) => (
          <div className="case-row" key={purchase.id}>
            <div>
              <strong>
                <Link href={purchaseHref(purchase.id)}>{purchase.name}</Link>
              </strong>
              <small>
                {purchase.qty} / {purchase.supplier}
              </small>
              <small>
                {label(
                  purchase.received
                    ? "Přijato (demo)"
                    : purchase.approved
                      ? "Schváleno (demo)"
                      : "Čeká na schválení",
                )}
              </small>
            </div>
            {!purchase.received && (
              <Button
                primary
                disabled={blocked}
                data-purchase-id={purchase.id}
                onClick={() =>
                  run(
                    {
                      kind: purchase.approved ? "receive" : "approve-purchase",
                      quoteId,
                      purchaseId: purchase.id!,
                    },
                    purchase.approved
                      ? receiptNotice(state, purchase)
                      : ownCompany
                        ? "Nákup schválen. Objednejte ho u dodavatele, aplikace nic neposílá."
                        : "Nákup schválen pouze v demo režimu.",
                  )
                }
              >
                {purchase.approved
                  ? "Potvrdit příjem"
                  : label("Schválit nákup (demo)")}
              </Button>
            )}
          </div>
        ))}
        {!purchases.length && (
          <p className="case-muted">Žádné propojené nákupy.</p>
        )}
        {order && !ready && (
          <div className="case-verification">
            <label>
              <input
                type="checkbox"
                checked={verified}
                onChange={(event) => setVerified(event.target.checked)}
              />
              Dostupnost materiálu jsem ručně ověřil(a).
            </label>
            <Button
              primary
              data-action="caseReady"
              disabled={
                blocked || !verified || purchases.some((p) => !p.received)
              }
              onClick={() =>
                run(
                  { kind: "ready", quoteId, acknowledged: true },
                  label("Materiál ručně ověřen; zakázka je připravená (demo)."),
                )
              }
            >
              Materiál ověřen – připraveno
            </Button>
            {purchases.some((p) => !p.received) && (
              <small>Nejprve potvrďte příjem propojených nákupů.</small>
            )}
          </div>
        )}
      </Card>
    </>
  );
}
