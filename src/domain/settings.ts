import { z } from "zod";
import {
  createDemoState,
  createEmptyState,
  type DemoState,
} from "@/demo/schema";
import { hasSampleCatalog } from "@/demo/case-adapter";
// JSONB may reorder object keys; reviewed content must not depend on transport key order.
function canonicalJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, item]) => [key, canonicalJson(item)]),
    );
  return value;
}
/** Compare the reviewed demo snapshot, never an authorization token for external actions. */
export async function settingsSnapshotHash(state: DemoState) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(canonicalJson(state))),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
export const settingsCommandSchema = z
  .object({
    kind: z.literal("demo-reset"),
    acknowledged: z.literal(true),
    expected: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export type SettingsCommand = z.infer<typeof settingsCommandSchema>;
export async function applySettingsCommand(
  state: DemoState,
  input: SettingsCommand,
): Promise<DemoState> {
  const command = settingsCommandSchema.parse(input);
  if ((await settingsSnapshotHash(state)) !== command.expected)
    throw new Error(
      "Data se změnila. Zavřete potvrzení a zkontrolujte aktuální stav.",
    );
  // The sample goods cannot be deleted, so a catalog without them belongs to an own
  // company: it must come back empty, never filled with the sample company's records.
  if (hasSampleCatalog(state)) return createDemoState();
  // The company's own details and its logo are a setting, not work data.
  const { companyProfile } = state;
  const companyLogos = state.companyLogos?.filter(
    ({ id }) => id === companyProfile?.logoId,
  );
  return {
    ...createEmptyState(),
    ...(companyProfile && { companyProfile }),
    ...(companyLogos?.length && { companyLogos }),
  };
}
export const integrations = [
  {
    id: "mail",
    name: "Vlastní e-mailová schránka",
    category: "E-maily",
    description: "Seznam, Gmail, firemní hosting a další schránky přes IMAP.",
    detail:
      "Vlastník firmy připojí existující schránku pomocí hesla pro aplikace. Odpověď odejde, až ji potvrdíte. Do koše ve schránce přesuneme zprávu, jen když to sami zvolíte.",
    href: "/settings/mail",
    label: "Nastavit schránky",
  },
  {
    id: "mapy",
    name: "Mapy.com",
    category: "Rozvozy",
    description: "Výpočet kilometrů trasy rozvozu.",
    detail:
      "V Rozvozech spočítá kilometry od místa výjezdu, navrhne kratší pořadí zastávek a otevře trasu v Mapy.com. Pořadí určujete ručně, výsledek před uložením zkontrolujete. Klíč MAPY_API_KEY nastavuje správce na serveru.",
    href: "/deliveries",
    label: "Otevřít ruční plánování",
  },
  {
    id: "shoptet",
    name: "Shoptet",
    category: "Objednávky",
    description: "Budoucí propojení s e-shopem.",
    detail:
      "Objednávky, produkty ani zákazníky z e-shopu zatím nenačítáme. Před propojením bude potřeba dohodnout rozsah synchronizace.",
    href: "/cases",
    label: "Otevřít zakázky",
  },
  {
    id: "sb-complete",
    name: "SB Complete",
    category: "Sklad",
    description: "Budoucí návaznost na skladový systém.",
    detail:
      "Podporovaný způsob propojení je potřeba ověřit s dodavatelem systému. Zásoby vedete přímo v aplikaci, s jiným systémem se nesynchronizují.",
    href: "/inventory",
    label: "Otevřít sklad",
  },
  {
    id: "ai",
    name: "AI asistent",
    category: "Asistent",
    description: "Návrhy odpovědí a přehled o firmě.",
    detail:
      "Bez připojení odpovídá podle pravidel. Živou AI přes OpenRouter nebo kompatibilní službu zapíná správce na serveru. Asistent nic sám neschvaluje ani neposílá.",
    href: "/settings/ai",
    label: "Zobrazit stav AI připojení",
  },
] as const;
