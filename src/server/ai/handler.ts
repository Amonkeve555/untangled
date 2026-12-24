import type { DemoState } from "@/demo/schema";
import type { WorkspaceScope } from "@/domain/workspace-access";
import { readProposal } from "@/domain/quote-proposal";
import { sameOrigin } from "@/server/supabase/config";
import {
  fixtureMailIds,
  aiRequestSchema,
  aiStatus,
  callAiProvider,
  isLocalAiRequest,
  readAiConfig,
  type AiConfig,
} from "./provider";
const headers = { "Cache-Control": "no-store" };
let windowStart = 0,
  requests = 0;
export function takeDemoRateLimit(now = Date.now()) {
  if (now - windowStart >= 60_000) {
    windowStart = now;
    requests = 0;
  }
  return ++requests <= 6;
}
export type AiQuota = { allowed: true } | { allowed: false; reason: string };
/** Server-side access to the caller's authorized company for hosted AI. */
export interface HostedAiAccess {
  read(): Promise<{
    status: number;
    data: (WorkspaceScope & { state: DemoState }) | null;
  }>;
  takeQuota(scope: WorkspaceScope, task: "chat" | "reply"): Promise<AiQuota>;
}
async function readJsonBody(request: Request, limit = 8192) {
  const reader = request.body?.getReader();
  if (!reader) return { error: "Chybí zadání.", status: 400 } as const;
  let length = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const result = await reader.read();
    if (result.done) break;
    length += result.value.byteLength;
    if (length > limit) {
      await reader.cancel();
      return { error: "Zadání je příliš dlouhé.", status: 413 } as const;
    }
    chunks.push(result.value);
  }
  return { body: JSON.parse(Buffer.concat(chunks).toString("utf8")) };
}
async function handleHostedAi(
  request: Request,
  config: AiConfig,
  fetcher: typeof fetch,
  access: HostedAiAccess,
): Promise<Response> {
  const reply = (data: unknown, status = 200) =>
    Response.json(data, {
      status,
      headers: { "Cache-Control": "private, no-store" },
    });
  if (!sameOrigin(request))
    return reply({ error: "Neplatný původ požadavku." }, 403);
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return reply({ error: "Neplatný požadavek." }, 415);
  let input;
  try {
    const read = await readJsonBody(request);
    if ("error" in read) return reply({ error: read.error }, read.status);
    const parsed = aiRequestSchema.safeParse(read.body);
    if (!parsed.success) return reply({ error: "Zkontrolujte zadání." }, 400);
    input = parsed.data;
  } catch {
    return reply({ error: "Neplatný požadavek." }, 400);
  }
  const workspace = await access.read();
  if (!workspace.data)
    return reply(
      {
        error:
          workspace.status === 401
            ? "Přihlaste se znovu."
            : "Data firmy nelze načíst.",
      },
      workspace.status === 401 ? 401 : 503,
    );
  const { tenantId, selectionVersion, state } = workspace.data;
  if (
    input.task === "reply" &&
    !state.mails.some((mail) => mail.id === input.mailId)
  )
    return reply({ error: "Zpráva nebyla nalezena." }, 404);
  if (
    input.task === "quote" &&
    state.quotes.find((quote) => quote.id === input.quoteId)?.state !==
      "Koncept"
  )
    return reply({ error: "Kalkulace není rozpracovaná." }, 404);
  let quota: AiQuota;
  try {
    quota = await access.takeQuota(
      { tenantId, selectionVersion },
      // The database log knows two tasks; both read mail, so they share one name.
      input.task === "chat" ? "chat" : "reply",
    );
  } catch {
    return reply(
      { error: "Limit AI nelze ověřit. Obnovte stránku a zkuste to znovu." },
      503,
    );
  }
  if (!quota.allowed)
    return Response.json(
      {
        error:
          quota.reason === "day"
            ? "Firma dnes vyčerpala denní limit dotazů na AI. Zkuste to zítra."
            : "Příliš mnoho dotazů za sebou. Zkuste to za minutu.",
      },
      {
        status: 429,
        headers: { "Cache-Control": "private, no-store", "Retry-After": "60" },
      },
    );
  try {
    const answer = await callAiProvider(input, config, fetcher, state);
    return reply({
      ...(input.task === "quote"
        ? { proposal: readProposal(state, answer) }
        : { answer }),
      provider: config.provider,
    });
  } catch {
    return reply(
      {
        error:
          "AI služba teď neodpověděla. Zkuste to znovu; nic nebylo odesláno ani změněno.",
      },
      502,
    );
  }
}
export async function handleAi(
  request: Request,
  config: AiConfig = readAiConfig(),
  fetcher: typeof fetch = fetch,
  rateLimit = takeDemoRateLimit,
  hosted?: HostedAiAccess,
): Promise<Response> {
  if (request.method === "GET")
    return Response.json(aiStatus(config), { headers });
  if (config.mode === "hosted") {
    if (!config.enabled || !hosted)
      return Response.json(
        { error: "Živá AI není zapnutá." },
        { status: 403, headers },
      );
    return handleHostedAi(request, config, fetcher, hosted);
  }
  if (!config.enabled || !isLocalAiRequest(request))
    return Response.json(
      {
        error:
          "Živá AI je dostupná jen v místní ukázce s výslovně povoleným připojením.",
      },
      { status: 403, headers },
    );
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return Response.json(
      { error: "Neplatný požadavek." },
      { status: 400, headers },
    );
  const reader = request.body?.getReader();
  if (!reader)
    return Response.json({ error: "Chybí zadání." }, { status: 400, headers });
  let length = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      length += result.value.byteLength;
      if (length > 8192) {
        await reader.cancel();
        return Response.json(
          { error: "Zadání je příliš dlouhé." },
          { status: 413, headers },
        );
      }
      chunks.push(result.value);
    }
    const parsed = aiRequestSchema.safeParse(
      JSON.parse(Buffer.concat(chunks).toString("utf8")),
    );
    if (
      !parsed.success ||
      parsed.data.task === "quote" ||
      (parsed.data.task === "reply" &&
        !fixtureMailIds.includes(parsed.data.mailId))
    )
      return Response.json(
        { error: "Zkontrolujte zadání. Použijte pouze ukázková data." },
        { status: 400, headers },
      );
    if (!rateLimit())
      return Response.json(
        { error: "Byl dosažen limit ukázky. Zkuste to za minutu." },
        { status: 429, headers: { ...headers, "Retry-After": "60" } },
      );
    try {
      return Response.json(
        {
          answer: await callAiProvider(parsed.data, config, fetcher),
          provider: config.provider,
        },
        { headers },
      );
    } catch {
      return Response.json(
        {
          error:
            "AI služba není dostupná. Zkuste to později; nic nebylo odesláno zákazníkovi.",
        },
        { status: 502, headers },
      );
    }
  } catch {
    return Response.json(
      { error: "Neplatný požadavek." },
      { status: 400, headers },
    );
  }
}
