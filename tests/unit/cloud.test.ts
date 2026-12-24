import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { CloudStore } from "../../src/demo/cloud-store";
import { createDemoState } from "../../src/demo/schema";
import { sameOrigin, supabaseConfig } from "../../src/server/supabase/config";

test("cloud sessions require safe configuration and mutation origin", () => {
  assert.throws(() =>
    supabaseConfig({
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_secret_test",
    }),
  );
  assert.throws(() =>
    supabaseConfig({
      SUPABASE_URL: "http://remote.test",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    }),
  );
  assert.equal(
    sameOrigin(
      new Request("https://app.test/api/workspace", {
        headers: { origin: "https://evil.test" },
      }),
    ),
    false,
  );
  assert.equal(
    sameOrigin(new Request("https://app.test/api/workspace")),
    false,
  );
  assert.equal(
    sameOrigin(
      new Request("https://app.test/api/workspace", {
        headers: { origin: "https://app.test" },
      }),
    ),
    true,
  );
});

test("cloud store serializes edits, preserves latest state, and blocks further writes after conflicts", async () => {
  let revision = 0;
  let saved = createDemoState();
  let writes = 0;
  let conflict = false;
  const store = new CloudStore(async (_url, init) => {
    if (!init?.method)
      return Response.json({ tenantId: "tenant-a", revision, state: saved });
    writes++;
    if (conflict) return Response.json({}, { status: 409 });
    const body = JSON.parse(String(init.body));
    assert.equal(body.revision, revision);
    saved = body.state;
    return Response.json({ revision: ++revision });
  });
  await store.load();
  await Promise.all([
    store.update((state) => ({ ...state, km: 50 })),
    store.update((state) => ({ ...state, km: state.km + 10 })),
  ]);
  assert.equal(store.snapshot?.state.km, 60);
  assert.equal(revision, 2);
  conflict = true;
  assert.ok((await store.update((state) => ({ ...state, km: 100 }))).error);
  assert.equal(store.snapshot?.state.km, 60);
  await store.update((state) => ({ ...state, km: 200 }));
  assert.equal(
    writes,
    3,
    "No retry or overwrite after uncertain/conflicting save",
  );
});

test("a change refused before sending is reported without locking the workspace", async () => {
  let writes = 0;
  const store = new CloudStore(async (_url, init) => {
    if (!init?.method)
      return Response.json({
        tenantId: "tenant-a",
        revision: 0,
        state: createDemoState(),
      });
    return Response.json({ revision: ++writes });
  });
  await store.load();
  const refused = await store.update(() => {
    throw new Error("Odpověď už byla odeslána.");
  });
  assert.equal(refused.error, "Odpověď už byla odeslána.");
  const invalid = await store.update((state) => ({ ...state, km: -1 }));
  assert.equal(
    invalid.error,
    "Změnu nejde uložit, některý údaj není platný.",
    "validation details are never shown to the person",
  );
  assert.equal(store.error, null);
  assert.equal(writes, 0);
  const saved = await store.update((state) => ({ ...state, km: 70 }));
  assert.equal(saved.error, null);
  assert.equal(store.snapshot?.state.km, 70);
});

