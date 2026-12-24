import { test, expect, type Page } from "@playwright/test";
import { expectToday } from "../helpers/today";
import AxeBuilder from "@axe-core/playwright";
import { createDemoState } from "../../src/demo/schema";
import { ensureDemoQuote } from "../../src/domain/inbox";
import { caseRecord } from "../../src/demo/case-adapter";
const key = "businessHubV08Demo";
const seed = () => ensureDemoQuote(createDemoState(), "demo-mail-1").state;
async function open(page: Page, section = "overview", state = seed()) {
  await page.goto("/");
  await page.evaluate(
    ({ key, state }) => localStorage.setItem(key, JSON.stringify(state)),
    { key, state },
  );
  await page.goto(`/cases/N-1001?section=${section}`);
  await expect(page.locator(".case-hero")).toBeVisible();
}
const tab = (page: Page, name: string) =>
  page.getByRole("tab", { name, exact: true }).click();
for (const [width, height] of [
  [1440, 900],
  [1024, 768],
  [768, 1024],
  [390, 844],
]) {
  test(`React case visual, keyboard and accessibility ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    for (const [section, name] of [
      ["overview", "Přehled"],
      ["communication", "Komunikace"],
      ["calculation", "Kalkulace"],
      ["purchasing", "Nákup"],
      ["delivery", "Rozvoz"],
      ["documents", "Dokumenty"],
    ]) {
      await tab(page, name);
      await expect(
        page.getByRole("tab", { name, exact: true }),
      ).toHaveAttribute("aria-selected", "true");
      await expect(page).toHaveTitle("Untangle | Pracovní prostor");
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      if (["overview", "calculation"].includes(section)) {
        await page.mouse.move(0, 0);
        const name = `${width}-${section}.png`;
        if (process.env.CASE_VISUAL_CAPTURE === "1")
          await page.screenshot({
            path: `tests/baseline/cases/${name}`,
            fullPage: true,
            animations: "disabled",
          });
        else
          await expect(page).toHaveScreenshot(["cases", name], {
            fullPage: true,
          });
      }
    }
    const docs = page.getByRole("tab", { name: "Dokumenty", exact: true });
    await docs.focus();
    await page.keyboard.press("Home");
    await expect(
      page.getByRole("tab", { name: "Přehled", exact: true }),
    ).toBeFocused();
    await page.getByRole("button", { name: "✦ AI asistent" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
  });
}
test("exact edits, invalid input retention, stable lines and immutable revisions", async ({
  page,
}) => {
  await open(page, "calculation");
  const qty = page.getByRole("textbox", {
    name: "Množství Terasové prkno modřín",
    exact: true,
  });
  await qty.fill("");
  await expect(page.locator(".case-error")).toContainText(
    "Zadejte platné číslo",
  );
  await expect(
    page.getByRole("button", { name: "Schválit a odeslat nabídku (demo)" }),
  ).toBeDisabled();
  await qty.fill("22,5");
  await expect(page.locator(".case-save-state")).toContainText("Uloženo");
  await expect(page.locator(".case-totals")).toContainText(
    "21 565".replace(" ", "\u00a0"),
  );
  await page.reload();
  await expect(qty).toHaveValue("22.5");
  const before = await page
    .locator("[data-line-id]")
    .first()
    .getAttribute("data-line-id");
  await page
    .getByRole("button", { name: "Odebrat položku Terasové prkno modřín" })
    .click();
  await page
    .getByRole("button", { name: "+ Přidat položku", exact: true })
    .click();
  expect(
    await page.locator("[data-line-id]").last().getAttribute("data-line-id"),
  ).not.toBe(before);
  await page
    .getByRole("button", { name: "Schválit a odeslat nabídku (demo)" })
    .click();
  await expect(page.locator(".case-lock")).toContainText("uzamčená");
  await expect(page.locator("#qplace")).toBeDisabled();
  await page.getByRole("button", { name: "Vytvořit novou revizi" }).click();
  await expect(page.locator("#qplace")).toBeEnabled();
  await expect(page.locator(".case-breadcrumb")).toContainText("Revize 2");
  const state = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!),
    key,
  );
  expect(state.quotes[0].approvedRevisions).toHaveLength(1);
});
test("full case workflow, documents and pipeline share one saved state", async ({
  page,
}) => {
  await open(page, "communication");
  await page.locator("#caseDraft").fill("Fiktivní odpověď zákazníkovi.");
  await expect(page.locator(".case-save-state")).toContainText("Uloženo");
  await page
    .getByRole("button", { name: "Schválit odpověď (demo)", exact: true })
    .click();
  await page.locator("#caseDraft").fill("Upravená fiktivní odpověď.");
  await expect(
    page.getByRole("button", { name: "Schválit odpověď (demo)", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "Schválit odpověď (demo)", exact: true })
    .click();
  await tab(page, "Přehled");
  await page
    .locator("#caseNote")
    .fill("Interní poznámka se nesmí objevit v exportu.");
  await expect(page.locator(".case-save-state")).toContainText("Uloženo");
  await tab(page, "Kalkulace");
  await page
    .getByRole("button", { name: "Schválit a odeslat nabídku (demo)" })
    .click();
  await page
    .getByRole("button", { name: "Zákazník potvrdil – vytvořit zakázku" })
    .click();
  await tab(page, "Nákup");
  await page
    .getByRole("button", { name: "Připravit nákup chybějících položek" })
    .click();
  for (let i = 0; i < 2; i++) {
    await page
      .getByRole("button", { name: "Schválit nákup (demo)", exact: true })
      .first()
      .click();
    await page
      .getByRole("button", { name: "Potvrdit příjem", exact: true })
      .first()
      .click();
  }
  await page.getByLabel("Dostupnost materiálu jsem ručně ověřil(a).").check();
  await page
    .getByRole("button", { name: "Materiál ověřen – připraveno" })
    .click();
  await tab(page, "Rozvoz");
  await expect(
    page.getByRole("button", { name: "Zahájit rozvoz (demo)" }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Přidat do rozvozového plánu" })
    .click();
  await page.getByRole("button", { name: "Zahájit rozvoz (demo)" }).click();
  await page.getByRole("button", { name: "Potvrdit doručení (demo)" }).click();
  await tab(page, "Dokumenty");
  await page
    .getByLabel("Název přílohy nebo dokumentu")
    .fill("<img src=x onerror=alert(1)>.pdf");
  await page.getByRole("button", { name: "Přidat evidenci dokumentu" }).click();
  await expect(
    page.getByText("<img src=x onerror=alert(1)>.pdf", { exact: true }),
  ).toBeVisible();
  expect(await page.locator(".case-content img").count()).toBe(0);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Stáhnout nabídku v PDF" }).click();
  expect((await download).suggestedFilename()).toBe(
    "Nabidka-N-1001-ukazka.pdf",
  );
  await page.reload();
  await expect(
    page.getByText("<img src=x onerror=alert(1)>.pdf", { exact: true }),
  ).toBeVisible();
  await page.goto("/cases/N-1001");
  await expect(page.locator(".case-status")).toHaveText("Dokončeno");
  await page.goto("/?view=pipeline&stage=6");
  await expect(
    page.getByRole("link", { name: /N-1001/ }).first(),
  ).toBeVisible();
  await page.goto("/");
  await expectToday(page, {
    mails: 2,
    open: 5,
    lowStock: 2,
    delivery: "Vybrané zastávky: 2",
  });
  const state = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!),
    key,
  );
  expect(state.stock[0].qty).toBe(0);
  expect(state.purchases).toHaveLength(2);
});
test("failed saves preserve the field and prevent approval; unknown case IDs fail safely", async ({
  page,
}) => {
  await open(page, "calculation");
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error("blocked");
    };
  });
  await page.locator("#qplace").fill("Neuložené fiktivní místo");
  await expect(page.locator(".case-error")).toBeVisible();
  await expect(page.locator("#qplace")).toHaveValue("Neuložené fiktivní místo");
  await expect(
    page.getByRole("button", { name: "Schválit a odeslat nabídku (demo)" }),
  ).toBeDisabled();
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/cases/missing-record");
  await expect(
    page.getByRole("heading", { name: "Zakázka není dostupná" }),
  ).toBeVisible();
  expect(caseRecord(seed(), "missing-record")).toBeNull();
});

test("transport distance from Mapy.com goes into the quote only on click", async ({
  page,
}) => {
  await page.route("**/api/maps/route", (route) =>
    route.fulfill({
      json: {
        km: 47.3,
        minutes: 52,
        roundTrip: true,
        points: [
          { query: "Sivice", label: "Sivice", lon: 16.78, lat: 49.2 },
          { query: "Brno", label: "Brno, Česko", lon: 16.6, lat: 49.19 },
          { query: "Sivice", label: "Sivice", lon: 16.78, lat: 49.2 },
        ],
        webUrl: "https://mapy.com/fnc/v1/route?start=1,2&end=1,2",
        mapImage: null,
      },
    }),
  );
  await open(page, "calculation");
  await page
    .getByRole("button", { name: "Spočítat dopravu přes Mapy.com" })
    .click();
  const result = page.locator(".case-transport-result");
  await expect(result).toContainText("47,3 km");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await result.getByRole("button", { name: /dopravu.*47,3 km/ }).click();
  await expect(
    page.getByRole("textbox", { name: "Množství Doprava", exact: true }),
  ).toHaveValue("47.3");
  await page.reload();
  await expect(
    page.getByRole("textbox", { name: "Množství Doprava", exact: true }),
  ).toHaveValue("47.3");
});
