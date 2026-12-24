# Price of an order and invoicing

Two notes about money that the dashboard needs. Business Hub does not issue invoices and is not an accounting system.

## Price

`orderNet` (`src/domain/billing.ts`) is the only source of an order's value without VAT:

- a quotation-linked order takes it from its approved offer,
- a standalone order has an optional `netPrice` that a person entered. Without it the order stays unpriced everywhere; nothing is derived from its name.

`netPrice` is a decimal string with two places (`"12500.50"`). `parseOrderPrice` accepts what people type (`12 500,50 Kč`). It is set by `order-create` or `order-price`, in any state of the order, and locked once the order is invoiced.

## Invoicing

`order.invoice` is a note that the invoice exists elsewhere:

| Value              | Meaning                                              |
| ------------------ | ---------------------------------------------------- |
| missing            | nobody noted anything                                |
| `{ date, number }` | invoiced on that day; the number is optional         |
| `{ none: true }`   | a person decided the order is not invoiced (a claim) |

`invoiceState` turns it into `open` (not delivered), `due` (delivered, no note), `invoiced` or `none`. A `due` order keeps the next step **Vyfakturovat** on the dashboard and in both order details until someone writes the note; the note can also be made before the delivery, or taken back. `ordersToInvoice` lists them with their total and counts the ones without a price separately.

Both fields are optional and stored in the existing `extras` column of `bh_orders`, so no migration is needed and an older version keeps them. `order-price` and `order-invoice` go through the reviewed signature like every other order command, and each change is recorded in the history. The card is `src/features/orders/billing.tsx`, shared by both details. `/orders?filter=invoice` opens the list with delivered orders without an invoice.

## Limits

Partial and advance invoices, due dates of payments and payments themselves are not recorded.
