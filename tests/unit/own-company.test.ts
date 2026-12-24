import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  createDemoState,
  createEmptyState,
  demoSchema,
  type DemoState,
} from "../../src/demo/schema";
import { applyCaseCommand } from "../../src/domain/cases";
import { applyCatalogCommand } from "../../src/domain/catalog";
import { attentionMails } from "../../src/domain/dashboard";
import {
  approveDemoReply,
  editDemoReply,
  ensureDemoQuote,
} from "../../src/domain/inbox";
import { isAnswered, needsAttention } from "../../src/domain/mail-flags";
import { markReplySent } from "../../src/domain/mail-sync";
import { applyOrderCommand } from "../../src/domain/orders";
import {
  applySettingsCommand,
  settingsSnapshotHash,
} from "../../src/domain/settings";
import { receiptNotice } from "../../src/domain/stock";
import { workspaceContext } from "../../src/server/ai/context";
import {
  fromBusinessRecords,
  toBusinessRecords,
} from "../../src/server/business/records";

const mailId = `imap-${"a".repeat(40)}`;
const inquiry = {
  id: mailId,
  from: '"Jana Dvořáková" <jana@example.invalid>',
  provider: "Seznam",
  mailboxId: "mbx-1",
  recipientAddress: "poptavky@example.invalid",
  subject: "Poptávka modřín",
  body: "Dobrý den, poptávám 22 m² prken.",
  draft: "Dobrý den, posíláme nabídku.",
  read: true,
  inquiry: true,
};
const mailbox = {
  id: "mbx-1",
  label: "Poptávky",
  address: "poptavky@example.invalid",
  provider: "Seznam",
  connection: "connected" as const,
};
const withMail = (state: DemoState) =>
  demoSchema.parse({
    ...state,
    mailboxes: [...(state.mailboxes ?? []), mailbox],
    mails: [...state.mails, inquiry],
  });
const addGoods = (state: DemoState, name: string, unit: "m²" | "ks" = "m²") =>
  applyCatalogCommand(state, {
    kind: "catalog-add-product",
    requestId: randomUUID(),
    name,
    unit,
    supplierId: null,
    quantity: "10",
    minimum: "0",
    cost: "420",
    price: "700",
  });

test("an own company creates a calculation from real mail with and without goods", () => {
  const empty = withMail(createEmptyState());
  const created = demoSchema.parse(ensureDemoQuote(empty, mailId).state);
  assert.deepEqual(created.quotes[0].lines, []);
  assert.equal(created.quotes[0].customer, "Jana Dvořáková");
  // The server stores it: sample goods would have no row in this company's catalog.
  assert.equal(
    fromBusinessRecords(toBusinessRecords(created)).quotes[0].id,
    "N-1001",
  );

  const stocked = addGoods(empty, "Prkno modřín");
  const quoted = applyCaseCommand(
    demoSchema.parse(ensureDemoQuote(stocked, mailId).state),
    {
      kind: "add-line",
      quoteId: "N-1001",
      productId: stocked.products![0].id,
    },
  );
  assert.equal(quoted.quotes[0].lines[0].productId, stocked.products![0].id);
  const records = toBusinessRecords(quoted);
  assert.equal(records.lines[0].product_id, stocked.products![0].id);
  assert.equal(records.lines[0].unit, "m²");
});

test("sample inquiries keep their prepared lines, real mail in the sample company does not", () => {
  const demo = withMail(createDemoState());
  const lines = (id: string) =>
    ensureDemoQuote(demo, id).state.quotes[0].lines.map((line) => [
      line.pid,
      line.qty,
    ]);
  assert.deepEqual(lines("demo-mail-1"), [
    [0, 22],
    [4, 2],
    [5, 42],
  ]);
  assert.deepEqual(lines("demo-mail-3"), [[5, 10]]);
  assert.deepEqual(lines(mailId), []);
});

