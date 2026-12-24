import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  createDemoState,
  createEmptyState,
  demoSchema,
  type DemoState,
} from "../../src/demo/schema";
import { applyCaseCommand, type CaseCommand } from "../../src/domain/cases";
import { applyCatalogCommand } from "../../src/domain/catalog";
import {
  companyProfile,
  missingCompanyDetails,
  saveCompanyProfile,
  type CompanyForm,
} from "../../src/domain/company";
import {
  attentionMails,
  caseSteps,
  dashboardSummary,
} from "../../src/domain/dashboard";
import { ensureDemoQuote } from "../../src/domain/inbox";
import { isAnswered } from "../../src/domain/mail-flags";
import {
  offerContent,
  offerFileName,
  offerFingerprint,
  offerMessage,
  offerSent,
  offerStatus,
  recordOffer,
  recordReminder,
  reminderMessage,
  sampleOffer,
  sentOffers,
} from "../../src/domain/offer";
import { offerPdf } from "../../src/domain/offer-pdf";
import {
  fromBusinessRecords,
  toBusinessRecords,
} from "../../src/server/business/records";
import { handleMailCommand } from "../../src/server/mail/handler";
import { offerKey } from "../../src/server/mail/offer";
import { sealMailSecret } from "../../src/server/mail/secret";
import { MailSendError } from "../../src/server/mail/smtp";
import { brokenPdfReferences, pdfPages } from "../helpers/pdf-text";

const mailId = `imap-${"b".repeat(40)}`;
const day = "2026-12-24T09:00:00.000Z";
const form: CompanyForm = {
  name: "Tesařství Zkouška s.r.o.",
  address: "Příčná 12, 664 51 Šlapanice",
  ico: "123 45 679",
  dic: "cz12345679",
  phone: "+420 777 123 456",
  email: "info@example.invalid",
  web: "www.example.invalid",
  offerDays: "30",
  offerNote: "Dodací lhůta 3 týdny.\nSplatnost 14 dní.",
};
/** An own company with one real inquiry and a calculation of 22 m² boards and 2 packs. */
function company() {
  let state = createEmptyState();
  for (const [name, unit, cost, price] of [
    ["Terasové prkno modřín", "m²", "620", "890"],
    ["Montážní vruty", "bal", "220", "350"],
  ] as const)
    state = applyCatalogCommand(state, {
      kind: "catalog-add-product",
      requestId: randomUUID(),
      name,
      unit,
      supplierId: null,
      quantity: "50",
      minimum: "0",
      cost,
      price,
    });
  state = demoSchema.parse({
    ...state,
    mailboxes: [
      {
        id: "mbx-1",
        label: "Poptávky",
        address: "poptavky@example.invalid",
        provider: "Seznam",
        connection: "connected",
      },
    ],
    mails: [
      {
        id: mailId,
        from: "Jana Dvořáková <jana@example.invalid>",
        provider: "Seznam",
        mailboxId: "mbx-1",
        recipientAddress: "poptavky@example.invalid",
        subject: "Re: Fwd:  Poptávka modřín 22 m²",
        body: "Dobrý den, poptávám prkna.",
        draft: "Rozepsaná odpověď",
        messageId: "<p1@example.invalid>",
        receivedAt: "2026-12-20T09:00:00.000Z",
        read: true,
      },
    ],
  });
  state = demoSchema.parse(ensureDemoQuote(state, mailId).state);
  const [board, pack] = state.products!;
  state = run(state, { kind: "add-line", productId: board.id });
  state = run(state, { kind: "add-line", productId: pack.id });
  const [first, second] = state.quotes[0].lines;
  state = run(state, {
    kind: "edit-line",
    lineId: first.id!,
    field: "qty",
    value: "22",
  });
  state = run(state, {
    kind: "edit-line",
    lineId: second.id!,
    field: "qty",
    value: "2",
  });
  return run(state, { kind: "place", value: "Žďár nad Sázavou" });
}
type Step = CaseCommand extends infer Command
  ? Command extends unknown
    ? Omit<Command, "quoteId">
    : never
  : never;
