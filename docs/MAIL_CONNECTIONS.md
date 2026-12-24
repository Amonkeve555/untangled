# Real mailboxes over IMAP (v0.13, read-first) — 2026-12-16

The owner asked (2026-12-16) for companies to connect their **own existing mailbox through standard protocols** instead of provider-specific integrations: IMAP for reading and SMTP for sending replies after explicit human approval.

## What it does

- `/settings/mail` (Nastavení → Vlastní e-mailová schránka): the company owner enters address, optional label, IMAP server (suggested from the address domain), user name and an **app password**. The server verifies the login first and only then stores the mailbox.
- Inbox toolbar: "Načíst nové e-maily" (owners and operators) downloads new messages from INBOX of every connected mailbox. Viewers can read only. With a connected mailbox the list shows newest first; fictional samples keep their order.
- Disconnect (owner) marks the mailbox disconnected and deletes the stored password. Downloaded messages stay.

Nothing is ever deleted, moved or flagged on the mail server (`EXAMINE`/read-only open). The only additions are sent replies (below). Microsoft 365/Outlook.com do not allow password IMAP logins and are not supported by this adapter.

## Sending replies (SMTP)

- Connecting a mailbox also asks for the SMTP server (suggested `smtp.` + IMAP domain) and port 465 (implicit TLS) or 587 (STARTTLS required); both logins are verified before the mailbox is stored. Same user name and app password as IMAP.
- A message from a connected mailbox shows "Odeslat odpověď…" instead of the demo approval, in the inbox and on the Komunikace tab of an order (same `SendReply` component). The dialog shows From, To, Subject and the exact text; sending needs an explicit checkbox. Unsaved draft edits block sending.
- Real mail is answered only after a send recorded `sentAt`. Until 0.14.1 the Komunikace tab still offered the demo approval for real mail: it set `sent` without sending anything and the message left the dashboard. Such messages count as waiting again (`isAnswered`), and domain rules refuse the approval.
- Without a connected mailbox real mail offers a link to the mailbox settings, never an approval.
- Recipient and subject are fixed by the original message (Reply-To/From, `Re:` subject, `In-Reply-To`/`References` from its Message-ID); they cannot be typed. The server re-derives them and requires the reviewed text to equal the saved draft, so any change needs a new review.
- Migration `20261216173205_mail_sending.sql`: SMTP columns on `mail_credentials`; private `business_hub_private.mail_sends` (no grants) with a unique "one active/sent reply per message" index; RPCs `begin_mail_send` (owner/operator, checks the message belongs to the mailbox, 100 sends/company/day), `complete_mail_send` (same actor, only from `sending`), `resolve_mail_send` (owner) and `list_mail_sends` (members, metadata only, no text).
- Execution order: reserve (`sending`) → SMTP → record `sent`, `failed` (server certainly refused: login, recipient, rejection) or `uncertain` (connection lost during DATA, unknown). A claim older than 2 minutes becomes `uncertain`. Uncertain sends block another attempt until the owner checks the Sent folder and records "odešlo/neodešlo". A repeated request after a successful send never sends again; it only marks the message answered.
- Delivery notices from Rozvozy (`mail-notice`, docs/DELIVERY_RUNS.md) use the same ledger and SMTP path as new messages: key `notice-<40 hex>` per route term instead of a message id (migration `20261223084142_delivery_notice_send.sql` lets `begin_mail_send` accept it without a received message), same review, limit and uncertain handling (`mail-notice-resolve`).
- Offers (`mail-offer`, docs/OFFERS.md) leave as a reply in the inquiry's conversation with the PDF attached. They use the same ledger under a `notice-` key per approved version (`mail-offer-resolve` for uncertain results).
- After sending, a copy is appended to the IMAP folder marked `\Sent` (skipped for Gmail, which stores it itself). Failure to copy does not affect the result.
- Gmail: by default only the **Primary** tab is synchronized (IMAP search `X-GM-RAW "category:primary"`, used only when the server advertises `X-GM-EXT-1`). The owner can turn this off per mailbox in Settings → E-mail (`mail-sync-settings`, stored in `state.mailSyncSettings`). Messages already synchronized are not removed. Other providers read the whole INBOX.
- Operators and owners can send; viewers cannot. AI only drafts text; it cannot send or approve.

## Storage and secrets

- Migration `20261216112457_mail_connections.sql`: `bh_mailboxes.connection` now allows `connected`; new private table `business_hub_private.mail_credentials` (no application grants, RLS on) keyed by tenant+mailbox with a cascading FK to `bh_mailboxes`. Removing the mailbox (or a sample reset) removes credentials.
- The password is encrypted on the server with AES-256-GCM (`src/server/mail/secret.ts`), bound to tenant and mailbox via associated data. The key is `BUSINESS_HUB_MAIL_SECRET_KEY` (32 random bytes, base64) in the server environment only. Without the key the feature is visibly off and connect/sync are refused.
- Fixed scoped RPCs: `save_mail_credential` and `delete_mail_credential` (owner), `read_mail_credentials` (owner/operator, returns ciphertext for the server), `mail_connection_status` (all members, no secret), `record_mail_sync` (owner/operator). Each checks company selection and role in the database.
- Messages use the existing inbox records (`bh_mail_messages`) through the normal command path: same-origin, selection and revision CAS (`handleDemoCommand`). Ids are `imap-` + SHA-256 of mailbox and Message-ID (fallback UIDVALIDITY:UID), so repeated syncs never duplicate. New messages are appended; existing positions never change because older quotes still refer to messages by position.

