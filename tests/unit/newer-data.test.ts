import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemoState, demoSchema } from "../../src/demo/schema";
import { getProducts } from "../../src/demo/case-adapter";
import {
  applyCaseCommand,
  caseShortages,
  caseTotals,
} from "../../src/domain/cases";
import { ensureDemoQuote } from "../../src/domain/inbox";
import { offerContent } from "../../src/domain/offer";
import { offerPdf } from "../../src/domain/offer-pdf";
import {
  fromBusinessRecords,
  toBusinessRecords,
} from "../../src/server/business/records";
import {
  fromSupplyRecords,
  toSupplyRecords,
} from "../../src/server/business/supply-records";
import { pdfPages } from "../helpers/pdf-text";

/**
 * There are no backups, so rolling the application back must not lose data: a version
 * has to load and save records written by a newer one, including fields it never saw.
 */
test("fields written by a newer version survive loading, editing and saving", () => {
  const added = { note: "z novější verze", amount: "123.45" };
  const base = ensureDemoQuote(createDemoState(), "demo-mail-1").state;
  const stored = demoSchema.parse({
    ...base,
    futureCompany: added,
    mails: base.mails.map((mail) => ({ ...mail, futureMail: added })),
    quotes: base.quotes.map((quote) => ({
      ...quote,
      futureQuote: added,
      lines: quote.lines.map((line) => ({ ...line, futureLine: added })),
    })),
    orders: base.orders.map((order) => ({ ...order, futureOrder: added })),
  });
  // An older version opens the data, someone works with it, and it is saved again.
  const edited = applyCaseCommand(stored, {
    kind: "notes",
    quoteId: "N-1001",
    value: "Úprava ve starší verzi",
  });
  const saved = fromBusinessRecords(
    JSON.parse(JSON.stringify(toBusinessRecords(edited))),
  ) as unknown as Record<string, unknown> & {
    mails: Record<string, unknown>[];
    orders: Record<string, unknown>[];
    quotes: (Record<string, unknown> & { lines: Record<string, unknown>[] })[];
  };
  assert.deepEqual(saved.futureCompany, added);
  for (const mail of saved.mails) assert.deepEqual(mail.futureMail, added);
  for (const order of saved.orders) assert.deepEqual(order.futureOrder, added);
  assert.equal(saved.quotes[0].notes, "Úprava ve starší verzi");
  assert.deepEqual(saved.quotes[0].futureQuote, added);
  for (const line of saved.quotes[0].lines)
    assert.deepEqual(line.futureLine, added);
});

/** 0.23.0 brings work in the price list and other VAT rates; this version must read them. */
test("work priced per hour and other VAT rates of the next version load and count", () => {
  const labour = {
    id: "work-1",
    name: "Montáž",
    unit: "hod",
    price: 600,
    cost: 350,
    stock: null,
    service: true,
    supplier: "",
  };
  const line = { productId: "work-1", qty: 10, price: 600, cost: 350 };
  const base = ensureDemoQuote(createDemoState(), "demo-mail-1").state;
  const stored = demoSchema.parse({
    ...base,
    products: [...getProducts(), labour],
    quotes: base.quotes.map((quote) => ({
      ...quote,
      state: "Nabídka odeslána",
      taxRate: "0.12",
      lines: [line],
      approvedRevisions: [
        {
          version: 1,
          place: quote.place,
          lines: [line],
          currency: "CZK",
          taxRate: "0.12",
          rounding: "line-half-up-2",
          approvedAt: "2026-12-24T09:00:00.000Z",
          simulation: true,
        },
      ],
    })),
  });
  const loaded = fromSupplyRecords(
    JSON.parse(JSON.stringify(toSupplyRecords(stored))),
  );
  assert.deepEqual(loaded.products!.at(-1), labour);
  const [quote] = loaded.quotes;
  assert.deepEqual(
    [quote.taxRate, quote.approvedRevisions![0].taxRate],
    ["0.12", "0.12"],
  );
  assert.deepEqual(
    [caseTotals(quote).vat, caseTotals(quote).gross],
    ["720.00", "6720.00"],
  );
  assert.deepEqual(caseShortages(loaded, quote), ["0"], "work has no stock");
  // A company that sells only work has an empty stock and still loads.
  const workOnly = demoSchema.parse({
    ...stored,
    products: [labour],
    stock: [],
    orders: [],
    route: [],
    routeOrderIds: [],
  });
  assert.deepEqual(fromSupplyRecords(toSupplyRecords(workOnly)).products, [
    labour,
  ]);
  assert.throws(() => demoSchema.parse({ ...workOnly, products: [] }));
  assert.throws(() => demoSchema.parse({ ...workOnly, products: undefined }));
  assert.equal(offerContent(loaded, "N-1001", "").vat, "720.00");
  assert.ok(
    pdfPages(offerPdf(offerContent(loaded, "N-1001", "")))
      .flat()
      .includes("DPH 12 %"),
  );
});