const run = (state: DemoState, command: Step, now = day) =>
  applyCaseCommand(
    state,
    { ...command, quoteId: "N-1001" } as CaseCommand,
    now,
  );
const text = (bytes: Uint8Array) => pdfPages(bytes).flat().join("\n");

test("company details are checked, completed and never lost", () => {
  const empty = createEmptyState();
  assert.deepEqual(missingCompanyDetails(empty), ["název", "adresa", "IČO"]);
  assert.equal(companyProfile(undefined, "Firma ze skladu").offerDays, 30);
  assert.equal(companyProfile(undefined, " Tesařství ").name, "Tesařství");
  const saved = saveCompanyProfile(
    demoSchema.parse({ ...empty, companyProfile: { futureField: "x" } }),
    form,
  );
  assert.equal(saved.companyProfile!.ico, "12345679");
  assert.equal(saved.companyProfile!.dic, "CZ12345679");
  assert.equal(saved.companyProfile!.futureField, "x");
  assert.deepEqual(missingCompanyDetails(saved), []);
  for (const [field, value, message] of [
    ["name", " ", /název/],
    ["ico", "12345678", /IČO/],
    ["ico", "123", /IČO/],
    ["dic", "12345678", /DIČ/],
    ["email", "info@", /E-mail/],
    ["phone", "volejte", /Telefon/],
    ["offerDays", "0", /Platnost/],
    ["offerDays", "měsíc", /Platnost/],
  ] as const)
    assert.throws(
      () => saveCompanyProfile(empty, { ...form, [field]: value }),
      message,
    );
  // A company without a VAT number or a website is fine.
  saveCompanyProfile(empty, { ...form, ico: "", dic: "", web: "", email: "" });
});

test("an offer is a draft until approved, then its prices and dates are fixed", () => {
  const draft = saveCompanyProfile(company(), form);
  assert.equal(offerStatus(draft.quotes[0]), "Koncept");
  const before = offerContent(draft, "N-1001", "", "2026-12-24");
  assert.match(before.mark, /NÁVRH/);
  assert.equal(offerFileName(before), "Nabidka-N-1001-navrh.pdf");

  const approved = run(draft, { kind: "approve-quote" });
  assert.equal(approved.quotes[0].events!.at(-1)!.text, "Nabídka schválena");
  assert.equal(offerStatus(approved.quotes[0]), "Nabídka schválena");
  const content = offerContent(approved, "N-1001", "", "2027-05-01");
  assert.equal(content.mark, "");
  assert.equal(content.issued, "2026-12-24");
  assert.equal(content.validUntil, "2027-01-23");
  assert.equal(content.subject, "Poptávka modřín 22 m²");
  assert.deepEqual(content.customer, {
    name: "Jana Dvořáková",
    email: "jana@example.invalid",
  });
  assert.deepEqual(
    content.lines.map((line) => [line.quantity, line.unit, line.net]),
    [
      [22, "m²", "19580.00"],
      [2, "bal", "700.00"],
    ],
  );
  assert.deepEqual(
    [content.net, content.vat, content.gross],
    ["20280.00", "4258.80", "24538.80"],
  );
  assert.match(offerMessage(content), /24\s538,80 Kč včetně DPH/);
  assert.match(offerMessage(content), /do 23\.\s1\.\s2027/);
  // Samples can never pass for a real offer.
  const demo = applyCaseCommand(
    ensureDemoQuote(createDemoState(), "demo-mail-1").state,
    { kind: "approve-quote", quoteId: "N-1001" },
    day,
  );
  const sample = offerContent(demo, "N-1001", "Dřevo Smutný");
  assert.match(sample.mark, /UKÁZKA/);
  assert.equal(offerFileName(sample), "Nabidka-N-1001-ukazka.pdf");
  assert.equal(offerStatus(demo.quotes[0]), "Nabídka odeslána");
});

