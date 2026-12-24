import type { DemoState } from "@/demo/schema";
import { missingCompanyDetails } from "./company";
import { inboxHref } from "./inbox";

/**
 * What an own company sets up first, in the order that gets it to its first offer. Every
 * step is ticked by the data itself; the card disappears when all are done or hidden.
 */
export function firstSteps(state: DemoState) {
  return [
    {
      title: "Vyplňte údaje firmy",
      note: "Tisknou se na nabídky a z adresy se počítá doprava.",
      href: "/settings/company",
      done: !missingCompanyDetails(state).length,
    },
    {
      title: "Připojte firemní e-mail",
      note: "Poptávky se načtou samy a odpovíte na ně přímo odsud.",
      href: "/settings/mail",
      done: !!state.mailboxes?.some((box) => box.connection === "connected"),
    },
    {
      title: "Přidejte zboží, práci a ceny",
      note: "Kalkulace z nich spočítá cenu i to, co chybí na skladě.",
      href: "/inventory",
      done: !!state.products?.length,
    },
    {
      title: "Spočítejte první nabídku",
      note: "Otevřete e-mail od zákazníka a dejte Vytvořit kalkulaci.",
      href: inboxHref(),
      done: state.quotes.length > 0,
    },
  ];
}
export const firstStepsVisible = (state: DemoState) =>
  !state.firstStepsHidden && firstSteps(state).some((step) => !step.done);
