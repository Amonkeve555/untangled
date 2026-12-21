"use client";
import { useState } from "react";
import { Button } from "@/components/ui";
import type { DemoState } from "@/demo/schema";
import type { DeliveryCommand, DeliveryRow } from "@/domain/deliveries";
import {
  companyDepot,
  formatRunDate,
  orderWeight,
} from "@/domain/delivery-runs";
import { kmInput, maxSplitStops, type MapySplitResult } from "@/domain/mapy";
import { postMapy } from "./mapy-route";

const kg = (value: number) => `${kmInput(value)} kg`;

/**
 * Proposes how to split unscheduled stops among the company's vehicles
 * (Mapy.com positions + payload) and, after review, creates one route per
 * vehicle for the chosen day.
 */
export function SplitPlanner({
  state,
  rows,
  day,
  blocked,
  onRun,
  onCreated,
}: {
  state: DemoState;
  /** Unscheduled order stops. */
  rows: DeliveryRow[];
  day: string;
  blocked: boolean;
  onRun(command: DeliveryCommand): Promise<boolean>;
  onCreated(runId: string): void;
}) {
  const vehicles = state.vehicles ?? [];
  const usable = rows
    .filter((row) => row.order.place.trim())
    .slice(0, maxSplitStops);
  const weights = usable.map((row) => orderWeight(state, row.order.quoteId));
  const unknown = weights.filter(
    (weight) => !weight || weight.missing.length,
  ).length;
  const key = JSON.stringify([
    usable.map((row) => [row.id, row.order.place]),
    weights.map((weight) => weight?.kg ?? 0),
    vehicles.map((vehicle) => [vehicle.id, vehicle.capacityKg]),
    companyDepot(state),
  ]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [result, setResult] = useState<{ key: string; data: MapySplitResult }>();
  const current = result?.key === key ? result.data : null;
  if (!vehicles.length || usable.length < 2) return null;
  const propose = async () => {
    setBusy(true);
    setError("");
    const answer = await postMapy<MapySplitResult>("/api/maps/split", {
      places: usable.map((row) => row.order.place.trim()),
      kgs: weights.map((weight) =>
        weight && !weight.missing.length ? weight.kg : 0,
      ),
      capacities: vehicles.map((vehicle) => vehicle.capacityKg),
      origin: companyDepot(state),
    });
    setBusy(false);
    if (answer.error !== undefined || !answer.data) {
      setError(answer.error ?? "Rozdělení se nepodařilo spočítat.");
      return;
    }
    setResult({ key, data: answer.data });
  };
  const apply = async (plan: MapySplitResult) => {
    setBusy(true);
    setError("");
    let first = "";
    try {
      for (const [index, group] of plan.groups.entries()) {
        if (!group.length) continue;
        const vehicle = vehicles[index];
        const runId = `run-${crypto.randomUUID()}`;
        const ok =
          (await onRun({
            kind: "run-create",
            runId,
            date: day,
            name: vehicle.name.slice(0, 60),
          })) &&
          (await onRun({
            kind: "run-crew",
            runId,
            vehicleId: vehicle.id,
            driver: "",
            driverPhone: "",
          }));
        if (!ok) return;
        first ||= runId;
        for (const stop of group)
          if (
            !(await onRun({
              kind: "run-assign",
              orderId: usable[stop].id,
              runId,
            }))
          )
            return;
      }
      setResult(undefined);
    } finally {
      setBusy(false);
      if (first) onCreated(first);
    }
  };
  return (
    <div className="delivery-split">
      <div className="delivery-form-actions">
        <Button disabled={blocked || busy} onClick={() => void propose()}>
          {busy ? "Počítám…" : "Rozdělit do aut"}
        </Button>
        <span className="delivery-muted">
          Navrhne trasy pro {vehicles.length}{" "}
          {vehicles.length === 1 ? "vozidlo" : "vozidla"} na{" "}
          {formatRunDate(day)} podle směru od výjezdu a nosnosti.
        </span>
      </div>
      {unknown > 0 && (
        <p className="delivery-muted">
          U {unknown} zakázek chybí hmotnost zboží, počítají se jako 0 kg.
        </p>
      )}
      {rows.length > usable.length && (
        <p className="delivery-muted">
          Zakázky bez adresy nebo nad {maxSplitStops} zastávek se nerozdělí.
        </p>
      )}
      {error && (
        <p className="delivery-error" role="alert">
          {error}
        </p>
      )}
      {current && (
        <div className="delivery-mapy-result" role="status">
          <strong>Návrh rozdělení</strong>
          {current.groups.map((group, index) =>
            group.length ? (
              <div key={vehicles[index].id} className="delivery-split-group">
                <p>
                  <strong>{vehicles[index].name}</strong> · {group.length} zast.
                  · {kg(current.kg[index])}
                  {vehicles[index].capacityKg > 0 &&
                    ` z ${kg(vehicles[index].capacityKg)}`}
                </p>
                <ol className="delivery-mapy-points">
                  {group.map((stop) => (
                    <li key={usable[stop].id}>
                      {usable[stop].order.customer} · {usable[stop].order.place}
                    </li>
                  ))}
                </ol>
              </div>
            ) : null,
          )}
          {current.unassigned.length > 0 && (
            <p className="delivery-warning">
              Nevejde se:{" "}
              {current.unassigned
                .map((stop) => usable[stop].order.customer)
                .join(", ")}
              . Zůstanou mezi zastávkami bez termínu.
            </p>
          )}
          <div className="delivery-form-actions">
            <Button
              primary
              disabled={
                blocked ||
                busy ||
                current.groups.every((group) => !group.length)
              }
              onClick={() => void apply(current)}
            >
              Vytvořit trasy na {formatRunDate(day)}
            </Button>
            <Button onClick={() => setResult(undefined)}>Zahodit návrh</Button>
          </div>
        </div>
      )}
    </div>
  );
}
