import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("demo and empty companies are visible from the active name; creating/switching/reloading keeps all data isolated", async ({
  page,
}) => {
  // The company name and kind load separately from the page: the server's HTML has to match.
  const hydrationErrors: string[] = [];
  page.on("pageerror", (error) => {
    if (/hydrat/i.test(error.message)) hydrationErrors.push(error.message);
  });
  await page.goto("/login");
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("tester@example.invalid");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-password-only");
  await page.getByRole("button", { name: "Přihlásit se", exact: true }).click();
  await expect(page.locator(".cloud-session")).toContainText("Vlastník");
  const demo = await (await page.request.get("/api/workspace")).json();
  await page
    .locator(".topbar")
    .getByRole("link", { name: /Přepnout firmu:/ })
    .click();
  await expect(
    page.getByRole("heading", { name: "Firma a tým", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Dostupná firma")).toContainText("Demo");
  await page
    .getByLabel("Název nové firmy", { exact: true })
    .fill("Moje prázdná firma");
  await page
    .getByRole("button", { name: "Vytvořit prázdnou firmu", exact: true })
    .click();
  await expect(page.locator(".team-workspace p[role=status]")).toContainText(
    "byla vytvořena",
  );
  // The selected business workspace stays unchanged until explicit switching.
  expect(
    (await (await page.request.get("/api/workspace")).json()).tenantId,
  ).toBe(demo.tenantId);
  const context = await (await page.request.get("/api/team")).json();
  const empty = context.workspaces.find(
    (w: { name: string }) => w.name === "Moje prázdná firma",
  );
  expect(empty.kind).toBe("empty");
  await page.getByLabel("Dostupná firma").selectOption(empty.id);
  await page.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "Přepnout firmu", exact: true })
    .click();
  await expect(page.locator(".cloud-session")).toContainText(
    "Moje prázdná firma",
  );
  const saved = await (await page.request.get("/api/workspace")).json();
  for (const key of [
    "mails",
    "orders",
    "quotes",
    "purchases",
    "products",
    "suppliers",
    "stock",
    "chat",
    "mailboxes",
  ])
    expect(saved.state[key]).toEqual([]);
  expect(saved.state.km).toBe(0);
  expect(saved.workspaceKind).toBe("empty");
  await page.reload();
  await expect(page.locator(".cloud-session")).toContainText(
    "Moje prázdná firma",
  );
  await page.goto("/inventory");
  await expect(
    page.getByText("Terasové prkno modřín", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Sklad", exact: true }),
  ).toBeVisible();
  await expect(page).toHaveTitle("Untangle | Pracovní prostor");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.goto("/settings/suppliers");
  await expect(
    page.getByText("Dodavatel A – dřevo", { exact: true }),
  ).toHaveCount(0);
  await page.goto("/orders");
  await expect(
    page.getByRole("heading", { name: "Zakázky", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Petr Novák", { exact: true })).toHaveCount(0);
  await page.goto("/settings/team");
  await page.getByLabel("Dostupná firma").selectOption(demo.tenantId);
  await page.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "Přepnout firmu", exact: true })
    .click();
  await expect(page.locator(".cloud-session")).toContainText("Ukázková firma");
  const retained = await (await page.request.get("/api/workspace")).json();
  expect(retained.state).toEqual(demo.state);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  expect(hydrationErrors).toEqual([]);
});
