"use client";
import { useId, useState } from "react";
import { Button, Card } from "@/components/ui";
import { useDemoRepository } from "@/demo/repository";
import type { DemoState } from "@/demo/schema";
import { invoiceLabel, invoiceState, orderNet } from "@/domain/billing";
import { pragueDate } from "@/domain/dates";
import { orderSignature, type OrderCommand } from "@/domain/orders";
import {
  beforeVat,
  caseTotals,
  formatMoney,
  hasVat,
  vatRate,
} from "@/domain/totals";

type Change =
  | { kind: "order-price"; netPrice: string }
  | Pick<Extract<OrderCommand, { kind: "order-invoice" }>, "kind" | "invoice">;
type Draft = {
  price?: string;
  number?: string;
  date?: string;
  expected: string;
};

/**
 * What an order is worth and whether it was invoiced, for both order details. A linked order
 * takes its price from the approved offer, a standalone one has its own. Business Hub keeps
 * only the note that an invoice was issued elsewhere.
 */
export function BillingCard({
  order,
  state,
  disabled = false,
}: {
  order: DemoState["orders"][number];
  state: DemoState;
  disabled?: boolean;
}) {
  const repository = useDemoRepository();
  const id = useId();
  // The signature is taken when editing starts, so a change made elsewhere is refused.
  const [draft, setDraft] = useState<Draft | null>(null),
    [early, setEarly] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const quote = state.quotes.find((item) => item.id === order.quoteId);
  const net = orderNet(state, order),
    status = invoiceState(order);
  const saved = (order.netPrice ?? "").replace(/\.00$/, "").replace(".", ",");
  const price = draft?.price ?? saved;
  const blocked = disabled || busy || !!repository.error || repository.readOnly;
  const edit = (change: Omit<Draft, "expected">) => {
    setNotice("");
    setError("");
    setDraft({
      ...draft,
      ...change,
      expected: draft?.expected ?? orderSignature(state, order.id!),
    });
  };
  const save = async (change: Change, message: string) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await repository.executeOrder({
        ...change,
        orderId: order.id!,
        expected: draft?.expected ?? orderSignature(state, order.id!),
      });
      if (result.error) return setError(result.error);
      setDraft(null);
      setEarly(false);
      setNotice(message);
    } catch {
      setError("Uložení se nepodařilo potvrdit. Zkontrolujte připojení.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="billing-card">
      <h3>{order.quoteId ? "Fakturace" : "Cena a fakturace"}</h3>
      {status !== "open" && (
        <span className={`due-tag ${status === "due" ? "soon" : ""}`}>
          {invoiceLabel(order)}
        </span>
      )}
      {(order.quoteId || status === "invoiced") && (
        <p>
          {net === null
            ? "Cena není zadaná."
            : quote && !hasVat(vatRate(quote))
              ? formatMoney(net)
              : `${formatMoney(net)}${beforeVat(state)}${quote ? ` · ${formatMoney(caseTotals(quote).gross)} s DPH` : ""}`}
        </p>
      )}
      {!order.quoteId && status !== "invoiced" && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (price.trim() !== saved)
              void save(
                { kind: "order-price", netPrice: price },
                price.trim() ? "Cena uložena." : "Cena zrušena.",
              );
          }}
        >
          <label htmlFor={`${id}-price`}>Cena{beforeVat(state)} (Kč)</label>
          <input
            id={`${id}-price`}
            inputMode="decimal"
            maxLength={30}
            placeholder="Třeba 12500"
            value={price}
            disabled={blocked}
            onChange={(event) => edit({ price: event.target.value })}
          />
          {price.trim() !== saved && (
            <div className="due-actions">
              <Button primary type="submit" disabled={blocked}>
                Uložit cenu
              </Button>
            </div>
          )}
        </form>
      )}
      {status === "due" || (status === "open" && early) ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save(
              {
                kind: "order-invoice",
                invoice: {
                  date: draft?.date ?? pragueDate(),
                  ...(draft?.number?.trim()
                    ? { number: draft.number.trim() }
                    : {}),
                },
              },
              "Zapsáno.",
            );
          }}
        >
          <p className="due-notice">
            Fakturu vystavíte ve svém účetním programu. Tady si jen poznamenáte,
            že je hotová.
          </p>
          <label htmlFor={`${id}-date`}>Datum vystavení</label>
          <input
            id={`${id}-date`}
            type="date"
            min="2020-01-01"
            max="2099-12-31"
            required
            value={draft?.date ?? pragueDate()}
            disabled={blocked}
            onChange={(event) => edit({ date: event.target.value })}
          />
          <label htmlFor={`${id}-number`}>Číslo faktury (nepovinné)</label>
          <input
            id={`${id}-number`}
            maxLength={60}
            value={draft?.number ?? ""}
            disabled={blocked}
            onChange={(event) => edit({ number: event.target.value })}
          />
          <div className="due-actions">
            <Button
              primary
              type="submit"
              // An unsaved price would silently stay out of the invoice.
              disabled={blocked || price.trim() !== saved}
            >
              Vyfakturováno
            </Button>
            <Button
              disabled={blocked}
              onClick={() =>
                void save(
                  { kind: "order-invoice", invoice: { none: true } },
                  "Zapsáno.",
                )
              }
            >
              Nefakturuje se
            </Button>
          </div>
        </form>
      ) : status === "open" ? (
        <>
          <p className="due-notice">Po doručení vám fakturu připomeneme.</p>
          <div className="due-actions">
            <Button disabled={blocked} onClick={() => setEarly(true)}>
              Už je vyfakturovaná
            </Button>
          </div>
        </>
      ) : (
        <div className="due-actions">
          <Button
            disabled={blocked}
            onClick={() =>
              void save(
                { kind: "order-invoice", invoice: null },
                "Vráceno mezi nevyfakturované.",
              )
            }
          >
            Vrátit mezi nevyfakturované
          </Button>
        </div>
      )}
      {error && (
        <p className="order-error" role="alert">
          {error}
        </p>
      )}
      <p className="due-notice" role="status">
        {notice}
      </p>
    </Card>
  );
}