test("the document is complete, repeatable and keeps internal figures out", () => {
  const state = run(saveCompanyProfile(company(), form), {
    kind: "approve-quote",
  });
  state.quotes[0].notes = "TAJNÁ POZNÁMKA";
  const content = offerContent(state, "N-1001", "");
  const bytes = offerPdf(content);
  assert.deepEqual(offerPdf(content), bytes, "same content, same file");
  assert.deepEqual(brokenPdfReferences(bytes), []);
  const page = text(bytes);
  for (const expected of [
    "Cenová nabídka N-1001",
    "Tesařství Zkouška s.r.o.",
    "Příčná 12, 664 51 Šlapanice",
    "IČO 12345679 · DIČ CZ12345679",
    "Jana Dvořáková",
    "Místo dodání: Žďár nad Sázavou",
    "Terasové prkno modřín",
    "22 m²",
    "24 538,80 Kč",
    "Dodací lhůta 3 týdny.",
    "Strana 1 z 1",
  ])
    assert.ok(page.includes(expected), expected);
  for (const secret of ["TAJNÁ", "620", "220,00", "Nákup", "Marže"])
    assert.ok(!page.includes(secret), secret);
  assert.doesNotMatch(page, /ukázka|návrh|demo/i);

  const long = offerPdf({
    ...content,
    version: 2,
    customer: { name: "Nguyễn Thị Hằng 🙂 Щербак", email: "" },
    lines: Array.from({ length: 60 }, (_, index) => ({
      ...content.lines[0],
      name: `${index + 1}. ${"Velmi dlouhý název položky ".repeat(3)}`,
      price: "12.3456",
    })),
  });
  const pages = pdfPages(long);
  assert.ok(pages.length > 2);
  assert.deepEqual(brokenPdfReferences(long), []);
  pages.forEach((lines, index) => {
    assert.ok(lines.includes(`Strana ${index + 1} z ${pages.length}`));
    if (index < pages.length - 1) assert.ok(lines.includes("Položka"));
  });
  const all = pages.flat();
  assert.ok(all.includes("Nguyễn Thị Hằng Щербак"), "names in other scripts");
  assert.ok(all.includes("Revize 2"));
  assert.ok(all.includes("12,3456 Kč"));
  assert.ok(all.some((line) => line.startsWith("60. ")));
  assert.match(text(offerPdf(sampleOffer(companyProfile()))), /UKÁZKA/);
});