## Limits and safety

- Server names must be public DNS names; every resolved address must be public unicast, and the connection goes to the checked address with the original name for TLS verification (no internal network access, no DNS rebinding). Only port 993 with TLS ≥ 1.2 and a valid certificate.
- First sync looks back 14 days; each run checks the last 60 messages and downloads at most 20 new ones (max 2 MB source each). Bodies are clipped to 8,000 characters, subjects to 300. HTML-only mail is converted to plain text. Attachments are counted, not stored.
- Company data has a 2 MB payload cap; synchronization stops adding messages at about 1.5 MB and says the store is full. Archiving old messages is future work.
- Mail content is untrusted text: it is rendered as text, AI only drafts replies for human review, and nothing in a message can trigger an action.
- Sync runs on the button and automatically every 5 minutes while a workspace tab is visible (owner/operator; client timer, no server scheduler or service-role key). A sync with nothing new does not save. Sending is user-initiated.
- Attachments: synchronization records only metadata from the IMAP body structure (part number, name, size, type; ≤20 per message). `GET /api/mail/attachment?mail=…` lists them (from stored metadata, or live from the mailbox for older messages) and `&part=…` streams that one part from the mailbox as a forced download (`application/octet-stream`, `Content-Disposition: attachment`, no-store, sandbox CSP, ≤25 MB). Business Hub never stores attachment content; owners/operators only. Only parts the message structure lists as attachments can be downloaded.
- Replies can carry up to 5 files / 10 MB. The browser posts multipart (`request` JSON + `files`); the command lists name/size/SHA-256 of each file shown in the review dialog and the server refuses any mismatch. File hashes are part of the send's payload hash; sent file names are kept as `sentAttachments`.
- Triage marks (read/unread, priority, "Je to poptávka") are message extras in Business Hub only. Real mail enters the pipeline only when marked as an inquiry or quoted.
- Deleting (`mail-delete`, owner/operator, synchronized `imap-` messages only): removes the message from Business Hub and remembers its id in `deletedMailIds` (last 1,000) so it is not synced again. With `trash: true` the message is first located in INBOX (last 120 days, up to 3,000 messages, by stable id) and moved to the `\Trash` special-use folder; no Trash folder = refused, message already gone = app-only delete. Messages used by a calculation cannot be deleted.
- Bulk delete (`mail-delete-many`, owner/operator, 1–100 synchronized messages): same rules as `mail-delete`, all checked before anything moves on the server; with `trash: true` the chosen messages (not their Gmail conversations) are moved in one connection per mailbox. Bulk marks (read/unread, priority, inquiry) are one workspace save.
- Inbox list: search by subject or sender (case- and diacritics-insensitive, all words must match), filters by priority, read, handled (= reply sent) and inquiry (browser-only, not saved); inquiry can be toggled from the row icons.

## Verification

- `tests/unit/mail-connections.test.ts`: encryption binding, host/address checks incl. rebinding, merge/dedup/clipping, database roles (owner/operator/viewer), two-company denial, stale selection, cascade on mailbox removal, and the command handler with a fake reader (wrong password, internal host, roles, stale revision, dedup, disconnect, missing key).
- `tests/cloud/mail.spec.ts`: settings page and inbox link with the fake Supabase server; server refuses connect without the key; Axe.
- `tests/unit/mail-smtp.test.ts`: real SMTP protocol against a local TLS `smtp-server` (login, exact bytes, Czech headers, threading, wrong password and rejected recipient = failed, untrusted certificate refused, uncertain classification). Unit/DB tests cover the send records, binding to reviewed content, retry/uncertain/resolve and roles. `tests/cloud/mailbox-reply.spec.ts` covers the dialog; `mailbox-inquiry.spec.ts` and `mailbox-list.spec.ts` cover the inquiry switch, filters and bulk actions.
- Manual: Sent-folder append and move-to-Trash (unknown id = missing, second move = missing) against local Dovecot.
- Manual: `ImapMailReader` against a local Dovecot over TLS (Czech headers, HTML-only mail with attachment, wrong password, untrusted certificate, second run downloads nothing, server mailbox unchanged). Not yet tested against a real provider mailbox.

## Rollout

1. Install the migration on hosted Supabase (owner's OK) before merging.
2. Set `BUSINESS_HUB_MAIL_SECRET_KEY` in Vercel (Production; Preview optional) and redeploy. Losing or changing the key makes stored passwords unreadable: mailboxes must then be reconnected.
3. Owner connects a mailbox and runs a first sync.

Later: sending new (non-reply) messages, server-side background sync without an open tab.
