# Dated delivery routes and manual stops — 2026-12-17

Owner request (2026-12-17): plan deliveries per day and add stops that have no order.

## Model

- `deliveryRuns[]` — `{ id: "run-…", date: "YYYY-MM-DD", name, km, stops[] }`. `stops` are order IDs or manual stop IDs in driving order (max 100). Several runs per day are allowed.
- `manualStops[]` — `{ id: "ms-…", kind: delivery | pickup | other, title, place, contact, phone, note, done }`. Every manual stop belongs to exactly one run.
- `routeOrderIds` stays the canonical set of planned orders (unchanged rules for add/remove/dispatch/complete, case links, dashboard). Planned orders that are in no run are shown as **Zastávky bez termínu**.
- `pruneDeliveryRuns` (case adapter + after every delivery command) removes orders that left the plan from their run; delivered orders (`Dokončeno`) stay in their run as history. Re-planning an order puts it back among unscheduled stops, not into the old run.
- Per-run kilometers replace the single workspace distance in the UI. The legacy `km` field and its normalized `bh_delivery_plans` row are kept for compatibility but no longer edited.

## Vehicles, drivers and load (step 3)

- `vehicles[]` — `{ id: "veh-…", name, plate, capacityKg }` managed in the **Vozidla** section (`vehicle-save`, `vehicle-remove`; removing clears it from routes).
- A run has optional `vehicleId`, `driver`, `driverPhone` (`run-crew`) and `loads` — kilograms per stop entered by hand (`run-load`, empty value clears).
- `productWeights` (residual JSON `{ [productId]: kg per unit }`, command `delivery-weight`, empty clears; services refused) is edited in **Hmotnosti zboží** under the routes. `stopLoad` uses the entered kilograms first, otherwise an order's weight from its quote lines (`orderWeight`, services skipped) when every item has a weight; the field then shows the computed value as its placeholder. Products stay in their normalized tables; the weights map is a delivery setting kept in residual JSON so no migration is needed.
- The planner shows load vs. payload with a meter, warns when the load exceeds the payload, when stops lack a weight, and when the same vehicle is used by another route that day. Warnings never block saving.

## Driver mode

