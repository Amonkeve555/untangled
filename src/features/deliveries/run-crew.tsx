"use client";
import { useState } from "react";
import { Button } from "@/components/ui";
import type { DemoState } from "@/demo/schema";
import type { DeliveryCommand } from "@/domain/deliveries";
import {
  runLabel,
  runLoad,
  vehicleClash,
  weighedProducts,
  type DeliveryRun,
  type Vehicle,
} from "@/domain/delivery-runs";

const kg = (value: number) =>
  value.toLocaleString("cs-CZ", { maximumFractionDigits: 1 });

/** Vehicle, driver and load of one route. */
export function RunCrew({
  state,
  run,
  blocked,
  onRun,
}: {
  state: DemoState;
  run: DeliveryRun;
  blocked: boolean;
  onRun(command: DeliveryCommand): Promise<boolean>;
}) {
  const vehicles = state.vehicles ?? [];
  const [draft, setDraft] = useState<{
    vehicleId: string;
    driver: string;
    driverPhone: string;
  } | null>(null);
  const load = runLoad(state, run);
  const clash = vehicleClash(state, run);
  const percent = load.capacity
    ? Math.min(100, Math.round((load.kg / load.capacity) * 100))
    : 0;
  return (
    <div className="delivery-crew">
      {draft ? (
        <form
          className="delivery-crew-form"
          onSubmit={async (event) => {
            event.preventDefault();
            if (
              await onRun({
                kind: "run-crew",
                runId: run.id,
                vehicleId: draft.vehicleId || null,
                driver: draft.driver,
                driverPhone: draft.driverPhone,
              })
            )
              setDraft(null);
          }}
        >
          <label>
            Vozidlo
            <select
              value={draft.vehicleId}
              onChange={(event) =>
                setDraft({ ...draft, vehicleId: event.target.value })
              }
            >
              <option value="">Bez vozidla</option>
              {vehicles.map((vehicle) => (
                <option key={vehicle.id} value={vehicle.id}>
                  {vehicle.name}
                  {vehicle.plate ? ` (${vehicle.plate})` : ""}
                </option>
              ))}
            </select>
          </label>
          <label>
            Řidič
            <input
              value={draft.driver}
              maxLength={120}
              onChange={(event) =>
                setDraft({ ...draft, driver: event.target.value })
              }
            />
          </label>
          <label>
            Telefon řidiče
            <input
              type="tel"
              value={draft.driverPhone}
              maxLength={40}
              onChange={(event) =>
                setDraft({ ...draft, driverPhone: event.target.value })
              }
            />
          </label>
          <div className="delivery-form-actions">
            <Button primary type="submit" disabled={blocked}>
              Uložit
            </Button>
            <Button onClick={() => setDraft(null)}>Zrušit</Button>
          </div>
          {!vehicles.length && (
            <p className="delivery-muted">
              Vozidla přidáte dole v části „Vozidla“.
            </p>
          )}
        </form>
      ) : (
        <div className="delivery-crew-summary">
          <div>
            <span className="delivery-muted">Vozidlo</span>
            <strong>
              {load.vehicle
                ? `${load.vehicle.name}${load.vehicle.plate ? ` · ${load.vehicle.plate}` : ""}`
                : "Nepřiřazeno"}
            </strong>
          </div>
          <div>
            <span className="delivery-muted">Řidič</span>
            <strong>
              {run.driver || "Nepřiřazen"}
              {run.driverPhone && (
                <>
                  {" · "}
                  <a href={`tel:${run.driverPhone}`}>{run.driverPhone}</a>
                </>
              )}
            </strong>
          </div>
          <Button
            disabled={blocked}
            onClick={() =>
              setDraft({
                vehicleId: run.vehicleId ?? "",
                driver: run.driver ?? "",
                driverPhone: run.driverPhone ?? "",
              })
            }
          >
            Změnit auto a řidiče
          </Button>
        </div>
      )}
      <div className="delivery-load">
        <div className="delivery-load-text">
          <span>
            Náklad <strong>{kg(load.kg)} kg</strong>
            {load.capacity > 0 && <> z {kg(load.capacity)} kg</>}
          </span>
          {load.missing > 0 && run.stops.length > 0 && (
            <small className="delivery-muted">
              U {load.missing} zast. chybí hmotnost
            </small>
          )}
        </div>
        {load.capacity > 0 && (
          <div
            className={`delivery-load-bar ${load.over ? "over" : ""}`}
            role="meter"
            aria-label="Vytížení vozidla"
            aria-valuemin={0}
            aria-valuemax={load.capacity}
            aria-valuenow={load.kg}
          >
            <span style={{ width: `${percent}%` }} />
          </div>
        )}
        {load.over && (
          <p className="delivery-warning">
            Náklad překračuje nosnost vozidla o {kg(load.kg - load.capacity)}{" "}
            kg.
          </p>
        )}
        {clash.length > 0 && (
          <p className="delivery-warning">
            Stejné vozidlo jede ten den i v trase{" "}
            {clash
              .map((other) => runLabel(other, state.deliveryRuns ?? []))
              .join(", ")}
            .
          </p>
        )}
      </div>
    </div>
  );
}

