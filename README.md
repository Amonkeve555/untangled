# Untangle

Untangle is the public site and the workspace for Czech SMEs. Dřevo Smutný is the first design partner and the example company in the local demo. The existing Vercel project, environment variables, storage keys and package identifiers retain their original technical names.

## Current implementation

The first persisted delivery/inbox/assistant release is deployed. The v0.11 foundation adds database-enforced save history under Settings; see [workspace audit and limits](docs/WORKSPACE_AUDIT.md). It is not production action approval or a completed security gate.

The first v0.8 slice runs on Next.js App Router, React, TypeScript, and Tailwind CSS. The application shell, Dnes dashboard, pipeline board/list, and global rule-based demo assistant are React components. The workspace and authentication forms share the public site’s charcoal, warm ivory and orange palette. Shared colors live in `src/app/globals.css`. The workspace uses dark orange for small links on light backgrounds, keeps semantic status colors and retains responsive navigation and the assistant dock. Tailwind preflight is intentionally omitted. shadcn components can be introduced selectively in later slices, rather than changing the design during this port.

The inbox now runs in React at `/inbox`, with recipient-address filters, multiple explicit mailbox accounts with arbitrary provider labels, persisted reply drafts, simulated approval and quotation handoff. Quotation-linked calculations and all six case-detail sections run in React at `/cases/[quoteId]`; see [case migration](docs/CASE_MIGRATION.md). Inventory runs in React at `/inventory`, with case links, shortage filters and fictional replenishment proposals; see [inventory migration](docs/INVENTORY_MIGRATION.md). The main purchasing overview runs in React at `/purchases`, with source links, possible-overlap warnings and simulated approval/receipt; see [purchasing migration](docs/PURCHASING_MIGRATION.md). Global delivery planning runs in React at `/deliveries`, with manual stop order/distance and simulated dispatch/completion; see [delivery migration](docs/DELIVERY_MIGRATION.md). General settings and the read-only supplier directory run in React at `/settings` and `/settings/suppliers`, including integration information/status and a confirmed fictional-data reset; see [settings migration](docs/SETTINGS_MIGRATION.md). Standalone-order management now runs in React at `/orders` and `/orders/[orderId]`, with guarded preparation and stable dashboard/pipeline/delivery links; see [order migration](docs/ORDERS_MIGRATION.md). The HTML/bridge runtime is retired; see [retirement evidence](docs/PROTOTYPE_RETIREMENT.md). AI connection status lives at `/settings/ai`. All business screens are migrated to React; normalized persistence and production security continue in incremental slices. Optional Supabase login and tenant-isolated fictional-data persistence are implemented; no live mailbox exists. See [Supabase setup](docs/SUPABASE.md) for account creation, configuration and limitations. An optional server-side OpenRouter/compatible AI adapter is available only in explicitly enabled local development; it is unconfigured by default and hard-disabled in production.

The original `index.html` is preserved in pushed Git commit `33ca7ec9cc4f8059621a1f528ce52c7a298edaaf`, with SHA-256 `7954cda5b9f15c05c6c47e53f42c00f615018758407d14027509f265b671feb6`. It is no longer needed or included in the running app.

[Untangle landing, screenshots and animation](docs/UNTANGLE_LANDING.md)

What changed in each version: [CHANGELOG.md](CHANGELOG.md) (Czech, for the whole team). How releases are made and rolled back: [docs/RELEASES.md](docs/RELEASES.md).

## Entry and account navigation

On the hosted Supabase app, signed-out visitors see a Czech landing page at `/`; signed-in users keep the dashboard at `/`. `/welcome` always opens the landing page and `/login` opens password login. Use **Účet** (the person icon on mobile) in the workspace top bar to see the signed-in email and choose **Odhlásit se**. Logout waits for queued React saves; failed saves require an explicit discard choice. Successful logout returns to the landing page. Vercel Authentication protects preview deployments only; production visitors use the application's Supabase login without Vercel access approval.

The local demo keeps its existing dashboard at `/` for baseline compatibility. Open `/welcome` to review the Untangle landing locally. The public menu links to the story, common problems, approach, team and pricing at `/welcome#cena`. The final chapter and pricing section let visitors prepare a message for their own mail app or copy the contact address. The upper-right account link opens `/login` for guests and the workspace for a verified user. Original screenshot references remain archived.

## Run locally

Use Node.js 24 (`nvm use`) and npm. The lockfile pins installed dependencies.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:3000. No environment variables or credentials are required for the default demo. Optional AI configuration is documented in [AI connection setup](docs/AI_CONNECTION.md). The server binds to loopback. Use fictional data only; never paste real customer data or credentials into this demo.

```sh
npm run typecheck
npm run lint
npm run format:check
npm test
npm run test:e2e
npm run test:e2e:production
npm run test:cloud
npm run build
npm start
```

