import Decimal from "decimal.js";
import { vatRates, type DemoQuote, type DemoState } from "@/demo/schema";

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
type Priced = Pick<DemoQuote, "lines" | "version" | "discounts" | "taxRate">;
/** VAT rate of a calculation or of an approved revision. */
export const vatRate = (quote: Pick<DemoQuote, "taxRate">) =>
  vatRates.find((rate) => rate === quote.taxRate) ?? vatRates[0];
/** False for a company outside VAT: it has one final price and prints no tax. */
export const hasVat = (rate: string) => rate !== "0";
/** The final price in words: "12 500 Kč s DPH", or only the amount outside VAT. */
export const formatGross = (value: Decimal.Value, rate: string) =>
  formatMoney(value) + (hasVat(rate) ? " s DPH" : "");
/** " bez DPH" behind a price before tax; a company outside VAT has no tax to mention. */
export const beforeVat = (state: Pick<DemoState, "companyProfile">) =>
  state.companyProfile?.vatPayer === false ? "" : " bez DPH";
/**
 * The rate a draft keeps or starts with. A company outside VAT has none whatever the draft
 * had before, a payer has the usual one until someone chooses another.
 */
export const draftTaxRate = (
  state: Pick<DemoState, "companyProfile">,
  taxRate?: string,
) =>
  state.companyProfile?.vatPayer === false
    ? "0"
    : taxRate === "0"
      ? undefined
      : taxRate;
export const vatLabel = (rate: string) =>
  `DPH ${new Decimal(rate).times(100).toString()} %`;
/**
 * Discount of the current version. Every version keeps its own, so a later change never
 * touches the price of an approved one.
 */
export const discountOf = (quote: Pick<DemoQuote, "version" | "discounts">) =>
  quote.discounts?.find((item) => item.version === (quote.version ?? 1)) ??
  null;
/** "Sleva 10 %", or only "Sleva" when it is an amount. */
export const discountLabel = (discount: { kind: string; value: string }) =>
  discount.kind === "percent"
    ? `Sleva ${discount.value.replace(".", ",")} %`
    : "Sleva";

/** Value of a calculation without VAT. */
export const quoteNet = (quote: Priced) =>
  new Decimal(caseTotals(quote).net).toString();
/**
 * Policy: round each line to CZK cents, take the discount off their sum (never more than
 * the sum), then calculate document VAT on what is left.
 */
export function caseTotals(quote: Priced) {
  const subtotal = quote.lines.reduce(
    (sum, line) =>
      sum.plus(money(new ExactDecimal(line.qty).times(line.price))),
    new ExactDecimal(0),
  );
  const rule = discountOf(quote);
  const discount = ExactDecimal.min(
    subtotal,
    rule?.kind === "percent"
      ? money(subtotal.times(rule.value).div(100))
      : money(rule?.kind === "amount" ? rule.value : 0),
  );
  const net = subtotal.minus(discount);
  const cost = quote.lines.reduce(
    (sum, line) => sum.plus(money(new ExactDecimal(line.qty).times(line.cost))),
    new ExactDecimal(0),
  );
  const vat = money(net.times(vatRate(quote)));
  const profit = net.minus(cost);
  return {
    /** Sum of the lines before the discount. */
    subtotal: subtotal.toFixed(2),
    discount: discount.toFixed(2),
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
