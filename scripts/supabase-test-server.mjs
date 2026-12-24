// Isolated fake auth/provider contract for browser tests. No real credentials or email.
import { createServer } from "node:http";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated;
  create schema auth; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $f$;
  create function auth.jwt() returns jsonb language sql stable as $f$ select '{}'::jsonb $f$;
  grant usage on schema public,auth to anon,authenticated;
  grant execute on function auth.uid(),auth.jwt() to anon,authenticated;
  insert into auth.users values ('00000000-0000-4000-8000-000000000001','tester@example.invalid',now()),('00000000-0000-4000-8000-000000000002','member@example.invalid',now());
`);
for (const name of [
  "20261212195436_business_hub_demo_workspaces.sql",
  "20261213125814_business_records.sql",
  "20261213193731_supply_records.sql",
  "20261213204118_delivery_records.sql",
  "20261214074617_mail_records.sql",
  "20261214074634_assistant_records.sql",
  "20261214082149_workspace_audit.sql",
  "20261214092228_team_access.sql",
  "20261214092441_team_selection_index.sql",
  "20261214125241_action_approvals.sql",
  "20261214125800_empty_workspaces.sql",
  "20261214125923_approval_fk_indexes.sql",
  "20261214142114_outbox_processing.sql",
  "20261214152952_private_documents.sql",
  "20261214161739_access_review_retention.sql",
  "20261214164940_catalog_additions.sql",
  "20261214173030_supplier_contacts.sql",
  "20261214183616_catalog_editing.sql",
  "20261214200116_quote_catalog_goods.sql",
  "20261215082901_stock_movements.sql",
  "20261215181819_ai_requests.sql",
  "20261216112457_mail_connections.sql",
  "20261216173205_mail_sending.sql",
  "20261216202843_workspace_changes.sql",
  "20261216214444_workspace_rows.sql",
  "20261223084142_delivery_notice_send.sql",
  "20261224224500_work_and_vat_rates.sql",
]) {
  await db.exec(
    await readFile(
      new URL(`../supabase/migrations/${name}`, import.meta.url),
      "utf8",
    ),
  );
}
let queue = Promise.resolve();
let failCompletionOnce = false;
let failReceiptOnce = false;
const id = "00000000-0000-4000-8000-000000000001";
const user = {
  id,
  aud: "authenticated",
  role: "authenticated",
  email: "tester@example.invalid",
  email_confirmed_at: new Date().toISOString(),
  app_metadata: {},
  user_metadata: {},
  identities: [],
  created_at: new Date().toISOString(),
};
const users = [
  user,
  {
    ...user,
    id: "00000000-0000-4000-8000-000000000002",
    email: "member@example.invalid",
  },
];
const tokens = users.map((u) =>
  [
    Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString(
      "base64url",
    ),
    Buffer.from(
      JSON.stringify({
        sub: u.id,
        exp: Math.floor(Date.now() / 1000) + 3600,
        role: "authenticated",
        email: u.email,
        is_anonymous: false,
      }),
    ).toString("base64url"),
    // Must be valid base64url: auth-js getClaims decodes it before falling back to getUser.
    Buffer.from("fixture-signature").toString("base64url"),
  ].join("."),
);
let recovery;
let passwordUpdated = false;
let recoverySession = false;
createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : {};
  const path = new URL(req.url, "http://127.0.0.1").pathname;
  const reply = (data, status = 200) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  };
  if (path === "/health") return reply({ ok: true });
  // Test-only loopback provider controls. This script is never a production route or a real account provider.
  if (path === "/__test/outbox" && req.method === "POST") {
    if (body.failCompletionOnce === true) failCompletionOnce = true;
    if (body.failReceiptOnce === true) failReceiptOnce = true;
    if (
      typeof body.proposalId === "string" &&
      /^[a-f0-9-]{36}$/.test(body.proposalId) &&
      body.expireLease === true
    ) {
      const task = queue.then(() =>
        db.query(
          "update public.bh_outbox_jobs set lease_expires_at=now()-interval '1 second' where proposal_id=$1 and status='running'",
          [body.proposalId],
        ),
      );
      queue = task.catch(() => {});
      await task;
    }
    return reply({ ok: true });
  }

  if (path === "/__test/recovery") {
    return reply({ link: recovery?.link, passwordUpdated, recoverySession });
  }
  if (path === "/auth/v1/recover" && req.method === "POST") {
    const redirect = new URL(req.url, "http://127.0.0.1").searchParams.get(
      "redirect_to",
    );
    if (
      redirect !== "http://127.0.0.1:3000/auth/recovery" ||
      body.code_challenge_method !== "s256" ||
      !body.code_challenge
    )
      return reply({ message: "Invalid recovery parameters" }, 500);
    if (body.email === user.email) {
      const code = randomUUID();
      recovery = {
        challenge: body.code_challenge,
        code,
        link: redirect + "?code=" + code,
      };
      passwordUpdated = false;
    }
    return reply({});
  }
  if (
    path === "/auth/v1/token" &&
    new URL(req.url, "http://127.0.0.1").searchParams.get("grant_type") ===
      "pkce"
  ) {
    if (
      !recovery ||
      body.auth_code !== recovery.code ||
      createHash("sha256")
        .update(body.code_verifier ?? "")
        .digest("base64url") !== recovery.challenge
    )
      return reply({ message: "Invalid or expired link" }, 400);
    recovery = undefined;
    recoverySession = true;
    return reply({
      access_token: tokens[0],
      refresh_token: "fixture-refresh-token",
      expires_in: 3600,
      token_type: "bearer",
      user,
    });
  }
  if (path === "/auth/v1/token") {
    const index = users.findIndex((u) => u.email === body.email);
    if (index < 0 || body.password !== "fixture-password-only")
      return reply(
        {
          error: "invalid_grant",
          error_description: "Invalid login credentials",
        },
        400,
      );
    return reply({
      access_token: tokens[index],
      refresh_token: "fixture-refresh-token",
      expires_in: 3600,
      token_type: "bearer",
      user: users[index],
    });
  }
  const index = tokens.findIndex(
    (t) => req.headers.authorization === `Bearer ${t}`,
  );
  if (index < 0) return reply({ message: "Unauthorized" }, 401);
  if (path === "/auth/v1/user" && req.method === "PUT") {
    if (
      !recoverySession ||
      index !== 0 ||
      body.password !== "fictional-new-password"
    )
      return reply({ message: "Invalid password" }, 422);
    passwordUpdated = true;
    return reply(user);
  }
  if (path === "/auth/v1/user") return reply(users[index]);
  if (path === "/auth/v1/logout") {
    recoverySession = false;
    return reply({});
  }
  const name = path.replace("/rest/v1/rpc/", "");
  const signatures = {
    get_team_workspace: "",
    team_context: "",
    get_business_workspace: "",
    get_supply_workspace: "",
    get_delivery_workspace: "",
    get_mail_workspace: "",
    get_assistant_workspace: "",
    list_workspace_audit: "$1::integer,$2::integer",
    migrate_assistant_workspace: "$1::integer,$2::jsonb",
    save_assistant_workspace: "$1::integer,$2::jsonb",
    reset_assistant_workspace: "$1::integer,$2::jsonb",
    migrate_mail_workspace: "$1::integer,$2::jsonb",
    save_mail_workspace: "$1::integer,$2::jsonb",
    reset_mail_workspace: "$1::integer,$2::jsonb",
    migrate_delivery_workspace: "$1::integer,$2::jsonb",
    save_delivery_workspace: "$1::integer,$2::jsonb",
    reset_delivery_workspace: "$1::integer,$2::jsonb",
    migrate_supply_workspace: "$1::integer,$2::jsonb",
    save_supply_workspace: "$1::integer,$2::jsonb",
    reset_supply_workspace: "$1::integer,$2::jsonb",
    get_demo_workspace: "",
    save_demo_workspace: "$1::integer,$2::jsonb",
    save_business_workspace: "$1::integer,$2::jsonb",
    migrate_business_workspace: "$1::integer,$2::jsonb",
    reset_business_workspace: "$1::integer,$2::jsonb",
  };
  const scopedKeys = {
    create_empty_workspace: [
      "expected_tenant",
      "expected_selection",
      "request_id",
      "workspace_name",
      "confirmed",
    ],
    get_action_proposal: ["expected_tenant", "expected_selection", "proposal"],
    list_documents: [
      "expected_tenant",
      "expected_selection",
      "order_filter",
      "before_id",
      "page_size",
    ],
    download_document: ["expected_tenant", "expected_selection", "document"],
    mutate_document: ["expected_tenant", "expected_selection", "command"],
    get_access_review: ["expected_tenant", "expected_selection"],
    manage_access_review: ["expected_tenant", "expected_selection", "command"],
    list_action_proposals: [
      "expected_tenant",
      "expected_selection",
      "before_id",
      "page_size",
    ],
    process_simulation_job: [
      "expected_tenant",
      "expected_selection",
      "command",
    ],
    mutate_action_proposal: [
      "expected_tenant",
      "expected_selection",
      "command",
    ],
    save_team_workspace: [
      "expected_tenant",
      "expected_selection",
      "expected_revision",
      "payload",
    ],
    save_team_workspace_changes: [
      "expected_tenant",
      "expected_selection",
      "expected_revision",
      "changes",
    ],
    save_team_workspace_rows: [
      "expected_tenant",
      "expected_selection",
      "expected_revision",
      "changes",
      "rows",
    ],
    migrate_team_workspace: [
      "expected_tenant",
      "expected_selection",
      "expected_revision",
      "payload",
    ],
    reset_team_workspace: [
      "expected_tenant",
      "expected_selection",
      "expected_revision",
      "payload",
    ],
    list_team_audit: [
      "expected_tenant",
      "expected_selection",
      "before_revision",
      "page_size",
    ],
    manage_team: [
      "expected_tenant",
      "expected_selection",
      "expected_team_revision",
      "command",
    ],
    switch_team: ["expected_tenant", "expected_selection", "target_tenant"],
    accept_team_invite: ["token_hash"],
    save_mail_credential: [
      "expected_tenant",
      "expected_selection",
      "mailbox",
      "settings",
    ],
    read_mail_credentials: ["expected_tenant", "expected_selection"],
    mail_connection_status: ["expected_tenant", "expected_selection"],
    record_mail_sync: ["expected_tenant", "expected_selection", "results"],
    delete_mail_credential: [
      "expected_tenant",
      "expected_selection",
      "mailbox",
    ],
    begin_mail_send: [
      "expected_tenant",
      "expected_selection",
      "mail",
      "mailbox",
      "payload_hash",
      "recipient",
      "subject",
    ],
    complete_mail_send: [
      "expected_tenant",
      "expected_selection",
      "send_id",
      "outcome",
      "provider_message_id",
      "error",
    ],
    resolve_mail_send: [
      "expected_tenant",
      "expected_selection",
      "mail",
      "outcome",
    ],
    list_mail_sends: ["expected_tenant", "expected_selection"],
  };
  if (scopedKeys[name])
    signatures[name] = scopedKeys[name].map((_, i) => `$${i + 1}`).join(",");
  if (!path.startsWith("/rest/v1/rpc/") || !Object.hasOwn(signatures, name))
    return reply({ error: "Not found" }, 404);
  if (
    name === "process_simulation_job" &&
    body.command?.operation === "complete" &&
    failCompletionOnce
  ) {
    failCompletionOnce = false;
    return reply({ message: "fixture interrupted completion" }, 503);
  }
  if (
    name === "process_simulation_job" &&
    body.command?.operation === "receipt" &&
    failReceiptOnce
  ) {
    failReceiptOnce = false;
    return reply({ message: "fixture uncertain receipt" }, 503);
  }
  const run = queue.then(() =>
    db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
        users[index].id,
      ]);
      await tx.exec("set local role authenticated");
      const args = scopedKeys[name]
        ? scopedKeys[name].map((k) =>
            [
              "payload",
              "command",
              "settings",
              "results",
              "changes",
              "rows",
            ].includes(k)
              ? JSON.stringify(body[k])
              : (body[k] ?? null),
          )
        : name === "list_workspace_audit"
          ? [body.before_revision ?? null, body.page_size ?? 25]
          : name.startsWith("get_") || name === "team_context"
            ? []
            : [
                body.expected_revision,
                JSON.stringify(body.payload ?? body.next_state),
              ];
      const result = await tx.query(
        `select public.${name}(${signatures[name]}) as result`,
        args,
      );
      return result.rows[0].result;
    }),
  );
  queue = run.catch(() => {});
  try {
    return reply(await run);
  } catch (error) {
    return reply({ message: error.message }, 400);
  }
}).listen(54329, "127.0.0.1");