test("clearing an own company with goods leaves it empty, the sample company gets its samples back", async () => {
  const clear = async (state: DemoState) =>
    applySettingsCommand(state, {
      kind: "demo-reset",
      acknowledged: true,
      expected: await settingsSnapshotHash(state),
    });
  const own = await clear(addGoods(withMail(createEmptyState()), "Prkno"));
  assert.deepEqual(own, createEmptyState());
  const companyProfile = { name: "Tesařství Zkouška", ico: "12345679" };
  assert.deepEqual(
    await clear({ ...createEmptyState(), companyProfile }),
    { ...createEmptyState(), companyProfile },
    "the company's details are a setting and stay",
  );
  const logos = ["now", "earlier"].map((id) => ({ id, data: "x" }));
  const withLogo = await clear({
    ...createEmptyState(),
    companyProfile: { ...companyProfile, logoId: "now" },
    companyLogos: logos,
  });
  assert.deepEqual(
    withLogo.companyLogos,
    logos.slice(0, 1),
    "and so does the logo in use",
  );
  const sample = await clear(withMail(createDemoState()));
  assert.equal(sample.mails.length, 3);
});

test("orders of an own company are numbered from Z-1 without a jump", () => {
  let state = createEmptyState();
  for (const name of ["Plot", "Pergola", "Terasa"])
    state = applyOrderCommand(state, {
      kind: "order-create",
      requestId: randomUUID(),
      fields: { name, customer: "", place: "" },
    });
  assert.deepEqual(
    state.orders.map((order) => order.number),
    ["Z-1", "Z-2", "Z-3"],
  );
});

test("real mail is answered only by really sending the reply", () => {
  const state = withMail(createDemoState());
  assert.throws(
    () => approveDemoReply(state, mailId, "Dobrý den"),
    /odeslat ze schránky/,
  );
  const quoted = demoSchema.parse(ensureDemoQuote(state, mailId).state);
  assert.throws(
    () =>
      applyCaseCommand(quoted, { kind: "approve-reply", quoteId: "N-1001" }),
    /odeslat ze schránky/,
  );
  // An approval saved by an older version hid the customer: the message waits again.
  const approved = { ...state.mails.at(-1)!, sent: true };
  assert.equal(isAnswered(approved), false);
  assert.equal(needsAttention(approved), true);
  const waiting = { ...state, mails: [approved] };
  assert.equal(attentionMails(waiting).length, 1, "the dashboard lists it");
  assert.equal(
    JSON.parse(workspaceContext(waiting)).mails[0].answered,
    false,
    "the AI is told the same",
  );

  const sent = markReplySent(
    quoted,
    mailId,
    "Dobrý den, nabídka v příloze.",
    "2026-12-24T10:00:00.000Z",
  );
  assert.equal(isAnswered(sent.mails.at(-1)!), true);
  assert.equal(needsAttention(sent.mails.at(-1)!), false);
  // What the customer received cannot be rewritten, from either screen.
  assert.throws(() => editDemoReply(sent, mailId, "jiný text"), /odeslána/);
  assert.throws(
    () =>
      applyCaseCommand(sent, {
        kind: "reply",
        quoteId: "N-1001",
        value: "jiný text",
      }),
    /odeslána/,
  );
  // Samples keep the demo approval.
  assert.equal(
    approveDemoReply(state, "demo-mail-1", "Dobrý den").mails[0].sent,
    true,
  );
});

test("a receipt says whether the stock changed", () => {
  const state = addGoods(createEmptyState(), "Prkno");
  const product = state.products![0];
  const purchase = {
    name: "Prkno",
    qty: "5 m²",
    supplier: "Pila",
    approved: true,
    quantity: 5,
    unit: "m²",
    productId: product.id,
  };
  assert.match(receiptNotice(state, purchase), /přičetlo na sklad/);
  assert.match(
    receiptNotice(state, { ...purchase, productId: undefined }),
    /nezměnila/,
  );
  assert.match(
    receiptNotice(state, { ...purchase, unit: "ks" }),
    /nezměnila/,
    "another unit is not added",
  );
});
