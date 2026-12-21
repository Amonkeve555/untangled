import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { businessDb, firstActor, secondActor } from "../helpers/business-db";
import { TeamRepository } from "../../src/server/business/team-repository";
import {
  connectMailbox,
  disconnectMailbox,
  mergeFetchedMail,
  providerLabel,
  suggestImapHost,
  MAIL_BODY_LIMIT,
  gmailPrimaryOnly,
} from "../../src/domain/mail-sync";
import {
  openMailSecret,
  readMailKey,
  sealMailSecret,
} from "../../src/server/mail/secret";
import {
  normalizeMailHost,
  publicAddress,
  resolvePublicMailHost,
} from "../../src/server/mail/host";
import { htmlToText, stableMailId } from "../../src/server/mail/imap";
import {
  handleMailAttachment,
  handleMailCommand,
} from "../../src/server/mail/handler";
import { MailSendError } from "../../src/server/mail/smtp";
import { createDemoState } from "../../src/demo/schema";
import type { DemoState } from "../../src/demo/schema";

const T1 = "00000000-0000-4000-8000-0000000000a1";
const secret = (key: Buffer, tenant: string, mailbox: string) =>
  sealMailSecret(key, tenant, mailbox, "heslo-pro-aplikace");

test("mailbox passwords are sealed per company and mailbox", () => {
  const key = randomBytes(32);
  const sealed = sealMailSecret(key, T1, "m1", "tajné heslo");
  assert.match(sealed, /^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
  assert.ok(!sealed.includes("tajné"));
  assert.equal(openMailSecret(key, T1, "m1", sealed), "tajné heslo");
  assert.throws(() => openMailSecret(key, "t2", "m1", sealed));
  assert.throws(() => openMailSecret(key, T1, "m2", sealed));
  assert.throws(() => openMailSecret(randomBytes(32), T1, "m1", sealed));
  assert.equal(readMailKey({}), null);
  assert.equal(readMailKey({ BUSINESS_HUB_MAIL_SECRET_KEY: "short" }), null);
  assert.equal(
    readMailKey({
      BUSINESS_HUB_MAIL_SECRET_KEY: key.toString("base64"),
    })?.length,
    32,
  );
});

test("mail server names must be public DNS names", async () => {
  assert.equal(normalizeMailHost(" IMAP.Seznam.cz. "), "imap.seznam.cz");
  for (const bad of [
    "localhost",
    "127.0.0.1",
    "10.0.0.5",
    "[::1]",
    "mail.internal",
    "imap",
    "a b.cz",
    "router.local",
  ])
    assert.equal(normalizeMailHost(bad), null, bad);
  for (const ip of [
    "10.1.2.3",
    "127.0.0.1",
    "169.254.169.254",
    "172.20.0.1",
    "192.168.1.1",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "fd00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
  ])
    assert.equal(publicAddress(ip), false, ip);
  assert.equal(publicAddress("77.75.79.39"), true);
  assert.equal(publicAddress("2a02:598:2::1"), true);
  // A public name that resolves to an internal address (rebinding) is refused.
  await assert.rejects(
    resolvePublicMailHost("imap.example.cz", async () => [
      { address: "77.75.79.39", family: 4 },
      { address: "10.0.0.1", family: 4 },
    ]),
  );
  assert.deepEqual(
    await resolvePublicMailHost("imap.example.cz", async () => [
      { address: "77.75.79.39", family: 4 },
    ]),
    { host: "imap.example.cz", address: "77.75.79.39" },
  );
});

test("synchronized mail is appended once, clipped and keeps existing positions", () => {
  const base = createDemoState();
  const first = base.mails[0].id;
  const { state, mailboxId } = connectMailbox(
    base,
    { address: "poptavky@firma.cz", provider: providerLabel("imap.seznam.cz") },
    "mbx-1",
  );
  assert.equal(suggestImapHost("a@email.cz"), "imap.seznam.cz");
  assert.equal(suggestImapHost("a@firma.cz"), "imap.firma.cz");
  const fetched = [
    {
      id: stableMailId(mailboxId, "<b@x>", "1:2"),
      fromName: "Jana",
      fromAddress: "jana@zakaznik.cz",
      subject: "Poptávka",
      body: "x".repeat(MAIL_BODY_LIMIT + 50),
      receivedAt: "2026-12-16T09:00:00.000Z",
      attachmentCount: 1,
      messageId: "<b@x>",
      replyTo: "obchod@zakaznik.cz",
    },
    {
      id: stableMailId(mailboxId, "<a@x>", "1:1"),
      fromAddress: "petr@zakaznik.cz",
      subject: "",
      body: "<script>alert(1)</script>",
      receivedAt: "2026-12-15T09:00:00.000Z",
      attachmentCount: 0,
    },
  ];
  const once = mergeFetchedMail(state, mailboxId, fetched);
  assert.equal(once.added, 2);
  assert.equal(once.state.mails[0].id, first, "existing order unchanged");
  const added = once.state.mails.slice(-2);
  assert.equal(added[0].from, "petr@zakaznik.cz", "oldest first");
  assert.equal(added[0].subject, "(bez předmětu)");
  assert.equal(added[0].body, "<script>alert(1)</script>", "kept as text");
  assert.equal(added[1].from, "Jana <jana@zakaznik.cz>");
  assert.equal(added[1].body.length, MAIL_BODY_LIMIT);
  assert.equal(added[1].recipientAddress, "poptavky@firma.cz");
  assert.equal(added[1].mailboxId, mailboxId);
  assert.equal(added[1].draft, "");
  assert.equal((added[1] as { read?: boolean }).read, false, "new mail unread");
  assert.equal((added[1] as { messageId?: string }).messageId, "<b@x>");
  assert.equal(
    (added[1] as { replyTo?: string }).replyTo,
    "obchod@zakaznik.cz",
  );
  const twice = mergeFetchedMail(once.state, mailboxId, fetched);
  assert.equal(twice.added, 0);
  assert.equal(twice.state.mails.length, once.state.mails.length);
  // Reconnecting the same address reuses the mailbox.
  const again = connectMailbox(
    disconnectMailbox(once.state, mailboxId),
    { address: "Poptavky@firma.cz", provider: "Seznam" },
    "mbx-2",
  );
  assert.equal(again.mailboxId, mailboxId);
  assert.equal(again.state.mailboxes?.length, state.mailboxes?.length);
  assert.equal(
    stableMailId("m", "<a@x>", "1"),
    stableMailId("m", "<a@x>", "2"),
  );
  assert.notEqual(
    stableMailId("m", "<a@x>", "1"),
    stableMailId("n", "<a@x>", "1"),
  );
  assert.equal(
    htmlToText("<p>Dobrý den,</p><p>chci <b>20 m²</b> &amp; dopravu</p>"),
    "Dobrý den,\n chci 20 m² & dopravu",
  );
});

test("credentials are owner-managed, operator-readable, secret to viewers and other companies", async () => {
  const env = await businessDb();
  const { db, login, rpc } = env;
  const key = randomBytes(32);
  try {
    await login();
    const team = new TeamRepository(rpc);
    const w = await team.load();
    const scope = {
      tenantId: w.tenantId,
      selectionVersion: w.selectionVersion,
    };
    const q = (sql: string, args: unknown[] = []) => db.query(sql, args);
    const save = (mailbox: string, s = scope) =>
      q("select public.save_mail_credential($1,$2,$3,$4)", [
        s.tenantId,
        s.selectionVersion,
        mailbox,
        JSON.stringify({
          imapHost: "imap.seznam.cz",
          imapPort: 993,
          username: "poptavky@firma.cz",
          secret: secret(key, s.tenantId, mailbox),
        }),
      ]);
    // The mailbox must be connected in the company's records first.
    await assert.rejects(save("mbx-1"));
    const connected = connectMailbox(
      w.state as DemoState,
      { address: "poptavky@firma.cz", provider: "Seznam" },
      "mbx-1",
    );
    const saved = await team.save(w.revision, connected.state, scope);
    assert.equal(saved.error, false);
    assert.equal(saved.revision, w.revision + 1);
    await save("mbx-1");
    // Extra keys and other ports are refused.
    await assert.rejects(
      q("select public.save_mail_credential($1,$2,'mbx-1',$3)", [
        scope.tenantId,
        scope.selectionVersion,
        JSON.stringify({
          imapHost: "imap.seznam.cz",
          imapPort: 143,
          username: "u",
          secret: secret(key, scope.tenantId, "mbx-1"),
        }),
      ]),
    );
    await assert.rejects(
      q("select public.save_mail_credential($1,$2,'mbx-1',$3)", [
        scope.tenantId,
        scope.selectionVersion,
        JSON.stringify({
          imapHost: "x.cz",
          imapPort: 993,
          username: "u",
          secret: "plain",
          extra: 1,
        }),
      ]),
    );
    // Stale company selection is refused.
    await assert.rejects(
      q("select public.read_mail_credentials($1,$2)", [
        scope.tenantId,
        scope.selectionVersion + 1,
      ]),
    );
    const read = async (s = scope) =>
      (
        await db.query<{ r: { secret: string }[] }>(
          "select public.read_mail_credentials($1,$2) r",
          [s.tenantId, s.selectionVersion],
        )
      ).rows[0].r;
    const [row] = await read();
    assert.equal(
      openMailSecret(key, scope.tenantId, "mbx-1", row.secret),
      "heslo-pro-aplikace",
    );
    // No direct table access for the application role.
    await assert.rejects(
      q("select * from business_hub_private.mail_credentials"),
    );
    await q("select public.record_mail_sync($1,$2,$3)", [
      scope.tenantId,
      scope.selectionVersion,
      JSON.stringify([{ mailboxId: "mbx-1", error: "Server neodpovídá." }]),
    ]);
    const status = (
      await db.query<{ r: Record<string, unknown>[] }>(
        "select public.mail_connection_status($1,$2) r",
        [scope.tenantId, scope.selectionVersion],
      )
    ).rows[0].r;
    assert.equal(status[0].lastError, "Server neodpovídá.");
    assert.ok(!("secret" in status[0]));

    // Another company's member cannot read or overwrite these credentials.
    await login(secondActor);
    const other = await new TeamRepository(rpc).load();
    await assert.rejects(
      read({ tenantId: w.tenantId, selectionVersion: other.selectionVersion }),
    );
    await assert.rejects(
      save("mbx-1", {
        tenantId: w.tenantId,
        selectionVersion: other.selectionVersion,
      }),
    );
    assert.deepEqual(
      await read({
        tenantId: other.tenantId,
        selectionVersion: other.selectionVersion,
      }),
      [],
    );

    // Operator: may read for synchronization but not connect/disconnect. Viewer: status only.
    const joinAs = async (role: "operator" | "viewer") => {
      await db.exec("reset role");
      await q(
        "insert into public.bh_memberships(tenant_id,user_id,role) values($1,$2,$3) on conflict (tenant_id,user_id) do update set role=excluded.role",
        [w.tenantId, secondActor, role],
      );
      await q(
        "update public.bh_workspace_selections set tenant_id=$1,selection_version=selection_version+1 where user_id=$2",
        [w.tenantId, secondActor],
      );
      const v = (
        await db.query<{ selection_version: number }>(
          "select selection_version from public.bh_workspace_selections where user_id=$1",
          [secondActor],
        )
      ).rows[0].selection_version;
      await login(secondActor);
      return { tenantId: w.tenantId, selectionVersion: v };
    };
    const operator = await joinAs("operator");
    assert.equal((await read(operator)).length, 1);
    await assert.rejects(save("mbx-1", operator));
    await assert.rejects(
      q("select public.delete_mail_credential($1,$2,'mbx-1')", [
        operator.tenantId,
        operator.selectionVersion,
      ]),
    );
    const viewer = await joinAs("viewer");
    await assert.rejects(read(viewer));
    await q("select public.mail_connection_status($1,$2)", [
      viewer.tenantId,
      viewer.selectionVersion,
    ]);

    // A disconnected mailbox is no longer offered for synchronization; removing it deletes credentials.
    await login();
    const current = await team.load();
    const scope2 = {
      tenantId: current.tenantId,
      selectionVersion: current.selectionVersion,
    };
    const off = disconnectMailbox(current.state as DemoState, "mbx-1");
    const s2 = await team.save(current.revision, off, scope2);
    assert.equal(s2.error, false);
    assert.deepEqual(await read(scope2), []);
    const later = await team.load();
    const removed = {
      ...(later.state as DemoState),
      mailboxes: (later.state as DemoState).mailboxes?.filter(
        (b) => b.id !== "mbx-1",
      ),
    };
    assert.equal(
      (await team.save(later.revision, removed, scope2)).error,
      false,
    );
    await db.exec("reset role");
    assert.equal(
      (await db.query("select * from business_hub_private.mail_credentials"))
        .rows.length,
      0,
    );
  } finally {
    await db.close();
  }
});

test("mail commands: owner-only connect, verified login, sealed storage, deduplicated sync", async () => {
  const key = randomBytes(32);
  let state: DemoState = createDemoState();
  let revision = 4;
  let role: "owner" | "operator" | "viewer" = "owner";
  const stored = new Map<
    string,
    { secret: string; imapHost: string; username: string }
  >();
  const recorded: unknown[] = [];
  let verifyFails = false;
  let fetchCalls = 0;
  const syncOptions: (boolean | undefined)[] = [];
  let sendCalls = 0;
  let sendFails: unknown = null;
  const sends: { id: number; mailId: string; status: string; hash: string }[] =
    [];
  const trashed: string[] = [];
  const sentFileNames: string[] = [];
  const envelopes: Record<string, unknown>[] = [];
  let trashResult: "moved" | "missing" | "no-trash" = "moved";
  const deps = {
    key,
    persistence: {
      read: async () => ({
        status: 200,
        data: { tenantId: T1, selectionVersion: 2, role, revision, state },
      }),
      save: async (r: number, next: DemoState) => {
        if (r !== revision) return { revision: null, error: false };
        state = next;
        revision++;
        return { revision, error: false, state };
      },
    },
    credentials: {
      save: async (
        _s: unknown,
        id: string,
        settings: { secret: string; imapHost: string; username: string },
      ) => {
        stored.set(id, settings);
      },
      read: async () =>
        [...stored].map(([mailboxId, s]) => ({
          mailboxId,
          imapPort: 993,
          ...s,
        })),
      status: async () => [],
      recordSync: async (_s: unknown, results: unknown) => {
        recorded.push(results);
      },
      remove: async (_s: unknown, id: string) => {
        stored.delete(id);
      },
      beginSend: async (
        _s: unknown,
        input: { mailId: string; payloadHash: string },
      ) => {
        const active = sends.find(
          (x) => x.mailId === input.mailId && x.status !== "failed",
        );
        if (active)
          return {
            status: active.status,
            id: active.id,
            sameContent: active.hash === input.payloadHash,
          };
        const row = {
          id: sends.length + 1,
          mailId: input.mailId,
          status: "sending",
          hash: input.payloadHash,
        };
        sends.push(row);
        return { status: "new", id: row.id };
      },
      completeSend: async (_s: unknown, id: number, outcome: string) => {
        sends.find((x) => x.id === id)!.status = outcome;
      },
      resolveSend: async (_s: unknown, mailId: string, outcome: string) => {
        const row = sends.find(
          (x) => x.mailId === mailId && x.status === "uncertain",
        );
        if (!row) throw new Error("nothing");
        row.status = outcome;
        return { status: outcome };
      },
      listSends: async () => [],
    },
    sender: {
      verify: async () => {},
      send: async (
        _settings: unknown,
        envelope: unknown,
        _body: string,
        files: { name: string }[] = [],
      ) => {
        envelopes.push(envelope as Record<string, unknown>);
        sentFileNames.push(files.map((file) => file.name).join(","));
        sendCalls++;
        if (sendFails) throw sendFails;
        return { messageId: "<m@firma.cz>", raw: Buffer.from("raw") };
      },
    },
    reader: {
      appendSent: async () => true,
      verify: async (settings: { password: string }) => {
        assert.equal(settings.password, "app-heslo");
        if (verifyFails)
          throw Object.assign(new Error("x"), { authenticationFailed: true });
      },
      listAttachments: async () => [
        { part: "2", name: "nabidka.pdf", size: 1200, type: "application/pdf" },
      ],
      downloadAttachment: async (
        settings: { password: string },
        _mailboxId: string,
        _mailId: string,
        part: string,
      ) => {
        assert.equal(settings.password, "app-heslo");
        return part === "2"
          ? {
              name: "nabídka ceny.pdf",
              size: 3,
              stream: new Blob(["PDF"]).stream(),
            }
          : null;
      },
      moveConversationToTrash: async (
        _settings: unknown,
        _mailboxId: string,
        targets: { mailId: string }[],
      ) => ({ moved: targets.length, missing: 0 }),
      moveToTrash: async (
        settings: { password: string },
        _mailboxId: string,
        mailId: string,
        hint?: { messageId?: string; receivedAt?: string },
      ) => {
        assert.equal(settings.password, "app-heslo");
        // The stored received time is passed on so the server search stays small.
        assert.equal(hint?.receivedAt, "2026-12-16T08:00:00.000Z");
        trashed.push(mailId);
        return trashResult;
      },
      fetchRecent: async (
        settings: { password: string },
        mailboxId: string,
        known: Set<string>,
        options?: { gmailPrimaryOnly?: boolean },
      ) => {
        fetchCalls++;
        syncOptions.push(options?.gmailPrimaryOnly);
        assert.equal(
          settings.password,
          "app-heslo",
          "decrypted for the reader only",
        );
        return [
          {
            id: stableMailId(mailboxId, "<1@x>", "1"),
            fromAddress: "zakaznik@example.cz",
            subject: "Poptávka modřín",
            body: "Dobrý den",
            receivedAt: "2026-12-16T08:00:00.000Z",
            attachmentCount: 0,
          },
        ].filter((m) => !known.has(m.id));
      },
    },
  };
  const send = (
    command: unknown,
    rev = revision,
    files: { name: string; content: Buffer }[] = [],
  ) =>
    handleMailCommand(
      new Request("https://app.example/api/mail", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://app.example",
          host: "app.example",
        },
        body: JSON.stringify({
          revision: rev,
          command,
          scope: { tenantId: T1, selectionVersion: 2 },
        }),
      }),
      deps,
      files,
    );
  const connect = {
    kind: "mail-connect",
    address: "poptavky@firma.cz",
    imapHost: "imap.seznam.cz",
    smtpHost: "smtp.seznam.cz",
    smtpPort: 465,
    username: "poptavky@firma.cz",
    password: "app-heslo",
  };
  // Wrong password: nothing saved.
  verifyFails = true;
  let response = await send(connect);
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Přihlášení selhalo/);
  assert.equal(stored.size, 0);
  verifyFails = false;
  // Internal server names are rejected before any connection.
  response = await send({ ...connect, imapHost: "localhost" });
  assert.equal(response.status, 400);
  // Operators cannot connect.
  role = "operator";
  assert.equal((await send(connect)).status, 400);
  role = "owner";
  response = await send(connect);
  assert.equal(response.status, 200);
  const body = await response.json();
  const mailboxId = body.mailboxId as string;
  assert.ok(!JSON.stringify(body).includes("app-heslo"));
  assert.equal(
    state.mailboxes?.find((b) => b.id === mailboxId)?.connection,
    "connected",
  );
  const sealed = stored.get(mailboxId)!;
  assert.ok(!sealed.secret.includes("app-heslo"));
  assert.equal(openMailSecret(key, T1, mailboxId, sealed.secret), "app-heslo");
  // Stale revision is refused before talking to the mail server.
  assert.equal((await send({ kind: "mail-sync" }, revision - 1)).status, 409);
  assert.equal(fetchCalls, 0);
  // Operators can synchronize; second run adds nothing.
  role = "operator";
  const count = state.mails.length;
  response = await send({ kind: "mail-sync" });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).added, 1);
  assert.equal(state.mails.length, count + 1);
  const before = revision;
  response = await send({ kind: "mail-sync" });
  const unchanged = await response.json();
  assert.equal(unchanged.added, 0);
  assert.equal(state.mails.length, count + 1);
  // Nothing new: no save, so other open windows stay current.
  assert.equal(revision, before);
  assert.equal(unchanged.revision, before);
  assert.equal(recorded.length, 2);
  // Gmail "Primary only" is on by default; only the owner can change it.
  assert.deepEqual(syncOptions, [true, true]);
  assert.equal(
    (
      await send({
        kind: "mail-sync-settings",
        mailboxId,
        gmailPrimaryOnly: false,
      })
    ).status,
    400,
  );
  role = "owner";
  response = await send({
    kind: "mail-sync-settings",
    mailboxId,
    gmailPrimaryOnly: false,
  });
  assert.equal(response.status, 200);
  assert.equal(gmailPrimaryOnly(state, mailboxId), false);
  await send({ kind: "mail-sync" });
  assert.equal(syncOptions.at(-1), false);
  assert.equal(
    (
      await send({
        kind: "mail-sync-settings",
        mailboxId: "mbx-unknown",
        gmailPrimaryOnly: true,
      })
    ).status,
    400,
  );
  // Viewers cannot synchronize.
  role = "viewer";
  assert.equal((await send({ kind: "mail-sync" })).status, 403);
  // Sending a reply: bound to the reviewed recipient/subject/text, never twice.
  role = "operator";
  const incoming = state.mails.at(-1)!;
  const reviewed = {
    kind: "mail-send",
    mailId: incoming.id,
    to: "zakaznik@example.cz",
    subject: "Re: Poptávka modřín",
    body: "Dobrý den, posíláme nabídku.",
  };
  // The saved draft must equal the reviewed text.
  response = await send(reviewed);
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /změnil/);
  state = {
    ...state,
    mails: state.mails.map((m) =>
      m.id === incoming.id ? { ...m, draft: reviewed.body } : m,
    ),
  };
  // A different recipient is refused (recipient changes need a new review).
  response = await send({ ...reviewed, to: "jiny@example.cz" });
  assert.equal(response.status, 400);
  assert.equal(sendCalls, 0);
  // Known failure (server refused login): recorded as failed, may retry.
  sendFails = new MailSendError("Server odmítl přihlášení.", "failed");
  response = await send(reviewed);
  assert.equal(response.status, 400);
  assert.equal(sends[0].status, "failed");
  // Uncertain outcome blocks any further attempt until resolved.
  sendFails = new MailSendError("Nevíme jistě.", "uncertain");
  response = await send(reviewed);
  assert.equal(response.status, 400);
  assert.equal(sends[1].status, "uncertain");
  sendFails = null;
  response = await send(reviewed);
  assert.match((await response.json()).error, /nemá potvrzený výsledek/);
  assert.equal(sendCalls, 2);
  // Only the owner records the outcome after checking the Sent folder.
  assert.equal(
    (
      await send({
        kind: "mail-send-resolve",
        mailId: incoming.id,
        outcome: "failed",
      })
    ).status,
    400,
  );
  role = "owner";
  response = await send({
    kind: "mail-send-resolve",
    mailId: incoming.id,
    outcome: "failed",
  });
  assert.equal(response.status, 200);
  role = "operator";
  // Files must be exactly the ones listed in the reviewed command.
  const pdf = { name: "nabidka.pdf", content: Buffer.from("%PDF-1") };
  const withFile = {
    ...reviewed,
    attachments: [
      {
        name: pdf.name,
        size: pdf.content.length,
        sha256: createHash("sha256").update(pdf.content).digest("hex"),
      },
    ],
  };
  response = await send(withFile);
  assert.equal(response.status, 400, "listed but not uploaded");
  response = await send(reviewed, revision, [pdf]);
  assert.equal(response.status, 400, "uploaded but not reviewed");
  assert.equal(sendCalls, 2);
  response = await send(withFile, revision, [pdf]);
  assert.equal(response.status, 200);
  const sentBody = await response.json();
  assert.equal(sentBody.send, "sent");
  assert.equal(sendCalls, 3);
  assert.equal(sentFileNames.at(-1), "nabidka.pdf");
  assert.deepEqual(
    (
      state.mails.find((m) => m.id === incoming.id) as {
        sentAttachments?: unknown;
      }
    ).sentAttachments,
    [{ name: "nabidka.pdf", size: 6 }],
  );
  const answered = state.mails.find((m) => m.id === incoming.id)!;
  assert.equal(answered.sent, true);
  assert.equal(typeof (answered as { sentAt?: unknown }).sentAt, "string");
  // Attachments: listed from the stored metadata or the mailbox, downloaded as a file.
  const attachment = (query: string) =>
    handleMailAttachment(
      new Request(`https://app.example/api/mail/attachment?${query}`),
      deps,
    );
  response = await attachment(`mail=${incoming.id}`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).attachments[0].name, "nabidka.pdf");
  response = await attachment(`mail=${incoming.id}&part=2`);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "PDF");
  assert.equal(
    response.headers.get("content-type"),
    "application/octet-stream",
  );
  assert.match(
    response.headers.get("content-disposition")!,
    /^attachment; filename="nabidka ceny.pdf"; filename\*=UTF-8''nab%C3%ADdka%20ceny\.pdf$/,
  );
  assert.equal((await attachment(`mail=${incoming.id}&part=9`)).status, 404);
  assert.equal((await attachment(`mail=${incoming.id}&part=../x`)).status, 400);
  role = "viewer";
  assert.equal((await attachment(`mail=${incoming.id}`)).status, 403);
  role = "operator";
  // Repeating the request (e.g. after a lost response) never sends again.
  response = await send(withFile, revision, [pdf]);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).repeated, true);
  assert.equal(sendCalls, 3);
  // Viewers cannot send.
  role = "viewer";
  assert.equal((await send(reviewed)).status, 403);
  role = "owner";
  // Delivery notice: a new e-mail to the customer, reviewed text, once per term.
  role = "operator";
  state = {
    ...state,
    manualStops: [
      {
        id: "ms-notice",
        kind: "delivery",
        title: "Palety",
        place: "Brno, Hájecká 12",
        contact: "",
        phone: "",
        note: "",
        done: false,
      },
    ],
    deliveryRuns: [
      {
        id: "run-notice",
        date: "2026-12-22",
        name: "",
        km: 0,
        stops: ["ms-notice"],
        windows: { "ms-notice": { from: "08:00", to: "10:00" } },
      },
    ],
  };
  const notice = {
    kind: "mail-notice",
    runId: "run-notice",
    stopId: "ms-notice",
    mailboxId,
    to: "zakaznik@example.cz",
    subject: "Avízo dodání – Palety",
    body: "Dobrý den, přivezeme zítra mezi 8 a 10.",
  };
  const callsBefore = sendCalls;
  assert.equal((await send({ ...notice, runId: "run-missing" })).status, 400);
  assert.equal(
    (await send({ ...notice, mailboxId: "mbx-unknown" })).status,
    400,
  );
  response = await send(notice);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).send, "sent");
  assert.equal(sendCalls, callsBefore + 1);
  assert.deepEqual(envelopes.at(-1), {
    mailboxId,
    from: "poptavky@firma.cz",
    to: "zakaznik@example.cz",
    subject: "Avízo dodání – Palety",
    fromName: state.mailboxes!.find((b) => b.id === mailboxId)!.label,
  });
  const noticeRow = sends.at(-1)!;
  assert.match(noticeRow.mailId, /^notice-[0-9a-f]{40}$/);
  assert.equal(typeof state.deliveryRuns![0].notified?.["ms-notice"], "string");
  // The same notice again is recorded, not resent; another text is refused.
  response = await send(notice);
  assert.equal((await response.json()).repeated, true);
  response = await send({ ...notice, body: "Jiný text." });
  assert.match((await response.json()).error, /jiným textem/);
  assert.equal(sendCalls, callsBefore + 1);
  // A new time window is a new term: it may be announced again.
  state = {
    ...state,
    deliveryRuns: state.deliveryRuns!.map((run) => ({
      ...run,
      windows: { "ms-notice": { from: "12:00", to: "14:00" } },
    })),
  };
  sendFails = new MailSendError("Nevíme jistě.", "uncertain");
  response = await send(notice);
  assert.equal(response.status, 400);
  sendFails = null;
  assert.match(
    (await (await send(notice)).json()).error,
    /nemá potvrzený výsledek/,
  );
  // Only the owner resolves an uncertain notice.
  const resolveNotice = {
    kind: "mail-notice-resolve",
    runId: "run-notice",
    stopId: "ms-notice",
    outcome: "sent",
  };
  assert.equal((await send(resolveNotice)).status, 400);
  role = "viewer";
  assert.equal((await send(notice)).status, 403);
  role = "owner";
  assert.equal((await send(resolveNotice)).status, 200);
  assert.equal(sends.at(-1)!.status, "sent");
  state = { ...state, deliveryRuns: [], manualStops: [] };
  // Deleting: from the app only, then also to the server's Trash; never synced again.
  role = "operator";
  const sample = state.mails[0].id;
  assert.equal(
    (await send({ kind: "mail-delete", mailId: sample, trash: false })).status,
    400,
    "only synchronized messages",
  );
  trashResult = "no-trash";
  response = await send({
    kind: "mail-delete",
    mailId: incoming.id,
    trash: true,
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Koš/);
  assert.ok(
    state.mails.some((m) => m.id === incoming.id),
    "kept on failure",
  );
  trashResult = "moved";
  response = await send({
    kind: "mail-delete",
    mailId: incoming.id,
    trash: true,
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).trash, "moved");
  assert.deepEqual(trashed, [incoming.id, incoming.id]);
  assert.ok(!state.mails.some((m) => m.id === incoming.id));
  response = await send({ kind: "mail-sync" });
  assert.equal((await response.json()).added, 0, "deleted mail stays deleted");
  role = "viewer";
  assert.equal(
    (await send({ kind: "mail-delete", mailId: incoming.id, trash: false }))
      .status,
    403,
  );
  assert.equal(
    (
      await send({
        kind: "mail-delete-many",
        mailIds: [incoming.id],
        trash: true,
      })
    ).status,
    403,
    "viewers cannot bulk delete",
  );
  role = "operator";
  assert.equal(
    (await send({ kind: "mail-delete-many", mailIds: [sample], trash: false }))
      .status,
    400,
    "only synchronized messages",
  );
  // Disconnect (owner) removes the stored password but keeps messages.
  role = "owner";
  response = await send({ kind: "mail-disconnect", mailboxId });
  assert.equal(response.status, 200);
  assert.equal(stored.size, 0);
  assert.equal(state.mails.length, count);
  // Without the server key nothing can be connected.
  const noKey = await handleMailCommand(
    new Request("https://app.example/api/mail", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://app.example",
        host: "app.example",
      },
      body: JSON.stringify({
        revision,
        command: connect,
        scope: { tenantId: T1, selectionVersion: 2 },
      }),
    }),
    { ...deps, key: null },
  );
  assert.equal(noKey.status, 400);
});

