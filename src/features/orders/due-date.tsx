"use client";
import { useId, useState } from "react";
import { Button, Card } from "@/components/ui";
import { useDemoRepository } from "@/demo/repository";
import type { DemoState } from "@/demo/schema";
import { pragueDate } from "@/domain/delivery-runs";
import { dueInfo } from "@/domain/next-step";
import { orderSignature } from "@/domain/orders";

/** Delivery deadline of one order; used by standalone and quotation-linked details. */
export function DueDateCard({
  order,
  state,
  disabled = false,
}: {
  order: DemoState["orders"][number];
  state: DemoState;
  disabled?: boolean;
}) {
  const repository = useDemoRepository();
  const inputId = useId();
  // The signature is taken when editing starts, so a change made elsewhere is refused.
  const [draft, setDraft] = useState<{
      value: string;
      expected: string;
    } | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const saved = order.dueDate ?? "";
  const value = draft?.value ?? saved;
  const due = dueInfo(order, pragueDate());
  const done = order.status === "Dokončeno";
  const blocked =
    disabled || busy || !!repository.error || repository.readOnly || done;
  const save = async (dueDate: string | null) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await repository.executeOrder({
        kind: "order-due",
        orderId: order.id!,
        expected: draft?.expected ?? orderSignature(state, order.id!),
        dueDate,
      });
      if (result.error) return setError(result.error);
      setDraft(null);
      setNotice(dueDate ? "Termín uložen." : "Termín zrušen.");
    } catch {
      setError("Termín se nepodařilo uložit. Zkontrolujte připojení.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="due-card">
      <h3>Termín dodání</h3>
      {due && <span className={`due-tag ${due.tone}`}>{due.label}</span>}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (value && value !== saved) void save(value);
        }}
      >
        <label htmlFor={inputId}>Dodat nejpozději</label>
        <input
          id={inputId}
          type="date"
          min="2020-01-01"
          max="2099-12-31"
          value={value}
          disabled={blocked}
          onChange={(event) => {
            setNotice("");
            setDraft({
              value: event.target.value,
              expected: draft?.expected ?? orderSignature(state, order.id!),
            });
          }}
        />
        {!done && (
          <div className="due-actions">
            {!!value && value !== saved && (
              <Button primary type="submit" disabled={blocked}>
                Uložit termín
              </Button>
            )}
            {!!saved && (
              <Button disabled={blocked} onClick={() => void save(null)}>
                Zrušit termín
              </Button>
            )}
          </div>
        )}
      </form>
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