test("sending an offer answers the inquiry and starts the wait for the customer", () => {
  let state = run(saveCompanyProfile(company(), form), {
    kind: "approve-quote",
  });
  const step = (today: string) =>
    caseSteps(state, today).find((item) => item.id === "N-1001")!;
  assert.equal(step("2026-12-30").step, "Odeslat nabídku");
  assert.equal(step("2026-12-30").quoteDays, null);
  const sent = {
    version: 1,
    at: "2026-12-26T10:00:00.000Z",
    via: "mail" as const,
    to: "jana@example.invalid",
    body: "Dobrý den, posíláme nabídku.",
    file: { name: "Nabidka-N-1001.pdf", size: 70000 },
  };
  state = recordOffer(state, "N-1001", sent, "");
  assert.equal(offerStatus(state.quotes[0]), "Nabídka odeslána");
  assert.equal(step("2026-12-27").step, "Čeká na potvrzení zákazníka");
  assert.equal(step("2026-12-31").step, "Připomenout nabídku");
  assert.equal(step("2026-12-31").quoteDays, 5);
  assert.ok(isAnswered(state.mails[0]));
  assert.equal(state.mails[0].draft, sent.body);
  assert.deepEqual(attentionMails(state), []);
  assert.deepEqual(
    sentOffers(state, state.mails),
    [],
    "the conversation already shows it as the reply",
  );
  assert.equal(
    recordOffer(state, "N-1001", sent, ""),
    state,
    "one version is recorded once",
  );
  // The sent document keeps the details it left with.
  const renamed = saveCompanyProfile(state, { ...form, name: "Nová s.r.o." });
  assert.equal(
    offerContent(renamed, "N-1001", "").supplier.name,
    "Tesařství Zkouška s.r.o.",
  );
  // Records survive the database round trip through the extra fields.
  assert.deepEqual(
    fromBusinessRecords(toBusinessRecords(state)).quotes[0].offers,
    state.quotes[0].offers,
  );

  // A new version is a new offer: unsent again and allowed to leave once more.
  state = run(state, { kind: "revise" }, "2026-12-27T09:00:00.000Z");
  assert.equal(offerSent(state.quotes[0]), null);
  state = run(state, { kind: "approve-quote" }, "2026-12-27T10:00:00.000Z");
  assert.equal(step("2026-12-28").step, "Odeslat nabídku");
  state = recordOffer(
    state,
    "N-1001",
    { ...sent, version: 2, at: "2026-12-27T11:00:00.000Z" },
    "",
  );
  assert.equal(state.quotes[0].offers!.length, 2);
  assert.deepEqual(
    sentOffers(state, state.mails).map((offer) => offer.id),
    ["N-1001-2"],
    "a later offer is its own entry in the conversation",
  );
});

test("an offer handed over another way is noted without claiming an e-mail", () => {
  let state = run(company(), { kind: "approve-quote" });
  state = run(state, { kind: "offer-sent", version: 1 });
  assert.equal(offerSent(state.quotes[0])!.via, "manual");
  assert.match(state.quotes[0].events!.at(-1)!.text, /mimo aplikaci/);
  assert.equal(isAnswered(state.mails[0]), false);
  assert.deepEqual(sentOffers(state, state.mails), []);
  assert.deepEqual(attentionMails(state), [], "nobody waits for an answer");
  assert.equal(dashboardSummary(state).pending, 0);
  assert.throws(
    () => run(company(), { kind: "offer-sent", version: 1 }),
    /změnila/,
  );
  assert.throws(
    () =>
      applyCaseCommand(
        ensureDemoQuote(createDemoState(), "demo-mail-1").state,
        { kind: "offer-sent", quoteId: "N-1001", version: 1 },
      ),
    /Ukázková/,
  );
});

