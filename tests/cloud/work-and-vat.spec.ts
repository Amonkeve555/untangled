import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { pdfPages } from "../helpers/pdf-text";

const workspace = async (page: Page) =>
  (await page.request.get("/api/workspace")).json();
/** Accessibility of the current screen; the title is written after the data load. */
async function accessible(page: Page) {
  await expect(page).toHaveTitle("Untangle | Pracovní prostor");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}
async function printedOffer(page: Page) {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Stáhnout PDF", exact: true }).click();
  return pdfPages(await readFile(await (await download).path())).flat();
}

test("a company prices its work and transport, chooses the VAT rate and can be outside VAT", async ({
  page,
}) => {
  test.setTimeout(180000);
  await page.goto("/login");
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("tester@example.invalid");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-password-only");
  await page.getByRole("button", { name: "Přihlásit se", exact: true }).click();
  await expect(page.locator(".cloud-session")).toContainText("Vlastník");
  await page.goto("/settings/team");
  await page
    .getByLabel("Název nové firmy", { exact: true })
    .fill("Montáže Zkouška");
  await page
    .getByRole("button", { name: "Vytvořit prázdnou firmu", exact: true })
    .click();
  await expect(page.locator(".team-workspace p[role=status]")).toContainText(
    "byla vytvořena",
  );
  const team = await (await page.request.get("/api/team")).json();
  await page
    .getByLabel("Dostupná firma")
    .selectOption(
      team.workspaces.find(
        (item: { name: string }) => item.name === "Montáže Zkouška",
      ).id,
    );
  await page.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "Přepnout firmu", exact: true })
    .click();
  await expect(page.locator(".cloud-session")).toContainText("Montáže Zkouška");

  // The first price of a new company can be its work; no goods are needed.
  await page.goto("/inventory");
  const prices = page.locator(".services-card");
  await prices.getByRole("button", { name: "Montáž (hod)" }).click();
  await expect(prices.getByLabel("Název")).toHaveValue("Montáž");
  await prices.getByLabel("Cena pro zákazníka (Kč)").fill("600");
  await prices.getByLabel("Vaše náklady (Kč), nepovinné").fill("350");
  await accessible(page);
  await prices.getByRole("button", { name: "Uložit", exact: true }).click();
  await expect(prices.locator(".services-notice")).toContainText(
    "Montáž je v ceníku.",
  );
  await prices.getByRole("button", { name: "+ Přidat do ceníku" }).click();
  await prices.getByLabel("Název").fill("montáž");
  await prices.getByLabel("Cena pro zákazníka (Kč)").fill("18,50");
  await prices.getByRole("button", { name: "Uložit", exact: true }).click();
  await expect(prices.getByRole("alert")).toContainText("už existuje");
  await prices.getByLabel("Název").fill("Doprava");
  await prices.getByLabel("Za co se počítá").selectOption("km");
  await prices.getByRole("button", { name: "Uložit", exact: true }).click();
  await expect(prices.getByRole("listitem")).toHaveCount(2);
  await expect(prices).toContainText("18,50 Kč / km");
  await expect(page.locator(".inventory-workspace")).toContainText(
    "Sklad je zatím prázdný",
  );

  // A phoned inquiry is calculated from work and kilometres only.
  await page.goto("/cases/new");
  await page.getByLabel("Zákazník", { exact: true }).fill("Eva Černá");
  await page.getByLabel("Co poptává").fill("Montáž terasy");
  await page.getByRole("button", { name: "Uložit a spočítat cenu" }).click();
  await expect(page).toHaveURL(/\/cases\/N-1001\?section=calculation/);
  const add = page.getByRole("button", {
    name: "+ Přidat položku",
    exact: true,
  });
  await add.click();
  await page.getByRole("textbox", { name: "Množství Montáž" }).fill("16");
  await expect(page.locator(".case-totals")).toContainText("9\u00a0600 Kč");
  await add.click();
  await page
    .getByRole("combobox", { name: /Položka/ })
    .nth(1)
    .selectOption({ label: "Doprava" });
  await page.getByRole("textbox", { name: "Množství Doprava" }).fill("42");
  await expect(page.locator(".case-totals")).toContainText("10\u00a0377 Kč");
  await expect(page.locator(".case-totals")).toContainText("DPH 21 %");
  await page.getByLabel("DPH", { exact: true }).selectOption("0.12");
  await expect(page.locator(".case-totals")).toContainText("11\u00a0622,24 Kč");
  await expect(page.locator(".case-vat-note")).toContainText("u účetní");
  await accessible(page);
  await page
    .getByRole("button", { name: "Schválit nabídku", exact: true })
    .click();
  await expect(page.locator(".case-status")).toHaveText("Nabídka schválena");
  await expect(page.getByLabel("DPH", { exact: true })).toBeDisabled();
  const taxed = await printedOffer(page);
  for (const line of ["16 hod", "42 km", "DPH 12 %", "11 622,24 Kč"])
    expect(taxed).toContain(line);

  // Outside VAT: a new calculation has one final price, the approved one stays.
  await page.goto("/settings/company");
  await page.getByLabel("Adresa sídla").fill("Příčná 12, Šlapanice");
  await page.getByLabel("IČO", { exact: true }).fill("12345679");
  await page.getByText("Jsme plátci DPH").click();
  await expect(
    page.getByRole("switch", { name: /Jsme plátci DPH/ }),
  ).not.toBeChecked();
  await expect(page.locator(".company-vat")).toContainText("nejste plátce");
  await accessible(page);
  await page.getByRole("button", { name: "Uložit údaje" }).click();
  await expect(page.locator(".settings-notice")).toContainText("uložené");
  await page.goto("/cases/N-1001?section=calculation");
  await expect(page.locator(".case-totals")).toContainText("DPH 12 %");
  await page.goto("/cases/new");
  await page.getByLabel("Zákazník", { exact: true }).fill("Petr Malý");
  await page.getByLabel("Co poptává").fill("Oprava plotu");
  await page.getByRole("button", { name: "Uložit a spočítat cenu" }).click();
  await expect(page).toHaveURL(/\/cases\/N-1002\?section=calculation/);
  await add.click();
  await expect(page.locator(".case-vat")).toContainText("firma není plátce");
  await expect(page.locator(".case-totals")).not.toContainText("DPH");
  await accessible(page);
  await page
    .getByRole("button", { name: "Schválit nabídku", exact: true })
    .click();
  await expect(page.locator(".case-status")).toHaveText("Nabídka schválena");
  const untaxed = await printedOffer(page);
  expect(untaxed).toContain("Dodavatel není plátcem DPH.");
  expect(untaxed.filter((line) => line.includes("DPH"))).toHaveLength(1);
  await page.goto("/");
  await expect(page.locator(".metric-card").first()).toBeVisible();
  await expect(page.locator(".figures-note")).toHaveCount(0);

  const { state } = await workspace(page);
  expect(state.stock).toEqual([]);
  expect(
    state.products.map((item: { name: string; unit: string }) => [
      item.name,
      item.unit,
    ]),
  ).toEqual([
    ["Montáž", "hod"],
    ["Doprava", "km"],
  ]);
  expect(
    state.quotes.map(
      (quote: { approvedRevisions: { taxRate: string }[] }) =>
        quote.approvedRevisions[0].taxRate,
    ),
  ).toEqual(["0.12", "0"]);

  // The next test starts in the sample company again.
  await page.goto("/settings/team");
  await page
    .getByLabel("Dostupná firma")
    .selectOption(
      team.workspaces.find((item: { kind: string }) => item.kind === "demo").id,
    );
  await page.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "Přepnout firmu", exact: true })
    .click();
  await expect(page.locator(".demo")).toContainText("Demo prostředí");
});
