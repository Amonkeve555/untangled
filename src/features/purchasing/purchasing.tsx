"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, Card } from "@/components/ui";
import {
  useCompanyLabel,
  useDemoRepository,
  useOwnCompany,
} from "@/demo/repository";
import { receiptNotice } from "@/domain/stock";
import {
  purchaseHref,
  purchaseRows,
  type PurchaseCommand,
} from "@/domain/purchasing";
import { PurchaseForm } from "./purchase-form";
import { PurchaseDetail, statusLabel } from "./purchase-detail";
const filters = [
  ["all", "Vše"],
  ["proposed", "Ke schválení"],
  ["approved", "Schválené"],
  ["received", "Přijaté"],
  ["overlap", "Možné překryvy"],
] as const;
export function Purchasing() {
  const repository = useDemoRepository();
  const ownCompany = useOwnCompany(),
    label = useCompanyLabel();
  const params = useSearchParams(),
    router = useRouter();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all"),
    [origin, setOrigin] = useState("all");
  const [formOpen, setFormOpen] = useState(false),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [feedbackTarget, setFeedbackTarget] = useState("form");
  const selectedId = params.get("purchase");
  const rows = purchaseRows(repository.state);
  const selected = rows.find((row) => row.id === selectedId);
  const requestFocus = useRef(false);
  useEffect(() => {
    if (!requestFocus.current) return;
    requestFocus.current = false;
    const heading = document.getElementById("purchase-detail-heading");
    heading?.focus({ preventScroll: true });
    if (window.matchMedia("(max-width:1100px)").matches)
      heading?.scrollIntoView({ block: "start" });
  }, [selectedId]);
  const select = (id: string) => {
    if (selectedId === id) {
      const heading = document.getElementById("purchase-detail-heading");
      heading?.focus({ preventScroll: true });
      if (window.matchMedia("(max-width:1100px)").matches)
        heading?.scrollIntoView({ block: "start" });
    } else requestFocus.current = true;
    setNotice("");
    setError("");
  };
  const needle = query.trim().toLocaleLowerCase("cs");
  const visible = rows.filter(
    (row) =>
      (filter === "all" ||
        row.status === filter ||
        (filter === "overlap" && row.overlaps.length > 0)) &&
      (origin === "all" || row.origin === origin) &&
      (!needle ||
        [
          row.purchase.name,
          row.purchase.supplier,
          row.sourceLabel,
          row.quote?.customer ?? "",
        ].some((text) => text.toLocaleLowerCase("cs").includes(needle))),
  );
  const run = async (command: PurchaseCommand) => {
    if (busy || repository.error) return false;
    setFeedbackTarget(command.kind === "purchase-create" ? "form" : "detail");
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await repository.executePurchase(command);
      if (result.error) {
        setError(result.error);
        return false;
      }
      setNotice(
        command.kind === "purchase-create"
          ? "Návrh uložen. Žádná objednávka nebyla odeslána."
          : command.kind === "purchase-approve"
            ? ownCompany
              ? "Nákup schválen. Objednejte ho u dodavatele, aplikace nic neposílá."
              : "Nákup schválen pouze v demo režimu."
            : receiptNotice(
                repository.state,
                repository.state.purchases.find(
                  (purchase) => purchase.id === command.purchaseId,
                ),
              ),
      );
      if (command.kind === "purchase-create")
        router.push(purchaseHref(`manual-${command.requestId}`), {
          scroll: false,
        });
      return true;
    } finally {
      setBusy(false);
    }
  };
  const feedback = (
    <>
      {error && (
        <p className="purchase-error" role="alert">
          {error}
        </p>
      )}
      <p className="purchase-notice" role="status">
        {notice}
      </p>
    </>
  );
  if (!repository.ready) return <Card role="status">Načítání nákupu…</Card>;
  return (
    <section className="purchasing-workspace" aria-label="Přehled nákupu">
      <div className="purchase-hero">
        <div>
          <div className="eyebrow">OD POTŘEBY K PŘÍJMU</div>
          <h2>Nákup se všemi souvislostmi</h2>
          <p>Návrhy ze skladu i zakázek. Každý se svým účelem a schválením.</p>
        </div>
        <Button
          primary
          onClick={() => setFormOpen((open) => !open)}
          aria-expanded={formOpen}
          aria-controls="manual-purchase-form"
        >
          + Nový návrh
        </Button>
      </div>
      <div className="purchase-metrics">
        {[
          [
            "Ke schválení",
            rows.filter((row) => row.status === "proposed").length,
            "proposed",
          ],
          [
            "Schválené",
            rows.filter((row) => row.status === "approved").length,
            "approved",
          ],
          [
            "Přijaté",
            rows.filter((row) => row.status === "received").length,
            "received",
          ],
          [
            "Návrhy s překryvem",
            rows.filter((row) => row.overlaps.length > 0).length,
            "overlap",
          ],
        ].map(([label, count, value]) => (
          <button
            key={value}
            className={`purchase-metric ${value === "overlap" ? "attention" : ""}`}
            aria-pressed={filter === value}
            onClick={() => setFilter(String(value))}
          >
            <span>{label}</span>
            <strong>{count}</strong>
            <small>
              {value === "overlap"
                ? "Prověřit možné duplicity"
                : "Zobrazit návrhy ↗"}
            </small>
          </button>
        ))}
      </div>
      <div id="manual-purchase-form">
        <PurchaseForm
          state={repository.state}
          open={formOpen}
          blocked={busy || !!repository.error || repository.readOnly}
          onClose={() => {
            setFormOpen(false);
            document
              .querySelector<HTMLButtonElement>(".purchase-hero button")
              ?.focus();
          }}
          onCreate={run}
        />
      </div>
      {feedbackTarget === "form" && feedback}
      <div className="purchase-layout">
        <Card className="purchase-list">
          <div className="purchase-heading">
            <div>
              <h3>Návrhy a nákupy</h3>
              <p className="purchase-muted">
                Každý návrh schvalujte po kontrole dodavatele a množství.
              </p>
            </div>
            <span className="purchase-muted">
              {visible.length} z {rows.length}
            </span>
          </div>
          <label className="purchase-search">
            Hledat nákup
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Materiál, dodavatel, zakázka nebo zákazník…"
            />
          </label>
          <div
            className="purchase-filters"
            role="group"
            aria-label="Stav nákupu"
          >
            {filters.map(([id, label]) => (
              <Button
                key={id}
                primary={filter === id}
                aria-pressed={filter === id}
                onClick={() => setFilter(id)}
              >
                {label}
              </Button>
            ))}
          </div>
          <label className="purchase-source">
            Zdroj návrhu
            <select
              value={origin}
              onChange={(event) => setOrigin(event.target.value)}
            >
              <option value="all">Všechny zdroje</option>
              <option value="stock">Sklad</option>
              <option value="case">Zakázky</option>
              <option value="manual">Ruční návrhy</option>
            </select>
          </label>
          <div
            className="purchase-table-scroll"
            role="region"
            tabIndex={0}
            aria-label="Seznam nákupů, tabulku lze posouvat vodorovně"
          >
            <table className="table">
              <thead>
                <tr>
                  <th>Materiál a zdroj</th>
                  <th>Množství a dodavatel</th>
                  <th>Stav</th>
                  <th>
                    <span className="sr-only">Detail</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr
                    key={row.id}
                    className={row.id === selectedId ? "selected" : ""}
                  >
                    <td>
                      <strong>{row.purchase.name}</strong>
                      <small>{row.sourceLabel}</small>
                    </td>
                    <td>
                      <strong>{row.quantityLabel}</strong>
                      <small>{row.purchase.supplier}</small>
                    </td>
                    <td>
                      <span className={`purchase-badge ${row.status}`}>
                        {label(statusLabel[row.status])}
                      </span>
                      {row.overlaps.length > 0 && (
                        <small className="purchase-warning-text">
                          Možný překryv
                        </small>
                      )}
                      {!row.linkedMaterial && (
                        <small>Prověřit vazbu ručně</small>
                      )}
                    </td>
                    <td>
                      <Link
                        className="button"
                        href={purchaseHref(row.id)}
                        scroll={false}
                        aria-label={`Detail nákupu ${row.purchase.name} · ${row.sourceLabel}`}
                        onClick={() => select(row.id)}
                      >
                        Detail ↗
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!visible.length && (
            <div className="purchase-empty">
              <h4>
                {rows.length
                  ? "Žádné odpovídající nákupy"
                  : "Zatím žádné návrhy"}
              </h4>
              <p>
                {rows.length
                  ? "Zkuste jiný dotaz nebo zrušte filtry."
                  : "Připravte doplnění ve skladu, chybějící materiál zakázky nebo ruční návrh."}
              </p>
              {rows.length ? (
                <Button
                  onClick={() => {
                    setQuery("");
                    setFilter("all");
                    setOrigin("all");
                  }}
                >
                  Zrušit filtry
                </Button>
              ) : (
                <div className="purchase-links">
                  <Link className="button" href="/inventory">
                    Otevřít sklad ↗
                  </Link>
                  <Link className="button" href="/cases">
                    Otevřít zakázky ↗
                  </Link>
                </div>
              )}
            </div>
          )}
          <p className="purchase-muted">
            Možný překryv znamená stejný materiál a jednotku v několika
            nepřijatých návrzích, i u různých dodavatelů. Nejde o potvrzenou
            duplicitu.
          </p>
        </Card>
        <div>
          {selected ? (
            <PurchaseDetail
              row={selected}
              blocked={busy || !!repository.error || repository.readOnly}
              onRun={run}
              onSelect={select}
              feedback={feedbackTarget === "detail" ? feedback : undefined}
            />
          ) : (
            <Card className="purchase-detail">
              <div className="eyebrow">SOUVISLOSTI</div>
              <h3>
                {selectedId
                  ? "Nákup není dostupný"
                  : "Vyberte návrh k prověření"}
              </h3>
              <p className="purchase-muted">
                {selectedId
                  ? "Záznam neexistuje v tomto pracovním prostoru. Vyberte jiný návrh."
                  : "V detailu najdete zdroj potřeby, možné překryvy a samostatné schválení i příjem."}
              </p>
            </Card>
          )}
        </div>
      </div>
    </section>
  );
}