- `/deliveries?drive=<runId>` (button **Režim řidiče** on a route) is a phone-first view of one route for a signed-in team member: progress, the next stop highlighted, big **Navigovat** (Mapy.com search link) and **Zavolat** (`tel:`) buttons, **Naloženo, vyrážím** (dispatches the route's ready orders one by one, or one order), **Doručeno** for orders in transit and **Hotovo** for manual stops. Right after finishing a stop its proof form opens (who took it, note, photo from the phone camera).
- It uses the existing commands (`delivery-dispatch`, `delivery-complete`, `stop-done`, `stop-proof`) with their checks: stock issue on dispatch, revision CAS, roles. Viewers see the route read-only. The driver needs an app account in the company (role Pracovník); there is no anonymous driver link.

## Departure point

- `deliveryDepot` (company default, command `run-depot`) and optional `run.origin` (per route, command `run-origin`). Empty values or values equal to the fallback clear the field. The planner, driver sheet, Mapy.com measuring/sorting and the quote transport estimate use `runOrigin` / `companyDepot`; see docs/MAPY.md.

## Commands (`POST /api/deliveries`, same CAS/session checks)

`run-create` (client-generated id, idempotent), `run-update` (name/date), `run-delete` (blocked with orders in transit or delivered; orders return to unscheduled, manual stops are deleted), `run-assign` (order into a run or back to unscheduled; not while in transit), `run-reorder` (exact same set + expected list; blocked during transit), `run-distance`, `stop-save` (create/edit; done stops are locked), `stop-remove` (not done stops), `stop-done`.

## Persistence and limits

Both arrays live in the workspace's residual JSON (`bh_demo_snapshots.state`), which every writer already stores; no migration is needed. This is deliberate MVP debt: runs and manual stops are not normalized tables, have no FK from run stops to orders (dangling ids are pruned on the next command) and no separate audit beyond the workspace save audit. Mapy.com route measuring and the shortest-order proposal (applied via `run-reorder`) work per run with order and manual stop addresses.

Tests: `tests/unit/delivery-runs.test.ts` (domain rules + save/reload through the real migrations in PGlite), `tests/e2e/deliveries.spec.ts`.

## Splitting among vehicles

- **Rozdělit do aut** in **Zastávky bez termínu** (shown with at least one vehicle and two unscheduled orders with an address, up to 40) sends the addresses, each order's computed weight (0 when goods lack weights) and the vehicles' payloads to `/api/maps/split`. The server geocodes them and `splitStops` sorts them by direction from the departure point, starting after the widest empty angle, then fills vehicles in list order up to payload (0 = no limit) and 15 stops. Loads heavier than an empty vehicle and stops that no longer fit stay unscheduled.
- The proposal lists each vehicle's stops and kilograms; **Vytvořit trasy na …** creates one route per used vehicle on the selected day (`run-create` named after the vehicle, `run-crew` with the vehicle, `run-assign` per order). Nothing is created without that click; each route can then be sorted as usual.

## Driver sheet (step 5)

Each route has **Podklad pro řidiče** (`/deliveries?sheet=<runId>`): date, vehicle, driver (phone as `tel:` link), km, total load, then stops in driving order with customer/title, address with a **Navigovat** link (`https://mapy.com/fnc/v1/search?query=…`, documented Mapy.com URL, no API key or credits), contact phone, order number/quote, goods from the linked quote lines and the entered load. **Vytisknout** uses the browser print dialog; print CSS hides the app shell and adds blank "Převzal(a) / Podpis / Čas" lines per stop for a paper proof of delivery. Read-only view built by `src/domain/driver-sheet.ts`; nothing is saved or sent.

## Proof of delivery and delivery note (step 6)

- `deliveryProofs` (residual JSON, no migration): `{ [stopId]: { receivedBy, note, at, documentIds[] } }`. Saved with `stop-proof` only for finished stops (order `Dokončeno` or manual stop done); an empty proof removes the record. `pruneDeliveryRuns` drops proofs of stops that are reopened or gone. `at` is the server time of the last save.
- UI: a finished stop shows **Doplnit / Upravit potvrzení** (who received it, note, optional photo or scanned signed note) and, for orders, **Dodací list**.
- Photos are private company documents (docs/PRIVATE_DOCUMENTS.md): uploaded through `/api/documents` with team visibility, linked to the order for order stops (unlinked for manual stops), at most 5 per stop. The browser shrinks large photos to ≤1600 px JPEG before upload so they fit the 3 MB limit. Only signed-in owners/operators can attach; local demo mode hides the file input. Removing a document does not edit the proof; the count link leads to the order's documents.
- `/deliveries?note=<orderId>` is a printable delivery note: sender (company name), customer, address, route date, goods and quantities from the linked quote lines (no prices), load, the saved proof and empty name/signature/time lines. Nothing is sent to the customer.

## Time windows and customer notice (step 7)

- A run has optional `windows` (`{ [stopId]: { from: "HH:MM", to: "HH:MM" } }`, command `run-window`, empty clears; the UI accepts "9" or "9.30") and `notified` (`{ [stopId]: ISO time }`, command `run-notified`, set by hand). Both are pruned with the run's stops.
- `windowConflicts` flags a stop whose window closes before an earlier stop's window opens ("nesedí s pořadím"). When any stop has a window, sorting becomes **Seřadit podle časových oken**: the planner sends the windows, a departure time (default 7:00) and minutes per stop (default 15) to `/api/maps/optimize`, which proposes the order with the least total lateness and then the earliest finish (`timedOrder`, see docs/MAPY.md) and returns arrival times, stops that still miss their window and how many the current order would miss. The person applies the proposal or not.
- **Avízo zákazníkovi** prepares an editable text (date, window, address, order, driver and phone, company name). The address comes from the inquiry e-mail of the order's quote (`replyAddress`), otherwise it is empty. **Otevřít v e-mailu** opens a `mailto:` link in the person's own mail program; **Zkopírovat text** copies it for SMS; after sending that way the person clicks **Označit jako avizované**.
- In cloud mode with a connected mailbox, owners/operators can also send it from the app: they enter or confirm the customer's address, pick the mailbox, review sender/recipient/subject/exact text (the text is locked) and confirm with a switch. `mail-notice` sends exactly that over the mailbox's SMTP as a new message (not a reply) and marks the stop notified. Every send is reserved in `business_hub_private.mail_sends` under a key `notice-<40 hex>` derived from route, stop, date and time window: the same term is never sent twice (a repeat with the same text is only recorded, a different text is refused), a changed window may be announced again, the 100/day limit applies, and an uncertain outcome must be resolved by the owner (`mail-notice-resolve`) after checking the Sent folder. Migration `20261221190000_delivery_notice_send` lets `begin_mail_send` accept such keys without a received message.
- The driver sheet shows each stop's window.
