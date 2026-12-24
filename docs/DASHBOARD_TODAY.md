# Dashboard: today view

`/` (**Přehled → Dnes**) answers one question: what should be handled next. Everything is derived from the current workspace snapshot by pure functions in `src/domain/dashboard.ts`; the view saves nothing and sends nothing.

## Sections

| Section                     | Content                                                                                                   | Source              |
| --------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------- |
| KPI cards                   | Unchanged: pending e-mail, open cases, low stock, planned stops                                           | `dashboardSummary`  |
| Vyžaduje pozornost (e-mail) | Messages waiting for someone, most urgent first, with unread dot and priority/inquiry tags                | `attentionMails`    |
| Další krok (zakázky)        | Next step of every open case past the inquiry phase, with its net value when the case is priced           | `caseSteps`         |
| Další na řadě (provoz)      | Stock below minimum with names, purchases to approve or receive, today's or the next dated delivery route | `operationsSummary` |
| Průběh zakázek              | Unchanged: counts per phase, linking to the pipeline                                                      | `dashboardSummary`  |

Both lists show `DASHBOARD_LIST_LIMIT` (5) rows and link to the inbox or the pipeline for the rest, so a connected mailbox cannot flood the dashboard.

## Ordering rules

E-mail (`needsAttention` decides membership; an inquiry whose offer was handed over another way is done too): high priority → inquiry waiting at least `INQUIRY_WAITING_DAYS` (2) days, oldest first → unread → normal priority → everything else → low priority. Newer `receivedAt` wins other ties; the stored order breaks the rest, so fictional samples keep their order. Rows show how many Prague calendar days a message has waited.

Case steps come from `nextStep` in `src/domain/next-step.ts`, the only place that decides what happens next. The dashboard and both order details use it; do not add another copy. Cases with a passed deadline or one within `DUE_SOON_DAYS` (2) come first, then actions, then waiting:

1. Naplánovat rozvoz (ready, not in the plan)
2. Přeplánovat rozvoz (dated route in the past, not delivered)
3. Rozvoz až po termínu (route dated after the deadline)
4. Zařadit do trasy (planned, no dated route)
5. Zajistit materiál (waiting for stock)
6. Odeslat nabídku (approved, the customer does not have it yet), Připomenout nabídku (sent at least `QUOTE_REMINDER_DAYS`, 5, days ago)
7. Dokončit kalkulaci (draft quote)
8. Připravit zakázku (accepted standalone order)
9. Vyfakturovat (delivered and not invoiced, docs/BILLING.md)
10. Na cestě k zákazníkovi, Rozvoz dnes, Rozvoz _date_, Čeká na potvrzení zákazníka (nothing to do right now)

The badge counts only actions. “Rozpracováno za … bez DPH” sums the net of undelivered priced cases with the pipeline's decimal arithmetic; standalone orders without a price stay out, as in the pipeline.

## Delivery deadline

`order-due` sets or clears `dueDate` (`YYYY-MM-DD`) on standalone and quotation-linked orders. It is stored in the existing `extras` column of `bh_orders`, so no migration is needed; add a real column before querying or indexing it in SQL. The signature check refuses stale edits, a completed order is locked and every change is recorded in the history shown with the order (of its calculation when there is one).

## Route warnings

`routeWarnings` reports today's unfinished routes with the planner's own rules (`runLoad`, `vehicleClash`, `windowConflicts`): overload, missing weights when the vehicle has a capacity, one vehicle on several routes and time windows that cannot follow each other.

## Assistant

The rule-based answer to “Co dnes vyžaduje pozornost?” and the `today` part of the hosted AI context are built from the same lists.

## Limits

- Links follow explicit record relations only (`quoteId`, `routeOrderIds`, dated runs); nothing is inferred from names.
- “Today” is the Prague calendar date (`pragueDate`), like the delivery planner.
- macOS/Chrome screenshot references under `tests/baseline/polished/` must be regenerated with `npm run test:visual:update` and inspected; they were not updated on Linux.
