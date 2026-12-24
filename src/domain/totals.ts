import Decimal from "decimal.js";
import type { DemoQuote } from "@/demo/schema";

const ExactDecimal = Decimal.clone({ precision: 40 });
const money = (value: Decimal.Value) =>
  new ExactDecimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
/** Amount in crowns for the screen: whole crowns as they are, otherwise both haléře digits. */
export function formatMoney(value: Decimal.Value) {
  const [whole, fraction] = new Decimal(value)
    .toFixed(2, Decimal.ROUND_HALF_UP)
    .split(".");
  return (
    whole.replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0") +
    (Number(fraction) ? "," + fraction : "") +
    " Kč"
  );
}
/** Amount for a headline: whole crowns, tens of millions shortened. */
export function formatWholeMoney(value: Decimal.Value) {
  const amount = new Decimal(value);
  return amount.gte(10_000_000)
    ? `${amount.div(1_000_000).toFixed(1).replace(".", ",")} mil. Kč`
    : formatMoney(amount.toFixed(0, Decimal.ROUND_HALF_UP));
}
/** Value of a calculation without VAT. */
export const quoteNet = (quote: Pick<DemoQuote, "lines">) =>
  new Decimal(caseTotals(quote).net).toString();
/** Policy: round each line to CZK cents, then calculate document VAT on the line sum. */
export function caseTotals(quote: Pick<DemoQuote, "lines">) {
  const net = quote.lines.reduce(
    (sum, line) =>
      sum.plus(money(new ExactDecimal(line.qty).times(line.price))),
    new ExactDecimal(0),
  );
  const cost = quote.lines.reduce(
    (sum, line) => sum.plus(money(new ExactDecimal(line.qty).times(line.cost))),
    new ExactDecimal(0),
  );
  const vat = money(net.times("0.21"));
  const profit = net.minus(cost);
  return {
    net: net.toFixed(2),
    cost: cost.toFixed(2),
    vat: vat.toFixed(2),
    gross: net.plus(vat).toFixed(2),
    profit: profit.toFixed(2),
    margin: net.isZero() ? "0.0" : profit.dividedBy(net).times(100).toFixed(1),
    lineNet: quote.lines.map((line) =>
      money(new ExactDecimal(line.qty).times(line.price)).toFixed(2),
    ),
  };
}
