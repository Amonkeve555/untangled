import { z } from "zod";
import { workspaceScopeSchema } from "@/domain/workspace-access";
import { demoSchema, type DemoState } from "@/demo/schema";
import { applyPatch, stateChecksum } from "@/demo/state-changes";
import { stateReply } from "@/server/demo/command-handler";
import { cloudEnabled, sameOrigin } from "@/server/supabase/config";
import { serverSupabase } from "@/server/supabase/client";
import { verifiedUser } from "@/server/supabase/verified-user";
import {
  readCloudWorkspace,
  saveCloudWorkspace,
} from "@/server/supabase/workspace";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers });
const fullInput = z
  .object({
    revision: z.number().int().nonnegative(),
    state: demoSchema,
    scope: workspaceScopeSchema,
  })
  .strict();
// A small change (e.g. one e-mail marked read) sends only the changed rows plus a
// checksum of the whole intended state; the server applies it to the stored data.
const patchInput = z
  .object({
    revision: z.number().int().nonnegative(),
    patch: z
      .object({
        set: z.record(z.string(), z.unknown()),
        rows: z.record(
          z.string(),
          z
            .object({
              key: z.enum(["id", "mail_id"]),
              order: z.array(z.string()),
              upsert: z.array(z.unknown()),
            })
            .strict(),
        ),
        removed: z.array(z.string()),
      })
      .strict(),
    checksum: z.string().regex(/^[0-9a-f]{64}$/),
    scope: workspaceScopeSchema,
  })
  .strict();
const input = z.union([fullInput, patchInput]);
export async function GET() {
  if (!cloudEnabled())
    return reply({ error: "Cloudové ukládání není zapnuté." }, 404);
  const result = await readCloudWorkspace();
  return result.data
    ? reply(result.data)
    : reply(
        {
          error:
            result.status === 401
              ? "Přihlaste se znovu."
              : "Data nelze načíst. Zkuste to znovu.",
        },
        result.status,
      );
}
export async function PUT(request: Request) {
  if (!cloudEnabled())
    return reply({ error: "Cloudové ukládání není zapnuté." }, 404);
  if (!sameOrigin(request))
    return reply({ error: "Neplatný původ požadavku." }, 403);
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return reply({ error: "Neplatný požadavek." }, 415);
  if (!(await verifiedUser(await serverSupabase())))
    return reply({ error: "Přihlaste se znovu." }, 401);
  const reader = request.body?.getReader();
  if (!reader) return reply({ error: "Chybí data." }, 400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > 512_000) {
        await reader.cancel();
        return reply({ error: "Data firmy jsou příliš velká." }, 413);
      }
      chunks.push(next.value);
    }
    const parsed = input.safeParse(
      JSON.parse(Buffer.concat(chunks).toString("utf8")),
    );
    if (!parsed.success)
      return reply({ error: "Data nejsou platná; změny nebyly uloženy." }, 400);
    let state: DemoState,
      base: DemoState | undefined,
      exact = true;
    if ("patch" in parsed.data) {
      const stored = await readCloudWorkspace();
      if (!stored.data)
        return reply(
          { error: "Data nelze načíst. Zkuste to znovu." },
          stored.status,
        );
      if (stored.data.revision !== parsed.data.revision)
        return reply(
          {
            error:
              "Data se změnila v jiném okně. Zkopírujte rozepsaný text a obnovte stránku.",
          },
          409,
        );
      base = stored.data.state;
      try {
        state = demoSchema.parse(applyPatch(base, parsed.data.patch));
      } catch {
        return reply(
          { error: "Data nejsou platná; změny nebyly uloženy." },
          400,
        );
      }
      // Same revision but a differently normalized copy in the browser (e.g. times the
      // database assigned): save anyway, but answer with the full state, not a patch.
      exact = (await stateChecksum(state)) === parsed.data.checksum;
    } else state = parsed.data.state;
    const saved = await saveCloudWorkspace(
      parsed.data.revision,
      state,
      parsed.data.scope,
      { base },
    );
    const { error } = saved;
    if (error)
      return reply(
        { error: "Data se nepodařilo uložit. Změny zůstávají na obrazovce." },
        503,
      );
    if (saved.revision === null)
      return reply(
        {
          error:
            "Data se změnila v jiném okně. Zkopírujte rozepsaný text a obnovte stránku.",
        },
        409,
      );
    return reply(
      exact
        ? await stateReply(request, state, saved.state ?? state, saved.revision)
        : { state: saved.state ?? state, revision: saved.revision },
    );
  } catch {
    return reply({ error: "Neplatný požadavek; změny nebyly uloženy." }, 400);
  }
}
