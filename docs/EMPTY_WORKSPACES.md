# Demo home and separate empty companies

Schema installed in the existing Supabase project, 2026-12-14, following the user's request to see a demo company alongside a completely clean company. Install `20261214125800_empty_workspaces.sql` before publishing this application. No hosted account is converted, created or switched as a test.

## Behavior

The active company name in the desktop sidebar and the top bar links to `/settings/team`. The existing selector lists all authorized memberships by company name, Demo/Vlastní firma and role. UUIDs establish identity; names are display labels. The original personal demo remains separate from invited and newly created companies. Existing companies keep their names and records.

A signed-in member may create a separately named empty company from Firma a tým. The reviewed creation request binds an idempotent UUID, account, current selection scope and exact original name. Retrying cannot create another company or change the request. An existing foreign UUID or revoked membership cannot be reclaimed through replay. Creation returns the current context and does not change the active company, import browser storage, copy demo rows or discard mounted business drafts. The user explicitly selects/switches after saving/copying drafts using the existing flush/discard safeguards. Other open tabs retain the old selection epoch; their subsequent writes fail closed.

An empty company starts with zero messages/mailboxes, quotes, orders, stock, products, suppliers, purchases, deliveries and conversation turns. Only technical empty plan/conversation/snapshot/version rows are initialized. The demo catalog trigger skips empty companies. The creator receives owner membership only for the new company; a viewer of another company gains no authority over that original company. The creator can manage invitations/members in the newly selected company through existing role rules.

The empty catalog/directory remain read-only in this slice. Manual standalone orders, free-text purchase proposals, delivery planning and fictional assistant/actions can operate through their existing supported commands. Catalog/contact editing and live integrations remain future work; an empty company does not complete the real-data security gate or enable live sends/AI. Reviewed reset returns it to empty state rather than restoring demo products/messages. Team/access/save audit and action approval history remain separate and retained.

## Own goods in calculations (0.14.1, 2026-12-24)

Companies created here work with real records since the security sign-off, but several places still assumed the sample catalog:

- A calculation created from an e-mail contained the sample "Doprava" line, which the server refused. A calculation from real mail now starts without lines; sample inquiries keep their prepared ones. "+ Přidat položku" and the purchase form offer the company's own goods.
- Clearing a company that already had goods asked the server to store the sample company, which failed. Clearing now returns an empty company whenever the catalog has no sample goods.
- The second standalone order was numbered Z-1042. Own companies count from Z-1.
- Sample wording ("Demo prostředí", "(demo)", "jen fiktivní data") is shown only in the sample company.

`tests/unit/own-company.test.ts` and `tests/cloud/own-company.spec.ts` (actual migrations) cover these.

## Compatibility and security

`bh_tenants.created_by` records provenance for multiple owned companies. A new unique `home_actor` marks the one personal demo home; existing tenants are backfilled from the former unique creator. The home initializer and pre-enrollment compatibility writer retain their home-only behavior, while scoped selection remains authoritative for current code. Added owned companies never make first-login/home selection ambiguous. The creator FK remains restrictive to avoid cascading shared-business loss on account deletion; administrative deletion/ownership lifecycle is still a separate gate.

The additive migration updates the existing private function definitions without broadening their grants or exposing renamed implementations. Empty creation is a fixed private definer behind a public invoker, with database authentication, checked current selection, explicit confirmation and request-name binding. No caller-supplied owner or seed payload is accepted. Initial membership, empty normalized records and a team metadata event commit atomically. Catalog writes compare against each tenant's authoritative catalog instead of fixed fixture row counts, retaining read-only equality checks for demo and empty companies alike.

The compatibility DTO explicitly accepts either the existing six-product/four-stock fixture shape or an empty catalog/stock shape with explicit empty supplier/product arrays. Missing collections do not trigger fixture fallback for an empty company. Quotation lines cannot reference the empty catalog. Existing demo financial/record behavior stays unchanged; arbitrary catalog normalization/editing is not added here.

Actual SQL tests cover separate demo/empty companies, multiple owned companies, unchanged demo records, scoped saving and reviewed empty reset, idempotency/payload mismatch, owner attribution, foreign/anonymous/direct-write denial, revoked replay, missing empty collections, existing-tenant migration and legacy first-login compatibility. Browser tests use fake accounts with actual SQL, verify creation without implicit switching, selector/active-name discovery, empty stock/suppliers/orders after reload, zero browser business storage, accessible empty inventory and an unchanged return to the demo. Separate cloud shell/team references are intentionally updated for the active-name link and new company form; original/local-demo references remain unchanged.

Hosted rollout: `action_approvals` is recorded as `20261214125241` and `empty_workspaces` as `20261214125800`. The tested SQL bodies are unchanged; local filenames were aligned to hosted history. Follow-up `20261214125923_approval_fk_indexes.sql` covers both complete approval-version foreign keys. Repeated performance advisors report only unused-index INFO notices; security advisors retain only the existing Auth leaked-password-protection warning. RLS and no-direct-write grants were verified on all five new action tables, public RPC invoker/anonymous denial and private-helper denial were verified. No hosted account/company was created, enrolled, switched, converted or reset as a test. Human hosted acceptance remains separate.
