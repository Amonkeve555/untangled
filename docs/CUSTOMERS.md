# Customers and inquiries without an e-mail

## Inquiry written down by hand

A customer who calls or comes in has no message in any mailbox. **Nová poptávka** (`/cases/new`, from Přehled, Zakázky a kalkulace and a customer's card) saves the name, contact, subject, place and a note, and opens the calculation.

`src/domain/inquiries.ts` stores it like a message, so every calculation keeps one kind of source and the database needs no migration:

| Field       | Content                                                                              |
| ----------- | ------------------------------------------------------------------------------------ |
| `id`        | `manual-…`, in a sample company `demo-manual-…` (`isWrittenInquiry`)                 |
| `from`      | `Name <address>` or only the name                                                    |
| `provider`  | how the customer came: Telefon, Osobně, Jinak                                        |
| `body`      | the note; the AI proposal of lines reads it like a message, the offer never shows it |
| `phone`     | optional extra field                                                                 |
| `mailboxId` | mailbox the offer leaves from; chosen when there are several, set by the first send  |

- It is not an e-mail: the inbox, its counts and the mail for the AI assistant leave it out (`inboxMails`) and it never waits for a reply. Its calculation is work like any other.
- In an own company its offer is real (`isLiveId`): approved, printed without the sample mark and sent by e-mail once the address is filled in. There is nothing to reply to, so it starts a new conversation with the subject “Cenová nabídka: …” (`writtenSubject`). A reply from the same address joins it (`threadKey`), which connects the dashboard, the inbox and the reminder with the calculation.
- The contact and the note stay editable in Komunikace. What already left for the customer does not change.

A message of a conversation that already has an open calculation opens it instead of creating another one (`conversationQuote`); after the customer confirms, the next message can start a new one.

## Customers

`/customers` puts together everyone with an inquiry, a calculation or an order (`src/domain/customers.ts`). It is a view: nothing is stored, nothing can go out of date.

1. A calculation belongs to the e-mail address of the message it was made from, an order made from an offer to its calculation. Those are explicit links.
2. Other messages from a known customer's address belong to it too. Someone who only wrote and nobody marked as an inquiry is not a customer.
3. Records without an address (standalone orders, written inquiries without an e-mail) join an address only when exactly one uses the same name. With two people of one name they stay separate. This is the only place that compares names, it never changes a record and the same rule must not be used to link data.

The list shows the last known contact, waiting messages and offers, orders in progress and the sum of orders without VAT. A card links to the records themselves. Links carry the id of a record (`/customers/N-1001`), never an address or a name.

## Checks

`tests/unit/inquiries.test.ts`, `tests/unit/customers.test.ts` and `tests/unit/offer.test.ts` cover the rules, `tests/e2e/customers.spec.ts` the sample company and `tests/cloud/own-company.spec.ts` an own one with the real database functions.
