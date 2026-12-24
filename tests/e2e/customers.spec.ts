import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function check(page: Page) {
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
  await page.setViewportSize({ width: 1440, height: 900 });
}

test("customers show their e-mails, offers and orders and start a new inquiry", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Zákazníci", exact: true }).click();
  await expect(page).toHaveURL(/\/customers$/);
  const rows = page.locator(".customer-list li");
  await expect(rows).toHaveCount(4);
  await check(page);
  await page.getByLabel("Hledat zákazníka").fill("novak brno");
  await expect(rows).toHaveCount(1);
  await expect(page.locator(".customers-count")).toHaveText("1 zákazník");
  await rows.getByRole("link").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".customer-hero h2")).toHaveText("Petr Novák");
  await expect(page.locator(".customer-records").first()).toContainText(
    "Zařadit do trasy",
  );
  await expect(page.locator(".customer-records").last()).toContainText(
    "Čeká na vyřízení",
  );
  await check(page);

  // The form knows the customer; a sample company keeps a sample offer.
  await page.getByRole("link", { name: "Nová poptávka" }).click();
  await expect(page.getByLabel("Zákazník", { exact: true })).toHaveValue(
    "Petr Novák",
  );
  await expect(page.getByLabel("Místo dodání")).toHaveValue("Brno");
  await check(page);
  await page.getByLabel("Osobně").check();
  await page.getByLabel("Co poptává").fill("Dřevěný plot");
  await page.getByRole("button", { name: "Uložit a spočítat cenu" }).click();
  await expect(page).toHaveURL(/\/cases\/N-1001\?section=calculation/);
  await expect(page.locator(".case-progress")).toContainText("Poptávka");
  await expect(
    page.getByRole("button", { name: "Schválit a odeslat nabídku (demo)" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Zobrazit poptávku" }).first().click();
  await expect(page.locator("#case-panel")).toContainText("Osobně");
  await check(page);

  // The inbox has only e-mails, the customer has both.
  await page.goto("/inbox");
  await expect(page.locator(".mail-list-item")).toHaveCount(3);
  await page.goto("/customers/N-1001");
  await expect(page.locator(".customer-records").first()).toContainText(
    "Dřevěný plot",
  );
  await page.goto("/customers/neznamy");
  await expect(page.locator("#view")).toContainText("Zákazník tu není");
});
