import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("login gates data, cookie sessions persist drafts across browsers, stable React links work, and logout denies access", async ({
  page,
  browser,
}) => {
  const guestDataRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/workspace")
      guestDataRequests.push(request.url());
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /Máš práce nad hlavu/ }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page
        .getByRole("img", { name: /Majitel firmy/ })
        .evaluate((img) => (img as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  expect((await page.request.get("/api/workspace")).status()).toBe(401);
  expect((await page.request.post("/api/cases", { data: {} })).status()).toBe(
    401,
  );
  const login = page.getByRole("link", { name: "Přihlásit se", exact: true });
  await expect(login).toBeInViewport();
  await expect(login).toHaveAttribute("href", "/login");
  await page.getByRole("link", { name: "Kolik to stojí?" }).click();
  await expect(
    page.locator("#cena").getByRole("link", { name: "Pojďme to probrat" }),
  ).toBeInViewport();
  await login.click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Vítej zpět" })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("tester@example.invalid");
  expect(guestDataRequests).toEqual([]);
  await page.getByLabel("Heslo", { exact: true }).fill("wrong-password");
  await page.getByRole("button", { name: "Přihlásit se" }).click();
  await expect(page.locator("p[role=alert]")).toBeVisible();
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("tester@example.invalid");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-password-only");
  await page.getByRole("button", { name: "Přihlásit se" }).click();
  await expect(page).toHaveURL("http://127.0.0.1:3000/");
  await expect(page.getByText("Ukázková firma · Vlastník")).toBeVisible();
  const cookies = await page.context().cookies();
  expect(
    cookies
      .filter((cookie) => cookie.name.startsWith("sb-"))
      .every((cookie) => cookie.httpOnly),
  ).toBe(true);
  const badOrigin = await page.request.put("/api/workspace", {
    headers: { origin: "https://evil.invalid" },
    data: {},
  });
  expect(badOrigin.status()).toBe(403);
  await page.goto("/inbox?mail=demo-mail-1");
  const draft = page.getByRole("textbox", {
    name: "Návrh odpovědi",
    exact: true,
  });
  await draft.fill("Fiktivní návrh uložený v databázi.");
  await expect(page.getByText("Uloženo v pracovním prostoru.")).toBeVisible();
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  const second = await browser.newContext({
    storageState: { cookies, origins: [] },
  });
  try {
    const another = await second.newPage();
    await another.goto("/inbox");
    await expect(
      another.getByRole("textbox", { name: "Návrh odpovědi", exact: true }),
    ).toHaveValue("Fiktivní návrh uložený v databázi.");
  } finally {
    await second.close();
  }
  await page
    .getByRole("button", { name: /Vytvořit kalkulaci|Otevřít kalkulaci/ })
    .click();
  await expect(page).toHaveURL(/\/cases\/N-1001/);
  await expect(page.locator(".case-save-state")).toHaveText(
    "Uloženo v pracovním prostoru",
  );
  await page.locator("#qplace").fill("Fiktivní místo");
  await expect(page.locator(".case-save-state")).toHaveText(
    "Uloženo v pracovním prostoru",
  );
  await page.reload();
  await expect(page.locator("#qplace")).toHaveValue("Fiktivní místo");
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  await page.goto("/");
  await page.getByRole("button", { name: "Účet – nabídka" }).click();
  await expect(
    page.getByText("tester@example.invalid", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Odhlásit se", exact: true }).click();
  await expect(page).toHaveURL(/signedOut=1/);
  await expect(page.getByRole("status")).toHaveText(
    "Odhlášení proběhlo v pořádku.",
  );
  expect((await page.request.get("/api/workspace")).status()).toBe(401);
  await page.goto("/login");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({ path: `test-results/cloud-login-${width}.png` });
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  }
});

test("failed cloud saves retain the draft and cannot approve or open a quote", async ({
  page,
}) => {
  await page.goto("/login");
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("tester@example.invalid");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-password-only");
  await page.getByRole("button", { name: "Přihlásit se" }).click();
  await page.goto("/inbox");
  const draft = page.getByRole("textbox", {
    name: "Návrh odpovědi",
    exact: true,
  });
  await expect(draft).toBeVisible();
  await page.route("**/api/workspace", async (route) => {
    if (route.request().method() === "PUT")
      await route.fulfill({ status: 409, json: { error: "Conflict" } });
    else await route.continue();
  });
  await draft.fill("Neuložený fiktivní návrh.");
  await expect(page.locator("p[role=alert]")).toBeVisible();
  await expect(draft).toHaveValue("Neuložený fiktivní návrh.");
  await expect(
    page.getByRole("button", { name: /Schválit odpověď|Odpověď schválena/ }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: /Vytvořit kalkulaci|Otevřít kalkulaci/ }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Účet – nabídka" }).click();
  await page.getByRole("button", { name: "Odhlásit se", exact: true }).click();
  await expect(
    page.getByText(
      "Změny nejsou potvrzené. Před odhlášením si zkopírujte rozepsaný text.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Odhlásit bez uložení" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Odhlášení proběhlo v pořádku.",
  );
  expect((await page.request.get("/api/workspace")).status()).toBe(401);
});

test("account navigation works on mobile and logout is available on React orders", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("tester@example.invalid");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-password-only");
  await page.getByRole("button", { name: "Přihlásit se" }).click();
  const account = page.getByRole("button", { name: "Účet – nabídka" });
  await account.click();
  await expect(
    page.getByText("tester@example.invalid", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Odhlásit se", exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: "test-results/account-mobile.png" });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(account).toBeFocused();
  await expect(account).toHaveAttribute("aria-expanded", "false");
  await account.click();
  await page.getByRole("link", { name: "Úvodní stránka" }).click();
  await expect(
    page
      .getByRole("link", { name: "Otevřít pracovní prostor", exact: true })
      .first(),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Otevřít pracovní prostor", exact: true })
    .first()
    .click();
  await expect(
    page.getByRole("button", { name: "Průběh zakázek", exact: true }),
  ).toBeVisible();
  await page.goto("/orders");
  await expect(page).toHaveURL(/\/orders$/);
  await page.getByRole("button", { name: "Účet – nabídka" }).click();
  await expect(
    page.getByRole("button", { name: "Odhlásit se", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Odhlásit se", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Odhlášení proběhlo v pořádku.",
  );
  await page.goto("/inbox");
  await expect(page).toHaveURL(/\/login$/);
});

test("case command conflicts retain unsaved input and block simulated approval", async ({
  page,
}) => {
  await page.goto("/login");
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("tester@example.invalid");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-password-only");
  await page.getByRole("button", { name: "Přihlásit se" }).click();
  await page.goto("/inbox");
  await page
    .getByRole("button", { name: /Vytvořit kalkulaci|Otevřít kalkulaci/ })
    .click();
  await expect(page).toHaveURL(/\/cases\/N-1001/);
  await expect(page.locator("#qplace")).toBeVisible();
  await page.route("**/api/cases", (route) =>
    route.fulfill({
      status: 409,
      json: { error: "Data se změnila. Obnovte stránku." },
    }),
  );
  await page.locator("#qplace").fill("Neuložené fiktivní místo");
  await expect(page.locator(".case-error")).toBeVisible();
  await expect(page.locator("#qplace")).toHaveValue("Neuložené fiktivní místo");
  await expect(
    page.getByRole("button", { name: "Schválit a odeslat nabídku (demo)" }),
  ).toBeDisabled();
  await page.getByRole("tab", { name: "Přehled", exact: true }).click();
  await page.getByRole("tab", { name: "Kalkulace", exact: true }).click();
  await expect(page.locator("#qplace")).toHaveValue("Neuložené fiktivní místo");
});

test("inventory proposals use authenticated commands, persist once and reject stale edits", async ({
  page,
}) => {
  expect(
    (await page.request.post("/api/inventory", { data: {} })).status(),
  ).toBe(401);
  await page.goto("/login");
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("tester@example.invalid");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-password-only");
  await page.getByRole("button", { name: "Přihlásit se" }).click();
  await page.goto("/inventory?product=larch-decking");
  await page.getByRole("button", { name: "Připravit doplnění (demo)" }).click();
  await expect(page.locator(".inventory-notice")).toContainText("je uložen");
  await page.reload();
  await expect(
    page.getByText("Návrh doplnění už je evidovaný.", { exact: false }),
  ).toBeVisible();
  const response = await page.request.get("/api/workspace");
  const workspace = await response.json();
  expect(
    workspace.state.purchases.filter(
      (item: { id: string }) => item.id === "stock-minimum-larch-decking",
    ),
  ).toHaveLength(1);
  expect(workspace.state.stock[0].qty).toBe(12);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  await page
    .getByRole("link", { name: "Detail KVH 120 × 160", exact: true })
    .click();
  await page.route("**/api/inventory", (route) =>
    route.fulfill({ status: 409, json: { error: "Conflict" } }),
  );
  await page.getByRole("button", { name: "Připravit doplnění (demo)" }).click();
  await expect(page.locator(".inventory-error")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Připravit doplnění (demo)" }),
  ).toBeDisabled();
  await expect(page.locator(".inventory-notice")).toBeEmpty();
});

test("purchasing commands persist manual proposals and simulation states while failed saves retain drafts", async ({
  page,
}) => {
  expect(
    (await page.request.post("/api/purchases", { data: {} })).status(),
  ).toBe(401);
  await page.goto("/login");
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("tester@example.invalid");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-password-only");
  await page.getByRole("button", { name: "Přihlásit se" }).click();
  await page.goto("/purchases");
  await page.getByRole("button", { name: "+ Nový návrh" }).click();
  await page.getByLabel("Množství", { exact: true }).fill("1,5");
  await page.getByRole("button", { name: "Připravit návrh (demo)" }).click();
  await expect(page.locator(".purchase-notice")).toContainText("Návrh uložen");
  await expect(page).toHaveURL(/purchase=manual-/);
  await expect(
    page.getByRole("heading", { name: "Možný překryv nákupů" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Schválit nákup (demo)", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Potvrdit příjem (demo)", exact: true })
    .click();
  await page.reload();
  await expect(
    page.locator(".purchase-detail .purchase-badge").first(),
  ).toHaveText("Přijato (demo)");
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  const saved = await (await page.request.get("/api/workspace")).json();
  expect(saved.state.stock[0].qty).toBe(13.5);
  await page.getByRole("button", { name: "+ Nový návrh" }).click();
  await page.getByLabel("Množství", { exact: true }).fill("6");
  await page.route("**/api/purchases", (route) =>
    route.fulfill({ status: 409, json: { error: "Conflict" } }),
  );
  const before = page.url();
  await page.getByRole("button", { name: "Připravit návrh (demo)" }).click();
  await expect(page.locator(".purchase-error")).toBeVisible();
  await expect(page.getByLabel("Množství", { exact: true })).toHaveValue("6");
  await expect(page.locator(".purchase-notice")).toBeEmpty();
  expect(page.url()).toBe(before);
  await expect(
    page.getByRole("button", { name: "Připravit návrh (demo)" }),
  ).toBeDisabled();
});

test("delivery commands persist distance and standalone completion; conflicts retain unsaved distance", async ({
  page,
}) => {
  expect(
    (await page.request.post("/api/deliveries", { data: {} })).status(),
  ).toBe(401);
  await page.goto("/login");
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("tester@example.invalid");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-password-only");
  await page.getByRole("button", { name: "Přihlásit se" }).click();
  await page.goto("/deliveries");
  await page.getByRole("button", { name: "+ Nová trasa" }).click();
  await expect(page.locator(".delivery-run-tab")).toHaveCount(1);
  await page.getByLabel("Vzdálenost trasy (km)").fill("17,5");
  await page
    .getByRole("button", { name: "Uložit vzdálenost", exact: true })
    .click();
  await expect(page.locator(".delivery-notice")).toHaveText(
    "Plán rozvozu uložen.",
  );
  await page.reload();
  await expect(page.getByLabel("Vzdálenost trasy (km)")).toHaveValue("17.5");
  const first = page.locator(".delivery-stop").first();
  await first
    .getByRole("button", { name: "Zahájit rozvoz (demo)", exact: true })
    .click();
  await first
    .getByRole("button", { name: "Potvrdit doručení (demo)", exact: true })
    .click();
  await expect(page.locator(".delivery-stop")).toHaveCount(1);
  await page.reload();
  await expect(page.locator(".delivery-stop")).toHaveCount(1);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  const saved = await (await page.request.get("/api/workspace")).json();
  expect(saved.state.orders[0].status).toBe("Dokončeno");
  expect(saved.state.routeOrderIds).not.toContain("demo-order-1");
  await page.route("**/api/deliveries", (route) =>
    route.fulfill({ status: 409, json: { error: "Conflict" } }),
  );
  await page.getByLabel("Vzdálenost trasy (km)").fill("44");
  await page
    .getByRole("button", { name: "Uložit vzdálenost", exact: true })
    .click();
  await expect(page.locator(".delivery-error")).toBeVisible();
  await expect(page.getByLabel("Vzdálenost trasy (km)")).toHaveValue("44");
  await expect(page.locator(".delivery-notice")).toBeEmpty();
  await expect(
    page
      .getByRole("button", { name: "Zahájit rozvoz (demo)", exact: true })
      .first(),
  ).toBeDisabled();
});

test("proof of delivery saves who received it and a photo as an order document", async ({
  page,
}) => {
  await page.goto("/login");
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("tester@example.invalid");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-password-only");
  await page.getByRole("button", { name: "Přihlásit se" }).click();
  await page.goto("/deliveries");
  // The earlier delivery test may have left a route for today; reuse it.
  await expect(
    page.getByRole("button", { name: "+ Nová trasa" }),
  ).toBeVisible();
  if (!(await page.locator(".delivery-run-tab").count()))
    await page.getByRole("button", { name: "+ Nová trasa" }).click();
  await page.locator(".delivery-run-tab").first().click();
  await page
    .getByRole("combobox", { name: "Zařadit do trasy" })
    .first()
    .selectOption({ index: 1 });
  const first = page.locator(".delivery-run-detail .delivery-stop").first();
  await expect(first).toBeVisible();
  await first
    .getByRole("button", { name: "Zahájit rozvoz (demo)", exact: true })
    .click();
  await first
    .getByRole("button", { name: "Potvrdit doručení (demo)", exact: true })
    .click();
  // Proof of delivery with a photo stored as a private order document.
  const delivered = first;
  await delivered.getByRole("button", { name: "Doplnit potvrzení" }).click();
  await delivered.getByLabel("Převzal(a)").fill("Zákazník");
  await delivered.getByLabel("Fotka nebo podepsaný dodací list").setInputFiles({
    name: "foto.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  await delivered.getByRole("button", { name: "Uložit potvrzení" }).click();
  await expect(delivered).toContainText("Převzal(a): Zákazník");
  await expect(
    delivered.getByRole("link", { name: "1 příloha" }),
  ).toBeVisible();
  const proofs = Object.values(
    (await (await page.request.get("/api/workspace")).json()).state
      .deliveryProofs,
  ) as { receivedBy: string; documentIds: string[] }[];
  expect(proofs).toHaveLength(1);
  expect(proofs[0].receivedBy).toBe("Zákazník");
  expect(proofs[0].documentIds).toHaveLength(1);
  // The photo is a private company document; remove it so later specs start empty.
  await page.goto("/settings/documents");
  await page
    .getByRole("button", { name: "Smazat foto.png", exact: true })
    .click();
  await page.getByLabel("Rozumím, soubor nepůjde obnovit.").check();
  await page
    .getByRole("button", { name: "Smazat soubor", exact: true })
    .click();
  await expect(
    page.getByText("Firma zatím nemá žádné dokumenty."),
  ).toBeVisible();
});

test("delivery notice is sent from the app only after review", async ({
  page,
}) => {
  await page.goto("/login");
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("tester@example.invalid");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-password-only");
  await page.getByRole("button", { name: "Přihlásit se" }).click();
  await page.goto("/deliveries");
  await expect(
    page.getByRole("button", { name: "+ Nová trasa" }),
  ).toBeVisible();
  if (!(await page.locator(".delivery-run-tab").count()))
    await page.getByRole("button", { name: "+ Nová trasa" }).click();
  await page.locator(".delivery-run-tab").first().click();
  // A manual stop of its own, so earlier specs' finished stops do not matter.
  await page.getByRole("button", { name: "+ Ruční zastávka" }).click();
  await page.getByLabel("Co se veze nebo vyzvedává").fill("Avízo test");
  await page.getByRole("combobox", { name: "Adresa" }).fill("Brno, Hájecká 12");
  await page.getByRole("button", { name: "Uložit zastávku" }).click();
  const stop = page
    .locator(".delivery-run-detail .delivery-stop")
    .filter({ hasText: "Avízo test" })
    .first();
  await stop.getByRole("button", { name: /^Avízo/ }).click();
  // Without a connected mailbox only the own mail program is offered.
  await expect(
    stop.getByText(
      "Odeslat přímo z aplikace jde po připojení firemní schránky",
    ),
  ).toBeVisible();
  // Pretend a connected mailbox; the mail command itself is intercepted.
  await page.route("**/api/workspace", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    body.state.mailboxes = [
      {
        id: "mbx-test",
        label: "Firma",
        address: "firma@example.cz",
        provider: "Gmail",
        connection: "connected",
      },
    ];
    await route.fulfill({ response, json: body });
  });
  let sent: Record<string, unknown> | null = null;
  await page.route("**/api/mail", async (route) => {
    sent =
      route.request().postDataJSON().command ?? route.request().postDataJSON();
    await route.fulfill({
      status: 400,
      json: { error: "Testovací odmítnutí." },
    });
  });
  await page.reload();
  await page.locator(".delivery-run-tab").first().click();
  const again = page
    .locator(".delivery-run-detail .delivery-stop")
    .filter({ hasText: "Avízo test" })
    .first();
  await again.getByRole("button", { name: /^Avízo/ }).click();
  await again.getByLabel("E-mail zákazníka").fill("zakaznik@example.cz");
  await again
    .getByRole("button", { name: "Zkontrolovat a odeslat z aplikace" })
    .click();
  const review = again.getByRole("group", { name: "Kontrola avíza" });
  await expect(review).toContainText("firma@example.cz");
  await expect(review).toContainText("zakaznik@example.cz");
  await expect(again.getByLabel("Text avíza")).toHaveAttribute("readonly", "");
  const sendButton = review.getByRole("button", { name: "Odeslat avízo" });
  await expect(sendButton).toBeDisabled();
  expect(sent).toBeNull();
  await review.getByRole("switch").check();
  await sendButton.click();
  await expect(review.getByRole("alert")).toContainText("Testovací odmítnutí.");
  expect(sent).toMatchObject({
    kind: "mail-notice",
    mailboxId: "mbx-test",
    to: "zakaznik@example.cz",
  });
  expect(String((sent as unknown as { body: string }).body)).toBe(
    await again.getByLabel("Text avíza").inputValue(),
  );
});

test("settings reset is scoped to the signed-in demo workspace and failures leave data intact", async ({
  page,
}) => {
  expect(
    (await page.request.post("/api/settings", { data: {} })).status(),
  ).toBe(401);
  await page.goto("/login");
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("tester@example.invalid");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-password-only");
  await page.getByRole("button", { name: "Přihlásit se" }).click();
  await page.goto("/settings");
  await expect(
    page.getByRole("heading", { name: "Ukázková firma", exact: true }),
  ).toBeVisible();
  const before = await (await page.request.get("/api/workspace")).json();
  await page
    .getByRole("button", { name: "Obnovit ukázková data", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Obnovit tuto ukázku?" });
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", { name: "Ano, obnovit data", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator(".settings-notice")).toHaveText(
    "Ukázková data byla obnovena.",
  );
  await page.reload();
  const after = await (await page.request.get("/api/workspace")).json();
  expect(after.tenantId).toBe(before.tenantId);
  expect(after.state.purchases).toHaveLength(0);
  expect(after.state.quotes).toHaveLength(0);
  expect(after.state.km).toBe(42);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  await page.getByRole("button", { name: "Účet – nabídka" }).click();
  await expect(
    page.getByText("tester@example.invalid", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Obnovit ukázková data", exact: true })
    .click();
  await expect(dialog).toBeVisible();
  await page.route("**/api/settings", (route) =>
    route.fulfill({ status: 503, json: { error: "Unavailable" } }),
  );
  await dialog
    .getByRole("button", { name: "Ano, obnovit data", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(page.locator(".settings-notice")).toBeEmpty();
  await expect(
    dialog.getByRole("button", { name: "Ano, obnovit data", exact: true }),
  ).toBeDisabled();
});

test("order commands persist standalone records and delivery links; conflicts retain edits without browser storage", async ({
  page,
}) => {
  expect((await page.request.post("/api/orders", { data: {} })).status()).toBe(
    401,
  );
  await page.goto("/login");
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("tester@example.invalid");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-password-only");
  await page.getByRole("button", { name: "Přihlásit se" }).click();
  await page.goto("/orders");
  await page.getByRole("button", { name: "Nová zakázka", exact: true }).click();
  await page
    .getByLabel("Název zakázky", { exact: true })
    .fill("Cloudová ukázková zakázka");
  await page.getByLabel("Zákazník", { exact: true }).fill("Fiktivní firma");
  await page.getByLabel("Místo dodání", { exact: true }).fill("Fiktivní místo");
  await page
    .getByRole("button", { name: "Vytvořit zakázku", exact: true })
    .click();
  await expect(page).toHaveURL(/\/orders\/manual-order-/);
  await page.reload();
  await expect(
    page.getByRole("heading", {
      name: "Cloudová ukázková zakázka",
      exact: true,
    }),
  ).toBeVisible();
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  await page.getByLabel("Ručně jsem ověřil/a dostupnost materiálu.").check();
  await page
    .getByRole("button", { name: "Označit jako připravenou (demo)" })
    .click();
  await page
    .getByRole("button", { name: "Zařadit do plánu", exact: true })
    .click();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Zahájit rozvoz (demo)", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "Odebrat z plánu", exact: true })
    .click();
  await page.route("**/api/orders", (route) =>
    route.fulfill({ status: 409, json: { error: "Conflict" } }),
  );
  await page
    .getByLabel("Název zakázky", { exact: true })
    .fill("Neuložená změna");
  await page.getByRole("button", { name: "Uložit údaje", exact: true }).click();
  await expect(page.locator(".order-error")).toBeVisible();
  await expect(page.getByLabel("Název zakázky", { exact: true })).toHaveValue(
    "Neuložená změna",
  );
  await expect(
    page.getByRole("button", { name: "Zařadit do plánu", exact: true }),
  ).toBeDisabled();
  await expect(page.locator(".order-notice")).toHaveCount(0);
  const saved = await (await page.request.get("/api/workspace")).json();
  expect(
    saved.state.orders.some(
      (order: { name: string }) => order.name === "Cloudová ukázková zakázka",
    ),
  ).toBe(true);
  expect(
    saved.state.orders.some(
      (order: { name: string }) => order.name === "Neuložená změna",
    ),
  ).toBe(false);
  for (const path of ["/prototype", "/index.html", "/cloud-bridge.js"]) {
    expect((await page.request.get(path)).status(), path).toBe(404);
  }
});

test("normalized cloud quotation workflow persists revisions, purchasing, delivery and reload through real SQL", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto("/login");
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("tester@example.invalid");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-password-only");
  await page.getByRole("button", { name: "Přihlásit se", exact: true }).click();
  await page.goto("/settings");
  await page
    .getByRole("button", { name: "Obnovit ukázková data", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Obnovit tuto ukázku?" });
  await dialog
    .getByRole("button", { name: "Ano, obnovit data", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  await page.goto("/inbox?mail=demo-mail-1");
  await page
    .getByRole("button", { name: "Vytvořit kalkulaci", exact: true })
    .click();
  await expect(page).toHaveURL(/\/cases\/N-1001/);
  await page.locator("#qplace").fill("Fiktivní doručovací místo");
  await expect(page.locator(".case-save-state")).toContainText("Uloženo");
  await page
    .getByRole("button", {
      name: "Schválit a odeslat nabídku (demo)",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Vytvořit novou revizi", exact: true })
    .click();
  await page
    .getByRole("textbox", {
      name: "Množství Terasové prkno modřín",
      exact: true,
    })
    .fill("22,5");
  await expect(page.locator(".case-save-state")).toContainText("Uloženo");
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
    .getByRole("button", {
      name: "Připravit nákup chybějících položek",
      exact: true,
    })
    .click();
  for (let index = 0; index < 2; index++) {
    await page.locator('a[href^="/purchases?purchase="]').nth(index).click();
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
  await page.getByLabel("Dostupnost materiálu jsem ručně ověřil(a).").check();
  await page
    .getByRole("button", { name: "Materiál ověřen – připraveno", exact: true })
    .click();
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
  await page.goto("/cases/N-1001");
  await page.reload();
  await expect(page.locator(".case-status")).toHaveText("Dokončeno");
  const saved = await (await page.request.get("/api/workspace")).json();
  expect(saved.state.quotes[0].approvedRevisions).toHaveLength(2);
  expect(saved.state.quotes[0].approvedRevisions[0].lines[0].qty).toBe(22);
  expect(saved.state.quotes[0].approvedRevisions[1].lines[0].qty).toBe(22.5);
  expect(
    saved.state.purchases.every((p: { received: boolean }) => p.received),
  ).toBe(true);
  expect(saved.state.stock[0].qty).toBe(0);
  expect(saved.state.routeOrderIds).not.toContain("order-N-1001");
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  expect(saved.state.products).toHaveLength(6);
  expect(saved.state.suppliers).toHaveLength(2);
  expect(
    saved.state.purchases.every((p: { supplierId: string }) =>
      ["supplier-a", "supplier-b"].includes(p.supplierId),
    ),
  ).toBe(true);
  await page.goto("/settings/suppliers?supplier=supplier-a");
  await expect(page.locator("#supplier-detail-heading")).toHaveText(
    "Dodavatel A – dřevo",
  );
  await expect(
    page.locator('.settings-supplier-detail a[href^="/inventory?product="]'),
  ).toHaveCount(3);
  const linkedPurchase = page
    .locator('.settings-supplier-detail a[href^="/purchases?purchase="]')
    .first();
  await linkedPurchase.click();
  await expect(page.locator(".purchase-detail")).toBeVisible();
  await page
    .getByRole("link", { name: "Materiál zakázky ↗", exact: true })
    .click();
  await expect(page).toHaveURL(/\/cases\/N-1001/);
  // Whole-state compatibility cannot alter a received commercial purchase either.
  const tamperedPurchase = structuredClone(saved);
  tamperedPurchase.state.purchases[0].quantity = 999;
  const deniedPurchase = await page.request.put("/api/workspace", {
    headers: { origin: "http://127.0.0.1:3000" },
    data: {
      revision: saved.revision,
      scope: {
        tenantId: saved.tenantId,
        selectionVersion: saved.selectionVersion,
      },
      state: tamperedPurchase.state,
    },
  });
  expect(deniedPurchase.status()).toBe(503);
  // The older compatibility PUT cannot rewrite a sealed historical version.
  saved.state.quotes[0].approvedRevisions[0].lines[0].price = 1;
  const denied = await page.request.put("/api/workspace", {
    headers: { origin: "http://127.0.0.1:3000" },
    data: {
      revision: saved.revision,
      scope: {
        tenantId: saved.tenantId,
        selectionVersion: saved.selectionVersion,
      },
      state: saved.state,
    },
  });
  expect(denied.status()).toBe(503);
  const retained = await (await page.request.get("/api/workspace")).json();
  expect(retained.revision).toBe(saved.revision);
  expect(retained.state.quotes[0].approvedRevisions[0].lines[0].price).toBe(
    890,
  );
});

test("cloud inbox stores multiple accounts and filters by recipient address independent of provider", async ({
  page,
}) => {
  await page.goto("/login");
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("tester@example.invalid");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-password-only");
  await page.getByRole("button", { name: "Přihlásit se", exact: true }).click();
  const before = await (await page.request.get("/api/workspace")).json();
  const state = structuredClone(before.state);
  state.mailboxes = [
    {
      id: "custom-sales",
      label: "Poptávky",
      address: "sales@example.invalid",
      provider: "Vlastní hosting",
      connection: "disconnected",
    },
    {
      id: "custom-orders",
      label: "Objednávky",
      address: "orders@example.invalid",
      provider: "Vlastní hosting",
      connection: "disconnected",
    },
  ];
  state.mails.forEach(
    (mail: { mailboxId?: string; recipientAddress?: string }) => {
      delete mail.mailboxId;
      delete mail.recipientAddress;
    },
  );
  Object.assign(state.mails[0], {
    mailboxId: "custom-sales",
    recipientAddress: "sales@example.invalid",
    provider: "Vlastní hosting",
  });
  Object.assign(state.mails[1], {
    mailboxId: "custom-orders",
    recipientAddress: "orders@example.invalid",
    provider: "Vlastní hosting",
  });
  const saved = await page.request.put("/api/workspace", {
    headers: { origin: "http://127.0.0.1:3000" },
    data: {
      revision: before.revision,
      scope: {
        tenantId: before.tenantId,
        selectionVersion: before.selectionVersion,
      },
      state,
    },
  });
  expect(saved.status()).toBe(200);
  await page.goto("/inbox");
  await page
    .locator(".provider-filters")
    .getByRole("button", { name: /orders@example.invalid/ })
    .click();
  await expect(page.locator(".mail-list-item")).toHaveCount(1);
  await expect(page.locator("#mail-subject")).toHaveText(
    "Atypické KVH hranoly",
  );
  await page
    .locator("#draft")
    .fill("Fiktivní koncept pro konkrétní příjemní adresu.");
  await expect(
    page.getByText("Uloženo v pracovním prostoru.", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator("#draft")).toHaveValue(
    "Fiktivní koncept pro konkrétní příjemní adresu.",
  );
  const retained = await (await page.request.get("/api/workspace")).json();
  expect(retained.state.mailboxes).toHaveLength(2);
  expect(retained.state.mails[1].recipientAddress).toBe(
    "orders@example.invalid",
  );
  expect(retained.state.mails[1].sent).toBe(false);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  await page
    .locator(".provider-filters")
    .getByRole("button", { name: /Bez přiřazené adresy/ })
    .click();
  await expect(page.locator(".mail-list-item")).toHaveCount(1);
});

test("assistant commands persist stable turns, reject forged answers, retain failed questions and clear reviewed history", async ({
  page,
}) => {
  expect(
    (await page.request.post("/api/assistant", { data: {} })).status(),
  ).toBe(401);
  await page.goto("/login");
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("tester@example.invalid");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-password-only");
  await page.getByRole("button", { name: "Přihlásit se", exact: true }).click();
  await page.goto("/");
  await page.getByRole("button", { name: "✦ AI asistent" }).click();
  const input = page.getByLabel("Zpráva asistentovi");
  await input.fill("Kdo čeká na odpověď?");
  await input.press("Enter");
  await expect(page.locator(".chat-answer")).toContainText(
    "Nevyřízené e-maily",
  );
  const saved = await (await page.request.get("/api/workspace")).json();
  const turn = saved.state.chat.at(-1);
  expect(turn.id).toMatch(/^turn-/);
  expect(
    (
      await page.request.post("/api/assistant", {
        headers: { origin: "http://127.0.0.1:3000" },
        data: {
          revision: saved.revision,
          scope: {
            tenantId: saved.tenantId,
            selectionVersion: saved.selectionVersion,
          },
          command: {
            kind: "assistant-ask",
            requestId: "forged",
            question: "Dotaz",
            answer: "Injected answer",
          },
        },
      })
    ).status(),
  ).toBe(400);
  const retried = await page.request.post("/api/assistant", {
    headers: { origin: "http://127.0.0.1:3000" },
    data: {
      revision: saved.revision,
      scope: {
        tenantId: saved.tenantId,
        selectionVersion: saved.selectionVersion,
      },
      command: { kind: "assistant-ask", requestId: turn.id, question: turn.q },
    },
  });
  expect(retried.status()).toBe(200);
  expect((await retried.json()).state.chat).toHaveLength(1);
  await page.reload();
  await page.getByRole("button", { name: "✦ AI asistent" }).click();
  await expect(page.locator(".chat-user")).toHaveCount(1);
  await page.route("**/api/assistant", (route) =>
    route.fulfill({ status: 409, json: { error: "Conflict" } }),
  );
  await input.fill("Neuložený fiktivní dotaz");
  await input.press("Enter");
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await expect(input).toHaveValue("Neuložený fiktivní dotaz");
  await expect(page.locator(".chat-user")).toHaveCount(1);
  await page.getByRole("button", { name: "Vymazat chat", exact: true }).click();
  await expect(page.locator(".chat-user")).toHaveCount(1);
  await page.unroute("**/api/assistant");
  await page.reload();
  await page.getByRole("button", { name: "✦ AI asistent" }).click();
  await page.getByRole("button", { name: "Vymazat chat", exact: true }).click();
  await expect(page.locator(".chat-user")).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "✦ AI asistent" }).click();
  await expect(page.locator(".chat-user")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});

test("audit API exposes only committed metadata and keeps history after a reviewed reset", async ({
  page,
}) => {
  expect((await page.request.get("/api/audit")).status()).toBe(401);
  await page.goto("/login");
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("tester@example.invalid");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-password-only");
  await page.getByRole("button", { name: "Přihlásit se", exact: true }).click();
  const before = await (await page.request.get("/api/workspace")).json();
  const saved = await page.request.put("/api/workspace", {
    headers: { origin: "http://127.0.0.1:3000" },
    data: {
      revision: before.revision,
      scope: {
        tenantId: before.tenantId,
        selectionVersion: before.selectionVersion,
      },
      state: { ...before.state, km: before.state.km + 1 },
    },
  });
  expect(saved.status()).toBe(200);
  const audit = await (
    await page.request.get("/api/audit?limit=2", {
      headers: {
        "x-workspace-id": before.tenantId,
        "x-workspace-selection": String(before.selectionVersion),
      },
    })
  ).json();
  expect(audit.items[0].revision).toBe(before.revision + 1);
  expect(Object.keys(audit.items[0]).sort()).toEqual([
    "actor_id",
    "previous_revision",
    "recorded_at",
    "revision",
  ]);
  expect((await page.request.get("/api/audit?tenantId=foreign")).status()).toBe(
    400,
  );
  expect((await page.request.get("/api/audit?limit=101")).status()).toBe(400);
  await page.goto("/settings");
  await page
    .getByRole("link", { name: "Historie změn ↗", exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Potvrzená uložení", exact: true }),
  ).toContainText(`Uložení č. ${before.revision + 1}`);
  await page.goto("/settings");
  await page
    .getByRole("button", { name: "Obnovit ukázková data", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Obnovit tuto ukázku?" })
    .getByRole("button", { name: "Ano, obnovit data", exact: true })
    .click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  const after = await (
    await page.request.get("/api/audit?limit=100", {
      headers: {
        "x-workspace-id": before.tenantId,
        "x-workspace-selection": String(before.selectionVersion),
      },
    })
  ).json();
  expect(
    after.items.some(
      (item: { revision: number }) => item.revision === before.revision + 1,
    ),
  ).toBe(true);
  expect(after.items[0].revision).toBe(before.revision + 2);
});

for (const width of [1440, 390])
  test(`audit history visual accessibility keyboard and failed reads ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/login");
    await page
      .getByLabel("E-mail", { exact: true })
      .fill("tester@example.invalid");
    await page
      .getByLabel("Heslo", { exact: true })
      .fill("fixture-password-only");
    await page
      .getByRole("button", { name: "Přihlásit se", exact: true })
      .click();
    const data = {
      items: [
        {
          revision: 42,
          previous_revision: 41,
          actor_id: "00000000-0000-4000-8000-000000000001",
          recorded_at: "2026-12-14T08:00:00Z",
        },
        {
          revision: 41,
          previous_revision: 40,
          actor_id: null,
          recorded_at: "2026-12-14T07:00:00Z",
        },
      ],
      nextBeforeRevision: 41,
    };
    await page.route("**/api/audit**", (route) =>
      route.fulfill({ status: 200, json: data }),
    );
    await page.goto("/settings/history");
    const region = page.getByRole("region", {
      name: "Potvrzená uložení",
      exact: true,
    });
    await expect(region).toContainText("Uložení č. 42");
    await expect(
      page.getByText("Načítání historie…", { exact: true }),
    ).not.toBeVisible();
    await page.mouse.move(0, 0);
    if (process.env.AUDIT_VISUAL_CAPTURE)
      await page.screenshot({
        path: `tests/baseline/history/${width}.png`,
        fullPage: true,
      });
    else
      await expect(page).toHaveScreenshot(["history", `${width}.png`], {
        fullPage: true,
      });
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await region.focus();
    await expect(region).toBeFocused();
    if (width === 390) {
      await page.keyboard.press("ArrowRight");
      await expect
        .poll(() => region.evaluate((el) => el.scrollLeft))
        .toBeGreaterThan(0);
    }
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("button", { name: "Načíst znovu", exact: true }),
    ).toBeFocused();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    expect(
      await page.evaluate(
        () => getComputedStyle(document.documentElement).scrollBehavior,
      ),
    ).not.toBe("smooth");
    await page.route("**/api/audit**", (route) =>
      route.fulfill({ status: 503, json: { error: "Unavailable" } }),
    );
    await page
      .getByRole("button", { name: "Načíst znovu", exact: true })
      .click();
    await expect(
      page.locator(".history-workspace").getByRole("alert"),
    ).toHaveText("Historii nelze načíst. Zkuste to znovu.");
    await expect(region).toContainText("Uložení č. 42");
    await expect(
      page.getByRole("button", { name: "Starší změny", exact: true }),
    ).toBeDisabled();
  });

test("public metadata and Czech not-found stay outside the workspace", async ({
  page,
  request,
}) => {
  const calls: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/workspace") calls.push(r.url());
  });
  const home = "https://untangle-team.vercel.app/";
  const root = await page.goto("/");
  expect(root?.headers()).toMatchObject({
    "x-frame-options": "DENY",
    "x-content-type-options": "nosniff",
    "content-security-policy": "frame-ancestors 'none'",
    "referrer-policy": "strict-origin-when-cross-origin",
  });
  await expect(page.locator("link[rel=canonical]")).toHaveAttribute(
    "href",
    home,
  );
  await expect(page.locator("meta[name=robots]")).toHaveAttribute(
    "content",
    "index, follow",
  );
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    "content",
    home + "untangle-share.jpg",
  );
  for (const [path, type] of [
    ["/icon.svg", "image/svg+xml"],
    ["/favicon.ico", "image/"],
    ["/untangle-share.jpg", "image/jpeg"],
    ["/robots.txt", "text/plain"],
    ["/sitemap.xml", "application/xml"],
  ]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(200);
    expect(res.headers()["content-type"], path).toContain(type);
    if (path === "/robots.txt")
      expect(await res.text()).toContain(home + "sitemap.xml");
    if (path === "/sitemap.xml")
      expect((await res.text()).match(/<loc>.*?<\/loc>/g)).toEqual([
        "<loc>" + home + "</loc>",
      ]);
  }
  const missing = await page.goto("/stranka-neexistuje");
  expect(missing?.status()).toBe(404);
  await expect(
    page.getByRole("heading", { name: "Tak tady jsme se zamotali." }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Zpátky na úvod" }).click();
  await expect(page).toHaveURL(/\/welcome$/);
  for (const path of [
    "/inbox",
    "/settings/team",
    "/orders",
    "/cases/N-1001",
    "/purchases",
    "/deliveries",
    "/inventory",
  ]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(307);
    expect(res.headers().location).toMatch(/\/login$/);
  }
  expect((await request.get("/api/workspace")).status()).toBe(401);
  await page.goto("/login");
  await expect(page.locator("meta[name=robots]")).toHaveAttribute(
    "content",
    /noindex/,
  );
  expect(calls).toEqual([]);
});
