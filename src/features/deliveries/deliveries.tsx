"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button, Card } from "@/components/ui";
import { useDemoRepository, useOwnCompany } from "@/demo/repository";
import { normalizeCaseState } from "@/demo/case-adapter";
import {
  deliveryRows,
  deliverySignature,
  type DeliveryCommand,
} from "@/domain/deliveries";
import { StopCard } from "./stop-card";
import { DeliveryNoteView, DriverSheetView } from "./driver-sheet";
import { DriverMode } from "./driver-mode";
import { SplitPlanner } from "./split-planner";
import { deliveryNote, driverSheet } from "@/domain/driver-sheet";
import { RunMove, RunPlanner } from "./run-planner";
import {
  companyDepot,
  pragueDate,
  runOfStop,
  unscheduledOrderIds,
} from "@/domain/delivery-runs";
export function Deliveries() {
  const ownCompany = useOwnCompany();
  const repository = useDemoRepository(),
    params = useSearchParams();
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState("all");
  const [distance, setDistance] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  // The calendar links to a day and one of its routes.
  const [day, setDay] = useState(() => {
      const asked = params.get("day") ?? "";
      return /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : pragueDate();
    }),
    [runId, setRunId] = useState(() => params.get("run"));
  const state = normalizeCaseState(repository.state),
    rows = deliveryRows(state);
  const unscheduled = unscheduledOrderIds(state);
  const stops = unscheduled.map((id) => rows.find((row) => row.id === id)!);
  const futureRuns = (state.deliveryRuns ?? []).filter(
    (run) => run.date >= pragueDate(),
  );
  const blocked =
    busy || !!repository.error || repository.readOnly || distance !== null;
  useEffect(() => {
    if (distance === null) return;
    const leave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, [distance]);
  useEffect(() => {
    if (error)
      document
        .querySelector(".delivery-error")
        ?.scrollIntoView({ block: "nearest" });
  }, [error]);
  const run = async (command: DeliveryCommand) => {
    if (busy || repository.error) return false;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await repository.executeDelivery(command);
      if (result.error) {
        setError(result.error);
        return false;
      }
      setNotice(
        command.kind === "delivery-complete"
          ? "Doručení potvrzeno."
          : command.kind === "delivery-dispatch"
            ? "Rozvoz zahájen."
            : command.kind === "stop-done" && command.done
              ? "Zastávka je hotová."
              : command.kind === "stop-proof"
                ? "Potvrzení doručení uloženo."
                : "Plán rozvozu uložen.",
      );
      if (
        command.kind === "delivery-distance" ||
        command.kind === "run-distance"
      )
        setDistance(null);
      return true;
    } finally {
      setBusy(false);
    }
  };
  const needle = query.trim().toLocaleLowerCase("cs");
  const visible = rows.filter(
    (row) =>
      (filter === "all" || row.order.status === filter) &&
      (!needle ||
        [
          row.order.name,
          row.order.customer,
          row.order.place,
          row.quote?.id ?? "",
        ].some((text) => text.toLocaleLowerCase("cs").includes(needle))),
  );
  if (!repository.ready) return <Card role="status">Načítání rozvozů…</Card>;
  const noteId = params.get("note");
  if (noteId) {
    const note = deliveryNote(repository.state, noteId);
    return note ? (
      <DeliveryNoteView
        note={note}
        sender={repository.workspaceName ?? "Dřevo Smutný"}
      />
    ) : (
      <Card role="alert">
        <h2>Zakázka nenalezena</h2>
        <p>Zakázka mohla být smazána.</p>
        <Link href="/deliveries">← Zpět na plán rozvozů</Link>
      </Card>
    );
  }
  const driveId = params.get("drive");
  if (driveId) {
    const sheet = driverSheet(repository.state, driveId);
    return sheet ? (
      <DriverMode
        sheet={sheet}
        state={state}
        rows={rows}
        blocked={blocked}
        readOnly={repository.readOnly}
        error={error}
        notice={notice}
        onRun={run}
      />
    ) : (
      <Card role="alert">
        <h2>Trasa nenalezena</h2>
        <p>Trasa mohla být smazána nebo přesunuta.</p>
        <Link href="/deliveries">← Zpět na plán rozvozů</Link>
      </Card>
    );
  }
  const sheetId = params.get("sheet");
  if (sheetId) {
    const sheet = driverSheet(repository.state, sheetId);
    return sheet ? (
      <DriverSheetView sheet={sheet} />
    ) : (
      <Card role="alert">
        <h2>Trasa nenalezena</h2>
        <p>Trasa mohla být smazána nebo přesunuta.</p>
        <Link href="/deliveries">← Zpět na plán rozvozů</Link>
      </Card>
    );
  }
  return (
    <section className="deliveries-workspace" aria-label="Plánování rozvozů">
      <div className="delivery-hero">
        <div>
          <div className="eyebrow">OD SKLADU K ZÁKAZNÍKOVI</div>
          <h2>Rozvozy v jasném pořadí</h2>
          <p>Připravené zakázky, ruční plán a doručení na jednom místě.</p>
        </div>
        <span className="delivery-demo">
          {ownCompany ? "Plán řídíte vy" : "Fiktivní rozvozy · ruční plán"}
        </span>
      </div>
      <div className="delivery-metrics">
        {[
          ["V plánu", (state.routeOrderIds ?? []).length],
          [
            "K zařazení",
            rows.filter((row) => row.canPlan && !row.planned).length,
          ],
          [
            "V rozvozu",
            rows.filter((row) => row.order.status === "V rozvozu").length,
          ],
          [
            "Dokončeno",
            rows.filter((row) => row.order.status === "Dokončeno").length,
          ],
        ].map(([label, count]) => (
          <Card key={label} className="delivery-metric">
            <span>{label}</span>
            <strong>{count}</strong>
          </Card>
        ))}
      </div>
      <div className="delivery-feedback">
        {error && (
          <p className="delivery-error" role="alert">
            {error}
          </p>
        )}
        <p className="delivery-notice" role="status">
          {notice}
        </p>
      </div>
      {distance !== null && (
        <p className="delivery-warning">
          Nejdřív uložte nebo zahoďte změnu vzdálenosti, potom pokračujte v
          úpravách zastávek.
        </p>
      )}
      <RunPlanner
        state={state}
        rows={rows}
        busy={busy}
        blocked={blocked}
        error={!!repository.error || repository.readOnly}
        distance={distance}
        selectedOrder={params.get("order")}
        day={day}
        runId={runId}
        onDay={(next) => {
          setDay(next);
          setRunId(null);
        }}
        onRunId={setRunId}
        onDistance={setDistance}
        onRun={run}
      />
      <Card className="delivery-plan">
        <div className="delivery-heading">
          <div>
            <div className="eyebrow">ZÁSOBNÍK</div>
            <h3>Zastávky bez termínu</h3>
          </div>
          <span className="delivery-muted">Výjezd: {companyDepot(state)}</span>
        </div>
        <p className="delivery-muted">
          Zakázky zařazené do plánu, které ještě nemají trasu. Zařaďte je do
          trasy konkrétního dne.
        </p>
        <SplitPlanner
          state={state}
          rows={stops}
          day={day}
          blocked={blocked}
          onRun={run}
          onCreated={setRunId}
        />
        {stops.map((row, index) => (
          <StopCard
            key={row.id}
            row={row}
            index={index}
            count={stops.length}
            blocked={blocked}
            movingLocked={false}
            selected={params.get("order") === row.id}
            onRun={run}
            extra={
              futureRuns.length > 0 ? (
                <RunMove
                  unscheduled
                  orderId={row.id}
                  runs={futureRuns}
                  all={state.deliveryRuns ?? []}
                  blocked={blocked}
                  onRun={run}
                />
              ) : (
                <span className="delivery-muted">
                  Nejdřív založte trasu na některý den.
                </span>
              )
            }
          />
        ))}
        {!stops.length && (
          <div className="delivery-empty">
            <h4>
              {(state.routeOrderIds ?? []).length
                ? "Všechny naplánované zakázky mají trasu"
                : "Plán je zatím prázdný"}
            </h4>
            <p>
              Další zakázku přidáte v přehledu níže tlačítkem „Zařadit do
              plánu“.
            </p>
          </div>
        )}
      </Card>
      <Card className="delivery-orders">
        <div className="delivery-heading">
          <div>
            <h3>Zakázky k rozvozu</h3>
            <p className="delivery-muted">
              Zařadit lze připravené zakázky s místem dodání. Materiál ověřte v
              detailu zakázky.
            </p>
          </div>
          <span className="delivery-muted">
            {visible.length} z {rows.length}
          </span>
        </div>
        <div className="delivery-filters">
          <label>
            Hledat zakázku
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Zákazník, místo nebo číslo zakázky…"
            />
          </label>
          <label>
            Stav zakázky
            <select
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            >
              <option value="all">Všechny stavy</option>
              {[
                "Přijato",
                "Čeká na sklad",
                "Připraveno",
                "V rozvozu",
                "Dokončeno",
              ].map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
          </label>
        </div>
        {params.has("order") &&
          !rows.some((row) => row.id === params.get("order")) && (
            <p className="delivery-warning">
              Vybraná zakázka není v tomto pracovním prostoru dostupná.
            </p>
          )}
        <div
          className="delivery-table-scroll"
          role="region"
          tabIndex={0}
          aria-label="Zakázky k rozvozu, tabulku lze posouvat vodorovně"
        >
          <table className="table">
            <thead>
              <tr>
                <th>Zakázka</th>
                <th>Místo dodání</th>
                <th>Stav</th>
                <th>Plán</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr
                  key={row.id}
                  className={params.get("order") === row.id ? "selected" : ""}
                >
                  <td>
                    <Link href={row.href}>{row.order.customer}</Link>
                    <small>{row.order.name}</small>
                    {!row.quote && <small>Samostatná objednávka</small>}
                  </td>
                  <td>
                    {row.order.place || "Místo není zadané"}
                    {row.problem && (
                      <small className="delivery-warning-text">
                        {row.problem}
                      </small>
                    )}
                  </td>
                  <td>
                    <span className="delivery-badge">{row.order.status}</span>
                  </td>
                  <td>
                    {row.planned ? (
                      <span className="delivery-planned">
                        {(() => {
                          const trip = runOfStop(state, row.id);
                          return trip
                            ? `Trasa ${new Date(`${trip.date}T12:00:00Z`).toLocaleDateString("cs-CZ", { day: "numeric", month: "numeric", timeZone: "UTC" })}`
                            : "V plánu · bez termínu";
                        })()}
                      </span>
                    ) : row.order.status === "Dokončeno" ? (
                      <span className="delivery-muted">Doručeno</span>
                    ) : (
                      <Button
                        disabled={blocked || !row.canPlan}
                        onClick={() =>
                          run({
                            kind: "delivery-add",
                            orderId: row.id,
                            expected: deliverySignature(row.order),
                          })
                        }
                        aria-label={`Zařadit do plánu ${row.order.customer}`}
                      >
                        Zařadit do plánu
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!visible.length && (
          <div className="delivery-empty">
            <h4>Žádné odpovídající zakázky</h4>
            <Button
              onClick={() => {
                setQuery("");
                setFilter("all");
              }}
            >
              Zrušit filtry
            </Button>
          </div>
        )}
      </Card>
    </section>
  );
}
