"use client";
import { AddressInput } from "@/components/address-input";
import { CompanyDocuments } from "@/features/settings/documents";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, Card } from "@/components/ui";
import {
  useCompanyLabel,
  useDemoRepository,
  useOwnCompany,
} from "@/demo/repository";
import {
  normalizeCaseState,
  orderHref,
  orderIsPlanned,
} from "@/demo/case-adapter";
import type { DemoState } from "@/demo/schema";
import { normalizeRuns, pragueDate } from "@/domain/delivery-runs";
import { dueInfo, nextStep } from "@/domain/next-step";
import {
  invoiceLabel,
  invoiceState,
  orderNet,
  ordersToInvoice,
} from "@/domain/billing";
import { formatMoney } from "@/domain/totals";
import { BillingCard } from "./billing";
import { DueDateCard } from "./due-date";
import {
  orderSignature,
  ordersHref,
  filterOrders,
  isOrderView,
  orderStatuses,
  orderViews,
  type OrderCommand,
} from "@/domain/orders";
import {
  deliveriesHref,
  deliverySignature,
  type DeliveryCommand,
} from "@/domain/deliveries";

type Fields = { name: string; customer: string; place: string };
function FieldsForm({
  value,
  onChange,
  disabled,
}: {
  value: Fields;
  onChange: (value: Fields) => void;
  disabled: boolean;
}) {
  return (
    <div className="order-fields">
      {(
        [
          ["name", "Název zakázky", 200],
          ["customer", "Zákazník", 200],
          ["place", "Místo dodání", 500],
        ] as const
      ).map(([field, label, max]) => (
        <label key={field}>
          {label}
          {field === "place" ? (
            <AddressInput
              maxLength={max}
              value={value.place}
              disabled={disabled}
              onValueChange={(place) => onChange({ ...value, place })}
            />
          ) : (
            <input
              required={field === "name"}
              maxLength={max}
              value={value[field]}
              disabled={disabled}
              onChange={(event) =>
                onChange({ ...value, [field]: event.target.value })
              }
            />
          )}
        </label>
      ))}
    </div>
  );
}
function useDraftWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const leave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, [dirty]);
}
export function Orders({ orderId }: { orderId?: string }) {
  const repository = useDemoRepository();
  const state = normalizeCaseState(repository.state);
  if (!repository.ready) return <Card role="status">Načítání zakázek…</Card>;
  if (orderId) return <OrderDetail key={orderId} id={orderId} state={state} />;
  return <OrderList state={state} />;
}
function OrderList({ state }: { state: DemoState }) {
  const ownCompany = useOwnCompany();
  const repository = useDemoRepository(),
    router = useRouter(),
    params = useSearchParams();
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState(() => {
      const view = params.get("filter");
      return isOrderView(view) ? view : "all";
    }),
    [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<Fields>({
      name: "",
      customer: "",
      place: "",
    }),
    [price, setPrice] = useState(""),
    [requestId, setRequestId] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useDraftWarning(
    creating && !!(draft.name || draft.customer || draft.place || price),
  );
  const needle = query.trim().toLocaleLowerCase("cs");
  const rows = filterOrders(state.orders, filter, pragueDate()).filter(
    (order) =>
      [
        order.number ?? "",
        order.id!,
        order.name,
        order.customer,
        order.place,
      ].some((text) => text.toLocaleLowerCase("cs").includes(needle)),
  );
  const blocked = busy || !!repository.error || repository.readOnly;
  return (
    <section className="orders-workspace" aria-label="Přehled zakázek">
      <div className="order-hero">
        <div>
          <div className="eyebrow">ZAKÁZKY POD KONTROLOU</div>
          <h2>Od přípravy k doručení</h2>
          <p>Samostatné zakázky i potvrzené nabídky na jednom místě.</p>
        </div>
        <Button
          primary
          disabled={blocked || creating}
          onClick={() => {
            setRequestId(crypto.randomUUID());
            setCreating(true);
            setError("");
          }}
        >
          Nová zakázka
        </Button>
      </div>
      <div className="order-metrics">
        {[
          [
            "Aktivní zakázky",
            state.orders.filter((o) => o.status !== "Dokončeno").length,
          ],
          [
            "Čeká na materiál",
            state.orders.filter((o) => o.status === "Čeká na sklad").length,
          ],
          [
            "Připraveno",
            state.orders.filter((o) => o.status === "Připraveno").length,
          ],
          ["K fakturaci", ordersToInvoice(state).orders.length],
        ].map(([label, count]) => (
          <Card key={label}>
            <small>{label}</small>
            <strong>{count}</strong>
          </Card>
        ))}
      </div>
      {creating && (
        <Card className="order-create">
          <h3>Nová samostatná zakázka</h3>
          <p className="order-muted">
            {ownCompany ? "Zakázka" : "Fiktivní záznam"} bez kalkulace. Materiál
            a připravenost ověříte ručně.
          </p>
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              if (blocked) return;
              setBusy(true);
              setError("");
              try {
                const result = await repository.executeOrder({
                  kind: "order-create",
                  requestId,
                  fields: draft,
                  ...(price.trim() ? { netPrice: price } : {}),
                });
                if (result.error) {
                  setError(result.error);
                  return;
                }
                setCreating(false);
                router.push(ordersHref(`manual-order-${requestId}`));
              } catch {
                setError(
                  "Uložení se nepodařilo potvrdit. Rozepsané údaje zůstávají zde.",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            <FieldsForm
              value={draft}
              disabled={busy}
              onChange={(value) => {
                setDraft(value);
                setRequestId(crypto.randomUUID());
              }}
            />
            <label className="order-price">
              Cena bez DPH (Kč), nepovinné
              <input
                inputMode="decimal"
                maxLength={30}
                placeholder="Třeba 12500"
                value={price}
                disabled={busy}
                onChange={(event) => {
                  setPrice(event.target.value);
                  setRequestId(crypto.randomUUID());
                }}
              />
            </label>
            {error && (
              <p role="alert" className="order-error">
                {error}
              </p>
            )}
            <div className="order-actions">
              <Button
                primary
                type="submit"
                disabled={blocked || !draft.name.trim()}
              >
                Vytvořit zakázku
              </Button>
              <Button
                disabled={busy}
                onClick={() => {
                  setCreating(false);
                  setDraft({ name: "", customer: "", place: "" });
                  setPrice("");
                  setError("");
                }}
              >
                Zahodit návrh
              </Button>
            </div>
          </form>
        </Card>
      )}
      <Card>
        <div className="order-section-heading">
          <h3>Všechny zakázky</h3>
          <Link href="/?view=pipeline">Zobrazit pipeline ↗</Link>
        </div>
        <div className="order-filters">
          <label>
            Hledat zakázku
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Číslo, zákazník nebo místo…"
            />
          </label>
          <label>
            Stav zakázky
            <select
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            >
              <option value="all">Všechny stavy</option>
              {Object.entries(orderViews).map(([view, label]) => (
                <option key={view} value={view}>
                  {label}
                </option>
              ))}
              {orderStatuses.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
          </label>
        </div>
        <div
          className="order-table-scroll"
          role="region"
          tabIndex={0}
          aria-label="Tabulka zakázek, lze posouvat vodorovně"
        >
          <table className="table">
            <thead>
              <tr>
                <th>Zakázka</th>
                <th>Zákazník a místo</th>
                <th>Stav</th>
                <th>Termín</th>
                <th>Cena bez DPH</th>
                <th>Rozvoz</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((order) => (
                <tr key={order.id}>
                  <td>
                    <Link href={orderHref(state, order.id!)}>{order.name}</Link>
                    <small>
                      {order.quoteId
                        ? `Nabídka ${order.quoteId}`
                        : `${order.number ?? order.id} · Samostatná zakázka`}
                    </small>
                  </td>
                  <td>
                    {order.customer || "Zákazník není zadaný"}
                    <small>{order.place || "Místo není zadané"}</small>
                  </td>
                  <td>
                    <span
                      className={`order-badge ${order.status === "Čeká na sklad" ? "attention" : ""}`}
                    >
                      {order.status}
                    </span>
                  </td>
                  <td>
                    <DueCell order={order} />
                  </td>
                  <td>
                    <PriceCell order={order} state={state} />
                  </td>
                  <td>
                    {orderIsPlanned(state, order.id!) ? (
                      <Link href={deliveriesHref(order.id!)}>V plánu ↗</Link>
                    ) : order.status === "Dokončeno" ? (
                      "Doručeno"
                    ) : (
                      "Bez plánu"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && (
          <div className="order-empty">
            <h4>Žádné odpovídající zakázky</h4>
            <p>Upravte hledání nebo založte novou zakázku.</p>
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
function DueCell({ order }: { order: DemoState["orders"][number] }) {
  const due = dueInfo(order, pragueDate());
  return due ? (
    <span className={`due-tag ${due.tone}`}>{due.label}</span>
  ) : (
    <>–</>
  );
}
function PriceCell({
  order,
  state,
}: {
  order: DemoState["orders"][number];
  state: DemoState;
}) {
  const net = orderNet(state, order),
    status = invoiceState(order);
  return (
    <>
      {net === null ? "–" : formatMoney(net)}
      {status === "due" ? (
        <small>
          <span className="due-tag soon">K fakturaci</span>
        </small>
      ) : (
        status !== "open" && <small>{invoiceLabel(order)}</small>
      )}
    </>
  );
}
function OrderDetail({ id, state }: { id: string; state: DemoState }) {
  const repository = useDemoRepository();
  const ownCompany = useOwnCompany(),
    label = useCompanyLabel();
  const order = state.orders.find((order) => order.id === id);
  const [draft, setDraft] = useState<{
      fields: Fields;
      expected: string;
    } | null>(null),
    [readyReview, setReadyReview] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  useDraftWarning(!!draft);
  if (!order)
    return (
      <Card className="orders-workspace">
        <h2>Zakázka není dostupná</h2>
        <p>Záznam v tomto pracovním prostoru neexistuje.</p>
        <Link href="/orders">Zpět na zakázky</Link>
      </Card>
    );
  if (order.quoteId)
    return (
      <Card className="orders-workspace">
        <h2>Zakázka navázaná na nabídku</h2>
        <p>Údaje a přípravu spravujte společně s kalkulací.</p>
        {state.quotes.some((q) => q.id === order.quoteId) ? (
          <Link href={orderHref(state, id)}>Otevřít detail kalkulace</Link>
        ) : (
          <p role="alert">
            Zdrojová nabídka není dostupná. Změny jsou pozastavené.
          </p>
        )}
        <p>
          <Link href="/orders">Zpět na zakázky</Link>
        </p>
      </Card>
    );
  const planned = orderIsPlanned(state, id),
    locked = order.status === "V rozvozu" || order.status === "Dokončeno";
  const blocked = busy || !!repository.error || repository.readOnly;
  const run = async (command: OrderCommand | DeliveryCommand) => {
    if (blocked) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = command.kind.startsWith("order-")
        ? await repository.executeOrder(command as OrderCommand)
        : await repository.executeDelivery(command as DeliveryCommand);
      if (result.error) {
        setError(result.error);
        return;
      }
      setDraft(null);
      setReadyReview(null);
      setNotice(
        ownCompany
          ? "Změna uložena."
          : "Změna uložena. Pouze fiktivní demo workflow.",
      );
    } catch {
      setError(
        "Uložení se nepodařilo potvrdit. Zkontrolujte připojení; rozepsané údaje zůstávají zde.",
      );
    } finally {
      setBusy(false);
    }
  };
  const transition = (kind: "order-ready" | "order-wait") =>
    void run(
      kind === "order-ready"
        ? {
            kind,
            orderId: id,
            expected: readyReview!,
            acknowledged: true,
          }
        : { kind, orderId: id, expected: orderSignature(state, id) },
    );
  const delivery = (
    kind:
      | "delivery-add"
      | "delivery-remove"
      | "delivery-dispatch"
      | "delivery-complete",
  ) => void run({ kind, orderId: id, expected: deliverySignature(order) });
  return (
    <section className="orders-workspace" aria-label="Samostatná zakázka">
      <Link
        href="/orders"
        onClick={(event) => {
          if (draft || busy) {
            event.preventDefault();
            setError("Nejprve uložte nebo zahoďte rozepsané změny.");
          }
        }}
      >
        ← Všechny zakázky
      </Link>
      <div className="order-hero">
        <div>
          <div className="eyebrow">
            {order.number ?? order.id} · SAMOSTATNÁ ZAKÁZKA
          </div>
          <h2>{order.name}</h2>
          <p>
            {order.customer || "Zákazník není zadaný"} ·{" "}
            {order.place || "Místo není zadané"}
          </p>
        </div>
        <span
          className={`order-badge ${order.status === "Čeká na sklad" ? "attention" : ""}`}
        >
          {order.status}
        </span>
      </div>
      {error && (
        <p className="order-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="order-notice" role="status">
          {notice}
        </p>
      )}
      <div className="order-detail-grid">
        <Card>
          <h3>Údaje zakázky</h3>
          <p className="order-muted">
            Samostatná zakázka bez kalkulace. Dostupnost materiálu ověřte ručně.
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (draft)
                void run({ kind: "order-edit", orderId: id, ...draft });
            }}
          >
            <FieldsForm
              value={
                draft?.fields ?? {
                  name: order.name,
                  customer: order.customer,
                  place: order.place,
                }
              }
              disabled={busy || locked || planned}
              onChange={(fields) => {
                setDraft({
                  fields,
                  expected: draft?.expected ?? orderSignature(state, id),
                });
                setNotice("");
              }}
            />
            {planned && !locked && (
              <p className="order-warning">
                Před úpravou údajů odeberte zakázku z plánu rozvozu.
              </p>
            )}
            {draft && (
              <div className="order-actions">
                <Button
                  primary
                  type="submit"
                  disabled={blocked || !draft.fields.name.trim()}
                >
                  Uložit údaje
                </Button>
                <Button
                  disabled={busy}
                  onClick={() => {
                    setDraft(null);
                    setError("");
                  }}
                >
                  Zahodit změny
                </Button>
              </div>
            )}
          </form>
          <div className="order-stage">
            <h4>Příprava materiálu</h4>
            {locked ? (
              <p className="order-muted">
                {order.status === "Dokončeno"
                  ? "Zakázka je dokončená."
                  : "Probíhá rozvoz. Údaje a příprava jsou uzamčené."}
              </p>
            ) : (
              <>
                <p>
                  Materiál ověřte ručně. Tato zakázka nevytváří skladové
                  rezervace ani návrhy nákupu.
                </p>
                {order.status !== "Připraveno" && (
                  <>
                    <label className="order-confirm">
                      <input
                        type="checkbox"
                        checked={readyReview === orderSignature(state, id)}
                        disabled={blocked || !!draft}
                        onChange={(event) =>
                          setReadyReview(
                            event.target.checked
                              ? orderSignature(state, id)
                              : null,
                          )
                        }
                      />
                      Ručně jsem ověřil/a dostupnost materiálu.
                    </label>
                    <Button
                      primary
                      disabled={
                        blocked ||
                        !!draft ||
                        readyReview !== orderSignature(state, id)
                      }
                      onClick={() => transition("order-ready")}
                    >
                      {label("Označit jako připravenou (demo)")}
                    </Button>
                  </>
                )}
                {order.status !== "Čeká na sklad" && (
                  <Button
                    disabled={blocked || !!draft}
                    onClick={() => transition("order-wait")}
                  >
                    Čeká na materiál{planned ? " · odebrat z plánu" : ""}
                  </Button>
                )}
              </>
            )}
          </div>
        </Card>
        <div className="order-detail-side">
          <Card>
            <div className="eyebrow">DALŠÍ KROK</div>
            <h3>
              {order.status === "Dokončeno" && invoiceState(order) !== "due"
                ? "Zakázka je dokončená"
                : nextStep(normalizeRuns(state), { order }, pragueDate()).label}
            </h3>
            <p>
              {planned
                ? `V plánu · zastávka ${state.routeOrderIds!.indexOf(id) + 1}`
                : "Zakázka není v rozvozovém plánu."}
            </p>
            {!order.place.trim() && (
              <p className="order-warning">
                Pro plánování doplňte místo dodání.
              </p>
            )}
            <div className="order-actions vertical">
              {!planned && order.status === "Připraveno" && (
                <Button
                  primary
                  disabled={blocked || !!draft || !order.place.trim()}
                  onClick={() => delivery("delivery-add")}
                >
                  Zařadit do plánu
                </Button>
              )}
              {planned && order.status !== "V rozvozu" && (
                <Button
                  disabled={blocked || !!draft}
                  onClick={() => delivery("delivery-remove")}
                >
                  Odebrat z plánu
                </Button>
              )}
              {planned && order.status === "Připraveno" && (
                <Button
                  primary
                  disabled={blocked || !!draft}
                  onClick={() => delivery("delivery-dispatch")}
                >
                  {label("Zahájit rozvoz (demo)")}
                </Button>
              )}
              {order.status === "V rozvozu" && (
                <Button
                  primary
                  disabled={blocked || !!draft}
                  onClick={() => delivery("delivery-complete")}
                >
                  {label("Potvrdit doručení (demo)")}
                </Button>
              )}
              <Link href={deliveriesHref(id)}>Otevřít plán rozvozů ↗</Link>
              <Link href="/?view=pipeline">Zobrazit pipeline ↗</Link>
            </div>
          </Card>
          <DueDateCard order={order} state={state} disabled={!!draft} />
          <BillingCard order={order} state={state} disabled={!!draft} />
          <CompanyDocuments orderId={id} />
          <Card>
            <h3>Historie zakázky</h3>
            {order.deliveryEvents?.length ? (
              <div
                className="order-history"
                role="region"
                tabIndex={0}
                aria-label="Historie zakázky, lze posouvat"
              >
                <ol>
                  {order.deliveryEvents.map((event, index) => (
                    <li key={index}>
                      <p>{label(event.text)}</p>
                      <small>{event.date}</small>
                    </li>
                  ))}
                </ol>
              </div>
            ) : (
              <p className="order-muted">Zatím bez zaznamenaných změn.</p>
            )}
            {!ownCompany && (
              <small className="order-muted">
                Změny jsou evidované pouze pro tuto ukázku.
              </small>
            )}
          </Card>
        </div>
      </div>
    </section>
  );
}
