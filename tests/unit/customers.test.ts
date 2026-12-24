import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createDemoState,
  createEmptyState,
  demoSchema,
  type DemoState,
} from "../../src/demo/schema";
import {
  customers,
  customerWork,
  findCustomer,
  searchCustomers,
} from "../../src/domain/customers";
import { createInquiry, type InquiryForm } from "../../src/domain/inquiries";

type Extra = Record<string, unknown>;
const mail = (id: string, from: string, day: string, extra: Extra = {}) => ({
  id: `imap-${id}`,
  from,
  provider: "Seznam",
  mailboxId: "mbx-1",
  subject: "Pergola",
  body: "",
  draft: "",
  read: true,
  receivedAt: `2026-12-${day}T09:00:00.000Z`,
  ...extra,
});
const quote = (
  id: string,
  index: number,
  mailId: string,
  extra: Extra = {},
) => ({
  id,
  mail: index,
  mailId,
  customer: "Jana Dvořáková",
  subject: "Pergola",
  place: "Brno",
  state: "Koncept",
  lines: [{ pid: 0, qty: 2, price: 500, cost: 0 }],
  ...extra,
});
const order = (id: string, customer: string, extra: Extra = {}) => ({
  id,
  name: `Zakázka ${id}`,
  customer,
  place: "Kuřim",
  status: "Přijato",
  ...extra,
});
const company = (parts: Extra) =>
  demoSchema.parse({
    ...createDemoState(),
    mailboxes: [
      {
        id: "mbx-1",
        label: "Poptávky",
        address: "poptavky@example.invalid",
        provider: "Seznam",
        connection: "connected",
      },
    ],
    mails: [],
    orders: [],
    quotes: [],
    route: [],
    routeOrderIds: [],
    ...parts,
  });
const jana = "Jana Dvořáková <Jana@example.invalid>",
  petr = "Petr Malý <petr@example.invalid>";
const names = (state: DemoState) =>
  customers(state).map((item) => [
    item.name,
    item.email,
    item.quotes.length,
    item.orders.length,
    item.conversations.length,
  ]);

test("records join a customer through their links and the e-mail address", () => {
  const state = company({
    mails: [
      mail("a", jana, "10", { inquiry: true }),
      mail("b", "J. Dvořáková <jana@example.invalid>", "20", {
        subject: "Faktura",
        read: false,
      }),
      // Someone who only wrote is not a customer.
      mail("c", "Novinky <news@example.invalid>", "21"),
      mail("d", petr, "12", {
        inquiry: true,
        handledAt: "2026-12-12T10:00:00.000Z",
      }),
    ],
    quotes: [
      quote("N-1001", 0, "imap-a", {
        customer: "Dvořáková s.r.o.",
        state: "Zakázka potvrzena",
      }),
    ],
    orders: [
      order("order-N-1001", "Dvořáková s.r.o.", {
        quoteId: "N-1001",
        status: "Připraveno",
      }),
      order("extra", " dvořáková  S.R.O. ", { netPrice: "1500.50" }),
      order("nobody", ""),
    ],
  });
  const list = customers(state);
  assert.deepEqual(names(state), [
    ["Dvořáková s.r.o.", "jana@example.invalid", 1, 2, 2],
    ["Petr Malý", "petr@example.invalid", 0, 0, 1],
  ]);
  const [first, second] = list;
  assert.deepEqual(
    [first.id, first.place, first.openOrders, first.openOffers, first.net],
    ["N-1001", "Brno", 2, 0, "2500.5"],
  );
  assert.equal(first.lastAt, Date.parse("2026-12-20T09:00:00.000Z"));
  assert.deepEqual(
    first.conversations.map((item) => [item.subject, item.state]),
    [
      ["Faktura", "waiting"],
      ["Pergola", "waiting"],
    ],
  );
  assert.equal(second.conversations[0].state, "settled");
  assert.deepEqual(
    customerWork(state, first).map((item) => [
      item.id,
      item.state,
      item.net,
      item.step?.step,
    ]),
    [
      ["extra", "Přijato", "1500.50", "Připravit zakázku"],
      ["N-1001", "Připraveno", "1000", "Naplánovat rozvoz"],
    ],
  );
  // Any record leads to the customer, the address never gets into the link.
  for (const id of ["N-1001", "extra", "imap-b"])
    assert.equal(findCustomer(list, id), first);
  assert.equal(findCustomer(list, "imap-c"), null);
});

test("a name alone joins an address only when it is the only one", () => {
  const base = [
    mail("a", jana, "10", { inquiry: true }),
    mail("b", "Jana Dvořáková <jina@example.invalid>", "11", { inquiry: true }),
  ];
  const orders = [order("x", "Jana Dvořáková"), order("y", "Neznámý Karel")];
  assert.deepEqual(names(company({ mails: base.slice(0, 1), orders })), [
    ["Jana Dvořáková", "jana@example.invalid", 0, 1, 1],
    ["Neznámý Karel", null, 0, 1, 0],
  ]);
  assert.deepEqual(
    names(company({ mails: base, orders })).filter(([name]) =>
      String(name).startsWith("Jana"),
    ),
    [
      ["Jana Dvořáková", "jina@example.invalid", 0, 0, 1],
      ["Jana Dvořáková", "jana@example.invalid", 0, 0, 1],
      ["Jana Dvořáková", null, 0, 1, 0],
    ],
    "two people of one name are never mixed",
  );
});

test("written down inquiries bring the phone and join the same customer", () => {
  const form: InquiryForm = {
    channel: "Osobně",
    customer: "Petr Malý",
    phone: "777 111 222",
    email: "",
    subject: "Schody",
    place: "",
    note: "",
    mailboxId: "",
  };
  const base = company({ mails: [mail("d", petr, "12", { inquiry: true })] });
  const { state } = createInquiry(base, form, {
    id: "1",
    sample: false,
    now: new Date("2026-12-22T09:00:00.000Z"),
  });
  const [only, ...rest] = customers(state);
  assert.equal(rest.length, 0);
  assert.deepEqual(
    [only.email, only.phone, only.quotes.length, only.conversations.length],
    ["petr@example.invalid", "777 111 222", 1, 1],
  );
  assert.equal(only.lastAt, Date.parse("2026-12-22T09:00:00.000Z"));

  const found = (query: string) =>
    searchCustomers(customers(state), query).length;
  for (const query of [
    "",
    "maly petr",
    "777111222",
    "petr@",
    "schody",
    "N-1001",
  ])
    assert.equal(found(query), 1, query);
  assert.equal(found("pavel"), 0);
  assert.deepEqual(customers(createEmptyState()), []);
  // Samples have no addresses or times and still make a list.
  assert.deepEqual(
    customers(createDemoState()).map((item) => [item.name, item.lastAt]),
    [
      ["Jan Dvořák", 0],
      ["Petr Novák", 0],
      ["Stavby Morava", 0],
      ["Stavby Morava s.r.o.", 0],
    ],
  );
});