test("actual PostgreSQL RLS denies cross-tenant access, direct writes, revoked roles and stale saves", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $fn$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $fn$;
      create function auth.jwt() returns jsonb language sql stable as $fn$ select '{}'::jsonb $fn$;
      grant usage on schema public, auth to anon, authenticated;
      grant execute on function auth.uid(),auth.jwt() to anon, authenticated;
      insert into auth.users values ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
    `);
    await db.exec(
      await readFile(
        new URL(
          "../../supabase/migrations/20261212195436_business_hub_demo_workspaces.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    const login = async (id: string) => {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        id,
      ]);
      await db.exec("set role authenticated");
    };
    const first = "00000000-0000-4000-8000-000000000001";
    const second = "00000000-0000-4000-8000-000000000002";
    await login(first);
    const a = (
      await db.query<{ data: { tenantId: string; state: unknown } }>(
        "select public.get_demo_workspace() as data",
      )
    ).rows[0].data;
    assert.equal(
      (await db.query("select public.get_demo_workspace() as data")).rows
        .length,
      1,
    );
    await login(second);
    const b = (
      await db.query<{ data: { tenantId: string } }>(
        "select public.get_demo_workspace() as data",
      )
    ).rows[0].data;
    assert.notEqual(a.tenantId, b.tenantId);
    assert.equal(
      (
        await db.query(
          "select * from public.bh_demo_snapshots where tenant_id=$1",
          [a.tenantId],
        )
      ).rows.length,
      0,
    );
    assert.equal(
      (await db.query("select * from public.bh_tenants")).rows.length,
      1,
    );
    assert.equal(
      (await db.query("select * from public.bh_memberships")).rows.length,
      1,
    );
    await assert.rejects(
      db.exec("update public.bh_demo_snapshots set revision=99"),
      /permission denied/,
    );
    await assert.rejects(
      db.exec(
        "insert into public.bh_memberships values (gen_random_uuid(),auth.uid(),'owner')",
      ),
      /permission denied/,
    );
    await login(first);
    const state = JSON.stringify(a.state);
    assert.equal(
      (
        await db.query<{ result: number }>(
          "select public.save_demo_workspace(0,$1::jsonb) as result",
          [state],
        )
      ).rows[0].result,
      1,
    );
    assert.equal(
      (
        await db.query<{ result: number | null }>(
          "select public.save_demo_workspace(0,$1::jsonb) as result",
          [state],
        )
      ).rows[0].result,
      null,
    );
    await db.exec("reset role");
    await db.query(
      "update public.bh_memberships set role='viewer' where user_id=$1",
      [first],
    );
    await login(first);
    await assert.rejects(
      db.query("select public.save_demo_workspace(1,$1::jsonb)", [state]),
      /Write membership required/,
    );
    await db.exec("reset role");
    await db.query("delete from public.bh_memberships where user_id=$1", [
      first,
    ]);
    await login(first);
    await assert.rejects(
      db.exec("select public.get_demo_workspace()"),
      /Membership required/,
    );
    assert.equal(
      (await db.query("select * from public.bh_demo_snapshots")).rows.length,
      0,
    );
    await db.exec("reset role; set role anon");
    await assert.rejects(
      db.exec("select public.get_demo_workspace()"),
      /permission denied/,
    );
    await assert.rejects(
      db.exec("select * from public.bh_demo_snapshots"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});

test("mail commands reload and retry once after another window saved; reply sends never retry", async () => {
  let revision = 5;
  const posts: { kind: string; revision: number }[] = [];
  let loads = 0;
  const store = new CloudStore(async (url, init) => {
    if (!init?.method) {
      loads++;
      return Response.json({
        tenantId: "tenant-a",
        revision,
        state: createDemoState(),
      });
    }
    assert.equal(url, "/api/mail");
    const body = JSON.parse(String(init.body));
    posts.push({ kind: body.command.kind, revision: body.revision });
    if (body.revision !== revision) return Response.json({}, { status: 409 });
    return Response.json({ revision: ++revision, state: createDemoState() });
  });
  await store.load();
  // Another window saves: this one is now one revision behind.
  revision++;
  const deleted = await store.executeMail({
    kind: "mail-delete",
    mailId: "imap-x",
    trash: true,
  });
  assert.equal(deleted.error, null);
  assert.deepEqual(posts, [
    { kind: "mail-delete", revision: 5 },
    { kind: "mail-delete", revision: 6 },
  ]);
  assert.equal(loads, 2);
  assert.equal(store.snapshot?.revision, 7);
  // A reviewed reply is not resent on newer data.
  revision++;
  posts.length = 0;
  const sent = await store.executeMail({
    kind: "mail-send",
    mailId: "imap-x",
    to: "a@example.cz",
    subject: "Re: x",
    body: "Dobrý den",
  });
  assert.match(sent.error ?? "", /jiném okně/);
  assert.equal(posts.length, 1);
});

test("an edit after another window saved is applied to the newer data once", async () => {
  let revision = 3;
  let saved = createDemoState();
  const sent: number[] = [];
  const store = new CloudStore(async (_url, init) => {
    if (!init?.method)
      return Response.json({ tenantId: "tenant-a", revision, state: saved });
    const body = JSON.parse(String(init.body));
    sent.push(body.revision);
    if (body.revision !== revision) return Response.json({}, { status: 409 });
    saved = body.state;
    return Response.json({ revision: ++revision, state: saved });
  });
  await store.load();
  // Another window changes km and saves.
  saved = { ...saved, km: 77 };
  revision++;
  const result = await store.update((state) => ({ ...state, chat: [] }));
  assert.equal(result.error, null);
  assert.deepEqual(sent, [3, 4]);
  assert.equal(store.snapshot?.state.km, 77, "kept the other window's change");
  assert.equal(store.snapshot?.revision, 5);
  assert.equal(store.error, null);
});