Browser tests launch installed Google Chrome and the application on port 3000 (fake cloud provider on 54329). Install Chrome, or adapt the Playwright channel to an installed Playwright Chromium and intentionally regenerate platform-specific screenshots. macOS/Chrome screenshots are platform-specific; keep CI screenshot capture on a matching runner or maintain a separately reviewed baseline. Unit/build checks do not need Chrome. Run builds and browser tests separately.

ESLint 9 is temporarily retained because the bundled Next.js React/import/accessibility plugins do not yet declare ESLint 10 peer compatibility. Revisit this development-tool pin when their supported range changes; do not force incompatible peers.

## Baseline and tests

- [Validation results](docs/VALIDATION.md): checks run and their limits.
- [Baseline and validation](docs/BASELINE.md): captured viewports/workflows, screenshot policy and known limitations.
- `npm run test:baseline` verifies the 65 immutable archived screenshot/fixture files without reading HTML or starting a legacy server. Original recapture code remains only in Git history.
- `npm run test:visual:update` updates only the separate polished dashboard snapshots. Review images before accepting changes; original references remain independent.
- Browser failures produce screenshots/traces under ignored `test-results/`.
- Domain and adapter tests cover summary/pipeline projection, exact net calculation, filtering, storage validation, and demo AI rules. Browser tests cover current React workflows, cross-module links, retired-route denial and migrated visual references.

## Migration boundaries

All business navigation targets React. `/prototype`, `/index.html` and `/cloud-bridge.js` are retired and return 404 to local/signed-in users; the normal guest authentication gate remains unchanged. Numeric URL-selection helpers have been removed. Original source and characterization tests remain in Git history; screenshot/fixture evidence remains archived in this checkout.

Local React mode uses `businessHubV08Demo`. Supabase mode uses an authenticated revisioned snapshot without browser business storage or automatic imports from the old `businessHubV07` sandbox. The current cloud repository persists quotations, their lines/sealed revisions and orders in separate tenant-scoped tables; see [business record migration and rollout](docs/BUSINESS_RECORDS.md). Products, suppliers and purchase headers/items now have a further normalized repository with explicit case/order links; see [supply records](docs/SUPPLY_RECORDS.md). Delivery plans, manual distance and ordered stops now have a further normalized repository; see [delivery records and required schema rollout](docs/DELIVERY_RECORDS.md). Email messages, reply drafts and mailbox metadata now have a further normalized repository; see [mail records and recipient addresses](docs/MAIL_RECORDS.md). Assistant conversation/turns now have normalized persistence and an authenticated rule-command endpoint; see [assistant records](docs/ASSISTANT_RECORDS.md). Residual JSON remains only for compatibility extensions; positional catalog/mail/route compatibility stays behind typed adapters. `/api/workspace` still serves an assembled compatibility DTO and a workspace-level revision; production command-level authorization/outbox work remains. Calculation and pipeline totals share exact decimal arithmetic and the documented demo rounding policy.

The public demo must stay disconnected from real email, purchases, inventory, routing, and AI. Consequential actions remain simulations; future real sends/orders need explicit human approval enforced server-side. Next.js no longer traces or packages the original HTML. Server-side authentication/API routes still require a Next.js server; this is not a static export.

## Documentation and next steps

[Product](PRODUCT.md), [architecture](ARCHITECTURE.md), [roadmap](ROADMAP.md), [contributor instructions](AGENTS.md), and [design review](docs/DESIGN_REVIEW.md), [inbox migration](docs/INBOX_MIGRATION.md), [AI connection](docs/AI_CONNECTION.md), and [cloud deployment plan](docs/DEPLOYMENT.md).

All business screens are migrated, and the HTML/bridge retirement is implemented locally after React-only workflow verification. Database slices are implemented for quotations/orders and products/suppliers/purchases, with residual modules, permissions and audited external approvals still ahead. Complete hosted acceptance after deploying the new repository. The assistant docks on large screens and opens as a modal on smaller screens. Git origin points to https://github.com/Amonkeve555/drevo_smutny. The currently deployed fictional demo is hosted at https://untangle-team.vercel.app with Vercel protection limited to previews; production uses application login. Publishing the new database repository is a separate step. Production Supabase mode adds application login; previews keep local fictional data until separately configured.

Shared fictional firms, owner/operator/viewer roles and manual verified-email invitations: [team access and rollout](docs/TEAM_ACCESS.md).

Version-bound fictional email approvals and a simulation queue: [action approvals and release gates](docs/ACTION_APPROVALS.md).

Demo and separately created empty companies: [selection and creation](docs/EMPTY_WORKSPACES.md).

Offers for customers (company details, PDF, sending from the company's mailbox): [path and rules](docs/OFFERS.md).

Inquiries without an e-mail and the list of customers: [rules](docs/CUSTOMERS.md).

Price of a standalone order and the reminder to invoice delivered work: [rules](docs/BILLING.md).

Dashboard today view (urgent mail, next steps of cases, deadlines, route warnings): [sections and ordering rules](docs/DASHBOARD_TODAY.md).

Durable request-driven simulation processing, bounded retry and reconciliation: [outbox processing](docs/OUTBOX_PROCESSING.md).
