import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import type { BusinessRpc } from "../../src/server/business/repository";
export const firstActor = "00000000-0000-4000-8000-000000000001";
export const secondActor = "00000000-0000-4000-8000-000000000002";
/** Minimal SQL surface shared by PGlite and a real PostgreSQL connection. */
export interface SqlDb {
  query<T = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ): Promise<{ rows: T[] }>;
  exec(text: string): Promise<unknown>;
}
export const workAndVatMigration = "20261224224500_work_and_vat_rates.sql";
export const migrationNames = [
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
  workAndVatMigration,
];
/** Supabase-like roles and auth stubs; role creation tolerates a shared cluster. */
export const authBootstrapSql = `do $r$ begin create role anon; exception when duplicate_object then null; end $r$;do $r$ begin create role authenticated; exception when duplicate_object then null; end $r$;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $f$;create function auth.jwt() returns jsonb language sql stable as $f$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $f$;grant usage on schema public,auth to anon,authenticated;grant execute on function auth.uid(),auth.jwt() to anon,authenticated;`;
export async function businessDb<D extends SqlDb = PGlite>(
  options: {
    emptyWorkspaces?: boolean;
    outboxProcessing?: boolean;
    /** False keeps the database as it was before 0.23.0. */
    workAndVat?: boolean;
  } = {},
  existing?: D,
) {
  const db = (existing ?? new PGlite()) as D;
  await db.exec(
    authBootstrapSql +
      `insert into auth.users values ('${firstActor}','owner@example.test',now()),('${secondActor}','member@example.test',now());`,
  );
  for (const name of migrationNames) {
    if (
      options.emptyWorkspaces === false &&
      (name === "20261214164940_catalog_additions.sql" ||
        name === "20261214173030_supplier_contacts.sql" ||
        name === "20261214183616_catalog_editing.sql" ||
        name === "20261214200116_quote_catalog_goods.sql" ||
        name === "20261215082901_stock_movements.sql" ||
        name === workAndVatMigration)
    )
      continue;
    if (options.workAndVat === false && name === workAndVatMigration) continue;
    if (
      options.outboxProcessing === false &&
      name === "20261214142114_outbox_processing.sql"
    )
      continue;
    if (
      options.emptyWorkspaces === false &&
      name === "20261214125800_empty_workspaces.sql"
    )
      continue;
    await db.exec(
      await readFile(
        new URL(`../../supabase/migrations/${name}`, import.meta.url),
        "utf8",
      ),
    );
  }
  return bindBusinessDb(db);
}

