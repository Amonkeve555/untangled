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
import { discountOf, hasVat, vatLabel, vatRate } from "@/domain/totals";
import { isRealOffer } from "@/domain/offer";
import { TransportEstimate } from "./transport-estimate";
import { companyDepot } from "@/domain/delivery-runs";
/** Discount and VAT of the whole calculation. */
function PriceTerms({
  state,
  quoteId,
  quote,
  totals,
  locked,
  blocked,
  drafts,
  errors,
  field,
  run,
}: CaseViewProps) {
  const rate = vatRate(quote),
    taxed = hasVat(rate);
  const saved = discountOf(quote);
  const [chosen, setChosen] = useState<"percent" | "amount" | null>(null);
  const unit = chosen ?? (saved?.kind === "amount" ? "amount" : "percent");
  const value = drafts.discount ?? saved?.value.replace(".", ",") ?? "";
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
      {(!locked || saved) && (
        <>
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
              change(
                event.target.value === "amount" ? "amount" : "percent",
                value,
              )
            }
          >
            <option value="percent">%</option>
            <option value="amount">{taxed ? "Kč bez DPH" : "Kč"}</option>
          </select>
          {saved && (
            <span>
              −{formatMoney(totals.discount)} z {formatMoney(totals.subtotal)}
            </span>
          )}
        </>
      )}
      {taxed ? (
        <span className="case-vat">
          <label htmlFor="qvat">DPH</label>
          <select
            id="qvat"
            disabled={locked || blocked}
            value={rate}
            onChange={(event) =>
              void run({
                kind: "tax-rate",
                quoteId,
                rate: event.target.value === "0.12" ? "0.12" : "0.21",
              })
            }
          >
            <option value="0.21">21 %</option>
            <option value="0.12">12 %</option>
          </select>
        </span>
      ) : (
        <p className="case-vat case-muted">
          Bez DPH, firma není plátce.
          {!locked && <Link href="/settings/company">Změnit ↗</Link>}
        </p>
      )}
      {rate === "0.12" && !locked && (
        <p className="case-muted case-vat-note">
          Snížená sazba platí pro celou nabídku. Že na ni máte u této práce
          nárok, si ověřte u účetní.
        </p>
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
  const real = isRealOffer(quote),
    taxed = hasVat(vatRate(quote));
  const goods = getProducts(state);
  const groups = (
    [
      ["Zboží", goods.filter((item) => !item.service)],
      ["Práce a služby", goods.filter((item) => item.service)],
    ] as const
  ).filter(([, items]) => items.length);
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
            ? "Zboží, práce a ceny se berou z vašeho skladu a ceníku. Ověřte množství, ceny a dopravu. Zásoba se rezervuje až potvrzením zakázky."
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
            taxed={taxed}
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
                <th>{taxed ? "Bez DPH" : "Celkem"}</th>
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
                        {groups.map(([label, items]) => (
                          <optgroup key={label} label={label}>
                            {items.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name}
                              </option>
                            ))}
                          </optgroup>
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
            V ceníku zatím nic není.{" "}
            <Link href="/inventory">Přidat zboží nebo práci ↗</Link>
          </p>
        )}
        {quote.lines.length > 0 && <PriceTerms {...props} />}
        <p className="case-muted case-rounding">
          {taxed
            ? `Ceny v Kč bez DPH. Řádky se zaokrouhlují na haléře; ${ownCompany ? "" : "ukázkové "}${vatLabel(vatRate(quote))} se počítá z jejich součtu${Number(totals.discount) > 0 ? " po slevě" : ""}.`
            : "Ceny v Kč. Řádky se zaokrouhlují na haléře."}
        </p>
        <div className={`case-totals summary ${taxed ? "" : "untaxed"}`}>
          {[
            ["Nákupní náklady", totals.cost],
            ["Hrubý rozdíl", totals.profit],
            ...(taxed
              ? [
                  ["Bez DPH", totals.net],
                  [vatLabel(vatRate(quote)), totals.vat],
                  ["Celkem s DPH", totals.gross],
                ]
              : [["Celkem", totals.gross]]),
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
