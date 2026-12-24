# Case and calculation migration — 2026-12-13

## Implemented scope

The quotation-linked case workspace runs in React at `/cases/[quoteId]`. `/cases` lists quotation-linked cases, with an empty state and a link to the remaining standalone-order list. Open it from the inbox quotation action, dashboard/pipeline cards, or legacy case links. Legacy numeric deep links resolve against the active workspace snapshot; no relationship is inferred from customer names.

Six sections are migrated: overview/history/internal notes, communication and simulated reply approval, calculation, case purchasing, case delivery, and documents. The global assistant, indigo/graphite identity, mobile navigation, focus styles and reduced motion remain shared with the existing shell. Tables and tabs scroll within their containers. The unchanged standalone HTML and original references remain independent.

## Domain and persistence

`src/domain/cases.ts` contains pure validated commands, totals, shortages and safe quotation export. `src/demo/case-adapter.ts` assigns persistent line/order/purchase IDs and adapts the temporary numeric catalog, mail and route fields. Source mail IDs are authoritative after migration; normalization repairs legacy mail indexes after reordering. Line IDs are never reused after deletion.

Local mode applies commands to the latest validated fictional snapshot. Supabase mode sends commands with the expected snapshot revision to `POST /api/cases`. The server validates origin, session, bounded input, command and workflow prerequisites. The database save RPC rechecks membership and atomically compares the revision. Conflicts pause writes; failed edits remain visible, and approval cannot claim success or navigate away after a failed save. There is no localStorage fallback in cloud mode.

This is still a JSON snapshot demo. The existing authenticated full-snapshot endpoint/RPC and legacy modules can change a user's own snapshot outside the new command rules. Approved revision copies are protected by React case commands, not by an authoritative database audit ledger. Normalized records, tenant-aware foreign keys, transactional approvals/outbox, durable audit and granular company roles remain release gates before real records or external actions. Older approved prototype records do not constitute verified approval evidence.

## Calculation policy

Exact decimal arithmetic rounds each line's net and purchase cost to two decimal places, half up. Document totals sum those rounded lines. Demonstration VAT is 21% of net, rounded half up to two places. Margin is `(net - cost) / net`, displayed to one decimal place. Pipeline values use the same net calculation. The UI accepts Czech decimal commas, up to four decimal places, positive quantities, nonnegative prices/costs and bounded values. Empty, malformed and zero-value quotations cannot be approved.

The original first quotation remains 21,120 Kč net, 14,584 Kč cost, 4,435.20 Kč VAT and 25,555.20 Kč gross. Fractional rounding is an explicit correction to the original floating-point/display-only behavior. Currency/rate/rounding and approved line/address copies are stored with new simulated approvals. Before production, validate financial rules with the design partner/accounting reviewer and snapshot product names, units and tax configurations independently of the fixed demo catalog.

## Workflow and deliberate corrections

- Approving a quotation locks commercial fields. Revising before acceptance preserves the previous approval copy and requires new approval. Accepted cases cannot be repriced through these commands.
- Confirmation creates one linked order; repeated confirmation, purchase preparation, receipt and delivery are idempotent.
- Purchasing requires a confirmed case. Each linked proposal requires separate simulated approval before receipt. A purchase from another case cannot be approved through the current case command.
- Receipt remains a flag and does **not** increase inventory. No reservation, stock consumption or real purchase order is implemented.
- Manual material readiness requires explicit confirmation and completed linked receipts. Dispatch additionally requires a planned stop and delivery address. These correct permissive prototype transitions.
- Editing a reply invalidates its simulated approval. All sends, acceptance and purchases are clearly labeled demonstrations; no external request is made.
- The quotation download is a PDF without internal costs, margin and notes (docs/OFFERS.md). Document entries are filenames only, not uploads or private storage.

Global inventory, general purchase list, standalone-order management, route overview and general settings remain in the prototype bridge. Mapy.com is not connected. Only case-level steps moved in this slice.

## Baselines and validation

Before porting, twelve supplemental screenshots captured all six original case sections at 1440 and 390px, from the unchanged standalone HTML. They live in `tests/baseline/case-reference/`. Eight separate React references cover overview/calculation at 1440, 1024, 768 and 390px in `tests/baseline/cases/`. Do not replace original references with React images.

Normal `npm run test:e2e:production` compares references without changing them. Explicit recapture commands, only after intentional review:

```sh
CASE_BASELINE_CAPTURE=1 npx playwright test tests/e2e/case-reference.spec.ts
CASE_VISUAL_CAPTURE=1 npx playwright test tests/e2e/cases.spec.ts
```

After an intentional original recapture, inspect every changed image and update `tests/baseline/case-reference-manifest.json`. The supplemental manifest records source and screenshot hashes. Original baseline manifest and 48 screenshots are unchanged. Unit tests cover exact totals/fractional shortages, invalid input, stable IDs, revision locks, linked transitions, repeat execution, export escaping and server conflict/authorization paths. Browser coverage includes six sections, keyboard tab navigation, Axe with contrast, reduced motion, overflow at four widths, retained failures, reload, the full simulated workflow, downloads and dashboard consistency. Cloud browser checks use a fake Supabase provider; they do not prove a new hosted account workflow or external-provider contract. See [validation record](VALIDATION.md).
