import { test, expect, type Page } from "@playwright/test";
import { expectToday } from "../helpers/today";
import AxeBuilder from "@axe-core/playwright";
import { createDemoState } from "../../src/demo/schema";
import { ensureDemoQuote } from "../../src/domain/inbox";
import { applyCaseCommand } from "../../src/domain/cases";
const key = "businessHubV08Demo";
function seed() {
  let state = ensureDemoQuote(createDemoState(), "demo-mail-1").state;
  // Enough larch on stock so dispatch can issue the order's 22 m².
  state.stock[0].qty = 30;
  for (const kind of ["approve-quote", "confirm"] as const)
    state = applyCaseCommand(state, { kind, quoteId: "N-1001" });
  return applyCaseCommand(state, {
    kind: "ready",
    quoteId: "N-1001",
    acknowledged: true,
  });
}
async function open(page: Page, state = seed()) {
  await page.goto("/");
  await page.evaluate(
    ({ key, state }) => localStorage.setItem(key, JSON.stringify(state)),
    { key, state },
  );
  await page.goto("/deliveries");
  await expect(
    page.getByRole("heading", { name: "Rozvozy v jasném pořadí" }),
  ).toBeVisible();
}

for (const [width, height] of [
  [1440, 900],
  [1024, 768],
  [768, 1024],
  [390, 844],
]) {
  test(`deliveries visual, keyboard and accessibility ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.mouse.move(0, 0);
    if (process.env.DELIVERY_VISUAL_CAPTURE === "1")
      await page.screenshot({
        path: `tests/baseline/deliveries/${width}.png`,
        fullPage: true,
        animations: "disabled",
      });
    else
      await expect(page).toHaveScreenshot(["deliveries", `${width}.png`], {
        fullPage: true,
      });
    await page.getByRole("button", { name: "+ Nová trasa" }).click();
    await expect(page.locator(".delivery-run-tab")).toHaveCount(1);
    await page.getByLabel("Vzdálenost trasy (km)").focus();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type("12,5");
    await expect(
      page.getByRole("button", { name: "Zahájit rozvoz (demo)" }).first(),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: "Uložit vzdálenost", exact: true })
      .click();
    await expect(page.locator(".delivery-notice")).toHaveText(
      "Plán rozvozu uložen.",
    );
    await page.getByRole("button", { name: "✦ AI asistent" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
  });
}
test("add/reorder stops, dispatch and delivery stay consistent with case, dashboard and pipeline", async ({
  page,
}) => {
  await open(page);
  await page
    .getByRole("button", { name: "Zařadit do plánu Petr Novák", exact: true })
    .click();
  await expect(page.locator(".delivery-plan .delivery-stop")).toHaveCount(3);
  await page.getByRole("button", { name: "+ Nová trasa" }).click();
  const runStops = page.locator(".delivery-run-detail .delivery-stop");
  for (let count = 1; count <= 3; count++) {
    await page
      .getByRole("combobox", { name: "Zařadit do trasy" })
      .first()
      .selectOption({ index: 1 });
    await expect(runStops).toHaveCount(count);
  }
  await expect(page.locator(".delivery-plan .delivery-stop")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Posunout zastávku 1 dolů", exact: true })
    .click();
  await expect(runStops.first()).toContainText("Pozořice");
  // Shortest-order proposal (Mapy.com mocked): shown first, applied on click.
  await page.route("**/api/maps/optimize", (route) =>
    route.fulfill({
      json: {
        order: [2, 1, 0],
        km: 41.2,
        minutes: 55,
        savedMinutes: 9,
        roundTrip: true,
      },
    }),
  );
  const who = async (index: number) =>
    (await runStops.nth(index).getAttribute("aria-label"))!.replace(
      /^Zastávka \d+: /,
      "",
    );
  const [first, last] = [await who(0), await who(2)];
  await page.getByRole("button", { name: "Seřadit nejkratší trasu" }).click();
  await expect(page.getByText("ušetří asi 9 min")).toBeVisible();
  await page.getByRole("button", { name: "Použít toto pořadí" }).click();
  await expect(runStops.first()).toHaveAttribute(
    "aria-label",
    `Zastávka 1: ${last}`,
  );
  await expect(runStops.last()).toHaveAttribute(
    "aria-label",
    `Zastávka 3: ${first}`,
  );
  await page.getByRole("button", { name: "Seřadit nejkratší trasu" }).click();
  await page.getByRole("button", { name: "Použít toto pořadí" }).click();
  await expect(runStops.first()).toContainText("Pozořice");
  // Driver sheet: same order, goods from the quote, navigation links, no a11y issues.
  await page.getByRole("link", { name: "Podklad pro řidiče" }).click();
  await expect(page).toHaveURL(/\/deliveries\?sheet=run-/);
  const sheetStops = page.locator(".driver-sheet-stops > li");
  await expect(sheetStops).toHaveCount(3);
  await expect(sheetStops.first()).toContainText("Pozořice");
  await expect(
    page.getByRole("link", { name: "Navigovat ↗" }).first(),
  ).toHaveAttribute("href", /^https:\/\/mapy\.com\/fnc\/v1\/search\?query=/);
  await expect(page.locator(".driver-sheet-goods li").first()).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("aside")).toBeHidden();
  await expect(page.locator(".driver-sheet-sign").first()).toBeVisible();
  await page.emulateMedia({ media: "screen" });
  await page.getByRole("link", { name: "← Zpět na plán rozvozů" }).click();
  await expect(runStops).toHaveCount(3);
  // Time window and customer notice (opened in the person's own mail program).
  const firstStop = runStops.first();
  await firstStop.getByLabel("Čas doručení od").fill("9");
  await firstStop.getByLabel("Čas doručení do").fill("11");
  await firstStop.getByLabel("Čas doručení do").press("Enter");
  await expect(firstStop.getByLabel("Čas doručení od")).toHaveValue("9:00");
  await firstStop.getByRole("button", { name: "Avízo zákazníkovi" }).click();
  await expect(firstStop.getByLabel("Text avíza")).toHaveValue(
    /mezi 9:00 a 11:00/,
  );
  await expect(
    firstStop.getByRole("link", { name: "Otevřít v e-mailu" }),
  ).toHaveAttribute("href", /^mailto:/);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await firstStop
    .getByRole("button", { name: "Označit jako avizované" })
    .click();
  await expect(firstStop).toContainText("Avizováno");
  const stop = runStops.filter({
    has: page.getByRole("link", { name: "Zakázka N-1001 ↗", exact: true }),
  });
  await stop
    .getByRole("button", { name: "Zahájit rozvoz (demo)", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Posunout zastávku 1 dolů", exact: true }),
  ).toBeDisabled();
  await stop
    .getByRole("button", { name: "Potvrdit doručení (demo)", exact: true })
    .click();
  // The delivered stop stays in its route as history.
  await expect(stop).toContainText("Dokončeno");
  await expect(runStops).toHaveCount(3);
  // Proof of delivery and the printable delivery note.
  await stop.getByRole("button", { name: "Doplnit potvrzení" }).click();
  await stop.getByLabel("Převzal(a)").fill("Petr Novák");
  await stop.getByLabel("Poznámka").fill("Složeno u garáže");
  await stop.getByRole("button", { name: "Uložit potvrzení" }).click();
  await expect(stop).toContainText("Převzal(a): Petr Novák");
  await expect(stop).toContainText("Složeno u garáže");
  await stop.getByRole("link", { name: "Dodací list" }).click();
  await expect(page).toHaveURL(/\/deliveries\?note=order-N-1001/);
  await expect(
    page.locator(".delivery-note-goods tbody tr").first(),
  ).toBeVisible();
  await expect(page.locator("#view")).toContainText("Petr Novák");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole("link", { name: "← Zpět na plán rozvozů" }).click();
  await expect(runStops).toHaveCount(3);
  await page.reload();
  const state = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("businessHubV08Demo")!),
  );
  expect(state.routeOrderIds).not.toContain("order-N-1001");
  expect(
    state.orders.find(
      (order: { quoteId: string }) => order.quoteId === "N-1001",
    ).status,
  ).toBe("Dokončeno");
  await page.goto("/cases/N-1001?section=delivery");
  await expect(page.locator("#view")).toContainText("Dokončeno");
  await page.getByRole("link", { name: "Otevřít plán rozvozů ↗" }).click();
  await expect(page).toHaveURL(/\/deliveries\?order=order-N-1001/);
  await page.getByRole("link", { name: "Přehled", exact: true }).click();
  await expectToday(page, {
    mails: 3,
    open: 5,
    lowStock: 2,
    delivery: "hotovo 1 z 3 zastávek",
  });
  await page.goto("/?view=pipeline&stage=6");
  await expect(page.locator("#view")).toContainText("N-1001");
  await page.goto("/deliveries");
  await expect(page).toHaveURL(/\/deliveries$/);
});
test("standalone stops, filtering and missing addresses have explicit behavior", async ({
  page,
}) => {
  const state = createDemoState();
  state.orders[1].place = "";
  await open(page, state);
  await page.getByLabel("Hledat zakázku", { exact: true }).fill("Stavby");
  await expect(page.locator(".delivery-orders tbody tr")).toHaveCount(1);
  await expect(
    page.getByRole("button", {
      name: "Zařadit do plánu Stavby Morava",
      exact: true,
    }),
  ).toBeDisabled();
  await page.getByLabel("Hledat zakázku", { exact: true }).fill("nenalezeno");
  await expect(
    page.getByRole("heading", { name: "Žádné odpovídající zakázky" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Zrušit filtry" }).click();
  const first = page.locator(".delivery-stop").first();
  await first
    .getByRole("button", { name: "Odebrat z plánu", exact: true })
    .click();
  await expect(page.locator(".delivery-stop")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Zařadit do plánu Petr Novák", exact: true })
    .click();
  const last = page.locator(".delivery-stop").last();
  await last
    .getByRole("button", { name: "Zahájit rozvoz (demo)", exact: true })
    .click();
  await last
    .getByRole("button", { name: "Potvrdit doručení (demo)", exact: true })
    .click();
  await expect(page.locator(".delivery-stop")).toHaveCount(1);
  await page.goto("/deliveries?order=missing");
  await expect(
    page.getByText("Vybraná zakázka není v tomto pracovním prostoru dostupná."),
  ).toBeVisible();
});
test("empty plan, invalid distance and failed saves retain drafts and block dependent actions", async ({
  page,
}) => {
  const state = createDemoState();
  state.route = [];
  await open(page, state);
  await expect(
    page.getByRole("heading", { name: "Plán je zatím prázdný" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "+ Nová trasa" }).click();
  await expect(
    page.getByRole("heading", { name: "Trasa je prázdná" }),
  ).toBeVisible();
  await page.getByLabel("Vzdálenost trasy (km)").fill("-1");
  await expect(
    page.getByRole("button", { name: "Uložit vzdálenost", exact: true }),
  ).toBeDisabled();
  await page.getByLabel("Vzdálenost trasy (km)").fill("8,5");
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error("full");
    };
  });
  await page
    .getByRole("button", { name: "Uložit vzdálenost", exact: true })
    .click();
  await expect(page.locator(".delivery-error")).toBeVisible();
  await expect(page.getByLabel("Vzdálenost trasy (km)")).toHaveValue("8,5");
  await expect(page.locator(".delivery-notice")).toBeEmpty();
  expect(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("businessHubV08Demo")!).deliveryRuns[0]
          .km,
    ),
  ).toBe(0);
});

test("manual stop address uses Mapy.com suggestions only when picked", async ({
  page,
}) => {
  await page.route("**/api/maps/suggest", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            name: "Hájecká 12",
            location: "Brno, Česko",
            zip: "618 00",
            value: "Hájecká 12, 618 00 Brno",
          },
          {
            name: "Hájecká 2",
            location: "Brno, Česko",
            zip: "618 00",
            value: "Hájecká 2, 618 00 Brno",
          },
        ],
      },
    }),
  );
  await open(page);
  await page.getByRole("button", { name: "+ Nová trasa" }).click();
  await page.getByRole("button", { name: "+ Ruční zastávka" }).click();
  await page.getByLabel("Co se veze nebo vyzvedává").fill("Vyzvednout palety");
  const address = page.getByRole("combobox", { name: "Adresa" });
  await address.pressSequentially("Hájeck");
  const options = page
    .getByRole("listbox", { name: "Návrhy adres z Mapy.com" })
    .getByRole("option");
  await expect(options).toHaveCount(2);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await address.press("ArrowDown");
  await expect(address).toHaveAttribute("aria-activedescendant", /.+/);
  await address.press("Enter");
  await expect(address).toHaveValue("Hájecká 12, 618 00 Brno");
  await expect(options).toHaveCount(0);
  // Free text still works: typing without picking keeps what was typed.
  await address.fill("Brno, Hájecká 12, brána 3");
  await address.press("Escape");
  await expect(address).toHaveValue("Brno, Hájecká 12, brána 3");
  await page.getByRole("button", { name: "Uložit zastávku" }).click();
  await expect(page.locator(".delivery-run-detail")).toContainText(
    "Brno, Hájecká 12, brána 3",
  );
});
test("company departure point and a different one for a single route", async ({
  page,
}) => {
  await open(page);
  await expect(page.getByText("Výjezd: Sivice")).toBeVisible();
  await page
    .getByRole("button", { name: "Změnit: Výchozí místo výjezdu firmy" })
    .click();
  await page
    .getByRole("combobox", { name: "Výchozí místo výjezdu firmy" })
    .fill("Blansko, Svitavská 5");
  await page.getByRole("button", { name: "Uložit výjezd" }).click();
  await expect(page.getByText("Výjezd: Blansko, Svitavská 5")).toBeVisible();
  await page.getByRole("button", { name: "+ Nová trasa" }).click();
  const detail = page.locator(".delivery-run-detail");
  await expect(detail).toContainText("Výjezd této trasy: Blansko, Svitavská 5");
  await page.getByRole("button", { name: "Změnit: Výjezd této trasy" }).click();
  await page
    .getByRole("combobox", { name: "Výjezd této trasy" })
    .fill("Brno, Hájecká 12");
  await page.getByRole("button", { name: "Uložit výjezd" }).click();
  await expect(detail).toContainText("Výjezd této trasy: Brno, Hájecká 12");
  await expect(detail).toContainText("Výchozí místo: Brno, Hájecká 12");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  // Reload: both settings are saved.
  await page.reload();
  await expect(page.getByText("Výjezd: Blansko, Svitavská 5")).toBeVisible();
  await expect(detail).toContainText("Výjezd této trasy: Brno, Hájecká 12");
  await page
    .getByRole("button", { name: "Vrátit na Blansko, Svitavská 5" })
    .click();
  await expect(detail).toContainText(
    "Výjezd této trasy: Blansko, Svitavská 5 (výchozí místo firmy)",
  );
});
test("driver mode on a phone: depart, deliver, confirm who took it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page
    .getByRole("button", { name: "Zařadit do plánu Petr Novák", exact: true })
    .click();
  await page.getByRole("button", { name: "+ Nová trasa" }).click();
  const runStops = page.locator(".delivery-run-detail .delivery-stop");
  const select = page.getByRole("combobox", { name: "Zařadit do trasy" });
  await select.last().selectOption({ index: 1 });
  await expect(runStops).toHaveCount(1);
  await page.getByRole("button", { name: "+ Ruční zastávka" }).click();
  await page.getByLabel("Co se veze nebo vyzvedává").fill("Vyzvednout palety");
  await page.getByRole("combobox", { name: "Adresa" }).fill("Brno, Hájecká 12");
  await page.getByLabel("Telefon").fill("+420 777 123 456");
  await page.getByRole("button", { name: "Uložit zastávku" }).click();
  await page.getByRole("link", { name: "Režim řidiče" }).click();
  await expect(page.getByRole("heading", { name: /Trasa · / })).toBeVisible();
  const stops = page.locator(".driver-mode-stop");
  await expect(stops).toHaveCount(2);
  await expect(page.getByText("Hotovo 0 z 2")).toBeVisible();
  await expect(stops.first()).toHaveAttribute("aria-current", "step");
  await expect(
    stops.nth(1).getByRole("link", { name: "Zavolat +420 777 123 456" }),
  ).toHaveAttribute("href", "tel:+420777123456");
  await expect(
    stops.first().getByRole("link", { name: "Navigovat ↗" }),
  ).toHaveAttribute("href", /^https:\/\/mapy\.com\/fnc\/v1\/search\?/);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: /Naloženo, vyrážím \(1/ }).click();
  await expect(page.locator(".delivery-notice")).toHaveText("Rozvoz zahájen.");
  await stops.first().getByRole("button", { name: "Doručeno" }).click();
  // The proof form opens right after delivery.
  await stops.first().getByLabel("Převzal(a)").fill("Petr Novák");
  await stops.first().getByRole("button", { name: "Uložit potvrzení" }).click();
  await expect(stops.first()).toContainText("Převzal(a): Petr Novák");
  await expect(stops.nth(1)).toHaveAttribute("aria-current", "step");
  await stops.nth(1).getByRole("button", { name: "Hotovo" }).click();
  await expect(page.getByText("Hotovo 2 z 2")).toBeVisible();
  await expect(stops.nth(1).getByLabel("Převzal(a)")).toBeVisible();
  await stops.nth(1).getByRole("button", { name: "Zrušit" }).click();
  await expect(stops.nth(1)).toContainText("Chybí potvrzení");
  if (process.env.DELIVERY_VISUAL_CAPTURE === "1")
    await page.screenshot({
      path: "tests/baseline/deliveries/driver-mode-390.png",
      fullPage: true,
      animations: "disabled",
    });
});
test("product weights fill the order load automatically", async ({ page }) => {
  await open(page);
  await page
    .getByRole("button", { name: "Zařadit do plánu Petr Novák", exact: true })
    .click();
  await page.getByRole("button", { name: "+ Nová trasa" }).click();
  await page
    .getByRole("combobox", { name: "Zařadit do trasy" })
    .last()
    .selectOption({ index: 1 });
  const load = page
    .locator(".delivery-run-detail .delivery-stop")
    .first()
    .getByRole("textbox", { name: "Hmotnost" });
  await expect(load).toHaveAttribute("placeholder", "kg");
  await page.getByText(/Hmotnosti zboží \(0 z \d\)/).click();
  const weight = (name: string) =>
    page.getByRole("textbox", { name: new RegExp(`^Hmotnost ${name}`) });
  await weight("Terasové prkno modřín").fill("12");
  await weight("Terasové prkno modřín").press("Enter");
  await expect(page.getByText(/Hmotnosti zboží \(1 z/)).toBeVisible();
  // One item still without weight: nothing is computed yet.
  await expect(load).toHaveAttribute("placeholder", "kg");
  await weight("Montážní vruty").fill("1,5");
  await weight("Montážní vruty").press("Enter");
  await expect(load).toHaveAttribute("placeholder", "267 (ze zboží)");
  await expect(page.locator(".delivery-crew")).toContainText("267");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  // A typed weight wins over the computed one.
  await load.fill("300");
  await load.press("Enter");
  await expect(page.locator(".delivery-crew")).toContainText("300");
});
test("sorting respects customer time windows and shows arrivals", async ({
  page,
}) => {
  let sent: Record<string, unknown> = {};
  await page.route("**/api/maps/optimize", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({
      json: {
        order: [1, 0],
        km: 30,
        minutes: 40,
        savedMinutes: 0,
        roundTrip: true,
        arrivals: ["7:30", "8:05"],
        late: [],
        currentLate: 1,
      },
    });
  });
  await open(page);
  await page.getByRole("button", { name: "+ Nová trasa" }).click();
  const select = page.getByRole("combobox", { name: "Zařadit do trasy" });
  await select.first().selectOption({ index: 1 });
  await select.first().selectOption({ index: 1 });
  const runStops = page.locator(".delivery-run-detail .delivery-stop");
  await expect(runStops).toHaveCount(2);
  await expect(
    page.getByRole("button", { name: "Seřadit nejkratší trasu" }),
  ).toBeVisible();
  const second = runStops.nth(1);
  await second.getByRole("textbox", { name: "Čas doručení od" }).fill("7");
  await second.getByRole("textbox", { name: "Čas doručení do" }).fill("7.40");
  await second.getByRole("textbox", { name: "Čas doručení do" }).press("Enter");
  await expect(page.getByLabel("Odjezd z výjezdu")).toHaveValue("07:00");
  await page.getByLabel("Zdržení na zastávce (min)").fill("10");
  await page
    .getByRole("button", { name: "Seřadit podle časových oken" })
    .click();
  await expect(page.getByText("Všechna časová okna se stihnou.")).toBeVisible();
  await expect(page.getByText("Současné pořadí by nestihlo 1.")).toBeVisible();
  await expect(page.locator(".delivery-mapy-points")).toContainText(
    "příjezd 7:30 (okno 07:00–07:40)",
  );
  expect(sent).toMatchObject({
    departure: "07:00",
    serviceMinutes: 10,
    windows: [null, { from: "07:00", to: "07:40" }],
  });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
test("unscheduled stops split into routes per vehicle after review", async ({
  page,
}) => {
  let sent: Record<string, unknown> = {};
  await page.route("**/api/maps/split", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({
      json: { groups: [[0, 2], [1]], kg: [0, 0], unassigned: [] },
    });
  });
  await open(page);
  await page
    .getByRole("button", { name: "Zařadit do plánu Petr Novák", exact: true })
    .click();
  const vehicles = page.locator(".delivery-vehicles").first();
  await vehicles.locator("summary").click();
  for (const [name, capacity] of [
    ["Avia", "1500"],
    ["Transit", "900"],
  ]) {
    await vehicles.getByRole("button", { name: "+ Přidat vozidlo" }).click();
    await vehicles.getByLabel("Název").fill(name);
    await vehicles.getByLabel("Nosnost (kg)").fill(capacity);
    await vehicles.getByRole("button", { name: "Uložit vozidlo" }).click();
    await expect(vehicles).toContainText(name);
  }
  const unscheduled = page.locator(".delivery-plan .delivery-stop");
  const count = await unscheduled.count();
  expect(count).toBe(3);
  await page.getByRole("button", { name: "Rozdělit do aut" }).click();
  expect(sent).toMatchObject({ capacities: [1500, 900], origin: "Sivice" });
  expect((sent.places as string[]).length).toBe(3);
  await expect(page.getByText("Návrh rozdělení")).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole("button", { name: /^Vytvořit trasy na / }).click();
  await expect(unscheduled).toHaveCount(0);
  await expect(page.locator(".delivery-run-tab")).toHaveCount(2);
  await expect(page.locator(".delivery-run-tab").first()).toContainText("Avia");
  await expect(page.locator(".delivery-run-detail .delivery-stop")).toHaveCount(
    2,
  );
  await expect(page.locator(".delivery-crew")).toContainText("Avia");
});
test("measured route opens as an interactive map on request", async ({
  page,
}) => {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
    "base64",
  );
  let tiles = 0;
  await page.route("**/api/maps/tile/**", async (route) => {
    tiles++;
    expect(route.request().url()).toContain("sig=abc");
    await route.fulfill({ body: png, contentType: "image/png" });
  });
  await page.route("https://api.mapy.com/**", (route) =>
    route.fulfill({
      body: "<svg xmlns='http://www.w3.org/2000/svg'/>",
      contentType: "image/svg+xml",
    }),
  );
  await page.route("**/api/maps/route", (route) =>
    route.fulfill({
      json: {
        km: 30,
        minutes: 35,
        roundTrip: true,
        points: [
          { query: "Sivice", label: "Sivice", lon: 16.78, lat: 49.2 },
          { query: "Brno", label: "Brno", lon: 16.61, lat: 49.19 },
          { query: "Sivice", label: "Sivice", lon: 16.78, lat: 49.2 },
        ],
        webUrl: "https://mapy.com/fnc/v1/route?x=1",
        mapImage: null,
        line: [
          [16.78, 49.2],
          [16.61, 49.19],
          [16.78, 49.2],
        ],
        tiles: { exp: 9999999999, sig: "abc" },
      },
    }),
  );
  await open(page);
  await page
    .getByRole("button", { name: "Zařadit do plánu Petr Novák", exact: true })
    .click();
  await page.getByRole("button", { name: "+ Nová trasa" }).click();
  await page
    .getByRole("combobox", { name: "Zařadit do trasy" })
    .last()
    .selectOption({ index: 1 });
  await page.getByRole("button", { name: "Spočítat přes Mapy.com" }).click();
  await page.getByRole("button", { name: "Zobrazit mapu" }).click();
  const map = page.getByRole("region", { name: "Interaktivní mapa trasy" });
  await expect(map).toBeVisible();
  await expect(map.locator(".leaflet-marker-icon")).toHaveCount(2);
  await expect(
    map.getByRole("link", { name: /Seznam\.cz a\.s\./ }),
  ).toHaveAttribute("href", "https://api.mapy.com/copyright");
  await expect(map.locator(".leaflet-tile-loaded").first()).toBeVisible();
  expect(tiles).toBeGreaterThan(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole("button", { name: "Zobrazit obrázek mapy" }).click();
  await expect(map).toHaveCount(0);
});