test("send records: one reply per message, uncertain until an owner resolves, daily cap, roles", async () => {
  const { db, login, rpc } = await businessDb();
  const key = randomBytes(32);
  try {
    await login();
    const team = new TeamRepository(rpc);
    const w = await team.load();
    const scope = {
      tenantId: w.tenantId,
      selectionVersion: w.selectionVersion,
    };
    const connected = connectMailbox(
      w.state as DemoState,
      { address: "poptavky@firma.cz", provider: "Seznam" },
      "mbx-1",
    );
    const withMail = mergeFetchedMail(connected.state, "mbx-1", [
      {
        id: "imap-msg1",
        fromAddress: "zakaznik@example.cz",
        subject: "Poptávka",
        body: "Dobrý den",
        attachmentCount: 0,
      },
    ]).state;
    assert.equal((await team.save(w.revision, withMail, scope)).error, false);
    const q = <T>(sql: string, args: unknown[]) =>
      db.query<{ r: T }>(sql, args).then((r) => r.rows[0]?.r);
    const saveCred = (smtp: boolean) =>
      db.query("select public.save_mail_credential($1,$2,'mbx-1',$3)", [
        scope.tenantId,
        scope.selectionVersion,
        JSON.stringify({
          imapHost: "imap.seznam.cz",
          imapPort: 993,
          ...(smtp ? { smtpHost: "smtp.seznam.cz", smtpPort: 465 } : {}),
          username: "poptavky@firma.cz",
          secret: secret(key, scope.tenantId, "mbx-1"),
        }),
      ]);
    const hash = (n: string) => n.repeat(64);
    const begin = (h = hash("a"), mail = "imap-msg1", s = scope) =>
      q<{ status: string; id?: number; sameContent?: boolean }>(
        "select public.begin_mail_send($1,$2,$3,'mbx-1',$4,'zakaznik@example.cz','Re: Poptávka') r",
        [s.tenantId, s.selectionVersion, mail, h],
      );
    const complete = (id: number, outcome: string, s = scope) =>
      db.query("select public.complete_mail_send($1,$2,$3,$4,null,null)", [
        s.tenantId,
        s.selectionVersion,
        id,
        outcome,
      ]);
    // Without SMTP settings the mailbox cannot send.
    await saveCred(false);
    await assert.rejects(begin());
    await saveCred(true);
    // Unknown message or a message of another mailbox is refused.
    await assert.rejects(begin(hash("a"), "imap-unknown"));
    // Delivery notices need no received message, but only the exact key form.
    await assert.rejects(begin(hash("b"), "notice-short"));
    const noticeKey = `notice-${"c".repeat(40)}`;
    const notice = await begin(hash("b"), noticeKey);
    assert.equal(notice.status, "new");
    await complete(notice.id!, "sent");
    assert.deepEqual(await begin(hash("b"), noticeKey), {
      status: "sent",
      id: notice.id,
      sameContent: true,
    });
    const first = await begin();
    assert.equal(first.status, "new");
    // A second attempt while the first is in flight is not a new send.
    assert.deepEqual(await begin(), {
      status: "sending",
      id: first.id,
      sameContent: true,
    });
    await complete(first.id!, "failed");
    await assert.rejects(
      complete(first.id!, "sent"),
      "only pending sends complete",
    );
    const second = await begin();
    assert.equal(second.status, "new");
    await complete(second.id!, "uncertain");
    assert.equal((await begin()).status, "uncertain");
    // Stale in-flight claims become uncertain after two minutes.
    await db.exec("reset role");
    await db.query(
      "update business_hub_private.mail_sends set status='sending',created_at=clock_timestamp()-interval '5 minutes' where id=$1",
      [second.id],
    );
    await login();
    assert.equal((await begin()).status, "uncertain");
    // Operator cannot resolve; owner can.
    await db.exec("reset role");
    await db.query(
      "insert into public.bh_memberships(tenant_id,user_id,role) values($1,$2,'operator')",
      [w.tenantId, secondActor],
    );
    await db.query(
      "insert into public.bh_workspace_selections(user_id,tenant_id) values($1,$2) on conflict(user_id) do update set tenant_id=excluded.tenant_id,selection_version=bh_workspace_selections.selection_version+1",
      [secondActor, w.tenantId],
    );
    const opSel = (
      await db.query<{ v: number }>(
        "select selection_version v from public.bh_workspace_selections where user_id=$1",
        [secondActor],
      )
    ).rows[0].v;
    const op = { tenantId: w.tenantId, selectionVersion: opSel };
    await login(secondActor);
    await assert.rejects(
      db.query("select public.resolve_mail_send($1,$2,'imap-msg1','sent')", [
        op.tenantId,
        op.selectionVersion,
      ]),
    );
    await login();
    const resolved = await q<{ status: string }>(
      "select public.resolve_mail_send($1,$2,'imap-msg1','sent') r",
      [scope.tenantId, scope.selectionVersion],
    );
    assert.equal(resolved.status, "sent");
    // Sent: a different text is reported, never a new send.
    assert.deepEqual(await begin(hash("b")), {
      status: "sent",
      id: second.id,
      sameContent: false,
    });
    // The operator cannot complete someone else's send.
    await db.exec("reset role");
    await db.query("delete from business_hub_private.mail_sends");
    await login();
    const mine = await begin();
    await login(secondActor);
    await assert.rejects(complete(mine.id!, "sent", op));
    // Viewers and direct table access are refused.
    await assert.rejects(
      db.query("select * from business_hub_private.mail_sends"),
    );
    // Daily cap.
    await db.exec("reset role");
    await db.query("delete from business_hub_private.mail_sends");
    await db.query(
      "insert into business_hub_private.mail_sends(tenant_id,mail_id,mailbox_id,payload_hash,recipient,subject,status,actor_id) select $1,'m'||g,'mbx-1',$2,'a@b.cz','s','failed',$3 from generate_series(1,100) g",
      [w.tenantId, hash("c"), firstActor],
    );
    await login();
    assert.equal((await begin()).status, "limit");
    // History is listed without content.
    const list = await q<{ mailId: string }[]>(
      "select public.list_mail_sends($1,$2) r",
      [scope.tenantId, scope.selectionVersion],
    );
    assert.equal(list.length, 100);
    assert.ok(!JSON.stringify(list[0]).includes("payload"));
  } finally {
    await db.close();
  }
});
