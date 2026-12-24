import Decimal from "decimal.js";
import { z } from "zod";
import { demoSchema, type DemoState } from "@/demo/schema";
import {
  changeRoute,
  normalizeCaseState,
  orderHref,
  orderIsPlanned,
  pruneDeliveryRuns,
  setRouteOrderIds,
} from "@/demo/case-adapter";
import { applyCaseCommand, parseCaseNumber } from "./cases";
import {
  applyRunCommand,
  isRunCommand,
  runCommandSchema,
} from "./delivery-runs";
export const deliveriesHref = (id?: string) =>
  `/deliveries${id ? `?order=${encodeURIComponent(id)}` : ""}`;
export const deliverySignature = (order: DemoState["orders"][number]) =>
  JSON.stringify([
    order.id,
    order.name,
    order.customer,
    order.place,
    order.quoteId,
  ]);
export function deliveryRows(source: DemoState) {
  const state = normalizeCaseState(source);
  return state.orders.map((order) => {
    const quote = state.quotes.find((quote) => quote.id === order.quoteId);
    const problem = !order.place.trim()
      ? "Chybí místo dodání."
      : order.quoteId && (!quote || quote.state !== "Zakázka potvrzena")
        ? "Zdrojová zakázka není dostupná nebo potvrzená."
        : quote && order.place.trim() !== quote.place.trim()
          ? "Místo dodání se liší od nabídky; ověřte údaje zakázky."
          : null;
    return {
      order,
      id: order.id!,
      quote,
      problem,
      planned: orderIsPlanned(state, order.id!),
      href: orderHref(state, order.id!),
      canPlan: order.status === "Připraveno" && !problem,
    };
  });
}
export type DeliveryRow = ReturnType<typeof deliveryRows>[number];
export function parseDistance(raw: string) {
  try {
    return parseCaseNumber(raw);
  } catch {
    throw new Error(
      "Zadejte vzdálenost od 0 do 1 000 000 km, nejvýše se čtyřmi desetinnými místy.",
    );
  }
}
/** Price of a route; 20 Kč per kilometre belongs to the sample company. */
export function deliveryTotals(km: number | string, pricePerKm = 20) {
  const net = new Decimal(km)
    .times(pricePerKm)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const vat = net.times("0.21").toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  return {
    net: net.toFixed(2),
    vat: vat.toFixed(2),
    gross: net.plus(vat).toFixed(2),
  };
}
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/);
export const deliveryCommandSchema = z.discriminatedUnion("kind", [
  z
    .object({ kind: z.literal("delivery-distance"), value: z.string().max(30) })
    .strict(),
  z
    .object({
      kind: z.literal("delivery-reorder"),
      orderIds: z.array(id).max(500),
      expected: z.array(id).max(500),
    })
    .strict(),
  ...(
    [
      "delivery-add",
      "delivery-remove",
      "delivery-dispatch",
      "delivery-complete",
    ] as const
  ).map((kind) =>
    z
      .object({
        kind: z.literal(kind),
        orderId: id,
        expected: z.string().max(8000),
      })
      .strict(),
  ),
  ...runCommandSchema.options,
]);
export type DeliveryCommand = z.infer<typeof deliveryCommandSchema>;
export function applyDeliveryCommand(
  source: DemoState,
  input: DeliveryCommand,
  now = new Date().toISOString(),
): DemoState {
  return pruneDeliveryRuns(applyDeliveryChange(source, input, now));
}
function applyDeliveryChange(
  source: DemoState,
  input: DeliveryCommand,
  now: string,
): DemoState {
  const command = deliveryCommandSchema.parse(input);
  if (isRunCommand(command)) return applyRunCommand(source, command, now);
  const state = normalizeCaseState(source);
  if (command.kind === "delivery-distance") {
    state.km = parseDistance(command.value);
    return demoSchema.parse(state);
  }
  if (command.kind === "delivery-reorder") {
    const current = state.routeOrderIds!;
    if (
      new Set(command.orderIds).size !== command.orderIds.length ||
      command.orderIds.length !== current.length ||
      command.orderIds.some((id) => !current.includes(id))
    )
      throw new Error("Pořadí musí obsahovat stejné zastávky právě jednou.");
    if (JSON.stringify(current) === JSON.stringify(command.orderIds))
      return state;
    if (JSON.stringify(current) !== JSON.stringify(command.expected))
      throw new Error("Plán se změnil. Zkontrolujte aktuální zastávky.");
    if (
      current.some(
        (id) =>
          state.orders.find((order) => order.id === id)!.status === "V rozvozu",
      )
    )
      throw new Error("Během rozvozu nelze měnit pořadí zastávek.");
    setRouteOrderIds(state, command.orderIds);
    return demoSchema.parse(state);
  }
  const row = deliveryRows(state).find((row) => row.id === command.orderId);
  if (!row) throw new Error("Zakázka už není dostupná.");
  const order = state.orders.find((order) => order.id === command.orderId)!;
  if (deliverySignature(order) !== command.expected)
    throw new Error(
      "Údaje zakázky se změnily. Zkontrolujte aktuální místo dodání.",
    );
  if (command.kind === "delivery-remove") {
    if (!row.planned) return state;
    if (order.status === "V rozvozu")
      throw new Error("Probíhající rozvoz nelze odebrat z plánu.");
    changeRoute(state, order.id!, false);
    return demoSchema.parse(state);
  }
  if (command.kind === "delivery-add" && row.planned) return state;
  if (command.kind === "delivery-complete" && order.status === "Dokončeno")
    return state;
  if (command.kind === "delivery-dispatch" && order.status === "V rozvozu")
    return state;
  if (row.problem && command.kind !== "delivery-complete")
    throw new Error(row.problem);
  if (order.quoteId)
    return applyCaseCommand(
      state,
      {
        kind:
          command.kind === "delivery-add"
            ? "plan"
            : command.kind === "delivery-dispatch"
              ? "dispatch"
              : "deliver",
        quoteId: order.quoteId,
      },
      now,
    );
  const log = (text: string) => {
    order.deliveryEvents = [
      ...(order.deliveryEvents ?? []),
      {
        text,
        date: new Date(now).toLocaleString("cs-CZ", {
          timeZone: "Europe/Prague",
        }),
      },
    ];
  };
  if (command.kind === "delivery-add") {
    if (!row.canPlan)
      throw new Error(
        "Do plánu lze přidat pouze připravenou zakázku s místem dodání.",
      );
    changeRoute(state, order.id!, true);
    log("Přidáno do plánu rozvozu (demo)");
  } else if (command.kind === "delivery-dispatch") {
    if (order.status !== "Připraveno" || !row.planned)
      throw new Error("Nejprve připravte zakázku a přidejte ji do plánu.");
    order.status = "V rozvozu";
    log("Rozvoz zahájen (demo)");
  } else {
    if (order.status !== "V rozvozu")
      throw new Error("Nejprve zahajte rozvoz.");
    order.status = "Dokončeno";
    changeRoute(state, order.id!, false);
    log("Doručení potvrzeno (demo)");
  }
  return demoSchema.parse(state);
}
