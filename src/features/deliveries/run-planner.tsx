"use client";
import Link from "next/link";
import { useState } from "react";
import { Button, Card } from "@/components/ui";
import type { DemoState } from "@/demo/schema";
import type { DeliveryCommand, DeliveryRow } from "@/domain/deliveries";
import {
  companyDepot,
  defaultDepot,
  formatRunDate,
  pragueDate,
  runLabel,
  runOrigin,
  runPlace,
  runStops,
  shiftDate,
  stopLoad,
  windowConflicts,
  type DeliveryRun,
} from "@/domain/delivery-runs";
import { StopCard } from "./stop-card";
import { LoadInput, RunCrew, VehicleManager, WeightManager } from "./run-crew";
import { DistanceForm } from "./distance-form";
import { useOwnCompany } from "@/demo/repository";
import { OriginEditor } from "./origin-editor";
import { ProofPanel } from "./proof-panel";
import { StopNotice, WindowInput } from "./stop-notice";
import { ManualStopCard, ManualStopForm, emptyManualStop } from "./manual-stop";

/** Dated routes: pick a day, its routes, their stops (orders and manual stops). */
export function RunPlanner({
  state,
  rows,
  busy,
  blocked,
  error,
  distance,
  selectedOrder,
  day,
  runId,
  onDay,
  onRunId,
  onDistance,
  onRun,
}: {
  state: DemoState;
  rows: DeliveryRow[];
  busy: boolean;
  blocked: boolean;
  error: boolean;
  distance: string | null;
  selectedOrder: string | null;
  day: string;
  runId: string | null;
  onDay(day: string): void;
  onRunId(id: string | null): void;
  onDistance(value: string | null): void;
  onRun(command: DeliveryCommand): Promise<boolean>;
}) {
  const ownCompany = useOwnCompany();
  const runs = state.deliveryRuns ?? [];
  const today = pragueDate();
  const dayRuns = runs.filter((run) => run.date === day);
  const current = dayRuns.find((run) => run.id === runId) ?? dayRuns[0] ?? null;
  const [form, setForm] = useState<{
    key: string;
    stop: ReturnType<typeof emptyManualStop>;
  } | null>(null);
  const [editing, setEditing] = useState<{
    name: string;
    date: string;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const history = runs
    .filter((run) => run.date < today)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 12);
  const upcoming = runs
    .filter((run) => run.date >= today && run.date !== day)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 8);
  const select = (run: DeliveryRun) => {
    onDay(run.date);
    onRunId(run.id);
    setForm(null);
    setEditing(null);
    setConfirmDelete(false);
  };
  const create = async () => {
    const id = `run-${crypto.randomUUID()}`;
    if (await onRun({ kind: "run-create", runId: id, date: day, name: "" }))
      onRunId(id);
  };
  return (
    <Card className="delivery-runs">
      <div className="delivery-heading">
        <div>
          <div className="eyebrow">ROZVOZY PO DNECH</div>
          <h3>Trasy</h3>
        </div>
        <div className="delivery-day-nav" role="group" aria-label="Den rozvozu">
          <Button
            aria-label="Předchozí den"
            disabled={blocked}
            onClick={() => onDay(shiftDate(day, -1))}
          >
            ‹
          </Button>
          <input
            type="date"
            aria-label="Datum rozvozu"
            value={day}
            disabled={blocked}
            onChange={(event) =>
              event.target.value && onDay(event.target.value)
            }
          />
          <Button
            aria-label="Další den"
            disabled={blocked}
            onClick={() => onDay(shiftDate(day, 1))}
          >
            ›
          </Button>
          {day !== today && (
            <Button disabled={blocked} onClick={() => onDay(today)}>
              Dnes
            </Button>
          )}
        </div>
      </div>
      <p className="delivery-muted">
        {formatRunDate(day)}
        {day === today ? " · dnes" : day < today ? " · proběhlo" : ""}
      </p>
      <div className="delivery-run-tabs" role="group" aria-label="Trasy dne">
        {dayRuns.map((run) => (
          <button
            key={run.id}
            type="button"
            aria-pressed={current?.id === run.id}
            className={`delivery-run-tab ${current?.id === run.id ? "active" : ""}`}
            disabled={blocked && current?.id !== run.id}
            onClick={() => select(run)}
          >
            {runLabel(run, runs)}
            <small>{run.stops.length} zast.</small>
          </button>
        ))}
        <Button disabled={blocked} onClick={() => void create()}>
          + Nová trasa
        </Button>
      </div>
      {!current && (
        <div className="delivery-empty">
          <h4>Na tento den není žádná trasa</h4>
          <p>
            Založte trasu a přidejte do ní naplánované zakázky nebo ruční
            zastávky.
          </p>
        </div>
      )}
      {current && (
        <RunDetail
          key={current.id}
          state={state}
          run={current}
          runs={runs}
          rows={rows}
          busy={busy}
          blocked={blocked}
          error={error}
          distance={distance}
          selectedOrder={selectedOrder}
          form={form?.key === current.id ? form.stop : null}
          editing={editing}
          confirmDelete={confirmDelete}
          onForm={(stop) => setForm(stop ? { key: current.id, stop } : null)}
          onEditing={setEditing}
          onConfirmDelete={setConfirmDelete}
          onDistance={onDistance}
          onRun={onRun}
          onDeleted={() => onRunId(null)}
        />
      )}
      <div className="delivery-depot">
        <OriginEditor
          label="Výchozí místo výjezdu firmy"
          value={companyDepot(state)}
          fallback={defaultDepot(state)}
          fallbackLabel={
            state.companyProfile?.address
              ? "adresa firmy"
              : ownCompany
                ? "výchozí, nastavte si vlastní"
                : "ukázkový sklad"
          }
          custom={companyDepot(state) !== defaultDepot(state)}
          blocked={blocked}
          onSave={(value) => onRun({ kind: "run-depot", value })}
        />
      </div>
      <VehicleManager
        vehicles={state.vehicles ?? []}
        blocked={blocked}
        onRun={onRun}
      />
      <WeightManager state={state} blocked={blocked} onRun={onRun} />
      {(upcoming.length > 0 || history.length > 0) && (
        <div className="delivery-run-lists">
          {upcoming.length > 0 && (
            <details open>
              <summary>Další naplánované trasy</summary>
              <RunList
                runs={upcoming}
                all={runs}
                onSelect={select}
                blocked={blocked}
              />
            </details>
          )}
          {history.length > 0 && (
            <details>
              <summary>Historie tras</summary>
              <RunList
                runs={history}
                all={runs}
                onSelect={select}
                blocked={blocked}
              />
            </details>
          )}
        </div>
      )}
    </Card>
  );
}

