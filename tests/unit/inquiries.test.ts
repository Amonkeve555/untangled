import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createDemoState,
  createEmptyState,
  demoSchema,
  type DemoState,
} from "../../src/demo/schema";
import {
  attentionMails,
  caseSteps,
  dashboardSummary,
} from "../../src/domain/dashboard";
import {
  filterRecipientMails,
  inboxMails,
  inboxRecipients,
} from "../../src/domain/inbox";
import {
  createInquiry,
  editInquiry,
  inquiryContact,
  type InquiryForm,
} from "../../src/domain/inquiries";
import { replyEnvelope } from "../../src/domain/mail-sync";
import { isRealOffer, offerContent } from "../../src/domain/offer";
import { proposalInput } from "../../src/domain/quote-proposal";
import { toAssistantRecords } from "../../src/server/business/assistant-records";

const now = new Date("2026-12-24T09:00:00.000Z");
const form: InquiryForm = {
  channel: "Telefon",
  customer: ' Dílna "Hrom" <Brno> ',
  phone: "777 111 222",
  email: "dilna@example.invalid",
  subject: "Pergola 4 × 3 m",
  place: "Brno, Lidická 8",
  note: "Chce modřín, termín do konce ledna.",
  mailboxId: "",
};
const box = (id: string, connection = "connected") => ({
  id,
  label: id,
  address: `${id}@example.invalid`,
  provider: "Seznam",
  connection,
});
const own = (mailboxes: object[] = []) =>
  demoSchema.parse({ ...createEmptyState(), mailboxes });
const add = (state: DemoState, input = form, id = "a1", sample = false) =>
  createInquiry(state, input, { id, sample, now });

test("a call becomes an inquiry with an empty calculation, outside the inbox", () => {
  const { state, quoteId } = add(own([box("mbx-1")]));
  const [quote] = state.quotes,
    [mail] = state.mails;
  assert.deepEqual(
    [quoteId, quote.customer, quote.place, quote.subject, quote.lines],
    ["N-1001", 'Dílna "Hrom" <Brno>', "Brno, Lidická 8", form.subject, []],
  );
  assert.equal(mail.id, "manual-a1");
  assert.equal(quote.mailId, mail.id);
  assert.equal(mail.from, "Dílna Hrom Brno <dilna@example.invalid>");
  assert.ok(isRealOffer(quote));
  assert.deepEqual(inquiryContact(mail), {
    email: "dilna@example.invalid",
    phone: "777 111 222",
    note: "Chce modřín, termín do konce ledna.",
    mailboxId: "",
  });
  // It is work to finish, never an e-mail to answer.
  assert.deepEqual(inboxMails(state), []);
  assert.deepEqual(filterRecipientMails(state, undefined, true), []);
  assert.deepEqual(inboxRecipients(state), ["mbx-1@example.invalid"]);
  assert.deepEqual(attentionMails(state), []);
  assert.equal(dashboardSummary(state).pending, 0);
  assert.deepEqual(
    caseSteps(state).map((step) => [step.id, step.step, step.net]),
    [["N-1001", "Dokončit kalkulaci", null]],
  );
  // The AI reads the note like a message.
  assert.deepEqual(proposalInput(state, quoteId)!.messages, [form.note]);

  // Saving it again after a lost answer opens the same record.
  const again = add(state);
  assert.equal(again.quoteId, quoteId);
  assert.equal(again.state.quotes.length, 1);
  // Two calls about the same thing stay two inquiries.
  const second = add(state, { ...form, email: "" }, "a2");
  assert.equal(second.quoteId, "N-1002");
  assert.deepEqual(demoSchema.parse(second.state), second.state);
  assert.ok(toAssistantRecords(second.state), "fits the database records");
});

test("missing or wrong details are refused in words", () => {
  for (const [change, message] of [
    [{ customer: " " }, /Vyplňte zákazníka/],
    [{ subject: "" }, /co zákazník poptává/],
    [{ email: "dilna@" }, /Zkontrolujte e-mail/],
  ] as const)
    assert.throws(() => add(own(), { ...form, ...change }), message);
  const { state } = add(own(), { ...form, email: "", phone: "", note: "" });
  assert.equal(state.mails[0].from, "Dílna Hrom Brno");
  assert.equal(replyEnvelope(state, "manual-a1"), null);
});

test("the offer leaves from the chosen mailbox, else from the first connected one", () => {
  const boxes = [box("mbx-0", "disconnected"), box("mbx-1"), box("mbx-2")];
  const from = (state: DemoState) => replyEnvelope(state, "manual-a1")?.from;
  assert.equal(from(add(own(boxes)).state), "mbx-1@example.invalid");
  const chosen = add(own(boxes), { ...form, mailboxId: "mbx-2" }).state;
  assert.deepEqual(replyEnvelope(chosen, "manual-a1"), {
    mailboxId: "mbx-2",
    from: "mbx-2@example.invalid",
    to: "dilna@example.invalid",
    subject: "Cenová nabídka: Pergola 4 × 3 m",
  });
  // The chosen mailbox may be disconnected later.
  const later = {
    ...chosen,
    mailboxes: [box("mbx-1"), box("mbx-2", "disconnected")],
  } as DemoState;
  assert.equal(from(later), "mbx-1@example.invalid");
  assert.equal(from({ ...chosen, mailboxes: [] }), undefined);
});

test("the contact can be corrected later, an e-mail inquiry cannot", () => {
  const { state } = add(own([box("mbx-1"), box("mbx-2")]));
  const edited = editInquiry(state, "manual-a1", {
    email: "",
    phone: "602 333 444",
    note: "Volat po páté.",
    mailboxId: "mbx-2",
  });
  assert.deepEqual(inquiryContact(edited.mails[0]), {
    email: "",
    phone: "602 333 444",
    note: "Volat po páté.",
    mailboxId: "mbx-2",
  });
  assert.equal(edited.mails[0].from, "Dílna Hrom Brno");
  assert.deepEqual(
    editInquiry(edited, "manual-a1", inquiryContact(state.mails[0])),
    state,
    "nothing else changes",
  );
  assert.throws(
    () =>
      editInquiry(state, "manual-a1", {
        ...inquiryContact(state.mails[0]),
        email: "x",
      }),
    /Zkontrolujte e-mail/,
  );
  assert.throws(
    () =>
      editInquiry(
        createDemoState(),
        "demo-mail-1",
        inquiryContact(state.mails[0]),
      ),
    /založené ručně/,
  );
});

test("a sample company gets a sample inquiry", () => {
  const { state, quoteId } = add(createDemoState(), form, "a1", true);
  const quote = state.quotes[0];
  assert.equal(quote.mailId, "demo-manual-a1");
  assert.equal(isRealOffer(quote), false);
  assert.deepEqual(quote.lines, []);
  assert.match(offerContent(state, quoteId, "").mark, /UKÁZKA/);
  assert.equal(inboxMails(state).length, createDemoState().mails.length);
});
