import { demoSchema, type DemoState } from "@/demo/schema";
import { z } from "zod";
import { pragueDate } from "@/domain/delivery-runs";
import { counted } from "@/domain/czech";
import { dayCount } from "@/domain/next-step";
import { orderNet, ordersToInvoice } from "@/domain/billing";
import {
  attentionMails,
  caseSteps,
  formatMoney,
  operationsSummary,
  pipelineRows,
  sumNet,
} from "@/domain/dashboard";
import { beforeVat } from "@/domain/totals";
export const chatPrompts = [
  "Co dnes vyžaduje pozornost?",
  "Co mám objednat?",
  "Kdo čeká na odpověď?",
  "Jaké jsou rozvozy?",
];
/** Items the assistant names before it says how many more there are. */
const ANSWER_LIMIT = 3;
function listed(title: string, items: string[], empty: string) {
  if (!items.length) return `${title}: ${empty}.`;
  const rest = items.length - ANSWER_LIMIT;
  return [
    `${title}: ${items.length}`,
    ...items.slice(0, ANSWER_LIMIT).map((item) => `• ${item}`),
    ...(rest > 0 ? [`• a další: ${rest}`] : []),
  ].join("\n");
}
const mailItems = (state: DemoState, today: string) =>
  attentionMails(state, today).map((mail) => {
    const details = [
      ...(mail.count > 1
        ? [counted(mail.count, "zpráva", "zprávy", "zpráv")]
        : []),
      ...(mail.days ? [`čeká ${dayCount(mail.days)}`] : []),
    ];
    return `${mail.sender} – ${mail.subject}${details.length ? ` (${details.join(", ")})` : ""}`;
  });
function invoiceAnswer(state: DemoState) {
  const { orders, net, unpriced } = ordersToInvoice(state);
  const list = listed(
    "K fakturaci",
    orders.map((order) => {
      const value = orderNet(state, order);
      return `${order.name}, ${order.customer || "bez zákazníka"}${value === null ? "" : ` (${formatMoney(value)}${beforeVat(state)})`}`;
    }),
    "nic, všechno doručené je vyfakturované",
  );
  return orders.length
    ? `${list}\nCelkem ${formatMoney(net)}${beforeVat(state)}${unpriced ? `, bez zadané ceny: ${unpriced}` : ""}.`
    : list;
}
/** The dashboard's own lists in words, so both always say the same. */
function todayAnswer(state: DemoState, today: string) {
  const operations = operationsSummary(state, today);
  const { delivery, purchases } = operations;
  return [
    listed("Nevyřízené e-maily", mailItems(state, today), "žádné"),
    listed(
      "Zakázky čekající na váš krok",
      caseSteps(state, today)
        .filter((step) => !step.waiting || step.due?.tone === "late")
        .map(
          (step) =>
            `${step.step}: ${step.subject}, ${step.customer}${step.due ? ` (${step.due.label.toLocaleLowerCase("cs")})` : ""}`,
        ),
      "žádné",
    ),
    delivery.today.stops
      ? `Dnešní rozvoz: hotovo ${delivery.today.done} z ${delivery.today.stops}.`
      : "Dnešní rozvoz: žádný.",
    ...operations.warnings.map((warning) => `• Pozor, ${warning}`),
    `Pod minimem na skladě: ${operations.lowStock.join(", ") || "nic"}.`,
    `Nákupy ke schválení: ${purchases.proposed}.`,
  ].join("\n");
}
export function answerDemoQuestion(
  question: string,
  state: DemoState,
  today = pragueDate(),
) {
  const normalized = question.toLocaleLowerCase("cs");
  const includes = (...words: string[]) =>
    words.some((word) => normalized.includes(word));
  let a = "",
    tab = 0;
  if (includes("internet", "web", "online", "vyhledej"))
    a =
      "K internetu nemám přístup, odpovídám jen z dat v aplikaci. Zeptejte se na e-maily, zakázky, sklad, nákup nebo rozvozy.";
  else if (includes("sklad", "objednat", "zásob", "nákup", "dodavatel")) {
    a =
      "Nízké zásoby: " +
      (state.stock
        .filter((p) => p.qty < p.min)
        .map((p) => `${p.name} — doplnit ${p.min - p.qty} ${p.unit}`)
        .join("; ") || "žádné") +
      ". Nákupní návrhy: " +
      state.purchases.length +
      ".";
    tab = 3;
  } else if (includes("email", "e-mail", "odpově", "poptáv", "pošt")) {
    a = listed("Nevyřízené e-maily", mailItems(state, today), "žádné");
    tab = 1;
  } else if (includes("rozvoz", "doruč", "logistik", "tras")) {
    a =
      "Plánované zastávky: " +
      (state.route
        .map((i) => state.orders[i]?.place)
        .filter(Boolean)
        .join(", ") || "žádné") +
      ". Účtovaná vzdálenost: " +
      state.km +
      " km.";
    tab = 5;
  } else if (includes("faktur")) {
    a = invoiceAnswer(state);
    tab = 2;
  } else if (
    includes("zakáz", "nabíd", "marž", "kalkul", "obrat", "zákazník")
  ) {
    const rows = pipelineRows(state).filter((row) => row.stage < 6);
    a =
      "Aktivní případy: " +
      rows.length +
      `. Hodnota evidovaných kalkulací${beforeVat(state)}: ` +
      formatMoney(sumNet(rows)) +
      ".";
    tab = 11;
  } else if (includes("dnes", "pozornost", "přehled")) {
    a = todayAnswer(state, today);
  } else
    a =
      "Na tohle odpověď nemám. Odpovídám podle pevných pravidel, ne pomocí živé AI. Zkuste se zeptat na e-maily, zakázky, sklad, nákup nebo rozvozy.";
  return { q: question, a, tab };
}

const turnId = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/);
export const assistantCommandSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("assistant-ask"),
      requestId: turnId,
      question: z.string().trim().min(1).max(4000),
    })
    .strict(),
  z
    .object({
      kind: z.literal("assistant-clear"),
      expectedTurnIds: z.array(turnId),
    })
    .strict(),
]);
export type AssistantCommand = z.infer<typeof assistantCommandSchema>;
export function applyAssistantCommand(
  source: DemoState,
  input: AssistantCommand,
): DemoState {
  const state = demoSchema.parse(source),
    command = assistantCommandSchema.parse(input);
  if (command.kind === "assistant-clear") {
    if (!state.chat.length) return state;
    const ids = state.chat.map((turn) => turn.id);
    if (JSON.stringify(ids) !== JSON.stringify(command.expectedTurnIds))
      throw new Error("Konverzace se změnila. Zkontrolujte aktuální zprávy.");
    return { ...state, chat: [] };
  }
  const existing = state.chat.find((turn) => turn.id === command.requestId);
  if (existing) {
    if (existing.q !== command.question)
      throw new Error("Tento požadavek už patří jiné zprávě.");
    return state;
  }
  return demoSchema.parse({
    ...state,
    chat: [
      ...state.chat,
      { ...answerDemoQuestion(command.question, state), id: command.requestId },
    ],
  });
}
