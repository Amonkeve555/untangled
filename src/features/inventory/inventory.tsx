"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, Card } from "@/components/ui";
import { useCompanyLabel, useDemoRepository } from "@/demo/repository";
import { inventoryHref, inventoryItems, quantity } from "@/domain/inventory";
import { movementLabels } from "@/domain/stock";
import { purchaseHref } from "@/domain/purchasing";
import { AddProductForm, ProductActions } from "@/features/catalog/add-forms";
import { Services } from "@/features/catalog/services";
const filters = [
  ["all", "Vše"],
  ["low", "Pod minimem"],
  ["missing", "Chybí pro zakázky"],
  ["untracked", "Bez evidence"],
] as const;
export function Inventory() {
  const repository = useDemoRepository();
  const label = useCompanyLabel();
  const params = useSearchParams(),
    router = useRouter();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [adding, setAdding] = useState(false);
  const [addedNotice, setAddedNotice] = useState("");
  const items = inventoryItems(repository.state);
  const selectedId = params.get("product");
  const detailNavigation = useRef(false);
  useEffect(() => {
    if (!detailNavigation.current) return;
    detailNavigation.current = false;
    const heading = document.getElementById("inventory-detail-heading");
    heading?.focus({ preventScroll: true });
    if (window.matchMedia("(max-width: 1100px)").matches)
      heading?.scrollIntoView({ block: "start" });
  }, [selectedId]);
  const selectDetail = (id: string) => {
    if (selectedId === id) {
      const heading = document.getElementById("inventory-detail-heading");
      heading?.focus({ preventScroll: true });
      if (window.matchMedia("(max-width: 1100px)").matches)
        heading?.scrollIntoView({ block: "start" });
    } else detailNavigation.current = true;
    setError("");
    setNotice("");
  };
  const selected = items.find((item) => item.id === selectedId);
  const missingIds = new Set(
    items.flatMap((item) => item.missingCases.map((record) => record.quoteId)),
  );
  const needle = query.trim().toLocaleLowerCase("cs");
  const visible = items.filter(
    (item) =>
      (!needle ||
        [
          item.name,
          item.supplier,
          ...item.cases.flatMap((record) => [
            record.quoteId,
            record.customer,
            record.subject,
          ]),
        ].some((text) => text.toLocaleLowerCase("cs").includes(needle))) &&
      (filter === "all" ||
        (filter === "low" && item.low) ||
        (filter === "missing" && item.missingCases.length > 0) ||
        (filter === "untracked" && item.qty === null)),
  );
  const prepare = async () => {
    if (!selected || pending) return;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const result = await repository.executeInventory({
        kind: "replenish",
        productId: selected.id,
      });
      if (result.error) setError(result.error);
      else
        setNotice(
          `Návrh doplnění pro ${selected.name} je uložen. Žádná objednávka nebyla odeslána.`,
        );
    } finally {
      setPending(false);
    }
  };
  if (!repository.ready) return <Card role="status">Načítání skladu…</Card>;
  return (
    <section
      className="inventory-workspace"
      aria-label="Sklad a potřeby zakázek"
    >
      <div className="inventory-hero">
        <div>
          <div className="eyebrow">MATERIÁL POD KONTROLOU</div>
          <h2>Zásoby v souvislostech</h2>
          <p>Co je skladem, co chybí a které zakázky na materiál čekají.</p>
        </div>
        <div className="catalog-hero-actions">
          <span className="inventory-demo">
            Sklad · příjmy, výdeje a rezervace
          </span>
          {!repository.readOnly && (
            <Button
              primary
              aria-expanded={adding}
              onClick={() => {
                setAddedNotice("");
                setAdding(!adding);
              }}
            >
              + Přidat zboží
            </Button>
          )}
        </div>
      </div>
      <AddProductForm
        open={adding}
        onClose={() => setAdding(false)}
        onAdded={(name) => {
          setAdding(false);
          setFilter("all");
          setAddedNotice(`Zboží ${name} je uloženo na skladě.`);
        }}
      />
      {addedNotice && (
        <p className="inventory-notice" role="status">
          {addedNotice}
        </p>
      )}
      <div className="inventory-metrics">
        {[
          [
            "Evidované položky",
            items.filter((item) => item.qty !== null).length,
            "all",
          ],
          ["Pod minimem", items.filter((item) => item.low).length, "low"],
          ["Případy s nedostatkem", missingIds.size, "missing"],
          [
            "Bez evidence zásoby",
            items.filter((item) => item.qty === null).length,
            "untracked",
          ],
        ].map(([label, count, value]) => (
          <button
            key={value}
            className={`inventory-metric ${value === "low" ? "attention" : ""}`}
            aria-pressed={filter === value}
            onClick={() => setFilter(String(value))}
          >
            <span>{label}</span>
            <strong>{count}</strong>
            <small>
              {value === "missing"
                ? "Podle jednotlivých kalkulací"
                : "Zobrazit položky ↗"}
            </small>
          </button>
        ))}
      </div>
      <div className="inventory-layout">
        <Card className="inventory-list">
          <div className="inventory-list-heading">
            <div>
              <h3>Materiály a zásoby</h3>
              <p className="inventory-muted">
                Vyberte položku pro související zakázky.
              </p>
            </div>
            <span className="inventory-count">
              {visible.length} z {items.length}
            </span>
          </div>
          <label className="inventory-search" htmlFor="inventory-search">
            Hledat materiál nebo zakázku
            <input
              id="inventory-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Název, dodavatel, zákazník nebo číslo…"
            />
          </label>
          <div
            className="inventory-filters"
            role="group"
            aria-label="Filtrovat sklad"
          >
            {filters.map(([id, label]) => (
              <Button
                key={id}
                aria-pressed={filter === id}
                primary={filter === id}
                onClick={() => setFilter(id)}
              >
                {label}
              </Button>
            ))}
          </div>
          <div
            className="inventory-table-scroll"
            role="region"
            tabIndex={0}
            aria-label="Skladové položky, tabulku lze posouvat vodorovně"
          >
            <table className="table">
              <thead>
                <tr>
                  <th>Materiál</th>
                  <th>Zásoba / minimum</th>
                  <th>Zakázky</th>
                  <th>
                    <span className="sr-only">Detail</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((item) => (
                  <tr
                    key={item.id}
                    className={selected?.id === item.id ? "selected" : ""}
                  >
                    <td>
                      <Link
                        href={inventoryHref(item.id)}
                        onClick={() => selectDetail(item.id)}
                        scroll={false}
                        aria-current={
                          selected?.id === item.id ? "true" : undefined
                        }
                      >
                        {item.name}
                      </Link>
                      <small>{item.supplier}</small>
                    </td>
                    <td>
                      <strong
                        className={item.low ? "inventory-warning-text" : ""}
                      >
                        {item.qty === null
                          ? "Bez evidence"
                          : `${quantity(item.qty)} ${item.unit}`}
                      </strong>
                      <small>
                        {item.min === null
                          ? "Zásoba není známá"
                          : `Minimum ${quantity(item.min)} ${item.unit}`}
                      </small>
                      {item.reserved && item.reserved !== "0" && (
                        <small>
                          Rezervováno {quantity(item.reserved)} · dostupné{" "}
                          {quantity(item.available!)}
                        </small>
                      )}
                      {item.low && (
                        <span className="inventory-badge warn">
                          Pod minimem
                        </span>
                      )}
                    </td>
                    <td>
                      {item.cases.length ? (
                        <>
                          <strong>
                            {item.cases.length}{" "}
                            {item.cases.length === 1
                              ? "případ"
                              : item.cases.length < 5
                                ? "případy"
                                : "případů"}
                          </strong>
                          <small>
                            {item.missingCases.length
                              ? `S nedostatkem: ${item.missingCases.length}`
                              : "Bez neověřeného nedostatku"}
                          </small>
                        </>
                      ) : (
                        <span className="inventory-muted">Bez propojení</span>
                      )}
                    </td>
                    <td>
                      <Link
                        className="button"
                        href={inventoryHref(item.id)}
                        onClick={() => selectDetail(item.id)}
                        scroll={false}
                        aria-label={`Detail ${item.name}`}
                      >
                        Detail ↗
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!items.length && (
            <div className="inventory-empty">
              <h4>Sklad je zatím prázdný</h4>
              <p>
                Přidejte první zboží tlačítkem Přidat zboží. Pak ho najdete i v
                kalkulacích a nákupech.
              </p>
            </div>
          )}
          {!!items.length && !visible.length && (
            <div className="inventory-empty">
              <h4>Žádné odpovídající položky</h4>
              <p>Zkuste jiný název nebo zrušte filtry.</p>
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
          <p className="inventory-muted inventory-footnote">
            Potvrzené zakázky drží materiál v rezervaci až do odeslání. Příjem
            nákupu zásobu navýší, odeslání zakázky ji sníží.
          </p>
        </Card>
        <div className="inventory-detail" aria-label="Detail materiálu">
          {selected ? (
            <Card>
              <div className="inventory-list-heading">
                <span className="eyebrow">DETAIL MATERIÁLU</span>
                <Button
                  aria-label="Zavřít detail materiálu"
                  onClick={() => {
                    router.push(inventoryHref(), { scroll: false });
                    setError("");
                    setNotice("");
                  }}
                >
                  ×
                </Button>
              </div>
              <h3 id="inventory-detail-heading" tabIndex={-1}>
                {selected.name}
              </h3>
              <p className="inventory-muted">{selected.supplier}</p>
              <ProductActions
                key={selected.id}
                productId={selected.id}
                onDeleted={(name) => {
                  router.push(inventoryHref(), { scroll: false });
                  setAddedNotice(`Položka ${name} je smazaná.`);
                }}
              />
              <dl className="inventory-values">
                <div>
                  <dt>Zásoba</dt>
                  <dd>
                    {selected.qty === null
                      ? "Není evidovaná"
                      : `${quantity(selected.qty)} ${selected.unit}`}
                  </dd>
                </div>
                {selected.reserved !== null && (
                  <>
                    <div>
                      <dt>Rezervováno</dt>
                      <dd>
                        {quantity(selected.reserved)} {selected.unit}
                      </dd>
                    </div>
                    <div>
                      <dt>Dostupné</dt>
                      <dd
                        className={
                          selected.available!.startsWith("-")
                            ? "inventory-warning-text"
                            : ""
                        }
                      >
                        {quantity(selected.available!)} {selected.unit}
                      </dd>
                    </div>
                  </>
                )}
                <div>
                  <dt>Minimum</dt>
                  <dd>
                    {selected.min === null
                      ? "Není stanoveno"
                      : `${quantity(selected.min)} ${selected.unit}`}
                  </dd>
                </div>
              </dl>
              {selected.low && (
                <div className="inventory-replenish">
                  <strong>
                    Doplnění do minima: {quantity(selected.topUp)}{" "}
                    {selected.unit}
                  </strong>
                  <p>
                    Samostatný návrh skladu. Může se překrývat s nákupem pro
                    zakázku; před schválením je porovnejte.
                  </p>
                  {selected.replenishment ? (
                    <p className="inventory-existing">
                      Návrh doplnění už je evidovaný. Stav zásoby se tím nemění.
                    </p>
                  ) : (
                    <Button
                      primary
                      disabled={
                        pending || !!repository.error || repository.readOnly
                      }
                      onClick={prepare}
                    >
                      {pending
                        ? "Ukládání…"
                        : label("Připravit doplnění (demo)")}
                    </Button>
                  )}
                  <Link
                    className="button"
                    href={purchaseHref(selected.replenishment?.id)}
                  >
                    Otevřít nákup ↗
                  </Link>
                </div>
              )}
              {selected.qty !== null && !repository.readOnly && (
                <StockCount
                  key={`${selected.id}-${selected.qty}`}
                  productId={selected.id}
                  qty={selected.qty}
                  unit={selected.unit}
                />
              )}
              {selected.qty === null && (
                <p className="inventory-callout">
                  Tento materiál je v ceníku, ale jeho zásobu neevidujeme.
                  Dostupnost ověřte u dodavatele.
                </p>
              )}
              {error && (
                <p className="inventory-error" role="alert">
                  {error}
                </p>
              )}
              <p className="inventory-notice" role="status">
                {notice}
              </p>
              <h4>Propojené kalkulace a zakázky</h4>
              {!selected.cases.length && (
                <p className="inventory-muted">
                  Žádná aktivní kalkulace tuto položku nepoužívá. Samostatné
                  objednávky bez položek sem automaticky nepřiřazujeme.
                </p>
              )}
              {selected.cases.map((record) => (
                <div className="inventory-case" key={record.quoteId}>
                  <div>
                    <strong>{record.customer}</strong>
                    <small>
                      {record.quoteId} · {record.state}
                    </small>
                    <p>{record.subject}</p>
                  </div>
                  <div className="inventory-case-amount">
                    <span>
                      Požadováno {quantity(record.requested)} {selected.unit}
                    </span>
                    <span
                      className={`inventory-badge ${!record.verified && record.shortage !== "0" ? "warn" : ""}`}
                    >
                      {record.verified
                        ? "Materiál ručně ověřen"
                        : record.shortage !== "0"
                          ? `Chybí ${quantity(record.shortage)} ${selected.unit}`
                          : "Dle kalkulace skladem"}
                    </span>
                  </div>
                  <Link className="button" href={record.href}>
                    Materiál zakázky {record.quoteId} ↗
                  </Link>
                </div>
              ))}
              {!!selected.cases.length && (
                <p className="inventory-muted inventory-footnote">
                  Nedostatek se počítá ze zásoby, kterou nedrží jiné zakázky.
                  Příjem nákupu zásobu navýší, odeslání zakázky ji odepíše.
                </p>
              )}
              {selected.qty !== null && (
                <>
                  <h4>Historie pohybů</h4>
                  {selected.movements.length ? (
                    <ul className="inventory-movements">
                      {selected.movements.map((m) => (
                        <li key={m.id}>
                          <span>
                            <strong>{movementLabels[m.kind]}</strong>{" "}
                            <span
                              className={
                                m.quantity.startsWith("-")
                                  ? "inventory-warning-text"
                                  : ""
                              }
                            >
                              {m.quantity.startsWith("-") ? "" : "+"}
                              {quantity(m.quantity)} {selected.unit}
                            </span>
                          </span>
                          <small>
                            {new Date(m.at).toLocaleString("cs-CZ", {
                              dateStyle: "short",
                              timeStyle: "short",
                            })}{" "}
                            · stav {quantity(m.balance)} {selected.unit}
                            {m.note ? ` · ${m.note}` : ""}
                            {m.purchaseId ? " · příjem nákupu" : ""}
                            {m.orderId ? " · odeslání zakázky" : ""}
                          </small>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="inventory-muted">
                      Zatím žádné pohyby. Zobrazuje se posledních 200 pohybů
                      firmy.
                    </p>
                  )}
                </>
              )}
            </Card>
          ) : (
            <Card>
              <div className="eyebrow">SOUVISLOSTI</div>
              <h3>
                {selectedId
                  ? "Položka není dostupná"
                  : "Od materiálu k zakázce"}
              </h3>
              <p className="inventory-muted">
                {selectedId
                  ? "Tato položka není ve skladu. Vyberte jinou položku ze seznamu."
                  : "Otevřete detail materiálu a podívejte se, které kalkulace ho potřebují a kde chybí."}
              </p>
              <Link className="button" href="/cases">
                Zakázky a kalkulace ↗
              </Link>
            </Card>
          )}
        </div>
      </div>
      <Services />
    </section>
  );
}

/** Manual count (inventura): the new balance plus a required reason. */
function StockCount({
  productId,
  qty,
  unit,
}: {
  productId: string;
  qty: number;
  unit: string;
}) {
  const repository = useDemoRepository();
  const [open, setOpen] = useState(false);
  const [counted, setCounted] = useState(quantity(qty));
  const [note, setNote] = useState("");
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  if (!open)
    return (
      <div className="inventory-count-action">
        <Button
          onClick={() => {
            setOpen(true);
            setDone("");
          }}
          disabled={!!repository.error}
        >
          Opravit stav (inventura)
        </Button>
        {done && (
          <p className="inventory-notice" role="status">
            {done}
          </p>
        )}
      </div>
    );
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const result = await repository.executeInventory({
        kind: "stock-adjust",
        requestId,
        productId,
        counted,
        note,
      });
      if (result.error) setError(result.error);
      else {
        setRequestId(crypto.randomUUID());
        setOpen(false);
        setNote("");
        setDone("Nový stav je uložen a zapsán do historie pohybů.");
      }
    } finally {
      setPending(false);
    }
  };
  return (
    <form className="inventory-count-form" onSubmit={submit}>
      <label>
        Skutečný stav ({unit})
        <input
          inputMode="decimal"
          required
          value={counted}
          onChange={(e) => setCounted(e.target.value)}
        />
      </label>
      <label>
        Důvod
        <input
          required
          maxLength={200}
          placeholder="Např. inventura, poškozené kusy"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      {error && (
        <p className="inventory-error" role="alert">
          {error}
        </p>
      )}
      <div className="inventory-count-buttons">
        <Button primary type="submit" disabled={pending}>
          {pending ? "Ukládání…" : "Uložit stav"}
        </Button>
        <Button type="button" onClick={() => setOpen(false)} disabled={pending}>
          Zrušit
        </Button>
      </div>
    </form>
  );
}
