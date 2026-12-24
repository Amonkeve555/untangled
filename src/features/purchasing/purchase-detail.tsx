"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button, Card } from "@/components/ui";
import { useCompanyLabel } from "@/demo/repository";
import {
  purchaseHref,
  purchaseSignature,
  type PurchaseCommand,
  type PurchaseRow,
} from "@/domain/purchasing";
const statusLabel = {
  proposed: "Čeká na schválení",
  approved: "Schváleno (demo)",
  received: "Přijato (demo)",
};
export function PurchaseDetail({
  row,
  blocked,
  onRun,
  feedback,
  onSelect,
}: {
  row: PurchaseRow;
  blocked: boolean;
  feedback?: ReactNode;
  onSelect(id: string): void;
  onRun(command: PurchaseCommand): Promise<boolean>;
}) {
  const { purchase } = row;
  const label = useCompanyLabel();
  return (
    <Card className="purchase-detail" aria-label="Detail nákupu">
      <div className="eyebrow">DETAIL NÁVRHU</div>
      <h3 id="purchase-detail-heading" tabIndex={-1}>
        {purchase.name}
      </h3>
      <span className={`purchase-badge ${row.status}`}>
        {label(statusLabel[row.status])}
      </span>
      <dl className="purchase-values">
        <div>
          <dt>Množství</dt>
          <dd>{row.quantityLabel}</dd>
        </div>
        <div>
          <dt>Dodavatel</dt>
          <dd>{purchase.supplier}</dd>
        </div>
        <div>
          <dt>Zdroj</dt>
          <dd>{row.sourceLabel}</dd>
        </div>
      </dl>
      <div className="purchase-links">
        {row.sourceHref && (
          <Link className="button" href={row.sourceHref}>
            {row.origin === "case" ? "Materiál zakázky" : "Detail skladu"} ↗
          </Link>
        )}
        {row.materialHref && row.origin !== "stock" && (
          <Link className="button" href={row.materialHref}>
            Materiál ve skladu ↗
          </Link>
        )}
      </div>
      {!row.actionable && (
        <p className="purchase-warning">
          Zdrojová zakázka není dostupná nebo potvrzená. Tento nákup teď nelze
          schválit ani přijmout.
        </p>
      )}
      {!!row.overlaps.length && (
        <div className="purchase-overlap">
          <h4>Možný překryv nákupů</h4>
          <p>
            Stejný materiál a jednotka jsou i v dalších nepřijatých návrzích.
            Porovnejte jejich účel před schválením; může jít i o oprávněnou
            samostatnou potřebu.
          </p>
          {row.overlaps.map((other) => (
            <Link
              className="purchase-related"
              key={other.id}
              href={purchaseHref(other.id)}
              onClick={() => onSelect(other.id)}
              scroll={false}
            >
              <strong>{other.sourceLabel} ↗</strong>
              <span>
                {other.qty} · {other.supplier}
              </span>
            </Link>
          ))}
          <small>Návrhy automaticky neslučujeme ani nesčítáme.</small>
        </div>
      )}
      {!row.linkedMaterial && (
        <p className="purchase-warning">
          Bez přesné materiálové vazby. Překryvy s jinými návrhy nelze
          spolehlivě ověřit; porovnejte je ručně.
        </p>
      )}
      {row.status !== "received" && (
        <div className="purchase-actions">
          <Button
            primary
            disabled={blocked || !row.actionable}
            onClick={() =>
              onRun({
                kind:
                  row.status === "proposed"
                    ? "purchase-approve"
                    : "purchase-receive",
                purchaseId: row.id,
                expected: purchaseSignature(purchase),
              })
            }
          >
            {label(
              row.status === "proposed"
                ? "Schválit nákup (demo)"
                : "Potvrdit příjem (demo)",
            )}
          </Button>
        </div>
      )}
      {feedback}
      <p className="purchase-muted">
        Schválení ani příjem nic neodesílá dodavateli. Příjem položky ze
        skladového ceníku navýší zásobu a zapíše se do historie pohybů.
      </p>
    </Card>
  );
}
export { statusLabel };
