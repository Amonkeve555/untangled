import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createDemoState } from "../../src/demo/schema";
const key = "businessHubV08Demo";
for (const [width, height] of [
  [1440, 900],
  [1024, 768],
  [768, 1024],
  [390, 844],
]) {
  test(`inbox visual and accessible workflow ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/inbox");
    await expect(
      page.getByRole("heading", { name: "E-maily", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".mail-list-item")).toHaveCount(3);
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot(["inbox", `${width}-list.png`], {
      fullPage: true,
    });
    await page.locator(".mail-list-item").first().click();
    await expect(page.locator("#draft")).toHaveValue(/děkujeme za poptávku/);
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot(["inbox", `${width}-message.png`], {
      fullPage: true,
    });
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole("button", { name: "✦ AI asistent" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.keyboard.press("Escape");
  });
}
test("recipient address filters select the correct message and browser history restores selection", async ({
  page,
}) => {
  await page.goto("/inbox");
  await page
    .locator(".provider-filters")
    .getByRole("button", { name: /objednavky@example.invalid/ })
    .click();
  await expect(page.locator(".mail-list-item")).toHaveCount(1);
  await expect(page.locator("#mail-subject")).toHaveText(
    "Atypické KVH hranoly",
  );
  await expect(
    page
      .getByRole("navigation", { name: "Hlavní navigace" })
      .getByRole("link", { name: "E-maily", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await page
    .locator(".provider-filters")
    .getByRole("button", { name: /info@example.invalid/ })
    .click();
  await expect(page.locator("#mail-subject")).toHaveText("Termín rozvozu");
  await page.goBack();
  await expect(page.locator("#mail-subject")).toHaveText(
    "Atypické KVH hranoly",
  );
  await page.reload();
  await expect(page.locator("#mail-subject")).toHaveText(
    "Atypické KVH hranoly",
  );
});
test("drafts persist across selection and reload; approval updates the dashboard and edits invalidate approval", async ({
  page,
}) => {
  await page.goto("/inbox?mail=demo-mail-1");
  await page.locator("#draft").fill("Fiktivní upravená odpověď.");
  await page.locator(".mail-list-item").nth(1).click();
  await page.locator(".mail-list-item").first().click();
  await expect(page.locator("#draft")).toHaveValue(
    "Fiktivní upravená odpověď.",
  );
  await page.reload();
  await expect(page.locator("#draft")).toHaveValue(
    "Fiktivní upravená odpověď.",
  );
  await page
    .getByRole("button", { name: "Schválit odpověď (demo)", exact: true })
    .click();
  await expect(page.locator(".inbox-feedback")).toContainText(
    "pouze simulováno",
  );
  await page.goto("/");
  await expect(page.locator(".attention-count")).toHaveText("2");
  await page.goto("/inbox?mail=demo-mail-1");
  await page.locator("#draft").fill("Změněná odpověď ke schválení.");
  await expect(
    page.getByRole("button", { name: "Schválit odpověď (demo)", exact: true }),
  ).toBeEnabled();
  await page.goto("/");
  await expect(page.locator(".attention-count")).toHaveText("3");
});
test("quote handoff reuses one case and legacy email links return to React with edits preserved", async ({
  page,
}) => {
  await page.goto("/inbox?mail=demo-mail-2");
  await page.locator("#draft").fill("Fiktivní KVH odpověď.");
  await page.getByRole("button", { name: "Vytvořit kalkulaci" }).click();
  await expect(page).toHaveURL(/cases\/N-1001\?section=calculation/);
  await expect(page.locator(".quote-table")).toBeVisible();
  await page.locator('[data-action="mail:1"]').first().click();
  await expect(page.locator("#draft")).toHaveValue("Fiktivní KVH odpověď.");
  await page.getByRole("button", { name: "Otevřít kalkulaci" }).click();
  expect(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!).quotes.length,
      key,
    ),
  ).toBe(1);
});
test("failed writes retain the typed draft and prevent approval and handoff", async ({
  page,
}) => {
  await page.goto("/inbox?mail=demo-mail-1");
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error("Úložiště je plné.");
    };
  });
  await page.locator("#draft").fill("Tento fiktivní koncept nesmí zmizet.");
  await expect(page.locator(".inbox-feedback.error")).toBeVisible();
  await page
    .getByRole("button", { name: "Schválit odpověď (demo)", exact: true })
    .click();
  await expect(page.locator("#draft")).toHaveValue(
    "Tento fiktivní koncept nesmí zmizet.",
  );
  await page.getByRole("button", { name: "Vytvořit kalkulaci" }).click();
  await expect(page).toHaveURL(/\/inbox/);
  expect(
    await page.evaluate((key) => localStorage.getItem(key), key),
  ).toBeNull();
});
test("empty and unknown selections fail safely; message bodies and drafts are rendered as text", async ({
  page,
}) => {
  await page.goto("/inbox");
  await page.evaluate(
    ({ key, state }) => localStorage.setItem(key, JSON.stringify(state)),
    { key, state: { ...createDemoState(), mails: [] } },
  );
  await page.reload();
  await expect(page.getByText("Schránka je prázdná")).toBeVisible();
  const state = createDemoState();
  state.mails[0].body = "<img src=x onerror=alert(1)> Fiktivní zpráva";
  await page.evaluate(
    ({ key, state }) => localStorage.setItem(key, JSON.stringify(state)),
    { key, state },
  );
  await page.goto("/inbox?mail=does-not-exist");
  await expect(page.getByText("Zpráva není dostupná")).toBeVisible();
  await page.goto("/inbox?mail=demo-mail-1");
  await expect(page.locator(".mail-body")).toContainText("<img");
  await expect(page.locator(".mail-body img")).toHaveCount(0);
  await page.locator("#draft").fill("  ");
  await expect(
    page.getByRole("button", { name: "Schválit odpověď (demo)", exact: true }),
  ).toBeDisabled();
});
test("AI suggestions are explicitly applied as unapproved drafts and send only a fixture ID", async ({
  page,
}) => {
  await page.route("**/api/ai", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({
        json: {
          enabled: true,
          configured: true,
          provider: "Test API",
          reason: "ready",
        },
      });
    expect(route.request().postDataJSON()).toEqual({
      task: "reply",
      mailId: "demo-mail-1",
    });
    return route.fulfill({
      json: { answer: "Fiktivní návrh z testovacího API." },
    });
  });
  await page.goto("/inbox?mail=demo-mail-1");
  const before = await page.locator("#draft").inputValue();
  await page.getByRole("button", { name: "Navrhnout přes AI" }).click();
  await expect(
    page.getByText("Fiktivní návrh z testovacího API."),
  ).toBeVisible();
  await expect(page.locator("#draft")).toHaveValue(before);
  await page.getByRole("button", { name: "Použít návrh" }).click();
  await expect(page.locator("#draft")).toHaveValue(
    "Fiktivní návrh z testovacího API.",
  );
  expect(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!).mails[0].sent,
      key,
    ),
  ).toBe(false);
});
test("AI settings expose status without keys; unconfigured requests cannot call providers", async ({
  page,
  request,
}) => {
  await page.goto("/settings/ai");
  await expect(
    page.getByRole("heading", { name: "Připojení AI", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Ověřit připojení na ukázce" }),
  ).toBeDisabled();
  const status = await request.get("/api/ai");
  expect(await status.json()).not.toHaveProperty("key");
  const result = await request.post("/api/ai", {
    headers: { origin: "http://127.0.0.1:3000" },
    data: { task: "chat", question: "Fiktivní test" },
  });
  expect(result.status()).toBe(403);
});

test("AI chat requires an explicit mode switch and preserves unrelated inbox edits", async ({
  page,
}) => {
  await page.route("**/api/ai", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({
        json: {
          enabled: true,
          configured: true,
          provider: "Test API",
          reason: "ready",
        },
      });
    expect(route.request().postDataJSON()).toEqual({
      task: "chat",
      question: "Shrň fiktivní ukázku.",
    });
    await page.evaluate((key) => {
      const state = JSON.parse(localStorage.getItem(key)!);
      state.mails[1].draft = "Souběžně upravená fiktivní odpověď.";
      localStorage.setItem(key, JSON.stringify(state));
    }, key);
    return route.fulfill({ json: { answer: "Fiktivní API odpověď." } });
  });
  await page.goto("/inbox?mail=demo-mail-1");
  await page.locator("#draft").fill("Uložená fiktivní odpověď.");
  await page.getByRole("button", { name: "✦ AI asistent" }).click();
  await page
    .getByRole("button", { name: "Ukázková pravidla · přepnout na API" })
    .click();
  await page.getByLabel("Zpráva asistentovi").fill("Shrň fiktivní ukázku.");
  await page.getByLabel("Zpráva asistentovi").press("Enter");
  await expect(page.locator(".chat-answer")).toContainText(
    "Fiktivní API odpověď.",
  );
  expect(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!).mails[1].draft,
      key,
    ),
  ).toBe("Souběžně upravená fiktivní odpověď.");
});
test("inbox mutations preserve newer data and corrupted snapshots block destructive writes", async ({
  page,
}) => {
  await page.goto("/inbox?mail=demo-mail-1");
  await page.evaluate(
    ({ key, state }) => localStorage.setItem(key, JSON.stringify(state)),
    { key, state: { ...createDemoState(), km: 99 } },
  );
  await page.locator("#draft").fill("Fiktivní poslední úprava.");
  expect(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!).km,
      key,
    ),
  ).toBe(99);
  await page.evaluate((key) => localStorage.setItem(key, "{}"), key);
  await page.reload();
  await expect(page.locator("#notice")).toContainText("nelze načíst");
  await expect(
    page.getByRole("button", { name: "Vytvořit kalkulaci" }),
  ).toBeDisabled();
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe(
    "{}",
  );
});

test("editing a reply in React case communication invalidates its inbox approval", async ({
  page,
}) => {
  await page.goto("/inbox?mail=demo-mail-1");
  await page
    .getByRole("button", { name: "Schválit odpověď (demo)", exact: true })
    .click();
  await page.getByRole("button", { name: "Vytvořit kalkulaci" }).click();
  await page.locator('[data-action="section:1"]').click();
  await page.locator("#caseDraft").fill("Změněná fiktivní komunikace.");
  await expect(page.locator(".case-save-state")).toHaveText(
    "Uloženo v tomto prohlížeči",
  );
  await page.getByRole("link", { name: "E-maily", exact: true }).click();
  await expect(page.locator("#draft")).toHaveValue(
    "Změněná fiktivní komunikace.",
  );
  await expect(
    page.getByRole("button", { name: "Schválit odpověď (demo)", exact: true }),
  ).toBeEnabled();
});

test("recipient addresses from arbitrary providers remain selectable on desktop and mobile", async ({
  page,
}) => {
  const state = createDemoState();
  state.mailboxes = [
    {
      id: "sales",
      label: "Poptávky",
      address: "sales@example.invalid",
      provider: "Firemní pošta",
      connection: "disconnected",
    },
    {
      id: "orders",
      label: "Objednávky",
      address: "orders@example.invalid",
      provider: "Firemní pošta",
      connection: "disconnected",
    },
  ];
  state.mails[0].provider = state.mails[1].provider = "Firemní pošta";
  state.mails[0].mailboxId = "sales";
  state.mails[1].mailboxId = "orders";
  state.mails.forEach((mail) => {
    delete mail.recipientAddress;
  });
  delete state.mails[2].mailboxId;
  const longAddress =
    "velmi-dlouha-prijemni-adresa-pro-obchodni-oddeleni@firemni-domena.example";
  state.mails[2].recipientAddress = longAddress;
  await page.addInitScript(
    ({ key, state }) => localStorage.setItem(key, JSON.stringify(state)),
    { key, state },
  );
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/inbox");
    await page
      .locator(".provider-filters")
      .getByRole("button", { name: /orders@example.invalid/ })
      .click();
    await expect(page.locator(".mail-list-item")).toHaveCount(1);
    await page.locator(".mail-list-item").click();
    await expect(page.locator("#mail-subject")).toHaveText(
      "Atypické KVH hranoly",
    );
    await page
      .locator(".provider-filters")
      .getByRole("button", { name: /orders@example.invalid/ })
      .focus();
    await page.keyboard.press("Tab");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page
      .locator(".provider-filters")
      .getByRole("button", { name: new RegExp(longAddress) })
      .click();
    await page.locator(".mail-list-item").click();
    await expect(page.locator("#mail-subject")).toHaveText("Termín rozvozu");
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
  }
});