/** Login/RPC helpers over an already migrated database. */
export function bindBusinessDb<D extends SqlDb>(db: D) {
  const login = async (actor = firstActor, role = "authenticated") => {
    await db.exec("reset role");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims','{}',false)",
      [actor],
    );
    await db.exec(`set role ${role === "anon" ? "anon" : "authenticated"}`);
  };
  const rpc: BusinessRpc = async (name, args = {}) => {
    if (name === "create_empty_workspace") {
      try {
        const r = await db.query<{ data: unknown }>(
          "select public.create_empty_workspace($1,$2,$3,$4,$5) as data",
          [
            args.expected_tenant,
            args.expected_selection,
            args.request_id,
            args.workspace_name,
            args.confirmed,
          ],
        );
        return { data: r.rows[0].data, error: null };
      } catch (error) {
        return { data: null, error };
      }
    }
    if (["get_access_review", "manage_access_review"].includes(name)) {
      const keys =
        name === "get_access_review"
          ? ["expected_tenant", "expected_selection"]
          : ["expected_tenant", "expected_selection", "command"];
      try {
        const r = await db.query<{ data: unknown }>(
          `select public.${name}(${keys.map((_, i) => `$${i + 1}`).join(",")}) as data`,
          keys.map((k) =>
            k === "command" ? JSON.stringify(args[k]) : (args[k] ?? null),
          ),
        );
        return { data: r.rows[0].data, error: null };
      } catch (error) {
        return { data: null, error };
      }
    }
    if (
      ["list_documents", "download_document", "mutate_document"].includes(name)
    ) {
      const keys =
        name === "list_documents"
          ? [
              "expected_tenant",
              "expected_selection",
              "order_filter",
              "before_id",
              "page_size",
            ]
          : name === "download_document"
            ? ["expected_tenant", "expected_selection", "document"]
            : ["expected_tenant", "expected_selection", "command"];
      try {
        const r = await db.query<{ data: unknown }>(
          `select public.${name}(${keys.map((_, i) => `$${i + 1}`).join(",")}) as data`,
          keys.map((k) =>
            k === "command" ? JSON.stringify(args[k]) : (args[k] ?? null),
          ),
        );
        return { data: r.rows[0].data, error: null };
      } catch (error) {
        return { data: null, error };
      }
    }
    if (
      [
        "get_action_proposal",
        "list_action_proposals",
        "mutate_action_proposal",
        "process_simulation_job",
      ].includes(name)
    ) {
      const keys =
        name === "get_action_proposal"
          ? ["expected_tenant", "expected_selection", "proposal"]
          : name === "list_action_proposals"
            ? [
                "expected_tenant",
                "expected_selection",
                "before_id",
                "page_size",
              ]
            : ["expected_tenant", "expected_selection", "command"];
      try {
        const r = await db.query<{ data: unknown }>(
          `select public.${name}(${keys.map((_, i) => `$${i + 1}`).join(",")}) as data`,
          keys.map((k) =>
            k === "command" ? JSON.stringify(args[k]) : (args[k] ?? null),
          ),
        );
        return { data: r.rows[0].data, error: null };
      } catch (error) {
        return { data: null, error };
      }
    }
    if (
      [
        "save_team_workspace",
        "save_team_workspace_changes",
        "save_team_workspace_rows",
        "migrate_team_workspace",
        "reset_team_workspace",
        "list_team_audit",
        "switch_team",
        "manage_team",
        "accept_team_invite",
      ].includes(name)
    ) {
      const keys =
        name === "accept_team_invite"
          ? ["token_hash"]
          : name === "switch_team"
            ? ["expected_tenant", "expected_selection", "target_tenant"]
            : name === "manage_team"
              ? [
                  "expected_tenant",
                  "expected_selection",
                  "expected_team_revision",
                  "command",
                ]
              : name === "list_team_audit"
                ? [
                    "expected_tenant",
                    "expected_selection",
                    "before_revision",
                    "page_size",
                  ]
                : name === "save_team_workspace_rows"
                  ? [
                      "expected_tenant",
                      "expected_selection",
                      "expected_revision",
                      "changes",
                      "rows",
                    ]
                  : name === "save_team_workspace_changes"
                    ? [
                        "expected_tenant",
                        "expected_selection",
                        "expected_revision",
                        "changes",
                      ]
                    : [
                        "expected_tenant",
                        "expected_selection",
                        "expected_revision",
                        "payload",
                      ];
      try {
        const result = await db.query<{ data: unknown }>(
          `select public.${name}(${keys.map((_, i) => `$${i + 1}`).join(",")}) as data`,
          keys.map((k) =>
            ["payload", "command", "changes", "rows"].includes(k)
              ? JSON.stringify(args[k])
              : (args[k] ?? null),
          ),
        );
        return { data: result.rows[0].data, error: null };
      } catch (error) {
        return { data: null, error };
      }
    }
    const signatures: Record<string, string> = {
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
      migrate_business_workspace: "$1::integer,$2::jsonb",
      save_business_workspace: "$1::integer,$2::jsonb",
      reset_business_workspace: "$1::integer,$2::jsonb",
    };
    if (!Object.hasOwn(signatures, name))
      throw new Error("RPC not allowlisted");
    try {
      const result = await db.query<{ data: unknown }>(
        `select public.${name}(${signatures[name]}) as data`,
        name === "list_workspace_audit"
          ? [args.before_revision ?? null, args.page_size ?? 25]
          : name.startsWith("get_") || name === "team_context"
            ? []
            : [args.expected_revision, JSON.stringify(args.payload)],
      );
      return { data: result.rows[0].data, error: null };
    } catch (error) {
      return { data: null, error };
    }
  };
  return { db, login, rpc };
}
