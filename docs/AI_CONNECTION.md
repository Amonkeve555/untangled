# AI connection — hosted company AI (v0.12) and local development

## Hosted AI over company data — 2026-12-15

With `BUSINESS_HUB_STORAGE_MODE=supabase`, `BUSINESS_HUB_AI_HOSTED_ENABLED=true`, `BUSINESS_HUB_AI_API_KEY` and `BUSINESS_HUB_AI_MODEL` set in the server environment (Vercel project settings), `/api/ai` answers signed-in members of the selected company:

- **Assistant chat** (default AI mode on the hosted app; rules remain selectable) and **inbox reply suggestions** ("Navrhnout přes AI", any mail of the company).
- **Calculation lines from an e-mail** (0.18.0, "Navrhnout položky" in a draft calculation of a real inquiry): `task: "quote"` with the quotation ID. The model reads the new text of the conversation's messages (up to 8,000 characters, newest kept) and the names, units and IDs of up to 300 goods; it gets no prices, no addresses and no other company data. `readProposal` (`src/domain/quote-proposal.ts`) treats the answer as untrusted: only IDs from the company's catalogue and valid amounts become lines, one per product, everything else is listed as missing goods, a place or questions in plain text. The person checks the amounts and adds the lines with one `add-lines` case command, which takes prices from the catalogue. Quota is recorded as `reply`, because the database log accepts only `chat` and `reply`.
- Context for chat and replies is built server-side from the caller's authorized, tenant/selection-scoped workspace (`readCloudWorkspace`), never from the browser: quotes with lines, orders, stock, purchases, supplier names/focus, the latest 30 mails (bodies clipped), delivery counts, plus the last six conversation turns. Supplier contacts, private documents, approvals, mailbox account metadata and credentials are excluded. Context is capped at 24,000 characters (oldest records trimmed first).
- The system prompt treats mail/record content as data, not instructions; the model has no tools, no web, and cannot send, approve, order or change anything. Answers are rendered as text; reply suggestions still require explicit "Použít návrh" and the existing human approval.
- OpenRouter requests set `provider.data_collection: "deny"` so prompts are routed only to providers that do not store/train on them.
- Durable limits in the database (`public.take_ai_quota`, migration `ai_requests`): 10 requests per member per minute and 300 per company per day, serialized per company and rechecked against the current selection. `bh_ai_requests` stores metadata only (company, actor, task, time) and is owner-readable. Set a credit limit on the OpenRouter key as the billing backstop.
- Same-origin JSON POST, 8 KiB body, 2,000-character questions, 900 output tokens, 45-second provider timeout; provider errors return generic messages without bodies or credentials.
- Chat turns are saved through the existing workspace save (source label `api`, untrusted metadata). Viewers cannot ask in the assistant because the workspace is read-only for them.

Not included yet (later v0.12 work): web research, tool calls/retrieval beyond the snapshot context, streaming, per-company AI on/off switch, usage view in settings.

## Local development (fictional fixtures)


Implemented 2026-12-12 as an optional fictional-data development adapter. This is not the production AI/authorization milestone. Initial implementation used only fake providers. A developer-configured local connection was subsequently verified on 2026-12-12 with one successful real OpenRouter request using fictional data; no key or model value was recorded in documentation. Automated tests continue to use injected fake fetchers or browser route mocks.

## Configure locally

1. Copy `.env.example` to ignored `.env.local` locally. Never paste an API key into chat, source code, fixtures, or a browser form.
2. Set `BUSINESS_HUB_AI_DEMO_ENABLED=true`, `BUSINESS_HUB_AI_PROVIDER=openrouter`, `BUSINESS_HUB_AI_API_KEY` and `BUSINESS_HUB_AI_MODEL` using your provider account. Select a model currently available to that account; no model is assumed or chosen automatically.
3. For another Chat Completions-compatible service, use `BUSINESS_HUB_AI_PROVIDER=compatible` and set `BUSINESS_HUB_AI_BASE_URL` to its HTTPS API base (for example the service's `/v1` URL, without `/chat/completions`). This does not support arbitrary native provider protocols; those require an adapter.
4. Restart `npm run dev`. Open `/settings/ai` from Settings or the assistant/inbox's “Připojení AI” link. The test button performs a real, potentially billable request only when enabled.
5. In the global assistant explicitly switch from rules to API mode. In the inbox use “Navrhnout přes AI,” inspect the returned suggestion, then choose “Použít návrh” if appropriate. It remains an unapproved draft.

OpenRouter's documented Chat Completions endpoint accepts bearer authentication and a messages/model payload. The adapter follows that interface and uses a separate server-only provider configuration. [OpenRouter API reference](https://openrouter.ai/docs/api/reference/overview), [chat completion endpoint](https://openrouter.ai/docs/api/reference/chat-completion).

## Data and execution boundary

The server accepts only a question (chat) or an allowlisted fixture mail ID (reply generation). Provider context comes from the server's original fictional fixtures, not from browser storage, modified mail bodies, internal notes, or a real mailbox. The user's typed question is sent to the configured provider, so questions must also remain fictional and free of secrets. API chat is a single-question demo with fixture context; it does not yet send conversation history or perform authorized live-company retrieval.

The assistant UI labels API responses separately from rule-based simulation. AI output is rendered as text and cannot trigger tools, approve replies, send email, create supplier orders, or search the web. Applying a suggestion changes only a local draft; explicit simulated reply approval remains separate. Editing an approved draft invalidates its demo approval.

Limits: 2,000 question characters, 8 KiB request body, 600 requested output tokens, 15-second provider timeout, and six accepted requests per minute per development server process. Provider failures produce generic client errors without forwarding response bodies or credentials. Configure account-side spend controls too; these local limits are not a production billing guarantee.

The adapter uses only HTTPS endpoints configured by the developer, rejects redirects, and never accepts a client-supplied key, model, base URL, context, or tool list. Status responses expose readiness/provider only, never secrets.

## Hosted safety gate

Local live calls require development mode, the explicit `BUSINESS_HUB_AI_DEMO_ENABLED` flag, valid server configuration, a loopback request hostname and a same-origin JSON POST. In production the local flag has no effect; only the hosted mode above can enable AI. The hosted demo still supports local rule-based chat and preset drafts.

This guard is a convenience for local development, not authentication. Do not expose the development server through a public tunnel or remove the production gate to enable hosted AI. Hosted operation requires authenticated tenant-scoped requests, durable rate/spend controls, private-context policies, audit, retention decisions and payload-bound human approvals for consequential tools. See [deployment plan](DEPLOYMENT.md).
