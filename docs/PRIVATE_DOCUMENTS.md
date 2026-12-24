# Private company documents and order attachments

Implemented 2026-12-14 as the next v0.11 slice. Migration `20261214152952_private_documents.sql` is installed in the existing hosted project (2026-12-14) before application publication. Use only fictional files until the real-data security gate is accepted.

## Behavior

`/settings/documents` lists the selected company's files, with upload, download, access/link edit and delete. Standalone order detail (`/orders/[id]`) and, since 0.19.0, the Dokumenty tab of an order made from an offer show an attachment panel for that order; before the customer confirms there is no order to attach to. Names written down earlier (`quote.docs`) stay listed there. Local/preview demo mode shows no panel on orders and a short sign-in note on the documents page, so local baselines are unchanged.

Allowed files: PDF, PNG, JPEG, TXT, CSV, DOCX and XLSX, at most 3 MB each and 50 MB of live content per company. The type comes from the extension and must agree with the leading bytes (text must be UTF-8 without NUL); names are path-stripped, NFC-normalized, 1–160 characters, without control or reserved characters and without a leading dot. Checks run in the route and again in the database, which is authoritative.

Permissions per company, rechecked in the database on every call together with the selected company and its selection epoch:

| | Viewer | Operator | Owner |
| --- | --- | --- | --- |
| List/download "Celý tým firmy" | yes | yes | yes |
| List/download "Jen vlastníci" | no (invisible) | no (invisible) | yes |
| Upload | no | team files only | team or owner-only |
| Change access/order link, delete | no | own team files only | any |
| Access history (last 20 events) | no | no | yes |

Updates and deletes carry the document revision (stale tabs fail). Uploads are request-bound: retrying the same file with the same id returns the stored record; reusing the id with other content fails. Delete requires an explicit confirmation, removes the content immediately and keeps a metadata tombstone plus upload/update/download/delete events for access review. Removing an order (including the fictional reset) keeps its documents and only clears the link. Documents are not part of business saves/reset or the workspace revision.

## Security boundaries

Content is stored in `bh_document_contents`, which has RLS and no application grants; metadata (`bh_documents`) has a membership+visibility RLS policy and SELECT only; events are owner-readable. All writes and content reads go through fixed public invokers (`list_documents`, `download_document`, `mutate_document`) delegating to private definers. Composite tenant keys bind documents, contents, events and order links to one company.

Downloads are never rendered inline: `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox` and `Cache-Control: private, no-store`. The browser fetches with the company headers and saves a blob; there are no public or signed URLs. File content is untrusted data: it is not parsed, previewed, indexed or given to AI in this slice.

Storage choice: bytes live in Postgres (bytea) rather than Supabase Storage so that selection, role, quota and history checks run in one transaction and are covered by the same tests and database backups. The 3 MB cap also stays under the Vercel request-body limit. Moving large files to a private Storage bucket is a later option if volume grows; the API shape would not change.

## Not covered

No virus/malware scanning, no previews, no full-text search, no attachments on quotations without an order, purchases or e-mail yet, no retention schedule or restore drill (separate v0.11 items). Database administrators remain privileged.

## Verification

`tests/unit/documents.test.ts` runs the real migration on PGlite: upload/replay/id reuse, magic-byte and name rejection, cross-company order links, pagination, download events, order removal keeping documents, revision conflicts, delete tombstones, viewer/operator/owner rules including direct table reads, stale selection, two-company denial and the quota. `tests/cloud/documents.spec.ts` covers the browser flow against the fake Supabase server (rejected fake PDF, upload linked to an order, byte-exact download, access history, order panel, confirmed delete, axe on the page).
