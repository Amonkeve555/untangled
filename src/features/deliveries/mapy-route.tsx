"use client";
import { useState } from "react";
import { Button } from "@/components/ui";
import { RouteMap } from "./route-map";
import {
  kmInput,
  maxRouteStops,
  type MapyOptimizeResult,
  type MapyRouteResult,
} from "@/domain/mapy";

export async function postMapy<T>(path: string, body: unknown) {
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => ({}))) as
      T | { error?: string };
    if (!response.ok || (data as { error?: string }).error)
      return {
        error:
          (data as { error?: string }).error || "Trasu se nepodařilo spočítat.",
      };
    return { data: data as T };
  } catch {
    return { error: "Mapy.com teď nejsou dostupné. Zkuste to za chvíli." };
  }
}

/** Measures the planned route on Mapy.com; the person still reviews and saves the kilometers. */
export function MapyRoute({
  places,
  origin,
  windows = [],
  disabled,
  onUse,
  onReorder,
  reorderLocked = false,
}: {
  places: string[];
  /** Departure point (company default or the run's own). */
  origin: string;
  /** Customer time windows (HH:MM) aligned with `places`; sorting respects them. */
  windows?: ({ from: string; to: string } | null)[];
  disabled: boolean;
  onUse(km: string): void;
  /** Applies a proposed order: indices into `places`. Omit to hide sorting. */
  onReorder?(order: number[]): void;
  /** Sorting is offered but blocked (e.g. the run is already on the road). */
  reorderLocked?: boolean;
}) {
  const [interactive, setInteractive] = useState(false);
  const timed = windows.some(Boolean);
  const [departure, setDeparture] = useState("07:00"),
    [service, setService] = useState("15");
  const serviceMinutes = Number(service);
  const timingValid =
    !timed ||
    (/^([01]\d|2[0-3]):[0-5]\d$/.test(departure) &&
      Number.isInteger(serviceMinutes) &&
      serviceMinutes >= 0 &&
      serviceMinutes <= 240);
  const [roundTrip, setRoundTrip] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [result, setResult] = useState<MapyRouteResult | null>(null);
  const key = JSON.stringify([places, roundTrip, origin]),
    proposalInput = JSON.stringify([
      key,
      timed ? [windows, departure, serviceMinutes] : null,
    ]),
    [resultKey, setResultKey] = useState("");
  const current = result && resultKey === key ? result : null;
  const tooMany = places.length > maxRouteStops,
    missing = places.some((place) => !place.trim());
  const [proposal, setProposal] = useState<MapyOptimizeResult | null>(null),
    [proposalKey, setProposalKey] = useState("");
  const currentProposal =
    proposal && proposalKey === proposalInput ? proposal : null;
  const measure = async () => {
    setBusy(true);
    setError("");
    const answer = await postMapy<MapyRouteResult>("/api/maps/route", {
      places,
      roundTrip,
      origin,
    });
    setBusy(false);
    if (answer.error !== undefined || !answer.data) {
      setResult(null);
      setError(answer.error ?? "Trasu se nepodařilo spočítat.");
      return;
    }
    setResult(answer.data);
    setResultKey(key);
  };
  const optimize = async () => {
    setBusy(true);
    setError("");
    const answer = await postMapy<MapyOptimizeResult>("/api/maps/optimize", {
      places,
      roundTrip,
      origin,
      ...(timed && { windows, departure, serviceMinutes }),
    });
    setBusy(false);
    if (answer.error !== undefined || !answer.data) {
      setProposal(null);
      setError(answer.error ?? "Pořadí se nepodařilo spočítat.");
      return;
    }
    setProposal(answer.data);
    setProposalKey(proposalInput);
  };
  const unchanged =
    currentProposal?.order.every((value, index) => value === index) ?? false;
  const blockedInput = !places.length || tooMany || missing;
  return (
    <div className="delivery-mapy">
      <strong>Výpočet trasy přes Mapy.com</strong>
      <p>
        Spočítá kilometry autem od výjezdu ({origin}) přes zastávky v pořadí z
        plánu. Hodnotu před uložením zkontrolujte.
      </p>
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
        <span>Včetně cesty zpět na výjezd</span>
      </label>
      {!places.length ? (
        <p className="delivery-muted">Nejdřív přidejte zastávky do plánu.</p>
      ) : tooMany ? (
        <p className="delivery-warning">
          Mapy.com spočítají nejvýš {maxRouteStops} zastávek najednou.
        </p>
      ) : missing ? (
        <p className="delivery-warning">Některá zastávka nemá adresu.</p>
      ) : null}
      {timed && onReorder && (
        <div className="delivery-mapy-timing">
          <label>
            Odjezd z výjezdu
            <input
              type="time"
              value={departure}
              disabled={busy}
              onChange={(event) => setDeparture(event.target.value)}
            />
          </label>
          <label>
            Zdržení na zastávce (min)
            <input
              inputMode="numeric"
              maxLength={3}
              value={service}
              disabled={busy}
              onChange={(event) => setService(event.target.value)}
            />
          </label>
        </div>
      )}
      <div className="delivery-form-actions">
        <Button
          disabled={disabled || busy || blockedInput}
          onClick={() => void measure()}
        >
          {busy ? "Počítám trasu…" : "Spočítat přes Mapy.com"}
        </Button>
        {onReorder && (
          <Button
            disabled={
              disabled ||
              busy ||
              blockedInput ||
              reorderLocked ||
              !timingValid ||
              places.length < 2
            }
            onClick={() => void optimize()}
          >
            {timed ? "Seřadit podle časových oken" : "Seřadit nejkratší trasu"}
          </Button>
        )}
      </div>
      {onReorder && reorderLocked && (
        <p className="delivery-muted">
          Během rozvozu už pořadí zastávek měnit nelze.
        </p>
      )}
      {currentProposal && onReorder && (
        <div className="delivery-mapy-result" role="status">
          {unchanged ? (
            <p>
              <strong>
                {currentProposal.arrivals
                  ? "Pořadí už je nejlepší pro časová okna."
                  : "Pořadí už je nejkratší."}
              </strong>{" "}
              Asi {currentProposal.minutes} min jízdy,{" "}
              {kmInput(currentProposal.km)} km.
              {!!currentProposal.late?.length &&
                ` Nestihne se ${currentProposal.late.length} z časových oken.`}
            </p>
          ) : (
            <>
              <p>
                <strong>Návrh pořadí</strong> · {kmInput(currentProposal.km)} km
                · asi {currentProposal.minutes} min jízdy
                {currentProposal.savedMinutes > 0 && (
                  <> · ušetří asi {currentProposal.savedMinutes} min</>
                )}
              </p>
              {currentProposal.arrivals && (
                <p>
                  {currentProposal.late?.length
                    ? `Ani v tomto pořadí se nestihne ${currentProposal.late.length} z časových oken.`
                    : "Všechna časová okna se stihnou."}
                  {!!currentProposal.currentLate &&
                    ` Současné pořadí by nestihlo ${currentProposal.currentLate}.`}
                </p>
              )}
              <ol className="delivery-mapy-points">
                {currentProposal.order.map((index, position) => (
                  <li key={`${position}-${index}`}>
                    <span className="delivery-mapy-badge" aria-hidden="true">
                      {position + 1}
                    </span>
                    {places[index]}
                    {index !== position && <small> (teď {index + 1}.)</small>}
                    {currentProposal.arrivals?.[position] && (
                      <small>
                        {" "}
                        · příjezd {currentProposal.arrivals[position]}
                        {windows[index] &&
                          ` (okno ${windows[index]!.from}–${windows[index]!.to})`}
                        {currentProposal.late?.includes(index) &&
                          " · nestihne se"}
                      </small>
                    )}
                  </li>
                ))}
              </ol>
              <div className="delivery-form-actions">
                <Button
                  primary
                  disabled={disabled || reorderLocked}
                  onClick={() => {
                    onReorder(currentProposal.order);
                    setProposal(null);
                  }}
                >
                  Použít toto pořadí
                </Button>
                <Button onClick={() => setProposal(null)}>Zahodit návrh</Button>
              </div>
            </>
          )}
        </div>
      )}
      {error && (
        <p className="delivery-error" role="alert">
          {error}
        </p>
      )}
      {current && (
        <div className="delivery-mapy-result" role="status">
          <p>
            <strong>{kmInput(current.km)} km</strong>
            {current.minutes > 0 && <> · asi {current.minutes} min jízdy</>}
            {current.roundTrip ? " · s návratem" : " · bez návratu"}
          </p>
          {current.tiles && current.line && (
            <Button
              aria-pressed={interactive}
              onClick={() => setInteractive(!interactive)}
            >
              {interactive ? "Zobrazit obrázek mapy" : "Zobrazit mapu"}
            </Button>
          )}
          {interactive && current.tiles && current.line ? (
            <RouteMap
              points={current.points}
              line={current.line}
              tiles={current.tiles}
              stops={places.length}
            />
          ) : current.mapImage ? (
            // A data URL from our own API; next/image adds nothing here.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className="delivery-mapy-map"
              src={current.mapImage}
              width={640}
              height={400}
              alt={`Mapa trasy: ${current.points.map((point) => point.label).join(" → ")}`}
            />
          ) : (
            <p className="delivery-muted">
              Mapu trasy se nepodařilo načíst, kilometry platí.
            </p>
          )}
          <ol className="delivery-mapy-points">
            {current.points.map((point, index) => (
              <li key={`${index}-${point.query}`}>
                {index === 0 || index > places.length ? (
                  <span
                    className="delivery-mapy-badge is-origin"
                    aria-hidden="true"
                  >
                    S
                  </span>
                ) : (
                  <span className="delivery-mapy-badge" aria-hidden="true">
                    {index}
                  </span>
                )}
                {point.label}
                {point.label !== point.query && (
                  <small> (zadáno: {point.query})</small>
                )}
              </li>
            ))}
          </ol>
          <div className="delivery-form-actions">
            <Button
              primary
              disabled={disabled}
              onClick={() => onUse(kmInput(current.km))}
            >
              Použít {kmInput(current.km)} km
            </Button>
            <a
              className="delivery-mapy-link"
              href={current.webUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Otevřít trasu v Mapy.com ↗
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
