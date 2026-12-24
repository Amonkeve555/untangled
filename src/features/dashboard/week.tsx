"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Card } from "@/components/ui";
import { Icon } from "@/components/icon";
import type { DemoState } from "@/demo/schema";
import {
  calendarWeek,
  mondayOf,
  weekNumber,
  type CalendarDay,
  type CalendarOrder,
} from "@/domain/calendar";
import { counted } from "@/domain/czech";
import { pragueDate, shiftDate } from "@/domain/dates";

/** Orders without a date shown under the week; the order list has the rest. */
const UNDATED_LIMIT = 6;
const format = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("cs-CZ", {
    ...options,
    timeZone: "UTC",
  });
const weekHref = (monday: string) => `/?view=week&from=${monday}`;

function OrderItem({ order }: { order: CalendarOrder }) {
  return (
    <Link
      className={`week-item deadline ${order.done ? "done" : (order.due?.tone ?? "")}`}
      href={order.href}
    >
      <span className="week-kind">Termín</span>
      <strong>{order.title}</strong>
      {order.customer && <small>{order.customer}</small>}
      <span
        className={`due-tag ${order.warn ? (order.due?.tone === "late" ? "late" : "soon") : ""}`}
      >
        {order.delivery}
      </span>
    </Link>
  );
}

function Day({ day, today }: { day: CalendarDay; today: string }) {
  const empty = !day.runs.length && !day.deadlines.length && !day.offers.length;
  return (
    <li
      className={`week-day${day.date === today ? " today" : ""}${day.date < today ? " past" : ""}${empty ? " empty" : ""}`}
    >
      <h3>
        <span>{format(day.date, { weekday: "long" })}</span>{" "}
        {format(day.date, { day: "numeric", month: "numeric" })}
        {day.date === today && <em>dnes</em>}
      </h3>
      <div className="week-items">
        {day.runs.map((run) => (
          <Link key={run.id} className="week-item run" href={run.href}>
            <span className="week-kind">
              <Icon index={5} /> Rozvoz
            </span>
            <strong>{run.label}</strong>
            {(run.driver || run.vehicle) && (
              <small>
                {[run.driver, run.vehicle].filter(Boolean).join(" · ")}
              </small>
            )}
            <span className={`due-tag ${run.stops ? "" : "soon"}`}>
              {!run.stops
                ? "Bez zastávek"
                : run.done === run.stops
                  ? "Hotovo"
                  : counted(run.stops, "zastávka", "zastávky", "zastávek")}
            </span>
          </Link>
        ))}
        {day.deadlines.map((order) => (
          <OrderItem key={order.id} order={order} />
        ))}
        {day.offers.map((offer) => (
          <Link key={offer.id} className="week-item offer" href={offer.href}>
            <span className="week-kind">Končí nabídka</span>
            <strong>{offer.customer}</strong>
            <small>{offer.id}</small>
          </Link>
        ))}
        {empty && <span className="week-none">Nic v plánu</span>}
      </div>
    </li>
  );
}

/** Deadlines of orders and dated routes of one week, side by side. */
export function Week({
  state,
  from,
}: {
  state: DemoState;
  from: string | null;
}) {
  const router = useRouter();
  const today = pragueDate(),
    current = mondayOf(today);
  const chosen =
    from && /^\d{4}-\d{2}-\d{2}$/.test(from) && !Number.isNaN(Date.parse(from))
      ? mondayOf(from)
      : current;
  const { days, overdue, undated } = calendarWeek(state, chosen, today);
  const sunday = days[6].date;
  const go = (monday: string) =>
    router.push(monday === current ? "/?view=week" : weekHref(monday), {
      scroll: false,
    });
  return (
    <section className="week" aria-label="Týden v kalendáři">
      <div className="week-heading">
        <div>
          <h2>
            {format(chosen, {
              day: "numeric",
              month: "numeric",
              ...(chosen.slice(0, 4) === sunday.slice(0, 4)
                ? {}
                : { year: "numeric" }),
            })}{" "}
            –{" "}
            {format(sunday, {
              day: "numeric",
              month: "numeric",
              year: "numeric",
            })}
          </h2>
          <p>{weekNumber(chosen)}. týden</p>
        </div>
        <div className="week-nav" role="group" aria-label="Výběr týdne">
          <Button
            aria-label="Předchozí týden"
            onClick={() => go(shiftDate(chosen, -7))}
          >
            ‹
          </Button>
          <Button disabled={chosen === current} onClick={() => go(current)}>
            Tento týden
          </Button>
          <Button
            aria-label="Další týden"
            onClick={() => go(shiftDate(chosen, 7))}
          >
            ›
          </Button>
        </div>
      </div>
      {chosen === current && overdue.length > 0 && (
        <Card className="week-overdue">
          <h3>Po termínu z dřívějška</h3>
          <div className="week-items">
            {overdue.map((order) => (
              <OrderItem key={order.id} order={order} />
            ))}
          </div>
        </Card>
      )}
      <ol className="week-days">
        {days.map((day) => (
          <Day key={day.date} day={day} today={today} />
        ))}
      </ol>
      {undated.length > 0 && (
        <Card className="week-undated">
          <h3>Bez termínu a bez rozvozu</h3>
          <p>
            {counted(
              undated.length,
              "rozdělaná zakázka nemá",
              "rozdělané zakázky nemají",
              "rozdělaných zakázek nemá",
            )}{" "}
            v kalendáři místo. Termín nastavíte v detailu zakázky.
          </p>
          <ul>
            {undated.slice(0, UNDATED_LIMIT).map((order) => (
              <li key={order.id}>
                <Link href={order.href}>
                  {order.title}
                  {order.customer && ` · ${order.customer}`}
                </Link>
              </li>
            ))}
          </ul>
          {undated.length > UNDATED_LIMIT && (
            <Link href="/orders?filter=open">
              Všechny rozpracované zakázky ↗
            </Link>
          )}
        </Card>
      )}
    </section>
  );
}
