# Adding suppliers and stocked goods — 2026-12-14

Requested by the user: "add suppliers" and "add goods to stock". This slice lets owners and operators append entries; it does not make the directory or catalog freely editable.

## Behaviour

- `/settings/suppliers` → **Přidat dodavatele**: name (required, unique case-insensitively), focus, description and contact people. Nothing is sent to suppliers.
- `/inventory` → **Přidat zboží**: name, unit (`ks`, `m`, `m²`, `m³`, `bal`, `kg`), optional supplier, opening quantity, minimum, purchase price, optional selling price. The item appears in inventory, the supplier detail, minimum replenishment and the manual purchase form.
- Manual purchase proposals can now pick any supplier in the company directory and the same unit list.
- Viewers do not see the buttons; the server and database reject their writes as before.

## Rules and limits

- Commands `catalog-add-supplier` / `catalog-add-product` go through `/api/catalog` (cloud) or the local demo snapshot. IDs are `supplier-<requestId>` / `product-<requestId>`; an exact retry is a no-op, a reused request ID with other content fails.
- Migration `20261214164940_catalog_additions.sql` patches `write_supply_records`: payload rows with existing IDs must equal stored rows, missing rows still fail, and only new IDs are inserted. It validates new names/units, rejects services and duplicate supplier names, widens `stock_slot` to 0–999, and on fictional reset removes added entries after clearing purchases.
- The opening balance is a snapshot (like existing balances), not a receipt, stock movement or reservation.
- Quote lines may use any good of the company. Lines for the six fixture products keep their legacy position (`pid`); lines for added goods carry `productId` instead (exactly one of the two). The database stores `product_id` for both and keeps each line's unit equal to the product unit through a composite FK `(tenant_id, product_id, unit)` (migration `20261214200116_quote_catalog_goods`).
- Editing and deleting: see the section below. Real data remains future work.

## Validation

`tests/unit/catalog.test.ts` (domain, actual migration under PGlite: persistence, immutability of existing rows, DB-side unit/duplicate validation, tenant isolation, reset, empty company) and `tests/e2e/catalog.spec.ts` (local mode, desktop/mobile, axe, keyboard focus, failed draft retention). Existing inventory/settings screenshot references will differ because of the new buttons and must be regenerated on the reference machine.

## Work, transport and other services (0.23.0)

Requested by the team: an own company could not price assembly, hours or kilometres.

- `/inventory` → **Práce, doprava a služby** (`#sluzby`): name, what it is counted for (`hod`, `den`, `km`, `ks`, `m`, `m²`, `m³`), price for the customer and optional own costs. Three usual items are offered as a start.
- A service is a catalogue product with `service: true` and no stock slot or supplier. It is never reserved, purchased, weighed or handed over by the driver. In a calculation it stands in its own group and its availability says “Služba”.
- The first service counted in kilometres is the company's transport: the Mapy.com estimate in a calculation puts kilometres on it and the route planner shows its price per route.
- Commands `catalog-add-service` and `catalog-edit-service`; an unused service is deleted with `catalog-delete-product`. The rules are the same as for goods: reviewed `expected` version, exact retries are no-ops, the name is unique, and name and unit are fixed once a calculation uses them. Prices stay editable and existing calculations keep theirs.
- Migration `20261224224500_work_and_vat_rates.sql` lets `write_supply_records` accept own services and adds `hod` and `den` to quote lines. An item can never change from goods to a service or back. Without the migration the database refuses the whole save and nothing is stored.
- The transport of the sample company belongs to its fixed samples and is not editable.

## Supplier contacts (2026-12-14)

Requested by the user: several contacts per supplier with name, phone and e-mail.

- Each supplier holds up to 20 contacts: name (required), role, phone, e-mail. They can be entered when adding a supplier and edited (add/change/remove) from the supplier detail, also for the fixture suppliers. Phone/e-mail render as `tel:`/`mailto:` links.
- Table `bh_supplier_contacts` (migration `20261214173030_supplier_contacts.sql`): composite tenant keys, FK to the supplier, member-read RLS, no direct writes, format checks. `read_supply_records` returns `supplier_contacts`; a payload carrying that key replaces the tenant's contacts, a payload without it (older app build) leaves them untouched. Reset clears them.
- Command `catalog-set-supplier-contacts` binds to the reviewed contact list (`expected` signature); a stale edit fails, an exact retry is a no-op.
- Contacts are personal data. Until the real-data gate, use fictional contacts only; the UI says so. Nothing is sent and no AI reads them.

## Editing and deleting (2026-12-14)

Requested by the user: edit and delete suppliers and goods.

- Supplier detail → **Upravit údaje** (name, focus, description) and **Smazat dodavatele** (two-step confirm). Inventory detail → **Upravit položku** (name, unit, supplier, stock quantity/minimum, prices) and **Smazat položku**.
- Approved (simulated) purchases are immutable, so a supplier linked to one cannot be renamed or deleted, and goods in one cannot be deleted. Unapproved proposals follow a rename; after a delete they keep the old name as unresolved text. Goods of a deleted supplier stay without supplier; its contacts are removed.
- The six fixture products are referenced by quotation lines through legacy positions and fixed DB checks: their price, cost, supplier and stock remain editable, but name, unit and service flag are locked and they cannot be deleted (UI, domain and DB).
- Added goods become fixed the same way once any current quote line or approved revision uses them: name and unit are locked and they cannot be deleted (UI and domain). The database refuses deletion (FK), a unit that differs from the lines (composite FK; approved revisions are immutable) and renaming goods used by an approved revision, because quote documents show the live product name.
- Stock values entered in the edit form overwrite the snapshot; this is not a receipt or stock movement. Deleting a stocked item renumbers the remaining stock slots (`unique(tenant_id,stock_slot)` is now deferrable).
- Every edit/delete is bound to the reviewed version (`expected` signature); stale edits fail, exact retries are no-ops.
- Migration `20261214183616_catalog_editing.sql` replaces the read-only directory/catalog checks in `write_supply_records` with the fixture rules above, updates edited rows and deletes removed ones after purchases are re-linked (FKs reject anything still referenced).