/** Kilograms for one stop, saved when the field loses focus. */
export function LoadInput({
  run,
  stopId,
  auto = null,
  blocked,
  onRun,
}: {
  run: DeliveryRun;
  stopId: string;
  /** Weight computed from the order's goods, shown when nothing is entered. */
  auto?: number | null;
  blocked: boolean;
  onRun(command: DeliveryCommand): Promise<boolean>;
}) {
  const saved =
    run.loads?.[stopId] === undefined
      ? ""
      : String(run.loads[stopId]).replace(".", ",");
  const [value, setValue] = useState<string | null>(null);
  const commit = async () => {
    if (value === null || value.trim() === saved) {
      setValue(null);
      return;
    }
    if (await onRun({ kind: "run-load", runId: run.id, stopId, value: value }))
      setValue(null);
  };
  return (
    <label className="delivery-load-input">
      <span>Hmotnost</span>
      <input
        inputMode="decimal"
        maxLength={30}
        placeholder={auto === null ? "kg" : `${kg(auto)} (ze zboží)`}
        title={
          auto === null
            ? undefined
            : "Spočítáno z hmotností zboží. Zadáním čísla ho přepíšete."
        }
        value={value ?? saved}
        disabled={blocked && value === null}
        onChange={(event) => setValue(event.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void commit();
          }
          if (event.key === "Escape") setValue(null);
        }}
      />
      <span aria-hidden="true">kg</span>
    </label>
  );
}

