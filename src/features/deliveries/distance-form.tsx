"use client";
import Link from "next/link";
import { Button, Card } from "@/components/ui";
import { useOwnCompany } from "@/demo/repository";
import type { DemoState } from "@/demo/schema";
import { transportProduct } from "@/domain/cases";
import { deliveryTotals, parseDistance } from "@/domain/deliveries";
import { beforeVat, formatMoney } from "@/domain/totals";
import { MapyRoute } from "./mapy-route";
export function DistanceForm({
  state,
  km,
  draft,
  busy,
  error,
  onChange,
  onSave,
  onReset,
  places,
  origin,
  windows,
  onReorder,
  reorderLocked,
}: {
  state: DemoState;
  km: number;
  draft: string | null;
  busy: boolean;
  error: boolean;
  onChange(value: string): void;
  onSave(): void;
  onReset(): void;
  /** Delivery addresses of the planned stops, in route order. */
  places: string[];
  /** Where the run departs from. */
  origin: string;
  windows?: ({ from: string; to: string } | null)[];
  onReorder?(order: number[]): void;
  reorderLocked?: boolean;
}) {
  let preview = km,
    invalid = false;
  try {
    preview = parseDistance(draft ?? String(km));
  } catch {
    invalid = true;
  }
  const ownCompany = useOwnCompany(),
    perKm = ownCompany ? transportProduct(state)?.price : undefined,
    totals = deliveryTotals(preview, perKm),
    dirty = draft !== null;
  return (
    <Card className="delivery-distance">
      <div className="eyebrow">RUČNÍ PLÁNOVÁNÍ</div>
      <h3>Vzdálenost a cena dopravy</h3>
      <p className="delivery-muted">
        Výchozí místo: <strong>{origin}</strong>. Kilometry celé trasy zadejte
        ručně, nebo je spočítejte přes Mapy.com.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSave();
        }}
      >
        <label htmlFor="delivery-km">Vzdálenost trasy (km)</label>
        <input
          id="delivery-km"
          inputMode="decimal"
          maxLength={30}
          value={draft ?? String(km)}
          disabled={busy}
          aria-invalid={invalid}
          onChange={(event) => onChange(event.target.value)}
        />
        {invalid && (
          <p className="delivery-warning">
            Zadejte nezápornou vzdálenost, nejvýše se čtyřmi desetinnými místy.
          </p>
        )}
        <div className="delivery-form-actions">
          <Button
            primary
            type="submit"
            disabled={busy || error || !dirty || invalid}
          >
            Uložit vzdálenost
          </Button>
          {dirty && (
            <Button disabled={busy} onClick={onReset}>
              Zahodit změnu
            </Button>
          )}
        </div>
      </form>
      {ownCompany && perKm === undefined ? (
        <p className="delivery-muted">
          Cenu trasy uvidíte, až bude v ceníku doprava za kilometr.{" "}
          <Link href="/inventory#sluzby">Přidat ji do ceníku ↗</Link>
        </p>
      ) : (
        <>
          <small className="delivery-muted">
            {dirty
              ? invalid
                ? "Cena podle uložené vzdálenosti"
                : "Náhled ceny · vzdálenost není uložená"
              : "Cena podle uložené vzdálenosti"}
          </small>
          <dl className="delivery-values">
            {ownCompany ? (
              <div className="delivery-gross">
                <dt>Doprava{beforeVat(state)}</dt>
                <dd>{formatMoney(totals.net)}</dd>
              </div>
            ) : (
              <>
                <div>
                  <dt>Bez DPH</dt>
                  <dd>{formatMoney(totals.net)}</dd>
                </div>
                <div>
                  <dt>DPH 21 %</dt>
                  <dd>{formatMoney(totals.vat)}</dd>
                </div>
                <div className="delivery-gross">
                  <dt>Celkem s DPH</dt>
                  <dd>{formatMoney(totals.gross)}</dd>
                </div>
              </>
            )}
          </dl>
          <p className="delivery-muted">
            {ownCompany
              ? `Podle vašeho ceníku, ${formatMoney(perKm!)} za kilometr.`
              : "Ukázková sazba 20 Kč/km a DPH 21 %."}{" "}
            Cena této trasy je samostatný odhad a nepropisuje se do schválených
            kalkulací.
          </p>
        </>
      )}
      <MapyRoute
        places={places}
        origin={origin}
        windows={windows}
        disabled={busy || error}
        onUse={onChange}
        onReorder={onReorder}
        reorderLocked={reorderLocked}
      />
    </Card>
  );
}
