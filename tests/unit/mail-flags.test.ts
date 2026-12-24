import assert from "node:assert/strict";
import test from "node:test";
import { createDemoState } from "../../src/demo/schema";
import {
  isUnread,
  mailPriority,
  markMailRead,
  setMailPriority,
  todoMails,
  filterMails,
  activeFilterCount,
} from "../../src/domain/mail-flags";
import { replyEnvelope, connectMailbox } from "../../src/domain/mail-sync";

test("read and priority marks are per message and removable", () => {
  const base = createDemoState();
  const [a, b, c] = base.mails.map((mail) => mail.id);
  assert.ok(
    base.mails.every((mail) => !isUnread(mail)),
    "samples count as read",
  );
  let state = markMailRead(base, a, false);
  assert.ok(isUnread(state.mails[0]));
  state = markMailRead(state, a, true);
  assert.ok(!isUnread(state.mails[0]));
  state = setMailPriority(state, b, "low");
  state = setMailPriority(state, c, "high");
  state = setMailPriority(state, a, "normal");
  assert.deepEqual(
    todoMails(state.mails).map((mail) => mail.id),
    [c, a, b],
    "most urgent first",
  );
  state = setMailPriority(state, a, null);
  assert.equal(mailPriority(state.mails[0]), null);
  assert.ok(!("priority" in state.mails[0]));
  assert.equal(
    mailPriority({ ...state.mails[0], priority: "urgent" } as never),
    null,
    "unknown values are ignored",
  );
  assert.throws(() => markMailRead(state, "missing", true));
});

test("replies use Reply-To and thread on the stored Message-ID", () => {
  const { state, mailboxId } = connectMailbox(
    createDemoState(),
    { address: "poptavky@firma.cz", provider: "Gmail" },
    "mbx-1",
  );
  const connected = {
    ...state,
    mailboxes: state.mailboxes!.map((box) => ({
      ...box,
      connection: "connected" as const,
    })),
    mails: [
      ...state.mails,
      {
        ...state.mails[0],
        id: "imap-1",
        from: "Jana <jana@zakaznik.cz>",
        mailboxId,
        subject: "Poptávka",
        draft: "",
        sent: false,
        messageId: "<m1@zakaznik.cz>",
        replyTo: "obchod@zakaznik.cz",
      },
    ],
  };
  assert.deepEqual(replyEnvelope(connected, "imap-1"), {
    mailboxId,
    from: "poptavky@firma.cz",
    to: "obchod@zakaznik.cz",
    subject: "Re: Poptávka",
    inReplyTo: "<m1@zakaznik.cz>",
  });
});

test("real e-mail is an inquiry only when marked; samples keep the pipeline", async () => {
  const { pipelineRows, dashboardSummary } =
    await import("../../src/domain/dashboard");
  const { setMailInquiry, needsAttention } =
    await import("../../src/domain/mail-flags");
  const base = createDemoState();
  const sampleRows = pipelineRows(base).filter((row) => row.stage === 0).length;
  const real = {
    ...base.mails[0],
    id: "imap-q1",
    from: "dotaz@zakaznik.cz",
    draft: "",
    sent: false,
    read: false,
  };
  let state = { ...base, mails: [...base.mails, real] };
  assert.equal(
    pipelineRows(state).filter((row) => row.stage === 0).length,
    sampleRows,
    "a plain question is not an inquiry",
  );
  assert.ok(needsAttention(state.mails.at(-1)!), "unread needs attention");
  const pending = dashboardSummary(state).pending;
  state = markMailRead(state, "imap-q1", true);
  assert.equal(dashboardSummary(state).pending, pending - 1);
  state = setMailInquiry(state, "imap-q1", true);
  assert.equal(
    pipelineRows(state).filter((row) => row.stage === 0).length,
    sampleRows + 1,
  );
  assert.equal(dashboardSummary(state).pending, pending);
});

