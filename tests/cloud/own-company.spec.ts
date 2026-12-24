import { test, expect, type Page } from "@playwright/test";
const origin = "http://127.0.0.1:3000";
const workspace = async (page: Page) =>
  (await page.request.get("/api/workspace")).json();
const switchTo = async (page: Page, tenantId: string) => {
  await page.goto("/settings/team");
  await page.getByLabel("Dostupná firma").selectOption(tenantId);
  await page.getByRole("checkbox").check();
  await page
    .getByRole("button", { name: "Přepnout firmu", exact: true })
    .click();
};

test("an own company goes from a real inquiry to a confirmed order with its own goods and no demo wording", async ({
  page,
}) => {
  test.setTimeout(120000);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/login");
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("tester@example.invalid");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-password-only");
  await page.getByRole("button", { name: "Přihlásit se", exact: true }).click();
  await expect(page.locator(".cloud-session")).toContainText("Vlastník");
  const demo = await workspace(page);

  await page.goto("/settings/team");
  await page
    .getByLabel("Název nové firmy", { exact: true })
    .fill("Tesařství Zkouška");
  await page
    .getByRole("button", { name: "Vytvořit prázdnou firmu", exact: true })
    .click();
  await expect(page.locator(".team-workspace p[role=status]")).toContainText(
    "byla vytvořena",
  );
  const team = await (await page.request.get("/api/team")).json();
  await switchTo(
    page,
    team.workspaces.find((w: { name: string }) => w.name.startsWith("Tesař"))
      .id,
  );
  await expect(page.locator(".cloud-session")).toContainText(
    "Tesařství Zkouška",
  );

  await page.goto("/inventory");
  await page.getByRole("button", { name: "+ Přidat zboží" }).click();
  await page.getByLabel("Název zboží").fill("Prkno modřín");
  await page.getByLabel("Jednotka").selectOption("m²");
  await page.getByLabel("Množství skladem").fill("50");
  await page.getByLabel("Minimální zásoba").fill("0");
  await page.getByLabel("Nákupní cena za jednotku (Kč)").fill("420");
  await page.getByLabel(/Prodejní cena/).fill("700");
  await page.getByRole("button", { name: "Uložit zboží" }).click();
  await expect(page.locator(".inventory-notice")).toContainText("je uloženo");

  const w = await workspace(page);
  w.state.mailboxes = [
    {
      id: "mbx-own",
      label: "Poptávky",
      address: "poptavky@example.invalid",
      provider: "Seznam",
      connection: "connected",
    },
  ];
  w.state.mails = [
    {
      id: "imap-own",
      from: "Jana Dvořáková <jana@example.invalid>",
      provider: "Seznam",
      mailboxId: "mbx-own",
      recipientAddress: "poptavky@example.invalid",
      subject: "Poptávka modřín 22 m²",
      body: "Dobrý den,\npoptávám 22 m² modřínových prken.",
      draft: "Dobrý den,\nposíláme nabídku.",
      replyTo: "jana@example.invalid",
      inquiry: true,
    },
  ];
  const seeded = await page.request.put("/api/workspace", {
    headers: { origin },
    data: {
      revision: w.revision,
      state: w.state,
      scope: { tenantId: w.tenantId, selectionVersion: w.selectionVersion },
    },
  });
  expect(seeded.status()).toBe(200);

  await page.goto("/inbox?mail=imap-own");
  await page.getByRole("button", { name: /Vytvořit kalkulaci/ }).click();
  await expect(page).toHaveURL(/\/cases\/N-1001\?section=calculation/);
  await expect(page.locator("#view")).toContainText("Kalkulace je prázdná.");
  await page
    .getByRole("button", { name: "+ Přidat položku", exact: true })
    .click();
  const amount = page.getByRole("textbox", { name: "Množství Prkno modřín" });
  await amount.fill("22");
  await expect(page.locator(".case-totals")).toContainText("15 400");
  await expect(page.locator(".case-save-state")).toContainText("Uloženo");

  // Only a really sent e-mail answers the customer; nothing in the order pretends it.
  await page.getByRole("tab", { name: "Komunikace", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Odeslat odpověď…" }),
  ).toBeVisible();
  await expect(page.locator('[data-action="caseSend"]')).toHaveCount(0);
  const reply = page.locator("#caseDraft");
  await reply.fill("");
  await reply.pressSequentially("Dobrý den, ozveme se zítra.", { delay: 10 });
  await expect(page.getByText("Ukládám text…")).toBeVisible();
  const send = page.getByRole("button", { name: "Odeslat odpověď…" });
  await expect(send).toBeEnabled();
  await send.click();
  await expect(page.getByRole("dialog")).toContainText(
    "Dobrý den, ozveme se zítra.",
  );
  await expect(page.getByRole("dialog")).toContainText("jana@example.invalid");
  await page.getByRole("button", { name: "Zrušit", exact: true }).click();
  expect((await workspace(page)).state.mails[0].draft).toBe(
    "Dobrý den, ozveme se zítra.",
  );

  // Leaving the order right after typing still saves the last words.
  await reply.pressSequentially(" Děkujeme.", { delay: 5 });
  await page.locator("aside").getByRole("link", { name: "Sklad" }).click();
  await expect(page).toHaveURL(/\/inventory$/);
  await expect
    .poll(async () => (await workspace(page)).state.mails[0].draft)
    .toBe("Dobrý den, ozveme se zítra. Děkujeme.");
  await page.goto("/cases/N-1001");

  await page.getByRole("tab", { name: "Kalkulace", exact: true }).click();
  await page
    .getByRole("button", { name: "Schválit nabídku", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Zákazník potvrdil – vytvořit zakázku" })
    .click();
  await expect(page.locator(".case-status")).toHaveText("Připraveno");

  // Real records are never called samples, on any screen of the daily work.
  for (const path of [
    "/",
    "/?view=pipeline",
    "/inbox?mail=imap-own",
    "/cases",
    "/cases/N-1001",
    "/cases/N-1001?section=communication",
    "/cases/N-1001?section=calculation",
    "/cases/N-1001?section=purchasing",
    "/cases/N-1001?section=delivery",
    "/cases/N-1001?section=documents",
    "/orders",
    "/inventory",
    "/purchases",
    "/deliveries",
    "/settings",
    "/settings/suppliers",
    "/settings/documents",
    "/settings/mail",
    "/settings/ai",
  ]) {
    await page.goto(path);
    await expect(page.locator("main footer")).toContainText("Vlastní firma");
    await expect(page.locator("main"), path).not.toContainText(
      /fiktivn|ukázk|\bdemo\b|simul|prototyp/i,
    );
  }

  await page.goto("/settings");
  await page
    .getByRole("button", { name: "Vymazat pracovní data", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText("nejde vrátit");
  await page
    .getByRole("button", { name: "Ano, vymazat data", exact: true })
    .click();
  await expect(page.locator(".settings-notice")).toContainText("vymazaná");
  const cleared = await workspace(page);
  for (const key of ["mails", "quotes", "orders", "products", "mailboxes"])
    expect(cleared.state[key], key).toEqual([]);

  await switchTo(page, demo.tenantId);
  await expect(page.locator(".demo")).toContainText("Demo prostředí");
  expect((await workspace(page)).state).toEqual(demo.state);
  expect(pageErrors).toEqual([]);
});
