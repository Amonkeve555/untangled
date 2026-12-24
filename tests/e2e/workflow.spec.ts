import { test, expect } from "@playwright/test";
import { expectToday } from "../helpers/today";
for (const [width, height, shortage] of [
  [1440, 900, true],
  [390, 844, false],
] as const) {
  test(`React-only inquiry to delivery ${width}, material ${shortage ? "missing" : "in stock"}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const legacyRequests: string[] = [];
    page.on("request", (request) => {
      if (
        /^\/(prototype(?:\/|$)|index\.html$|cloud-bridge\.js$)/.test(
          new URL(request.url()).pathname,
        )
      )
        legacyRequests.push(request.url());
    });
    await page.goto("/");
    await page.getByRole("link", { name: /Poptávka – terasová prkna/ }).click();
    await page
      .getByRole("textbox", { name: "Návrh odpovědi", exact: true })
      .fill("Fiktivní odpověď pro kontrolu celého workflow.");
    await page
      .getByRole("button", { name: "Schválit odpověď (demo)", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Vytvořit kalkulaci", exact: true })
      .click();
    await expect(page).toHaveURL(/\/cases\/N-1001/);
    if (!shortage) {
      await page
        .getByRole("button", {
          name: "Odebrat položku Montážní vruty (balení)",
          exact: true,
        })
        .click();
      await page
        .getByRole("textbox", {
          name: "Množství Terasové prkno modřín",
          exact: true,
        })
        .fill("5");
      await expect(page.locator(".case-save-state")).toContainText("Uloženo");
    } else
      await expect(page.locator(".case-totals")).toContainText("21\u00a0120");
    await page
      .getByRole("button", {
        name: "Schválit a odeslat nabídku (demo)",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: "Zákazník potvrdil – vytvořit zakázku",
        exact: true,
      })
      .click();
    await page.getByRole("tab", { name: "Nákup", exact: true }).click();
    await page
      .getByRole("link", { name: "Terasové prkno modřín", exact: true })
      .click();
    await expect(page).toHaveURL(/\/inventory\?product=larch-decking/);
    await page
      .getByRole("link", { name: "Materiál zakázky N-1001 ↗", exact: true })
      .click();
    if (shortage) {
      await page
        .getByRole("button", {
          name: "Připravit nákup chybějících položek",
          exact: true,
        })
        .click();
      for (let index = 0; index < 2; index++) {
        const links = page.locator('a[href^="/purchases?purchase="]');
        await links.nth(index).click();
        await expect(page.locator(".purchase-detail")).toBeVisible();
        await page
          .getByRole("button", { name: "Schválit nákup (demo)", exact: true })
          .click();
        await page
          .getByRole("button", { name: "Potvrdit příjem (demo)", exact: true })
          .click();
        await page
          .getByRole("link", { name: "Materiál zakázky ↗", exact: true })
          .click();
      }
      await page
        .getByLabel("Dostupnost materiálu jsem ručně ověřil(a).")
        .check();
      await page
        .getByRole("button", {
          name: "Materiál ověřen – připraveno",
          exact: true,
        })
        .click();
    }
    await page.getByRole("tab", { name: "Rozvoz", exact: true }).click();
    await page
      .getByRole("button", { name: "Přidat do rozvozového plánu", exact: true })
      .click();
    await page
      .getByRole("link", { name: "Otevřít plán rozvozů ↗", exact: true })
      .click();
    const stop = page.locator(".delivery-stop").filter({ hasText: "N-1001" });
    await stop
      .getByRole("button", { name: "Zahájit rozvoz (demo)", exact: true })
      .click();
    await stop
      .getByRole("button", { name: "Potvrdit doručení (demo)", exact: true })
      .click();
    await expect(stop).toHaveCount(0);
    await page.goto("/?view=pipeline&stage=6");
    await page
      .getByRole("link", { name: /N-1001/ })
      .first()
      .click();
    await page.getByRole("tab", { name: "Dokumenty", exact: true }).click();
    const download = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Stáhnout nabídku v PDF", exact: true })
      .click();
    expect((await download).suggestedFilename()).toBe(
      "Nabidka-N-1001-ukazka.pdf",
    );
    await page.reload();
    await expect(page.locator(".case-status")).toHaveText("Dokončeno");
    const billing = page.locator(".billing-card");
    await expect(billing).toContainText("K fakturaci");
    await expect(billing).toContainText(
      shortage ? "21\u00a0120 Kč bez DPH" : "5\u00a0290 Kč bez DPH",
    );
    await billing
      .getByRole("button", { name: "Nefakturuje se", exact: true })
      .click();
    await expect(billing.locator(".due-tag")).toHaveText("Nefakturuje se");
    await billing
      .getByRole("button", { name: "Vrátit mezi nevyfakturované" })
      .click();
    await expect(billing.locator(".due-tag")).toHaveText("K fakturaci");
    await page.goto("/orders");
    await page.getByRole("link", { name: "KVH hranoly", exact: true }).click();
    await expect(page).toHaveURL(/\/orders\/demo-order-2$/);
    await page.goto("/cases");
    await page
      .getByRole("link", { name: "přehledu zakázek", exact: true })
      .click();
    await expect(page).toHaveURL(/\/orders$/);
    await page.goto("/settings/suppliers");
    await page
      .getByRole("button", { name: "✦ AI asistent", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.goto("/");
    await expectToday(page, {
      mails: 2,
      open: 5,
      lowStock: 2,
      delivery: "Vybrané zastávky: 2",
    });
    const state = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("businessHubV08Demo")!),
    );
    expect(
      state.orders.find(
        (order: { quoteId?: string }) => order.quoteId === "N-1001",
      ).status,
    ).toBe("Dokončeno");
    expect(state.purchases).toHaveLength(shortage ? 2 : 0);
    expect(state.stock[0].qty).toBe(shortage ? 0 : 7);
    expect(state.routeOrderIds).not.toContain("order-N-1001");
    expect(legacyRequests).toEqual([]);
  });
}

test("all workspace entry points use React and retired prototype assets return 404", async ({
  page,
}) => {
  const legacyRequests: string[] = [];
  page.on("request", (request) => {
    if (
      /^\/(prototype(?:\/|$)|index\.html$|cloud-bridge\.js$)/.test(
        new URL(request.url()).pathname,
      )
    )
      legacyRequests.push(request.url());
  });
  for (const path of [
    "/",
    "/inbox",
    "/cases",
    "/orders",
    "/inventory",
    "/purchases",
    "/deliveries",
    "/settings",
    "/settings/suppliers",
    "/settings/ai",
    "/welcome",
    "/login",
  ]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    await expect(
      page.locator(
        'a[href*="/prototype"],a[href*="legacyIndex="],script[src*="cloud-bridge.js"]',
      ),
    ).toHaveCount(0);
  }
  expect(legacyRequests).toEqual([]);
  for (const path of [
    "/prototype",
    "/prototype?view=orders",
    "/index.html",
    "/cloud-bridge.js",
  ])
    expect((await page.request.get(path)).status(), path).toBe(404);
});
