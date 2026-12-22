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

E-mail (`needsAttention` decides membership, unchanged): high priority → unread → normal priority → everything else → low priority. Newer `receivedAt` wins a tie; the stored order breaks the rest, so fictional samples keep their order. The button opens the first row and says “Vyřídit první poptávku” for an inquiry or a sample, otherwise “Otevřít první zprávu”.

Case steps, actions first, then waiting:

1. Naplánovat rozvoz (ready, not in the plan)
2. Rozvoz po termínu (ready, dated route in the past)
3. Zařadit do trasy (planned, no dated route)
4. Zajistit materiál (waiting for stock)
5. Dokončit kalkulaci (draft quote)
6. Připravit zakázku (accepted standalone order)
7. Na cestě k zákazníkovi, Rozvoz dnes, Rozvoz _date_, Čeká na potvrzení zákazníka (nothing to do right now)

The badge counts only actions. “Rozpracováno za … bez DPH” sums the net of open priced cases with the pipeline's decimal arithmetic; unpriced standalone orders stay out, as in the pipeline.

## Limits

- Links follow explicit record relations only (`quoteId`, `routeOrderIds`, dated runs); nothing is inferred from names.
- “Today” is the Prague calendar date (`pragueDate`), like the delivery planner.
- No deadlines exist on orders yet, so steps are ordered by type, not by due date.
- macOS/Chrome screenshot references under `tests/baseline/polished/` must be regenerated with `npm run test:visual:update` and inspected; they were not updated on Linux.
