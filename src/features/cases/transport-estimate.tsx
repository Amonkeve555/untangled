"use client";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui";
import { formatMoney } from "@/domain/dashboard";
import { kmInput, type MapyRouteResult } from "@/domain/mapy";

/**
 * Measures the delivery distance for a quote on Mapy.com. The person reviews
 * the kilometers and puts them into the transport line with one click.
 */
export function TransportEstimate({
  place,
  origin,
  pricePerKm,
  taxed,
  currentKm,
  disabled,
  onUse,
}: {
  place: string;
  /** Company departure point (Rozvozy setting). */
  origin: string;
  /** Price of the per-km transport item, or null when the catalog has none. */
  pricePerKm: number | null;
  /** False when the calculation is outside VAT. */
  taxed: boolean;
  /** Quantity of the transport line already in the quote. */
  currentKm: number | null;
  disabled: boolean;
  onUse(km: string): Promise<boolean>;
}) {
  const [roundTrip, setRoundTrip] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [result, setResult] = useState<(MapyRouteResult & { key: string }) | null>(
      null,
    );
  const key = JSON.stringify([place.trim(), roundTrip, origin]);
  const current = result?.key === key ? result : null;
  const measure = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/maps/route", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          places: [place.trim()],
          roundTrip,
          origin,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as
        MapyRouteResult | { error?: string };
      if (!response.ok || !("km" in data)) {
        setResult(null);
        setError(
          ("error" in data && data.error) ||
            "Vzdálenost se nepodařilo spočítat.",
        );
        return;
      }
      setResult({ ...data, key });
    } catch {
      setError("Mapy.com teď nejsou dostupné. Zkuste to za chvíli.");
    } finally {
      setBusy(false);
    }
  };
  const km = current ? kmInput(current.km) : "";
  return (
    <div className="case-transport">
      <div className="case-transport-row">
        <Button
          disabled={disabled || busy || !place.trim() || pricePerKm === null}
          onClick={() => void measure()}
        >
          {busy ? "Počítám…" : "Spočítat dopravu přes Mapy.com"}
        </Button>
        <label className="mail-settings-option">
          <input
            type="checkbox"
            role="switch"
            className="mail-switch-input"
            checked={roundTrip}
            disabled={busy}
            onChange={(event) => setRoundTrip(event.target.checked)}
          />
          <span className="mail-switch" aria-hidden="true" />
          <span>Tam i zpět</span>
        </label>
      </div>
      {pricePerKm === null && (
        <p className="case-muted">
          V ceníku chybí doprava za kilometr.{" "}
          <Link href="/inventory#sluzby">Přidat ji do ceníku ↗</Link>
        </p>
      )}
      {error && (
        <p className="case-error" role="alert">
          {error}
        </p>
      )}
      {current && pricePerKm !== null && (
        <div className="case-transport-result" role="status">
          <p>
            <strong>{km} km</strong> ({origin} →{" "}
            {current.points[1]?.label ?? place}
            {current.roundTrip ? ` → ${origin}` : ""}), asi {current.minutes}{" "}
            min jízdy. Doprava{" "}
            {formatMoney(
              (Math.round(current.km * pricePerKm * 100) / 100).toFixed(2),
            )}
            {taxed && " bez DPH"}.
            {currentKm !== null &&
              ` V nabídce je teď ${kmInput(currentKm)} km.`}
          </p>
          <div className="case-transport-row">
            <Button
              primary
              disabled={disabled || current.km <= 0}
              onClick={async () => {
                if (await onUse(km)) setResult(null);
              }}
            >
              {currentKm === null
                ? `Přidat dopravu ${km} km`
                : `Změnit dopravu na ${km} km`}
            </Button>
            <a href={current.webUrl} target="_blank" rel="noopener noreferrer">
              Trasa v Mapy.com ↗
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