test("a silent customer is reminded five days after the last contact", () => {
  let state = run(saveCompanyProfile(company(), form), {
    kind: "approve-quote",
  });
  assert.throws(
    () => run(state, { kind: "offer-reminded", version: 1, reminder: 1 }),
    /změnila/,
    "nothing was sent yet",
  );
  state = recordOffer(
    state,
    "N-1001",
    { version: 1, at: "2026-12-10T09:00:00.000Z", via: "mail", to: "j@x.cz" },
    "",
  );
  const step = (value: DemoState, today: string) => {
    const found = caseSteps(value, today).find((item) => item.id === "N-1001")!;
    return [found.step, found.quoteDays];
  };
  const waits = "Čeká na potvrzení zákazníka",
    remind = "Připomenout nabídku";
  // The inquiry itself came later here, on 20 December, and counts as contact.
  assert.deepEqual(step(state, "2026-12-24"), [waits, 14]);
  assert.deepEqual(step(state, "2026-12-25"), [remind, 15]);
  // A message of the customer starts the silence again.
  const answered = demoSchema.parse({
    ...state,
    mails: [
      ...state.mails,
      {
        ...state.mails[0],
        id: `imap-${"c".repeat(40)}`,
        subject: "Re: Poptávka modřín 22 m²",
        receivedAt: "2026-12-23T09:00:00.000Z",
      },
    ],
  });
  assert.deepEqual(step(answered, "2026-12-25"), [waits, 15]);

  const text = (today: string) =>
    reminderMessage(
      offerContent(state, "N-1001", ""),
      state.quotes[0].offers![0].at,
      today,
    );
  assert.match(
    text("2026-12-25"),
    /^Dobrý den,\n\ndne 10\.\s12\.\s2026 jste od nás dostali cenovou nabídku N-1001 na 24\s538,80 Kč včetně DPH\./,
  );
  assert.match(text("2026-12-25"), /Nabídka platí do 23\.\s1\.\s2027\./);
  assert.match(text("2027-02-01"), /Nabídka platila do 23\.\s1\.\s2027/);

  // By phone: only a note, the waiting starts again and the total wait stays.
  state = run(
    state,
    { kind: "offer-reminded", version: 1, reminder: 1 },
    "2026-12-25T09:00:00.000Z",
  );
  assert.deepEqual(state.quotes[0].offers![0].reminders, [
    { at: "2026-12-25T09:00:00.000Z" },
  ]);
  assert.match(state.quotes[0].events!.at(-1)!.text, /mimo aplikaci/);
  assert.deepEqual(step(state, "2026-12-29"), [waits, 19]);
  assert.deepEqual(step(state, "2026-12-30"), [remind, 20]);
  assert.deepEqual(sentOffers(state, state.mails), []);
  assert.throws(
    () => run(state, { kind: "offer-reminded", version: 1, reminder: 1 }),
    /změnila/,
    "the same reminder is not counted twice",
  );
  // An e-mailed one is a message of the conversation.
  state = recordReminder(state, "N-1001", {
    version: 1,
    reminder: 2,
    at: "2026-12-30T09:00:00.000Z",
    to: "jana@example.invalid",
    body: "Vyhovuje vám nabídka?",
  });
  assert.deepEqual(sentOffers(state, state.mails), [
    {
      id: "N-1001-1-reminder-2",
      title: "Připomínka nabídky N-1001",
      at: "2026-12-30T09:00:00.000Z",
      body: "Vyhovuje vám nabídka?",
      file: "Nabidka-N-1001.pdf",
    },
  ]);
  assert.deepEqual(
    fromBusinessRecords(toBusinessRecords(state)).quotes[0].offers,
    state.quotes[0].offers,
  );
  state = run(state, { kind: "confirm" });
  assert.throws(
    () => run(state, { kind: "offer-reminded", version: 1, reminder: 3 }),
    /změnila/,
    "a confirmed order needs no reminder",
  );
});

test("the customer's name can be corrected until the first approval", () => {
  let state = run(company(), { kind: "customer", value: " Dvořáková s.r.o. " });
  assert.equal(state.quotes[0].customer, "Dvořáková s.r.o.");
  assert.throws(() => run(state, { kind: "customer", value: " " }));
  state = run(state, { kind: "approve-quote" });
  assert.throws(
    () => run(state, { kind: "customer", value: "Jiná" }),
    /uzamčená/,
  );
  state = run(state, { kind: "revise" });
  assert.throws(
    () => run(state, { kind: "customer", value: "Jiná" }),
    /před prvním schválením/,
  );
});

