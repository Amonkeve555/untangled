import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemoState, demoSchema } from "../../src/demo/schema";
import { applyCaseCommand } from "../../src/domain/cases";
import { ensureDemoQuote } from "../../src/domain/inbox";
import {
  fromBusinessRecords,
  toBusinessRecords,
} from "../../src/server/business/records";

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