test("sender name and address are shown separately", async () => {
  const { senderParts } = await import("../../src/domain/mail-flags");
  assert.deepEqual(senderParts("Jana Nová <jana@zakaznik.cz>"), {
    name: "Jana Nová",
    address: "jana@zakaznik.cz",
  });
  assert.deepEqual(senderParts('"Firma, s.r.o." <obchod@firma.cz>'), {
    name: "Firma, s.r.o.",
    address: "obchod@firma.cz",
  });
  assert.deepEqual(senderParts("petr@zakaznik.cz"), {
    name: "petr@zakaznik.cz",
    address: "petr@zakaznik.cz",
  });
  assert.deepEqual(senderParts("Petr Novák"), {
    name: "Petr Novák",
    address: null,
  });
});

test("deleting keeps quoted messages and shifts positional quote links", async () => {
  const { deleteMail, deletedMailIds } =
    await import("../../src/domain/mail-sync");
  const base = createDemoState();
  const extra = (id: string) => ({
    ...base.mails[0],
    id,
    draft: "",
    sent: false,
  });
  const index = base.mails.length;
  const quote = (id: string, mail: number, mailId?: string) =>
    ({
      id,
      mail,
      ...(mailId ? { mailId } : {}),
    }) as unknown as (typeof base.quotes)[number];
  let state = {
    ...base,
    mails: [...base.mails, extra("imap-a"), extra("imap-b"), extra("imap-c")],
    quotes: [quote("Q-ID", index + 2, "imap-c"), quote("Q-POS", index + 1)],
  };
  assert.throws(() => deleteMail(state, "imap-c"), /kalkulace/);
  assert.throws(() => deleteMail(state, "imap-b"), /kalkulace/);
  state = deleteMail(state, "imap-a");
  assert.ok(!state.mails.some((mail) => mail.id === "imap-a"));
  const moved = state.quotes.find((quote) => quote.id === "Q-POS")!;
  assert.equal(
    state.mails[moved.mail].id,
    "imap-b",
    "link follows its message",
  );
  assert.deepEqual(deletedMailIds(state), ["imap-a"]);
});

test("list filters combine priority, read, handled and inquiry", () => {
  const base = createDemoState().mails[0];
  const mails = [
    { ...base, id: "imap-a", read: false, priority: "high", inquiry: true },
    {
      ...base,
      id: "imap-b",
      read: true,
      sent: true,
      sentAt: "2026-12-21T09:00:00.000Z",
    },
    { ...base, id: "imap-c", read: true, priority: "low", inquiry: false },
  ] as unknown as (typeof base)[];
  const ids = (filters: Parameters<typeof filterMails>[1]) =>
    filterMails(mails, filters).map((mail) => mail.id);
  assert.deepEqual(ids({}), ["imap-a", "imap-b", "imap-c"]);
  assert.deepEqual(ids({ priority: "high" }), ["imap-a"]);
  assert.deepEqual(ids({ priority: "none" }), ["imap-b"]);
  assert.deepEqual(ids({ read: "unread" }), ["imap-a"]);
  assert.deepEqual(ids({ handled: "done" }), ["imap-b"]);
  assert.deepEqual(ids({ inquiry: "no", read: "read" }), ["imap-b", "imap-c"]);
  assert.equal(activeFilterCount({ read: "all", inquiry: "yes" }), 1);
});

test("search finds subject or sender, without case or diacritics", () => {
  const base = createDemoState().mails[0];
  const mails = [
    {
      ...base,
      id: "imap-a",
      subject: "Poptávka modřín",
      from: "Jana <jana@x.cz>",
    },
    {
      ...base,
      id: "imap-b",
      subject: "Faktura",
      from: "Dřevo Smutný <info@smutny.cz>",
    },
  ] as unknown as (typeof base)[];
  const ids = (search: string) =>
    filterMails(mails, { search }).map((mail) => mail.id);
  assert.deepEqual(ids("modrin"), ["imap-a"]);
  assert.deepEqual(ids("SMUTNY"), ["imap-b"]);
  assert.deepEqual(ids("info@smutny"), ["imap-b"]);
  assert.deepEqual(ids("faktura drevo"), ["imap-b"]);
  assert.deepEqual(ids("  "), ["imap-a", "imap-b"]);
  assert.deepEqual(ids("nic"), []);
});