test("the server sends exactly the reviewed offer, once per version", async () => {
  const tenantId = "00000000-0000-4000-8000-0000000000a1";
  const key = randomBytes(32);
  let state = run(saveCompanyProfile(company(), form), {
    kind: "approve-quote",
  });
  let revision = 7,
    role: "owner" | "operator" | "viewer" = "operator",
    failure: Error | null = null,
    saveFails = false;
  const ledger: { id: number; mailId: string; hash: string; status: string }[] =
    [];
  const sent: {
    envelope: Record<string, unknown>;
    body: string;
    files: { name: string; content: Buffer }[];
  }[] = [];
  const deps = {
    key,
    persistence: {
      read: async () => ({
        status: 200,
        data: {
          tenantId,
          selectionVersion: 2,
          role,
          workspaceName: "Tesařství Zkouška",
          revision,
          state,
        },
      }),
      save: async (_revision: number, next: DemoState) => {
        if (saveFails) return { revision: null, error: true };
        state = demoSchema.parse(next);
        return { revision: ++revision, error: false };
      },
    },
    credentials: {
      read: async () => [
        {
          mailboxId: "mbx-1",
          imapHost: "imap.example.cz",
          imapPort: 993,
          smtpHost: "smtp.example.cz",
          smtpPort: 465,
          username: "poptavky",
          secret: sealMailSecret(key, tenantId, "mbx-1", "heslo"),
        },
      ],
      beginSend: async (
        _scope: unknown,
        input: { mailId: string; payloadHash: string },
      ) => {
        const active = ledger.find(
          (row) => row.mailId === input.mailId && row.status !== "failed",
        );
        if (active)
          return {
            status: active.status,
            id: active.id,
            sameContent: active.hash === input.payloadHash,
          };
        ledger.push({
          id: ledger.length + 1,
          mailId: input.mailId,
          hash: input.payloadHash,
          status: "sending",
        });
        return { status: "new", id: ledger.length };
      },
      completeSend: async (_scope: unknown, id: number, outcome: string) => {
        ledger[id - 1].status = outcome;
      },
      resolveSend: async (_scope: unknown, id: string, outcome: string) => {
        const row = ledger.find(
          (item) => item.mailId === id && item.status === "uncertain",
        );
        if (!row) throw new Error("nothing");
        row.status = outcome;
      },
    },
    sender: {
      send: async (
        settings: { password: string },
        envelope: Record<string, unknown>,
        body: string,
        files: { name: string; content: Buffer }[],
      ) => {
        assert.equal(settings.password, "heslo");
        if (failure) throw failure;
        sent.push({ envelope, body, files });
        return { messageId: "<m1@example.invalid>", raw: Buffer.from("raw") };
      },
    },
    reader: { appendSent: async () => true },
  } as unknown as Parameters<typeof handleMailCommand>[1];
  const post = async (command: unknown) => {
    const response = await handleMailCommand(
      new Request("https://app.example/api/mail", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://app.example",
          host: "app.example",
        },
        body: JSON.stringify({
          revision,
          command,
          scope: { tenantId, selectionVersion: 2 },
        }),
      }),
      deps,
    );
    return { status: response.status, ...(await response.json()) };
  };
  const reviewed = async (version = 1) => {
    const content = offerContent(state, "N-1001", "Tesařství Zkouška");
    return {
      kind: "mail-offer",
      quoteId: "N-1001",
      version,
      to: "jana@example.invalid",
      subject: "Re: Fwd:  Poptávka modřín 22 m²",
      body: "Dobrý den, nabídka je v příloze.",
      content: await offerFingerprint(content),
    };
  };
  const command = await reviewed();
  // Anything that differs from the approved offer stops before the mail server.
  for (const change of [
    { to: "nekdo@jiny.cz" },
    { subject: "Jiný předmět" },
    { version: 2 },
    { content: createHash("sha256").update("x").digest("hex") },
    { quoteId: "N-9999" },
  ])
    assert.equal((await post({ ...command, ...change })).status, 400);
  role = "viewer";
  assert.equal((await post(command)).status, 403);
  role = "operator";
  assert.equal(ledger.length, 0);

  // The server certainly refused: nothing is recorded and the person can try again.
  failure = new MailSendError("Server odmítl adresáta.", "failed");
  assert.match((await post(command)).error, /odmítl/);
  assert.equal(state.quotes[0].offers, undefined);
  // Unknown outcome: no blind retry, only the owner says what happened.
  failure = new MailSendError("Nevíme jistě.", "uncertain");
  assert.match((await post(command)).error, /Nevíme/);
  failure = null;
  assert.match((await post(command)).error, /potvrzený výsledek/);
  const resolve = {
    kind: "mail-offer-resolve",
    quoteId: "N-1001",
    version: 1,
    outcome: "failed",
  };
  assert.equal((await post(resolve)).status, 400, "operators cannot resolve");
  role = "owner";
  assert.equal((await post(resolve)).status, 200);
  assert.equal(sent.length, 0);

  // It leaves, but saving it fails: the repeated request records it without sending again.
  saveFails = true;
  assert.equal((await post(command)).status, 503);
  assert.equal(sent.length, 1);
  saveFails = false;
  assert.match(
    (await post({ ...command, body: "Jiný text" })).error,
    /jiným textem/,
  );
  const repeated = await post(command);
  assert.equal(repeated.status, 200);
  assert.equal(repeated.repeated, true);
  assert.equal(sent.length, 1);

  assert.deepEqual(sent[0].envelope, {
    mailboxId: "mbx-1",
    from: "poptavky@example.invalid",
    to: "jana@example.invalid",
    subject: "Re: Fwd:  Poptávka modřín 22 m²",
    inReplyTo: "<p1@example.invalid>",
    fromName: "Poptávky",
  });
  assert.equal(sent[0].files[0].name, "Nabidka-N-1001.pdf");
  assert.match(text(sent[0].files[0].content), /24 538,80 Kč/);
  assert.equal(
    ledger.at(-1)!.mailId,
    offerKey("N-1001", 1, state.quotes[0].approvedRevisions![0].approvedAt),
  );
  assert.match(ledger[0].mailId, /^notice-[0-9a-f]{40}$/);
  assert.equal(offerSent(state.quotes[0])!.to, "jana@example.invalid");
  assert.ok(isAnswered(state.mails[0]));
  assert.match((await post(command)).error, /už zákazníkovi odešla/);

  // A reminder brings the same document under its own key, each one at most once.
  const reminder = { ...command, body: "Vyhovuje vám nabídka?", reminder: 1 };
  assert.match((await post({ ...reminder, reminder: 2 })).error, /změnila/);
  assert.match(
    (await post({ ...reminder, content: "0".repeat(64) })).error,
    /změnila/,
  );
  failure = new MailSendError("Nevíme jistě.", "uncertain");
  assert.match((await post(reminder)).error, /Nevíme/);
  failure = null;
  assert.equal(
    (await post({ ...resolve, reminder: 1, outcome: "failed" })).status,
    200,
  );
  assert.equal(offerSent(state.quotes[0])!.reminders, undefined);
  assert.equal((await post(reminder)).status, 200);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].body, "Vyhovuje vám nabídka?");
  assert.deepEqual(
    [sent[1].files[0].name, text(sent[1].files[0].content)],
    [sent[0].files[0].name, text(sent[0].files[0].content)],
  );
  const { approvedAt } = state.quotes[0].approvedRevisions![0];
  assert.equal(ledger.at(-1)!.mailId, offerKey("N-1001", 1, approvedAt, 1));
  assert.notEqual(
    offerKey("N-1001", 1, approvedAt, 1),
    offerKey("N-1001", 1, approvedAt),
  );
  assert.deepEqual(
    offerSent(state.quotes[0])!.reminders!.map((item) => [item.to, item.body]),
    [["jana@example.invalid", "Vyhovuje vám nabídka?"]],
  );
  assert.match((await post(reminder)).error, /změnila/);
  assert.equal(sent.length, 2);

  // The next version is a new message under its own key.
  state = run(state, { kind: "revise" });
  state = run(state, { kind: "approve-quote" }, "2026-12-28T09:00:00.000Z");
  assert.equal((await post(await reviewed(2))).status, 200);
  assert.equal(sent.length, 3);
  assert.equal(sent[2].files[0].name, "Nabidka-N-1001-revize-2.pdf");
});