function RunList({
  runs,
  all,
  blocked,
  onSelect,
}: {
  runs: DeliveryRun[];
  all: DeliveryRun[];
  blocked: boolean;
  onSelect(run: DeliveryRun): void;
}) {
  return (
    <ul className="delivery-run-list">
      {runs.map((run) => (
        <li key={run.id}>
          <button
            type="button"
            disabled={blocked}
            onClick={() => onSelect(run)}
          >
            <strong>{formatRunDate(run.date)}</strong>
            <span>
              {runLabel(run, all)} · {run.stops.length} zast. ·{" "}
              {String(run.km).replace(".", ",")} km
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function RunDetail({
  state,
  run,
  runs,
  rows,
  busy,
  blocked,
  error,
  distance,
  selectedOrder,
  form,
  editing,
  confirmDelete,
  onForm,
  onEditing,
  onConfirmDelete,
  onDistance,
  onRun,
  onDeleted,
}: {
  state: DemoState;
  run: DeliveryRun;
  runs: DeliveryRun[];
  rows: DeliveryRow[];
  busy: boolean;
  blocked: boolean;
  error: boolean;
  distance: string | null;
  selectedOrder: string | null;
  form: ReturnType<typeof emptyManualStop> | null;
  editing: { name: string; date: string } | null;
  confirmDelete: boolean;
  onForm(stop: ReturnType<typeof emptyManualStop> | null): void;
  onEditing(value: { name: string; date: string } | null): void;
  onConfirmDelete(value: boolean): void;
  onDistance(value: string | null): void;
  onRun(command: DeliveryCommand): Promise<boolean>;
  onDeleted(): void;
}) {
  const stops = runStops(state, run);
  const autoLoad = (id: string) => {
    const load = stopLoad(state, { ...run, loads: {} }, id);
    return load?.kg ?? null;
  };
  const origin = runOrigin(state, run);
  const conflicts = windowConflicts(run);
  const movingLocked = stops.some(
    (stop) => stop.kind === "order" && stop.order.status === "V rozvozu",
  );
  const move = (index: number, direction: number) => {
    const next = [...run.stops];
    [next[index], next[index + direction]] = [
      next[index + direction],
      next[index],
    ];
    void onRun({
      kind: "run-reorder",
      runId: run.id,
      stops: next,
      expected: run.stops,
    });
  };
  const otherRuns = runs.filter(
    (other) => other.id !== run.id && other.date >= pragueDate(),
  );
  return (
    <div className="delivery-layout delivery-run-detail">
      <div>
        <div className="delivery-run-head">
          {editing ? (
            <form
              className="delivery-run-edit"
              onSubmit={async (event) => {
                event.preventDefault();
                if (
                  await onRun({
                    kind: "run-update",
                    runId: run.id,
                    date: editing.date,
                    name: editing.name,
                  })
                )
                  onEditing(null);
              }}
            >
              <label>
                Název trasy
                <input
                  value={editing.name}
                  maxLength={60}
                  placeholder="Např. Brno a okolí"
                  onChange={(event) =>
                    onEditing({ ...editing, name: event.target.value })
                  }
                />
              </label>
              <label>
                Datum
                <input
                  type="date"
                  required
                  value={editing.date}
                  onChange={(event) =>
                    onEditing({ ...editing, date: event.target.value })
                  }
                />
              </label>
              <div className="delivery-form-actions">
                <Button primary type="submit" disabled={busy || !editing.date}>
                  Uložit
                </Button>
                <Button onClick={() => onEditing(null)}>Zrušit</Button>
              </div>
            </form>
          ) : (
            <>
              <h4>{runLabel(run, runs)}</h4>
              <div className="delivery-stop-actions">
                <Link
                  className="button"
                  href={`/deliveries?drive=${encodeURIComponent(run.id)}`}
                >
                  Režim řidiče
                </Link>
                <Link
                  className="button"
                  href={`/deliveries?sheet=${encodeURIComponent(run.id)}`}
                >
                  Podklad pro řidiče
                </Link>
                <Button
                  disabled={blocked}
                  onClick={() => onEditing({ name: run.name, date: run.date })}
                >
                  Přejmenovat / přesunout
                </Button>
                {confirmDelete ? (
                  <>
                    <Button
                      disabled={blocked}
                      onClick={async () => {
                        if (await onRun({ kind: "run-delete", runId: run.id }))
                          onDeleted();
                        onConfirmDelete(false);
                      }}
                    >
                      Opravdu smazat trasu
                    </Button>
                    <Button onClick={() => onConfirmDelete(false)}>
                      Ponechat
                    </Button>
                  </>
                ) : (
                  <Button
                    disabled={blocked}
                    onClick={() => onConfirmDelete(true)}
                  >
                    Smazat trasu
                  </Button>
                )}
              </div>
              {confirmDelete && (
                <p className="delivery-warning">
                  Zakázky se vrátí mezi zastávky bez termínu, ruční zastávky
                  této trasy se smažou.
                </p>
              )}
            </>
          )}
        </div>
        <OriginEditor
          label="Výjezd této trasy"
          value={origin}
          fallback={companyDepot(state)}
          fallbackLabel="výchozí místo firmy"
          custom={origin !== companyDepot(state)}
          blocked={blocked}
          onSave={(value) =>
            onRun({ kind: "run-origin", runId: run.id, value })
          }
        />
        <RunCrew state={state} run={run} blocked={blocked} onRun={onRun} />
        {movingLocked && (
          <p className="delivery-warning">
            Probíhá rozvoz. Pořadí teď nelze měnit.
          </p>
        )}
        {stops.map((stop, index) =>
          stop.kind === "order" ? (
            <StopCard
              key={stop.id}
              row={rows.find((row) => row.id === stop.id)!}
              index={index}
              count={stops.length}
              blocked={blocked}
              movingLocked={movingLocked}
              selected={selectedOrder === stop.id}
              onRun={onRun}
              onMove={move}
              extra={
                <>
                  {stop.order.status === "Připraveno" && (
                    <RunMove
                      orderId={stop.id}
                      runs={otherRuns}
                      all={runs}
                      blocked={blocked}
                      onRun={onRun}
                    />
                  )}
                  <LoadInput
                    run={run}
                    stopId={stop.id}
                    auto={autoLoad(stop.id)}
                    blocked={blocked}
                    onRun={onRun}
                  />
                  {stop.order.status !== "Dokončeno" && (
                    <>
                      <WindowInput
                        run={run}
                        stopId={stop.id}
                        blocked={blocked}
                        conflict={conflicts.includes(stop.id)}
                        onRun={onRun}
                      />
                      <StopNotice
                        run={run}
                        stopId={stop.id}
                        blocked={blocked}
                        onRun={onRun}
                      />
                    </>
                  )}
                  {stop.order.status === "Dokončeno" && (
                    <ProofPanel
                      stopId={stop.id}
                      orderId={stop.id}
                      proof={state.deliveryProofs?.[stop.id]}
                      blocked={blocked}
                      onRun={onRun}
                    />
                  )}
                </>
              }
            />
          ) : (
            <ManualStopCard
              key={stop.id}
              stop={stop.stop}
              index={index}
              count={stops.length}
              blocked={blocked}
              movingLocked={movingLocked}
              onMove={move}
              onEdit={() => onForm({ ...stop.stop })}
              onDone={(done) =>
                void onRun({ kind: "stop-done", stopId: stop.id, done })
              }
              onRemove={() =>
                void onRun({ kind: "stop-remove", stopId: stop.id })
              }
              extra={
                <>
                  <LoadInput
                    run={run}
                    stopId={stop.id}
                    auto={autoLoad(stop.id)}
                    blocked={blocked}
                    onRun={onRun}
                  />
                  {!stop.stop.done && (
                    <>
                      <WindowInput
                        run={run}
                        stopId={stop.id}
                        blocked={blocked}
                        conflict={conflicts.includes(stop.id)}
                        onRun={onRun}
                      />
                      <StopNotice
                        run={run}
                        stopId={stop.id}
                        blocked={blocked}
                        onRun={onRun}
                      />
                    </>
                  )}
                  {stop.stop.done && (
                    <ProofPanel
                      stopId={stop.id}
                      orderId={null}
                      proof={state.deliveryProofs?.[stop.id]}
                      blocked={blocked}
                      onRun={onRun}
                    />
                  )}
                </>
              }
            />
          ),
        )}
        {!stops.length && (
          <div className="delivery-empty">
            <h4>Trasa je prázdná</h4>
            <p>
              Přidejte zakázku ze zastávek bez termínu níže nebo ruční zastávku.
            </p>
          </div>
        )}
        {form ? (
          <ManualStopForm
            initial={form}
            busy={busy}
            onSave={(stop) => onRun({ kind: "stop-save", runId: run.id, stop })}
            onCancel={() => onForm(null)}
          />
        ) : (
          <Button
            className="delivery-add-manual"
            disabled={blocked}
            onClick={() => onForm(emptyManualStop())}
          >
            + Ruční zastávka
          </Button>
        )}
      </div>
      <DistanceForm
        state={state}
        km={run.km}
        draft={distance}
        busy={busy}
        error={error}
        places={stops.map(runPlace)}
        origin={origin}
        windows={stops.map((stop) => run.windows?.[stop.id] ?? null)}
        reorderLocked={movingLocked}
        onReorder={
          stops.length === run.stops.length
            ? (order) =>
                void onRun({
                  kind: "run-reorder",
                  runId: run.id,
                  stops: order.map((index) => stops[index].id),
                  expected: run.stops,
                })
            : undefined
        }
        onChange={onDistance}
        onSave={() =>
          onRun({
            kind: "run-distance",
            runId: run.id,
            value: distance ?? String(run.km),
          })
        }
        onReset={() => onDistance(null)}
      />
    </div>
  );
}

/** Moves an order to another route or back among unscheduled stops. */
export function RunMove({
  orderId,
  runs,
  all,
  blocked,
  onRun,
  unscheduled = false,
}: {
  unscheduled?: boolean;
  orderId: string;
  runs: DeliveryRun[];
  all: DeliveryRun[];
  blocked: boolean;
  onRun(command: DeliveryCommand): Promise<boolean>;
}) {
  return (
    <select
      className="delivery-run-select"
      aria-label={unscheduled ? "Zařadit do trasy" : "Přesunout zastávku"}
      value=""
      disabled={blocked}
      onChange={(event) => {
        const value = event.target.value;
        if (!value) return;
        void onRun({
          kind: "run-assign",
          orderId,
          runId: value === "none" ? null : value,
        });
      }}
    >
      <option value="">
        {unscheduled ? "Zařadit do trasy…" : "Přesunout…"}
      </option>
      {!unscheduled && <option value="none">Zpět bez termínu</option>}
      {runs.map((run) => (
        <option key={run.id} value={run.id}>
          {formatRunDate(run.date)} · {runLabel(run, all)}
        </option>
      ))}
    </select>
  );
}
