# Offers for customers

A calculation made from a real e-mail (`imap-…`) or from an inquiry an own company wrote down by hand (docs/CUSTOMERS.md) can leave the application as an offer: a PDF with the company's own details, sent from its connected mailbox after a person reviewed it. A calculation made from a sample message keeps the simulated approval and prints a document marked **UKÁZKA**.

## Path

1. **Nastavení → Údaje firmy** (`/settings/company`): name, address, IČO, DIČ, contacts, validity in days and a text under the prices. IČO is checked with its control digit. “Vzorová nabídka v PDF” shows the result with made-up lines.
2. **Schválit nabídku** locks the prices of the version (`approvedRevisions`, unchanged). Nothing is sent.
3. **Odeslat zákazníkovi…** opens the review: sender, recipient, subject, the attached PDF and an editable text. Any change of the text cancels the confirmation.
4. Or **Předal(a) jsem ji jinak** when the offer was handed over by other means. It records the fact and never claims an e-mail.
5. **Zákazník potvrdil – vytvořit zakázku** works with or without a recorded send.

A new revision is a new offer: it has to be approved and sent again. `offerStatus` returns “Nabídka schválena” until the current version left. The next step is “Odeslat nabídku”, and the days without an answer count from the real send, not from the approval.

## Reminders

An offer nobody answered turns into the step “Připomenout nabídku” after `QUOTE_REMINDER_DAYS` (5) days. The silence counts from the last contact (`lastContact` in `src/domain/conversations.ts`): the offer, its last reminder, a sent reply or a message of the customer in the same conversation, so nobody chases a customer who has just written. The dashboard still shows the whole wait since the offer left.

**Připomenout e-mailem…** opens the same review as the offer with its own suggested text (`reminderMessage`) and the same document attached. **Připomněl(a) jsem ji jinak**, for example on the phone, only records it. Nothing is ever sent by itself.

## Discount

A calculation may have one discount, in percent or in crowns without VAT (`discount` in case commands). `caseTotals` rounds the lines, takes the discount off their sum, never more than the sum, and calculates VAT from the rest. Everything that shows a price goes through it: the calculation, the margin, the dashboard, invoicing and the document, which prints the price before the discount and the discount itself.

The discount belongs to a version (`quote.discounts[]`, `discountOf`). Approving locks it with the lines and a new revision starts with the same one. Pass `discounts` along when you count totals of an approved revision. Versions before 0.22.0 keep the field and ignore it, so they would show the price without the discount.

## VAT

One calculation has one rate for all its lines (`quote.taxRate`, `vatRate`): 21 %, 12 %, or none for a company outside VAT. The rate is chosen under the lines (`tax-rate` in case commands) and approving seals it with the version (`approvedRevisions[].taxRate`). The application does not judge whether the reduced rate applies to a particular work; the screen says to check it with an accountant.

**Údaje firmy → Jsme plátci DPH** (`companyProfile.vatPayer`, a missing value is a payer) decides for the whole company. Saving it moves every draft (`draftTaxRate`), approved versions keep the rate the customer got and the next revision follows the company again. Outside VAT the rate is `"0"`: screens, e-mails and the document show a single final price, and the document adds “Dodavatel není plátcem DPH.”. Use `hasVat`, `formatGross` and `beforeVat` (`src/domain/totals.ts`) for any text about a price instead of writing “bez DPH”.

Different rates on the lines of one offer and the reverse charge are not supported.

## Logo

**Údaje firmy** takes a PNG, JPG, WebP or SVG. The browser draws it on white into a JPEG of at most 600 × 208 px and 45 kB (`src/domain/logo.ts`), because it travels with the company's data and the document contains the file as it is. `companyLogos` keeps the picture once; the profile and every sent offer only refer to it (`logoId`), so an offer that left prints with the logo it left with. A replaced logo stays while a sent offer needs it, at most three of them.

## Records

Everything is optional and stored in the existing `extras` columns or the residual workspace JSON, so no migration is needed and version 0.14 loads and saves it unchanged. The exception is the rate of an approved version: `bh_quote_revisions.tax_rate` accepts 12 % and 0 since migration `20261224224500_work_and_vat_rates.sql`.

| Field                        | Content                                                                                                       |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `state.companyProfile`       | details printed on offers                                                                                     |
| `state.companyLogos[]`       | pictures for offers, see Logo                                                                                 |
| `quote.discounts[]`          | per version: `percent` or `amount` and the value                                                              |
| `quote.taxRate`              | VAT rate of the draft, missing for 21 %                                                                       |
| `quote.offers[]`             | per version: time, `via` (`mail`/`manual`), recipient, text, file name, validity and the company details used |
| `quote.offers[].reminders[]` | time; an e-mailed reminder also has its recipient and text                                                    |

A sent version keeps the company details it left with, so downloading it later gives the same document. The customer's name can be corrected until the first approval; after that the database keeps it immutable for the whole quotation.

An e-mailed offer also answers the inquiry (`markReplySent`) unless someone replied before. Later offers and e-mailed reminders are separate entries in the conversation (`sentOffers`).

## Document

- `src/domain/offer.ts` builds `OfferContent`, the complete printed content. Purchase prices, margin and internal notes never enter it.
- `src/domain/offer-pdf.ts` lays it out, `src/domain/pdf-writer.ts` is a small PDF writer (text, lines, JPEG pictures) without dependencies. The same content always gives the same bytes. The browser and the server run the same code; the browser loads it only when someone needs a document.
- `src/domain/pdf-fonts.json` holds Manrope Regular and Bold (Copyright The Manrope Project Authors, SIL Open Font License 1.1; the licence lines stay in the font's name table). `scripts/build-pdf-fonts.py` rebuilds it. Characters the font lacks print as “?”, emoji are left out.

## Sending rules

`mail-offer` on `POST /api/mail` (`src/server/mail/offer.ts`), owners and operators only:

- The server takes the approved version from the current workspace, builds the document itself and refuses the request when the recipient, the subject or the SHA-256 of the content differs from the reviewed one.
- The send is reserved in the ledger first (docs/MAIL_CONNECTIONS.md) under `notice-` + SHA-256 of quotation, version and approval time. One version leaves at most once, also when saving the result fails or the request is repeated.
- A reminder (`reminder: n` in the same commands) needs a sent offer still waiting for an answer, has to be the next one in order and gets its own ledger key, so each one leaves at most once too.
- A certain refusal allows another attempt. An uncertain result blocks it until the owner looks into the Sent folder and records what happened (`mail-offer-resolve`).
- The shared limit of 100 e-mails per company and day applies.

The ledger accepts these keys since migration `20261223084142_delivery_notice_send.sql`; without it the send is refused before anything leaves.

## Checks

`tests/unit/offer.test.ts` covers the content, the document and the server rules with a fake mail server; `tests/cloud/own-company.spec.ts` walks the screens. No test sends a real message.
