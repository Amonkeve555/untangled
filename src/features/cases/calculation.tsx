"use client";
import { AddressInput } from "@/components/address-input";
import Link from "next/link";
import { useState } from "react";
import { inventoryHref } from "@/domain/inventory";
import { AiLines } from "./ai-lines";
import { OfferPanel } from "./offer-panel";
import type { CaseViewProps } from "./types";
import { Button, Card } from "@/components/ui";
import { getProducts, lineProduct } from "@/demo/case-adapter";
import { formatMoney } from "@/domain/dashboard";
import { transportProduct } from "@/domain/cases";
import { discountOf, vatLabel, vatRate } from "@/domain/totals";
import { isRealOffer } from "@/domain/offer";
import { TransportEstimate } from "./transport-estimate";
import { companyDepot } from "@/domain/delivery-runs";
/** Discount on the whole calculation, in percent or in crowns without VAT. */
function DiscountField({
  quoteId,
  quote,
  totals,
  locked,
  drafts,
  errors,
  field,
}: CaseViewProps) {
  const saved = discountOf(quote);
  const [chosen, setChosen] = useState<"percent" | "amount" | null>(null);
  const unit = chosen ?? (saved?.kind === "amount" ? "amount" : "percent");
  const value = drafts.discount ?? saved?.value.replace(".", ",") ?? "";
  if (locked && !saved) return null;
  const change = (nextUnit: typeof unit, nextValue: string) => {
    setChosen(nextUnit);
    // Without any number there is nothing to save, only the unit changed.
    if (nextValue || value)
      void field("discount", nextValue, {
        kind: "discount",
        quoteId,
        unit: nextUnit,
        value: nextValue,
      });
  };
  return (
    <div className="case-discount">
      <label htmlFor="qdiscount">Sleva</label>
      <input
        id="qdiscount"
        inputMode="decimal"
        maxLength={30}
        placeholder="0"
        disabled={locked}
        value={value}
        aria-invalid={!!errors.discount}
        onChange={(event) => change(unit, event.target.value)}
      />
      <select
        aria-label="Jednotka slevy"
        disabled={locked}
        value={unit}
        onChange={(event) =>
          change(event.target.value === "amount" ? "amount" : "percent", value)
        }
      >
        <option value="percent">%</option>
        <option value="amount">Kč bez DPH</option>
      </select>
      {saved && (
        <span>
          −{formatMoney(totals.discount)} z {formatMoney(totals.subtotal)}
        </span>
      )}
    </div>
  );
}
export function CaseCalculation(props: CaseViewProps) {
  const {
    state,
    quoteId,
    quote,
    totals,
    shortages,
    locked,
    pending,
    blocked,
    drafts,
    errors,
    run,
    field,
    sourceLink,
    approveActions,
    ownCompany,
  } = props;
  const real = isRealOffer(quote);
  const goods = getProducts(state);
  const transport = transportProduct(state);
  const transportLine = transport
    ? quote.lines.find((line) => {
        try {
          return lineProduct(line, state).id === transport.id;
        } catch {
          return false;
        }
      })
    : undefined;
  return (
    <>
      <Card>
        <div className="case-card-heading">
          <div>
            <div className="eyebrow">KALKULACE A NABÍDKA</div>
            <h3>Položky a ceny</h3>
          </div>
          {sourceLink}
        </div>
        <p className="case-muted">
          {ownCompany
            ? "Zboží a ceny se berou z vašeho skladu. Ověřte množství, ceny a dopravu. Zásoba se rezervuje až potvrzením zakázky."
            : "Fiktivní ceník. Ověřte materiál, množství, ceny a dopravu. Zásoba není rezervovaná."}
        </p>
        {locked && (
          <div className="case-lock">
            Schválená revize {quote.version ?? 1} je uzamčená.
            {quote.state === "Nabídka odeslána"
              ? " Pro změny vytvořte novou revizi."
              : " Zakázka je potvrzená."}
          </div>
        )}
        {real && (
          <label className="case-place" htmlFor="qcustomer">
            Zákazník na nabídce
            <input
              id="qcustomer"
              maxLength={200}
              // The name is part of what was approved and stays with every later version.
              disabled={locked || !!quote.approvedRevisions?.length}
              value={drafts.customer ?? quote.customer}
              aria-invalid={!!errors.customer}
              onChange={(event) =>
                field("customer", event.target.value, {
                  kind: "customer",
                  quoteId,
                  value: event.target.value,
                })
              }
            />
          </label>
        )}
        <label className="case-place" htmlFor="qplace">
          Místo dodání
          <AddressInput
            id="qplace"
            maxLength={300}
            disabled={locked}
            value={drafts.place ?? quote.place}
            onValueChange={(value) =>
              field("place", value, {
                kind: "place",
                quoteId,
                value,
              })
            }
          />
        </label>
        {!locked && (
          <TransportEstimate
            place={drafts.place ?? quote.place}
            origin={companyDepot(state)}
            pricePerKm={transportLine?.price ?? transport?.price ?? null}
            currentKm={transportLine?.qty ?? null}
            disabled={blocked}
            onUse={(km) => run({ kind: "transport", quoteId, km })}
          />
        )}
        {real && !locked && goods.length > 0 && <AiLines {...props} />}
        <div
          className="case-table-scroll"
          role="region"
          tabIndex={0}
          aria-label="Položky kalkulace, tabulku lze posouvat vodorovně"
        >
          <table className="table quote-table">
            <thead>
              <tr>
                <th>Položka</th>
                <th>Množství</th>
                <th>Nákup / MJ</th>
                <th>Prodej / MJ</th>
                <th>Bez DPH</th>
                <th>Dostupnost</th>
                <th>
                  <span className="sr-only">Akce</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {quote.lines.map((line, index) => {
                const product = lineProduct(line, state);
                return (
                  <tr key={line.id} data-line-id={line.id}>
                    <td>
                      <select
                        aria-label={`Položka ${product.name}`}
                        disabled={locked || pending > 0}
                        value={drafts[`product:${line.id}`] ?? product.id}
                        onChange={(event) =>
                          field(`product:${line.id}`, event.target.value, {
                            kind: "product",
                            quoteId,
                            lineId: line.id!,
                            productId: event.target.value,
                          })
                        }
                      >
                        {goods.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                      </select>
                      <small>{product.unit}</small>
                    </td>
                    {(
                      [
                        ["qty", "Množství"],
                        ["cost", "Nákupní cena"],
                        ["price", "Prodejní cena"],
                      ] as const
                    ).map(([name, label]) => {
                      const key = `${line.id}:${name}`;
                      return (
                        <td key={name}>
                          <input
                            type="text"
                            inputMode="decimal"
                            maxLength={30}
                            aria-label={`${label} ${product.name}`}
                            aria-invalid={!!errors[key]}
                            disabled={locked}
                            value={drafts[key] ?? String(line[name])}
                            onChange={(event) =>
                              field(key, event.target.value, {
                                kind: "edit-line",
                                quoteId,
                                lineId: line.id!,
                                field: name,
                                value: event.target.value,
                              })
                            }
                          />
                        </td>
                      );
                    })}
                    <td className="case-line-total">
                      {formatMoney(totals.lineNet[index])}
                    </td>
                    <td>
                      <span
                        className={`case-availability ${Number(shortages[index]) > 0 ? "short" : ""}`}
                      >
                        {"service" in product && product.service
                          ? "Služba"
                          : Number(shortages[index]) > 0
                            ? `Chybí ${Number(shortages[index]).toLocaleString("cs-CZ")} ${product.unit}`
                            : "Skladem"}
                      </span>
                    </td>
                    <td>
                      {!locked && (
                        <Button
                          disabled={blocked}
                          aria-label={`Odebrat položku ${product.name}`}
                          onClick={() =>
                            run({
                              kind: "remove-line",
                              quoteId,
                              lineId: line.id!,
                            })
                          }
                        >
                          ×
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!quote.lines.length && (
          <p className="case-muted">
            Kalkulace je prázdná. Přidejte alespoň jednu položku.
          </p>
        )}
        {!locked && goods.length > 0 && (
          <Button
            data-action="qadd"
            disabled={blocked}
            onClick={() =>
              run({ kind: "add-line", quoteId, productId: goods[0].id })
            }
          >
            + Přidat položku
          </Button>
        )}
        {!locked && !goods.length && (
          <p className="case-muted">
            Ve skladu zatím nemáte žádné zboží.{" "}
            <Link href="/inventory">Přidat první zboží ↗</Link>
          </p>
        )}
        {quote.lines.length > 0 && <DiscountField {...props} />}
        <p className="case-muted case-rounding">
          Ceny v Kč bez DPH. Řádky se zaokrouhlují na haléře;{" "}
          {ownCompany ? "" : "ukázkové "}
          {vatLabel(vatRate(quote))} se počítá z jejich součtu
          {Number(totals.discount) > 0 && " po slevě"}.
        </p>
        <div className="case-totals summary">
          {[
            ["Nákupní náklady", totals.cost],
            ["Hrubý rozdíl", totals.profit],
            ["Bez DPH", totals.net],
            [vatLabel(vatRate(quote)), totals.vat],
            ["Celkem s DPH", totals.gross],
          ].map(([label, value]) => (
            <div key={label}>
              <small>{label}</small>
              <strong>{formatMoney(value)}</strong>
            </div>
          ))}
        </div>
        {real ? <OfferPanel {...props} /> : approveActions}
      </Card>
      <Card>
        <h3>Chybějící materiál</h3>
        {quote.lines.map((line, index) =>
          Number(shortages[index]) > 0 ? (
            <div className="case-row" key={line.id}>
              <div>
                <strong>
                  <Link href={inventoryHref(lineProduct(line, state).id)}>
                    {lineProduct(line, state).name}
                  </Link>
                </strong>
                <small>{lineProduct(line, state).supplier}</small>
              </div>
              <span className="case-availability short">
                {shortages[index]} {lineProduct(line, state).unit}
              </span>
            </div>
          ) : null,
        )}
        {!shortages.some((value) => Number(value) > 0) && (
          <p>Všechny skladové položky jsou dostupné.</p>
        )}
        <p className="case-muted">
          Nákupní návrhy připravíte po potvrzení nabídky. Schválení nákupu je
          samostatný krok.
        </p>
      </Card>
    </>
  );
}