/** Company vehicles with their payload. */
export function VehicleManager({
  vehicles,
  blocked,
  onRun,
}: {
  vehicles: Vehicle[];
  blocked: boolean;
  onRun(command: DeliveryCommand): Promise<boolean>;
}) {
  const [draft, setDraft] = useState<{
    id: string;
    name: string;
    plate: string;
    capacity: string;
  } | null>(null);
  const capacity = draft ? Number(draft.capacity.replace(",", ".")) : 0;
  const valid =
    draft &&
    draft.name.trim() &&
    (!draft.capacity.trim() || (Number.isFinite(capacity) && capacity >= 0));
  return (
    <details className="delivery-vehicles">
      <summary>Vozidla ({vehicles.length})</summary>
      <ul className="delivery-vehicle-list">
        {vehicles.map((vehicle) => (
          <li key={vehicle.id} className="delivery-vehicle">
            <span>
              <strong>{vehicle.name}</strong>
              {vehicle.plate && ` · ${vehicle.plate}`}
              {vehicle.capacityKg > 0 &&
                ` · nosnost ${kg(vehicle.capacityKg)} kg`}
            </span>
            <span className="delivery-stop-actions">
              <Button
                disabled={blocked}
                onClick={() =>
                  setDraft({
                    id: vehicle.id,
                    name: vehicle.name,
                    plate: vehicle.plate,
                    capacity: vehicle.capacityKg
                      ? String(vehicle.capacityKg)
                      : "",
                  })
                }
              >
                Upravit
              </Button>
              <Button
                disabled={blocked}
                onClick={() =>
                  void onRun({ kind: "vehicle-remove", vehicleId: vehicle.id })
                }
              >
                Odebrat
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {draft ? (
        <form
          className="delivery-crew-form"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!valid) return;
            if (
              await onRun({
                kind: "vehicle-save",
                vehicle: {
                  id: draft.id,
                  name: draft.name.trim(),
                  plate: draft.plate.trim(),
                  capacityKg: draft.capacity.trim() ? capacity : 0,
                },
              })
            )
              setDraft(null);
          }}
        >
          <label>
            Název
            <input
              value={draft.name}
              maxLength={80}
              required
              placeholder="Např. Avia valník"
              onChange={(event) =>
                setDraft({ ...draft, name: event.target.value })
              }
            />
          </label>
          <label>
            SPZ
            <input
              value={draft.plate}
              maxLength={20}
              onChange={(event) =>
                setDraft({ ...draft, plate: event.target.value })
              }
            />
          </label>
          <label>
            Nosnost (kg)
            <input
              inputMode="decimal"
              value={draft.capacity}
              maxLength={12}
              onChange={(event) =>
                setDraft({ ...draft, capacity: event.target.value })
              }
            />
          </label>
          <div className="delivery-form-actions">
            <Button primary type="submit" disabled={blocked || !valid}>
              Uložit vozidlo
            </Button>
            <Button onClick={() => setDraft(null)}>Zrušit</Button>
          </div>
        </form>
      ) : (
        <Button
          disabled={blocked}
          onClick={() =>
            setDraft({
              id: `veh-${crypto.randomUUID()}`,
              name: "",
              plate: "",
              capacity: "",
            })
          }
        >
          + Přidat vozidlo
        </Button>
      )}
    </details>
  );
}

/** Kilograms per unit of each catalog item, so order loads compute themselves. */
export function WeightManager({
  state,
  blocked,
  onRun,
}: {
  state: DemoState;
  blocked: boolean;
  onRun(command: DeliveryCommand): Promise<boolean>;
}) {
  const products = weighedProducts(state);
  const weights = state.productWeights ?? {};
  const filled = products.filter(
    (product) => weights[product.id] !== undefined,
  );
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const commit = async (productId: string, saved: string) => {
    const value = drafts[productId];
    if (value === undefined) return;
    const clear = () =>
      setDrafts((current) => {
        const next = { ...current };
        delete next[productId];
        return next;
      });
    if (value.trim() === saved) return clear();
    if (await onRun({ kind: "delivery-weight", productId, value })) clear();
  };
  return (
    <details className="delivery-vehicles">
      <summary>
        Hmotnosti zboží ({filled.length} z {products.length})
      </summary>
      <p className="delivery-muted">
        Kolik kg váží jedna jednotka. Náklad zakázky se pak spočítá sám, ruční
        hmotnost u zastávky má přednost.
      </p>
      <ul className="delivery-vehicle-list">
        {products.map((product) => {
          const saved =
            weights[product.id] === undefined
              ? ""
              : String(weights[product.id]).replace(".", ",");
          return (
            <li key={product.id} className="delivery-vehicle">
              <span>{product.name}</span>
              <label className="delivery-load-input">
                <input
                  aria-label={`Hmotnost ${product.name} v kg za ${product.unit}`}
                  inputMode="decimal"
                  maxLength={30}
                  placeholder="kg"
                  value={drafts[product.id] ?? saved}
                  disabled={blocked && drafts[product.id] === undefined}
                  onChange={(event) =>
                    setDrafts({ ...drafts, [product.id]: event.target.value })
                  }
                  onBlur={() => void commit(product.id, saved)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void commit(product.id, saved);
                    }
                  }}
                />
                <span aria-hidden="true">kg / {product.unit}</span>
              </label>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
