"use client";
import Link from "next/link";
import { Button } from "@/components/ui";
import { useCompanyLabel } from "@/demo/repository";
import {
  deliverySignature,
  type DeliveryCommand,
  type DeliveryRow,
} from "@/domain/deliveries";
export function StopCard({
  row,
  index,
  count,
  blocked,
  movingLocked,
  selected,
  onRun,
  onMove,
  extra,
}: {
  row: DeliveryRow;
  index: number;
  count: number;
  blocked: boolean;
  movingLocked: boolean;
  selected: boolean;
  onRun(command: DeliveryCommand): Promise<boolean>;
  /** Without it the stop has no up/down arrows (unscheduled list). */
  onMove?: (index: number, direction: number) => void;
  /** Additional actions, e.g. moving the stop between dated routes. */
  extra?: React.ReactNode;
}) {
  const { order } = row;
  const label = useCompanyLabel();
  return (
    <article
      className={`delivery-stop ${selected ? "selected" : ""}`}
      aria-label={`Zastávka ${index + 1}: ${order.customer}`}
    >
      <div className="delivery-stop-top">
        <span className="delivery-number">{index + 1}</span>
        <div>
          <h4>{order.place || "Místo dodání chybí"}</h4>
          <strong>{order.customer}</strong>
          <p>{order.name}</p>
        </div>
        <span
          className={`delivery-badge ${order.status === "V rozvozu" ? "running" : ""}`}
        >
          {order.status}
        </span>
      </div>
      {row.problem && <p className="delivery-warning">{row.problem}</p>}
      <div className="delivery-stop-actions">
        <Link className="button" href={row.href}>
          {row.quote ? `Zakázka ${row.quote.id}` : "Detail objednávky"} ↗
        </Link>
        {onMove && (
          <div
            className="delivery-move"
            role="group"
            aria-label={`Pořadí zastávky ${index + 1}`}
          >
            <Button
              aria-label={`Posunout zastávku ${index + 1} nahoru`}
              disabled={blocked || movingLocked || index === 0}
              onClick={() => onMove(index, -1)}
            >
              ↑
            </Button>
            <Button
              aria-label={`Posunout zastávku ${index + 1} dolů`}
              disabled={blocked || movingLocked || index === count - 1}
              onClick={() => onMove(index, 1)}
            >
              ↓
            </Button>
          </div>
        )}
        {extra}
        {order.status !== "V rozvozu" && (
          <Button
            disabled={blocked}
            onClick={() =>
              onRun({
                kind: "delivery-remove",
                orderId: row.id,
                expected: deliverySignature(order),
              })
            }
          >
            Odebrat z plánu
          </Button>
        )}
        {order.status === "Připraveno" && (
          <Button
            primary
            disabled={blocked || !!row.problem}
            onClick={() =>
              onRun({
                kind: "delivery-dispatch",
                orderId: row.id,
                expected: deliverySignature(order),
              })
            }
          >
            {label("Zahájit rozvoz (demo)")}
          </Button>
        )}
        {order.status === "V rozvozu" && (
          <Button
            primary
            disabled={blocked}
            onClick={() =>
              onRun({
                kind: "delivery-complete",
                orderId: row.id,
                expected: deliverySignature(order),
              })
            }
          >
            {label("Potvrdit doručení (demo)")}
          </Button>
        )}
      </div>
      {!!order.deliveryEvents?.length && (
        <details className="delivery-history">
          <summary>Historie rozvozu</summary>
          {order.deliveryEvents.map((event, index) => (
            <p key={index}>
              {label(event.text)}
              <small>{event.date}</small>
            </p>
          ))}
        </details>
      )}
    </article>
  );
}
