import { readFile } from "node:fs/promises";
import { test, expect, type Locator, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { pdfPages } from "../helpers/pdf-text";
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

/** The provider's answer is mocked; the review and the saved lines are real. */
async function proposeWithAi(page: Page, ai: Locator) {
  const { state } = await workspace(page);
  const asked: unknown[] = [];
  await page.route("**/api/ai", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({
        json: {
          enabled: true,
          configured: true,
          mode: "hosted",
          provider: "OpenRouter",
          reason: "ready",
        },
      });
    asked.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        provider: "OpenRouter",
        proposal: {
          lines: [
            {
              productId: state.products[0].id,
              name: "Prkno modřín",
              unit: "m²",
              quantity: 22,
              reason: "„22 m²“",
            },
          ],
          missing: ["Impregnace"],
          place: "Brno, Lesnická 5",
          questions: ["Jaká tloušťka?"],
        },
      },
    });
  });
  await page.reload();
  await ai.getByRole("button", { name: "Navrhnout položky" }).click();
  await expect(ai).toContainText("V ceníku není: Impregnace.");
  await expect(ai).toContainText("Jaká tloušťka?");
  await expect(page.locator("#view")).toContainText("Kalkulace je prázdná.");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await ai.getByLabel("Množství Prkno modřín").fill("21,5");
  await ai.getByRole("button", { name: "Přidat do kalkulace (1)" }).click();
  await expect(page.locator(".case-notice")).toContainText("Zkontrolujte");
  expect(asked).toEqual([{ task: "quote", quoteId: "N-1001" }]);
  await page.unroute("**/api/ai");
}
test("an own company goes from a real inquiry to a confirmed order with its own goods and no demo wording", async ({
  page,
}) => {
  test.setTimeout(180000);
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

  // A new company is guided to its first offer; the data ticks the steps.
  await page.goto("/");
  const firstSteps = page.locator(".first-steps");
  await expect(firstSteps).toContainText("Hotovo 0 z 4");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await firstSteps
    .getByRole("link", { name: "Přidejte zboží, práci a ceny" })
    .click();
  await expect(page).toHaveURL(/\/inventory$/);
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
  const amount = page.getByRole("textbox", { name: "Množství Prkno modřín" });
  // Without AI on the server there is nothing to offer.
  const ai = page.locator(".ai-lines");
  await expect(ai).toHaveCount(0);
  await proposeWithAi(page, ai);
  await expect(amount).toHaveValue("21.5");
  await expect(page.locator("#qplace")).toHaveValue("Brno, Lesnická 5");
  expect((await workspace(page)).state.quotes[0].lines).toMatchObject([
    { qty: 21.5, price: 700, cost: 420 },
  ]);
  await page
    .getByRole("button", { name: "Odebrat položku Prkno modřín" })
    .click();

  await page
    .getByRole("button", { name: "+ Přidat položku", exact: true })
    .click();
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

  // Company details appear on the offer.
  await page.goto("/settings/company");
  await expect(page.getByLabel("Název firmy")).toHaveValue("Tesařství Zkouška");
  await page.getByLabel("Adresa sídla").fill("Příčná 12, 664 51 Šlapanice");
  await page.getByLabel("IČO", { exact: true }).fill("12345678");
  await page.getByRole("button", { name: "Uložit údaje" }).click();
  await expect(page.locator(".settings-error")).toContainText("IČO");
  await page.getByLabel("IČO", { exact: true }).fill("12345679");
  await page.getByRole("button", { name: "Uložit údaje" }).click();
  await expect(page.locator(".settings-notice")).toContainText("uložené");
  await page.getByLabel("Soubor s logem").setInputFiles({
    name: "logo.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAYAAAD/Rn+7AAAAQElEQVR4XmNgGAWjYGABI7r1/zP1/pPiJMbplzDMoCZgoqZhtACjDqQUjIYgpWA0BCkFoyFIKRgNwVEwCoY6AABVSAQYZs7khAAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  await expect(page.getByRole("img", { name: "Logo firmy" })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.goto("/cases/N-1001?section=calculation");
  // A discount changes every total and goes away as easily.
  const discount = page.getByLabel("Sleva", { exact: true });
  await discount.fill("10");
  await expect(page.locator(".case-discount")).toContainText(
    "−1\u00a0540 Kč z 15\u00a0400 Kč",
  );
  await expect(page.locator(".case-totals")).toContainText("13\u00a0860 Kč");
  await page.getByLabel("Jednotka slevy").selectOption("Kč bez DPH");
  await expect(page.locator(".case-totals")).toContainText("15\u00a0390 Kč");
  expect((await workspace(page)).state.quotes[0].discounts).toEqual([
    { version: 1, kind: "amount", value: "10" },
  ]);
  await discount.fill("");
  await expect(page.locator(".case-totals")).toContainText("15\u00a0400 Kč");
  await page.getByLabel("Zákazník na nabídce").fill("Dvořáková s.r.o.");
  await expect(page.locator(".case-save-state")).toContainText("Uloženo");
  await page
    .getByRole("button", { name: "Schválit nabídku", exact: true })
    .click();
  await expect(page.locator(".case-status")).toHaveText("Nabídka schválena");
  await expect(page.getByLabel("Zákazník na nabídce")).toBeDisabled();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Stáhnout PDF", exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("Nabidka-N-1001.pdf");
  const pdf = await readFile(await file.path());
  expect(pdf.toString("latin1"), "the logo is on the offer").toContain("/Im1");
  const printed = pdfPages(pdf).flat();
  for (const line of [
    "Tesařství Zkouška",
    "IČO 12345679",
    "Dvořáková s.r.o.",
    "18 634,00 Kč",
  ])
    expect(printed).toContain(line);

  // Sending needs a look at the exact recipient, text and document.
  await page.getByRole("button", { name: "Odeslat zákazníkovi…" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("jana@example.invalid");
  await expect(
    dialog.getByRole("link", { name: /Nabidka-N-1001\.pdf/ }),
  ).toHaveAttribute("href", /^blob:/);
  const confirmSend = dialog.getByRole("button", {
    name: "Odeslat",
    exact: true,
  });
  await expect(confirmSend).toBeDisabled();
  await dialog.getByRole("checkbox").check();
  await expect(confirmSend).toBeEnabled();
  await dialog.getByLabel("Text e-mailu").fill("Dobrý den, posíláme nabídku.");
  await expect(confirmSend, "another text needs another look").toBeDisabled();
  await dialog.getByRole("checkbox").check();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await confirmSend.click();
  // No server key in the fake environment: nothing leaves and the text stays.
  await expect(dialog.getByRole("alert")).toContainText("není na serveru");
  await expect(dialog.getByLabel("Text e-mailu")).toHaveValue(
    "Dobrý den, posíláme nabídku.",
  );
  await dialog.getByRole("button", { name: "Zrušit" }).click();
  await expect(page.locator(".case-status")).toHaveText("Nabídka schválena");

  await page
    .getByRole("button", { name: "Předal(a) jsem ji jinak", exact: true })
    .click();
  await expect(page.locator(".case-status")).toHaveText("Nabídka odeslána");
  // The reminder has its own text and the same review; nothing leaves here either.
  await page.getByRole("button", { name: "Připomenout e-mailem…" }).click();
  await expect(dialog).toContainText("Připomenout nabídku");
  await expect(dialog.getByLabel("Text e-mailu")).toHaveValue(
    /jste od nás dostali cenovou nabídku N-1001/,
  );
  await expect(page).toHaveTitle("Untangle | Pracovní prostor");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await dialog.getByRole("checkbox").check();
  await confirmSend.click();
  await expect(dialog.getByRole("alert")).toContainText("není na serveru");
  await dialog.getByRole("button", { name: "Zrušit" }).click();
  expect((await workspace(page)).state.quotes[0].offers[0].reminders).toBe(
    undefined,
  );

  await page
    .getByRole("button", { name: "Zákazník potvrdil – vytvořit zakázku" })
    .click();
  await expect(page.locator(".case-status")).toHaveText("Připraveno");
  // An invoice issued ahead of the delivery is noted with the order.
  await page.getByRole("tab", { name: "Dokumenty", exact: true }).click();
  const billing = page.locator(".billing-card");
  await expect(billing).toContainText("Po doručení vám fakturu připomeneme.");
  await billing.getByRole("button", { name: "Už je vyfakturovaná" }).click();
  await billing.getByLabel("Číslo faktury (nepovinné)").fill("2026-001");
  await billing
    .getByRole("button", { name: "Vyfakturováno", exact: true })
    .click();
  await expect(billing.locator(".due-tag")).toContainText("č. 2026-001");
  expect((await workspace(page)).state.orders[0].invoice.number).toBe(
    "2026-001",
  );
  // The order from an offer keeps real files, not only their names.
  const files = page.locator(".document-panel");
  await files.getByLabel(/^Soubor/).setInputFiles({
    name: "Výkres terasy.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\nFiktivní výkres\n%%EOF"),
  });
  await files.getByRole("button", { name: "Nahrát soubor" }).click();
  await expect(files.getByRole("list")).toContainText("Výkres terasy.pdf");
  await expect(page.locator("#docName")).toHaveCount(0);
  await expect(page).toHaveTitle("Untangle | Pracovní prostor");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const saved = (await workspace(page)).state.quotes[0];
  expect(saved.customer).toBe("Dvořáková s.r.o.");
  expect(saved.offers).toHaveLength(1);
  expect(saved.offers[0]).toMatchObject({ version: 1, via: "manual" });

  await page.goto("/");
  await expect(page.locator(".metric-card").first()).toContainText(
    "15\u00a0400 Kč",
  );
  await expect(firstSteps, "everything is done").toHaveCount(0);

  // A customer calls: the inquiry is written down and leads to its own calculation.
  await page.getByRole("link", { name: "Nová poptávka" }).click();
  await expect(page).toHaveURL(/\/cases\/new$/);
  await page.getByLabel("Zákazník", { exact: true }).fill("Eva Černá");
  await page.getByLabel("Co poptává").fill("Dubové schody");
  await page.getByRole("textbox", { name: "Telefon" }).fill("777 111 222");
  await page.getByLabel("Poznámka").fill("Schody do patra, 14 stupňů.");
  await page.getByRole("button", { name: "Uložit a spočítat cenu" }).click();
  await expect(page).toHaveURL(/\/cases\/N-1002\?section=calculation/);
  await page
    .getByRole("button", { name: "+ Přidat položku", exact: true })
    .click();
  await expect(page.locator(".case-totals")).toContainText("700");
  await page
    .getByRole("button", { name: "Schválit nabídku", exact: true })
    .click();
  await expect(page.locator(".offer-panel")).toContainText(
    "E-mail zákazníka tu chybí.",
  );
  await page.getByRole("tab", { name: "Komunikace", exact: true }).click();
  await expect(page.getByRole("link", { name: "Zavolat" })).toHaveAttribute(
    "href",
    "tel:777111222",
  );
  await page.getByRole("textbox", { name: "E-mail" }).fill("eva@");
  await page.getByRole("button", { name: "Uložit změny" }).click();
  await expect(page.locator(".case-error")).toContainText("Zkontrolujte");
  await page
    .getByRole("textbox", { name: "E-mail" })
    .fill("eva@example.invalid");
  await page.getByRole("button", { name: "Uložit změny" }).click();
  await expect(page.locator(".case-notice")).toContainText("Poptávka uložena.");
  await expect(page).toHaveTitle("Untangle | Pracovní prostor");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole("tab", { name: "Kalkulace", exact: true }).click();
  await page.getByRole("button", { name: "Odeslat zákazníkovi…" }).click();
  await expect(dialog).toContainText("Cenová nabídka: Dubové schody");
  await expect(dialog).toContainText("eva@example.invalid");
  await dialog.getByRole("button", { name: "Zrušit" }).click();
  // It is not an e-mail, so the inbox stays as it was.
  await page.goto("/inbox");
  await expect(page.locator(".mail-list-row")).toHaveCount(1);
  await page
    .locator(".mail-sender")
    .getByRole("link", { name: "Karta zákazníka" })
    .click();
  await expect(page.locator(".customer-hero")).toContainText(
    "Dvořáková s.r.o.",
  );
  await expect(page.locator(".customer-records").first()).toContainText(
    "N-1001",
  );
  await page.getByRole("link", { name: "Všichni zákazníci" }).click();
  await expect(page.locator(".customer-list li")).toHaveCount(2);
  await page.getByLabel("Hledat zákazníka").fill("cerna 777111222");
  await expect(page.locator(".customer-list li")).toHaveCount(1);
  await expect(page.locator(".customer-list li")).toContainText("Eva Černá");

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
    "/cases/new",
    "/cases/N-1002?section=communication",
    "/customers",
    "/customers/N-1002",
    "/orders",
    "/inventory",
    "/purchases",
    "/deliveries",
    "/settings",
    "/settings/company",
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
  // The company's details stay, so the guide continues from there until it is hidden.
  await page.goto("/");
  await expect(firstSteps).toContainText("Hotovo 1 z 4");
  await firstSteps.getByRole("button", { name: "Skrýt" }).click();
  await expect(firstSteps).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".steps-card")).toBeVisible();
  await expect(firstSteps).toHaveCount(0);

  await switchTo(page, demo.tenantId);
  await expect(page.locator(".demo")).toContainText("Demo prostředí");
  expect((await workspace(page)).state).toEqual(demo.state);
  expect(pageErrors).toEqual([]);
});
