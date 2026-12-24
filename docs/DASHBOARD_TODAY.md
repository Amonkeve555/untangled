# Dashboard: today view

`/` (**Přehled → Dnes**) answers one question: what should be handled next. Everything is derived from the current workspace snapshot by pure functions in `src/domain/dashboard.ts`; the view sends nothing and saves only that the owner hid the first steps and that someone settled a conversation.

## Sections

| Section                     | Content                                                                                                                   | Source              |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| První kroky                 | Own company, owner only: company details, mailbox, goods, first calculation; gone when done or hidden                     | `firstSteps`        |
| Figures                     | Rozpracováno, Nabídky u zákazníků, Po termínu, K fakturaci; money without VAT, each links to the list it was counted from | `dashboardFigures`  |
| Dnes jede …                 | Today's unfinished routes with a link to the driver mode                                                                  | `operationsSummary` |
| Vyžaduje pozornost (e-mail) | Conversations waiting for someone, most urgent first, with unread dot, tags, message count and calculation                | `attentionMails`    |
| Další krok (zakázky)        | Next step of every case past the inquiry phase until it is invoiced, with its net value when priced                       | `caseSteps`         |
| Další na řadě (provoz)      | Stock below minimum with names, purchases to approve or receive, today's or the next dated delivery route                 | `operationsSummary` |
| Průběh zakázek              | Counts per phase, linking to the pipeline                                                                                 | `dashboardSummary`  |

**+ Nová poptávka** in the heading writes down a customer who called or came in (docs/CUSTOMERS.md).

Both lists show `DASHBOARD_LIST_LIMIT` (5) rows and link to the inbox or the pipeline for the rest, so a connected mailbox cannot flood the dashboard.

## Figures

- **Rozpracováno**: undelivered orders, valued by `orderNet` (docs/BILLING.md). Orders without a price are counted in the caption; when none has a price the figure is the plain count.
- **Nabídky u zákazníků**: offers the customer has and did not confirm (`offerStatus`), with the longest wait. Approved offers nobody sent stay out.
- **Po termínu**: undelivered orders past their deadline; the caption adds those due within `DUE_SOON_DAYS` (2) or the nearest deadline.
- **K fakturaci**: delivered orders without an invoice.

The order figures open `/orders?filter=open|due|invoice` (`orderViews` in `src/domain/orders.ts`).

## Conversations

`waitingConversations` (`src/domain/conversations.ts`) groups messages by mailbox, counterpart and subject like the inbox does. An answer, meaning a sent reply or an offer that left, covers everything the customer wrote before it. The rest makes one row: it links to the newest message, waits since the oldest one that needs someone and shows the calculation made from any message of the conversation.

**Vyřízeno** settles a conversation without a reply, for example after a phone call (`setConversationHandled`). It sets the optional field `handledAt` on the messages the conversation has at that moment, so the next message of the customer waits again. Settled messages count as read and done, also in the inbox filter, and an inquiry without a calculation leaves the pipeline. Taking it back removes only that field, so a message that was unread is unread again. The same button is in the inbox next to the message and above the selected ones.

## Ordering rules

E-mail (a conversation is listed when any of its unanswered messages passes `needsAttention`; its strongest priority and marks count): high priority → inquiry waiting at least `INQUIRY_WAITING_DAYS` (2) days, oldest first → unread → normal priority → everything else → low priority. The newest message wins other ties; the stored order breaks the rest, so fictional samples keep their order. Rows show how many Prague calendar days the conversation has waited.

Case steps come from `nextStep` in `src/domain/next-step.ts`, the only place that decides what happens next. The dashboard and both order details use it; do not add another copy. Cases with a passed deadline or one within `DUE_SOON_DAYS` (2) come first, then actions, then waiting:

1. Naplánovat rozvoz (ready, not in the plan)
2. Přeplánovat rozvoz (dated route in the past, not delivered)
3. Rozvoz až po termínu (route dated after the deadline)
4. Zařadit do trasy (planned, no dated route)
5. Zajistit materiál (waiting for stock)
6. Odeslat nabídku (approved, the customer does not have it yet), Připomenout nabídku (nobody wrote for `QUOTE_REMINDER_DAYS`, 5, days, docs/OFFERS.md)
7. Dokončit kalkulaci (draft quote)
8. Připravit zakázku (accepted standalone order)
9. Vyfakturovat (delivered and not invoiced, docs/BILLING.md)
10. Na cestě k zákazníkovi, Rozvoz dnes, Rozvoz _date_, Čeká na potvrzení zákazníka (nothing to do right now)

The badge counts only actions.

## Week

`/?view=week` (**Přehled → Týden**, another week with `&from=YYYY-MM-DD`) puts the deadlines of orders and the dated routes of one week side by side (`calendarWeek` in `src/domain/calendar.ts`). It stores nothing and changes nothing; every item links to its order, offer or route (`/deliveries?day=…&run=…`).

- A deadline says where its delivery stands: the date of the route, “Rozvoz až …” when the route comes after the deadline, “Bez rozvozu” when nobody planned it, “Doručeno” when it is done.
- Offers waiting for an answer show the day their validity ends.
- The current week also lists unfinished orders whose deadline passed before Monday. Unfinished orders with neither a deadline nor a route are listed under every week.
- Weeks start on Monday and carry the ISO number.

## Delivery deadline

`order-due` sets or clears `dueDate` (`YYYY-MM-DD`) on standalone and quotation-linked orders. It is stored in the existing `extras` column of `bh_orders`, so no migration is needed; add a real column before querying or indexing it in SQL. The signature check refuses stale edits, a completed order is locked and every change is recorded in the history shown with the order (of its calculation when there is one).

## Route warnings

`routeWarnings` reports today's unfinished routes with the planner's own rules (`runLoad`, `vehicleClash`, `windowConflicts`): overload, missing weights when the vehicle has a capacity, one vehicle on several routes and time windows that cannot follow each other.

## Departure point

Routes and transport estimates start at the place the company set in Rozvozy (`deliveryDepot`), else at the address from its details, else at the sample yard (`companyDepot`). Before 0.17.0 an own company without the setting started at the sample yard in Sivice.

## Assistant

The rule-based answer to “Co dnes vyžaduje pozornost?” and the `today` part of the hosted AI context are built from the same lists.

## Limits

- Links follow explicit record relations only (`quoteId`, `routeOrderIds`, dated runs); nothing is inferred from names.
- “Today” is the Prague calendar date (`pragueDate`), like the delivery planner.
- macOS/Chrome screenshot references under `tests/baseline/polished/` must be regenerated with `npm run test:visual:update` and inspected; they were not updated on Linux.
