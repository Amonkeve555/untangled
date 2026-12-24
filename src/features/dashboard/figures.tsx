import Link from "next/link";
import type { DemoState } from "@/demo/schema";
import { Icon } from "@/components/icon";
import { counted, plural } from "@/domain/czech";
import { dashboardFigures } from "@/domain/dashboard";
import { dayCount, shortDate } from "@/domain/next-step";
import { orderViewHref } from "@/domain/orders";
import { beforeVat, formatWholeMoney } from "@/domain/totals";

type Sum = { count: number; net: string; unpriced: number };
/** The amount, or the plain count while none of the records has a price. */
const amount = ({ count, net }: Sum) =>
  Number(net) || !count ? formatWholeMoney(net) : String(count);
/** "3 zakázky, z toho 1 bez ceny"; without any price the figure itself is the count. */
const described = (sum: Sum, one: string, few: string, many: string) =>
  sum.unpriced === sum.count
    ? `${plural(sum.count, one, few, many)} bez ceny`
    : `${counted(sum.count, one, few, many)}${sum.unpriced ? `, z toho ${sum.unpriced} bez ceny` : ""}`;
const icons = {
  work: "M6 4h12v17H6z M9 3h6v4H9z M9 11h6 M9 15h6",
  offers: "M21 3 3 10l7 3 3 7z M10 13l4.5-4.5",
  deadlines: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7v5l3.5 2",
  invoices: "M6 3h12v18l-3-2-3 2-3-2-3 2z M9.5 8h5 M9.5 12h5",
};

/** Money and deadlines on top of the dashboard; each figure opens its own list. */
export function Figures({ state }: { state: DemoState }) {
  const { work, offers, deadlines, invoices } = dashboardFigures(state);
  const cards = [
    {
      label: "Rozpracováno",
      value: amount(work),
      caption: work.count
        ? described(work, "zakázka", "zakázky", "zakázek")
        : "Žádná zakázka v práci",
      href: orderViewHref("open"),
      icon: icons.work,
    },
    {
      label: "Nabídky u zákazníků",
      value: amount(offers),
      caption: !offers.count
        ? "Žádná nečeká na odpověď"
        : offers.days
          ? `${counted(offers.count, "nabídka", "nabídky", "nabídek")}, nejdéle ${dayCount(offers.days)}`
          : described(offers, "nabídka", "nabídky", "nabídek"),
      href: "/?view=pipeline&stage=2",
      icon: icons.offers,
    },
    {
      label: "Po termínu",
      value: String(deadlines.late),
      caption: deadlines.soon
        ? `Do 2 dnů: ${deadlines.soon}`
        : deadlines.next
          ? `Nejbližší termín ${shortDate(deadlines.next)}`
          : "Žádný další termín",
      href: orderViewHref("due"),
      icon: icons.deadlines,
      late: deadlines.late > 0,
    },
    {
      label: "K fakturaci",
      value: amount(invoices),
      caption: invoices.count
        ? described(
            invoices,
            "hotová zakázka",
            "hotové zakázky",
            "hotových zakázek",
          )
        : "Hotové je vyfakturované",
      href: orderViewHref("invoice"),
      icon: icons.invoices,
    },
  ];
  const note = beforeVat(state);
  return (
    <>
      <div className={`grid compact-kpis ${note ? "" : "without-note"}`}>
        {cards.map((card) => (
          <Link
            key={card.label}
            className={`card metric-card ${card.late ? "late" : ""}`}
            href={card.href}
          >
            <div className="metric-top">
              <small>{card.label}</small>
              <span className="metric-icon">
                <Icon path={card.icon} />
              </span>
            </div>
            <div className="metric">{card.value}</div>
            <div className="metric-bottom">
              <span>{card.caption}</span>
              <span className="metric-arrow" aria-hidden="true">
                ↗
              </span>
            </div>
          </Link>
        ))}
      </div>
      {note && <p className="figures-note">Částky jsou{note}.</p>}
    </>
  );
}
