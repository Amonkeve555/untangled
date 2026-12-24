# React standalone-order migration — 2026-12-13

Retirement update (2026-12-13): the HTML and `/prototype` runtime are removed after React-only workflow verification. Any earlier bridge/original capture instructions below describe historical migration behavior. See [current retirement scope and recovery](PROTOTYPE_RETIREMENT.md) and [active regression policy](BASELINE.md).

## Implemented scope

`/orders` is the React overview of all fictional orders. `/orders/[orderId]` manages standalone orders. Main/mobile navigation, assistant destinations, pipeline cards and delivery details now use stable order IDs. Quote-linked records open the existing case workspace through their explicit `quoteId`; missing source quotes are blocked rather than treated as independent orders. Dashboard counts continue to derive from the same snapshot.

The overview retains original name/customer/place/status information and creation, adding search, status filters, preparation counts, explicit source labels and delivery-plan links. The detail adds editable commercial identification/address before planning, manual material verification, controlled waiting/readiness actions, plan/dispatch/completion and shared fictional history. Graphite/indigo styling, amber attention, responsive table overflow, global assistant, keyboard focus and reduced motion are preserved. No customer-name matching is used.

The original screen allowed arbitrary status jumps without updating pipeline/history/route consistently. The deliberate correction replaces that selector with guarded actions. Marking ready needs an explicit checkbox bound to the reviewed order signature. Returning to waiting removes the stop. Dispatch requires readiness, a nonempty address and an existing plan. Completion requires transit and removes both canonical and compatibility stop references. Transit/completed orders cannot be edited or returned to preparation. Planned orders must be removed before address/identification edits.

## Identity and commands

`normalizeCaseState` assigns persistent IDs at the compatibility boundary and preserves existing ones. Existing fixture numbers `Z-1042`–`Z-1044` derive from those IDs, not current array positions; newly created standalone orders store the next display number and a UUID-based ID. Display numbers remain demo conveniences, not production numbering or tenant keys.

The strict `order-create` command binds a request UUID to normalized fields. An identical retry reuses the order; changed content with the same request is rejected. Manual creation starts at `Přijato`, with a required nonempty name, optional customer/place and bounded lengths. Edit/readiness/waiting commands compare the reviewed identity, fields, status, explicit quote relationship and planned state against the latest snapshot. Stale reviews are rejected. Readiness is an acknowledged manual simulation, not proof of inventory availability. History reuses the existing order `deliveryEvents` compatibility field; it is not an immutable audit log.

React uses `executeOrder`; cloud mode POSTs to `/api/orders` with session/origin validation, bounded JSON, strict command validation, expected snapshot revision and a final database revision CAS. No client tenant or arbitrary new snapshot is accepted by that command. Shared planning/dispatch/completion still use the existing `/api/deliveries` commands. Failed saves retain the draft and show no success or automatic navigation. Unsaved fields block dependent detail actions; an explicit discard restores current persisted data. Browser unload warns about drafts, but an application-wide navigation blocker/durable draft store is not implemented.

## Compatibility and limits

`/prototype?view=orders` redirects to `/orders`; old numeric deep links become `/orders?legacyIndex=…`, where the current authenticated/local snapshot resolves the index once to a stable order/case URL. Invalid indexes show an unavailable warning. All normal business navigation now targets React. The original source, route adapter, cloud bridge and production packaging are retained for the separately reviewed retirement step; `index.html` remains byte-for-byte unchanged.

Standalone orders carry an optional agreed price (docs/BILLING.md) but no typed material lines, reservations, automatic purchasing or linked email/quote inference. They do not consume stock or create supplier commitments. Manual distance/routing remains separate from quote transport. No actual provider, customer data, email, purchase, map or paid AI action is used. Current whole-snapshot Supabase storage and the older snapshot RPC remain temporary demo debt; command checks alone do not turn this into production workflow/approval enforcement.

## Verification

Before implementation, existing original workflow/screenshots were exercised, and four separate original-order screenshots plus original create/status/reload behavior were captured. New React list/detail references are kept separately at four viewport sizes. See [validation evidence](VALIDATION.md) for completed checks and limitations. Original references are not replaced with migrated images.

Next: review full workflow/visual acceptance, then separately remove the legacy route/HTML/cloud bridge and update test/reference packaging. Production schema, permissions, audit and integrations remain later work.
