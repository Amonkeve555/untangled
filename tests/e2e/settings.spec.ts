import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createDemoState } from "../../src/demo/schema";
import { applyInventoryCommand } from "../../src/domain/inventory";
import { version } from "../../package.json";
const key = "businessHubV08Demo";
const seed = () =>
  applyInventoryCommand(createDemoState(), {
    kind: "replenish",
    productId: "larch-decking",
  });
async function open(page: Page, path = "/settings") {
  await page.goto("/");
  await page.evaluate(
    ({ key, state }) => localStorage.setItem(key, JSON.stringify(state)),
    { key, state: seed() },
  );
  await page.goto(path);
}

for (const [width, height] of [
  [1440, 900],
  [1024, 768],
  [768, 1024],
  [390, 844],
]) {
  test(`settings/suppliers visual, keyboard and accessibility ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    await expect(
      page.getByText("Živé připojení vypnuté", { exact: true }),
    ).toBeVisible();
    await expect(page).toHaveTitle("Untangle | Pracovní prostor");
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.mouse.move(0, 0);
    if (process.env.SETTINGS_VISUAL_CAPTURE === "1")
      await page.screenshot({
        path: `tests/baseline/settings/${width}-settings.png`,
        fullPage: true,
        animations: "disabled",
      });
    else
      await expect(page).toHaveScreenshot(
        ["settings", `${width}-settings.png`],
        { fullPage: true },
      );
    await page
      .getByRole("link", { name: "Otevřít adresář dodavatelů ↗" })
      .click();
    await page
      .getByRole("link", { name: "Detail Dodavatel A – dřevo ↗", exact: true })
      .focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#supplier-detail-heading")).toBeFocused();
    await page.locator("#supplier-detail-heading").blur();
    await page.mouse.move(0, 0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page).toHaveTitle("Untangle | Pracovní prostor");
    // After an in-app navigation axe no longer recognizes the off-screen skip link.
    expect(
      (await new AxeBuilder({ page }).exclude(".skip-link").analyze())
        .violations,
    ).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    if (process.env.SETTINGS_VISUAL_CAPTURE === "1")
      await page.screenshot({
        path: `tests/baseline/settings/${width}-suppliers.png`,
        fullPage: true,
        animations: "disabled",
      });
    else
      await expect(page).toHaveScreenshot(
        ["settings", `${width}-suppliers.png`],
        { fullPage: true },
      );
    await page.getByRole("button", { name: "✦ AI asistent" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.goto("/settings");
    await page
      .getByRole("button", { name: "Obnovit ukázková data", exact: true })
      .click();
    const reset = page.getByRole("dialog", { name: "Obnovit tuto ukázku?" });
    await expect(reset).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({ path: `test-results/settings-reset-${width}.png` });
    await page.keyboard.press("Shift+Tab");
    await expect(
      reset.getByRole("button", { name: "Ano, obnovit data", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: "Obnovit ukázková data", exact: true }),
    ).toBeFocused();
  });
}
test("integration cards, supplier links and filters work", async ({ page }) => {
  await open(page);
  await expect(page.locator(".settings-integration h4")).toHaveText([
    "Vlastní e-mailová schránka",
    "Mapy.com",
    "Shoptet",
    "SB Complete",
    "AI asistent",
  ]);
  const map = page.locator(".settings-integration").filter({
    has: page.getByRole("heading", { name: "Mapy.com", exact: true }),
  });
  await map.locator("summary").click();
  await expect(map).toContainText("ručně");
  await map.getByRole("link", { name: "Otevřít ruční plánování ↗" }).click();
  await expect(page).toHaveURL(/\/deliveries$/);
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/settings$/);
  await page.goto("/settings/suppliers");
  await expect(page).toHaveURL(/\/settings\/suppliers$/);
  await page.getByLabel("Hledat dodavatele nebo materiál").fill("OSB");
  await expect(page.locator(".settings-supplier-list .card")).toHaveCount(1);
  await page.getByLabel("Hledat dodavatele nebo materiál").fill("nenalezeno");
  await expect(
    page.getByRole("heading", { name: "Žádní odpovídající dodavatelé" }),
  ).toBeVisible();
  await page.goto("/settings/suppliers?supplier=supplier-a");
  await page
    .getByRole("link", { name: /Terasové prkno modřín/ })
    .first()
    .click();
  await expect(page).toHaveURL(/inventory\?product=larch-decking/);
  await page.goto("/settings/suppliers?supplier=supplier-a");
  await page
    .getByRole("link", { name: /Terasové prkno modřín ↗/ })
    .last()
    .click();
  await expect(page).toHaveURL(
    /purchases\?purchase=stock-minimum-larch-decking/,
  );
  await page.goto("/settings/suppliers?supplier=unknown");
  await expect(
    page.getByRole("heading", { name: "Dodavatel není dostupný" }),
  ).toBeVisible();
});
test("reset is an accessible explicit confirmation and restores only demo state after persistence", async ({
  page,
}) => {
  await open(page);
  await page
    .getByRole("button", { name: "Obnovit ukázková data", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Obnovit tuto ukázku?" });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Zrušit", exact: true }),
  ).toBeFocused();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByRole("button", { name: "Obnovit ukázková data", exact: true }),
  ).toBeFocused();
  expect(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("businessHubV08Demo")!).purchases
          .length,
    ),
  ).toBe(1);
  await page
    .getByRole("button", { name: "Obnovit ukázková data", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Ano, obnovit data", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator(".settings-notice")).toHaveText(
    "Ukázková data byla obnovena.",
  );
  await page.reload();
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem("businessHubV08Demo")!),
    ),
  ).toEqual(createDemoState());
});
test("changed snapshots and failed resets never clear data or claim success", async ({
  page,
}) => {
  await open(page);
  await page
    .getByRole("button", { name: "Obnovit ukázková data", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Obnovit tuto ukázku?" });
  await expect(dialog).toBeVisible();
  await page.evaluate(() => {
    const state = JSON.parse(localStorage.getItem("businessHubV08Demo")!);
    state.km = 99;
    localStorage.setItem("businessHubV08Demo", JSON.stringify(state));
  });
  await dialog
    .getByRole("button", { name: "Ano, obnovit data", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText("se změnila");
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("businessHubV08Demo")!).km,
    ),
  ).toBe(99);
  await dialog.getByRole("button", { name: "Zrušit", exact: true }).click();
  await page.reload();
  await page
    .getByRole("button", { name: "Obnovit ukázková data", exact: true })
    .click();
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error("full");
    };
  });
  await dialog
    .getByRole("button", { name: "Ano, obnovit data", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(page.locator(".settings-notice")).toBeEmpty();
  expect(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("businessHubV08Demo")!).purchases
          .length,
    ),
  ).toBe(1);
});

test("settings show the version of the app and what each release brought", async ({
  page,
}) => {
  await page.goto("/settings");
  await page
    .getByRole("link", { name: `Co je nového ve verzi ${version}` })
    .click();
  await expect(page).toHaveURL(/\/settings\/news$/);
  const releases = page.locator(".news details");
  const newest = releases.first(),
    older = releases.nth(1);
  await expect(newest).toHaveAttribute("open", "");
  await expect(newest).toContainText(`Verze ${version}`);
  await expect(older.getByRole("list").first()).toBeHidden();
  await older.locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(older.getByRole("list").first()).toBeVisible();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page).toHaveTitle("Untangle | Pracovní prostor");
    expect(
      (await new AxeBuilder({ page }).exclude(".skip-link").analyze())
        .violations,
    ).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});

test("a logo is saved for offers, replaced and removed", async ({ page }) => {
  await page.goto("/settings/company");
  const file = page.getByLabel("Soubor s logem");
  const logo = page.getByRole("img", { name: "Logo firmy" });
  await file.setInputFiles({
    name: "neni-obrazek.png",
    mimeType: "image/png",
    buffer: Buffer.from("text"),
  });
  await expect(page.locator(".company-logo [role=alert]")).toContainText(
    "Zkuste PNG nebo JPG",
  );
  // A vector picture without its own size is drawn to fit.
  await file.setInputFiles({
    name: "logo.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 10"><path fill="#a43809" d="M0 10 5 0l5 10z"/></svg>',
    ),
  });
  await expect(logo).toBeVisible();
  const saved = () =>
    page.evaluate(() => JSON.parse(localStorage.businessHubV08Demo));
  const first = await saved();
  expect(first.companyLogos).toHaveLength(1);
  expect(first.companyLogos[0].id).toBe(first.companyProfile.logoId);
  expect(first.companyLogos[0].data.length).toBeLessThan(60_000);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Vzorová nabídka v PDF" }).click();
  const pdf = await readFile(await (await download).path());
  expect(pdf.toString("latin1")).toMatch(/\/Subtype \/Image \/Width 600 /);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page).toHaveTitle("Untangle | Pracovní prostor");
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  }
  await page.getByRole("button", { name: "Odebrat" }).click();
  await expect(logo).toHaveCount(0);
  await expect(page.locator(".company-logo")).toContainText("Bez loga");
  expect((await saved()).companyLogos).toBeUndefined();
});
