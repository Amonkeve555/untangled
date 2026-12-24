import { test, expect } from "@playwright/test";
import { expectToday } from "../helpers/today";
import AxeBuilder from "@axe-core/playwright";
import completed from "../baseline/completed-workflow.json";
import { normalizeCaseState } from "../../src/demo/case-adapter";
import { createDemoState } from "../../src/demo/schema";
import { mondayOf } from "../../src/domain/calendar";
import { pragueDate, shiftDate } from "../../src/domain/dates";
const key = "businessHubV08Demo";
for (const [width, height] of [
  [1440, 900],
  [1024, 768],
  [768, 1024],
  [390, 844],
]) {
  test(`polished dashboard visual regression ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expectToday(page, {
      mails: 3,
      open: 6,
      lowStock: 2,
      delivery: "Vybrané zastávky: 2",
    });
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot(["polished", `${width}-overview.png`], {
      fullPage: true,
    });
    await page.getByRole("button", { name: "✦ AI asistent" }).click();
    await page.getByLabel("Zpráva asistentovi").blur();
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot(["polished", `${width}-chat.png`], {
      fullPage: width >= 1200,
    });
    await page.keyboard.press("Escape");
    await page
      .getByRole("button", { name: "Průběh zakázek", exact: true })
      .click();
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot(["polished", `${width}-pipeline.png`], {
      fullPage: true,
    });
    await page.getByRole("button", { name: "Seznam", exact: true }).click();
    await page.mouse.move(0, 0);
    await expect(page).toHaveScreenshot(
      ["polished", `${width}-pipeline-list.png`],
      {
        fullPage: true,
      },
    );
  });
}
test("dashboard links preserve the migrated case workflow and return current counts", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page
    .getByRole("link", {
      name: /Poptávka – terasová prkna/,
    })
    .click();
  await expect(page.locator("#draft")).toBeVisible();
  await page.locator("#draft").fill("Fiktivní schválená odpověď.");
  const click = (action: string) =>
    page.locator(`[data-action="${action}"]`).first().click();
  await page
    .getByRole("button", { name: "Schválit odpověď (demo)", exact: true })
    .click();
  await page.getByRole("button", { name: "Vytvořit kalkulaci" }).click();
  await click("qsend");
  await click("qconfirm");
  await click("section:3");
  await click("qbuy");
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
  await click("caseReady");
  await click("section:4");
  await click("caseRoute");
  await click("caseDispatch");
  await click("caseDelivered");
  await page
    .getByRole("navigation", { name: "Hlavní navigace" })
    .getByRole("link", { name: "Přehled", exact: true })
    .click();
  await expect(page).toHaveURL("http://127.0.0.1:3000/");
  await expectToday(page, {
    mails: 2,
    open: 5,
    lowStock: 2,
    delivery: "Vybrané zastávky: 2",
  });
  await page.reload();
  await expectToday(page, {
    mails: 2,
    open: 5,
    lowStock: 2,
    delivery: "Vybrané zastávky: 2",
  });
  expect(
    await page.evaluate(() => localStorage.getItem("businessHubV07")),
  ).toBeNull();
  expect(errors).toEqual([]);
});
test("today view ranks urgent mail and shows next steps of cases, purchases and stock", async ({
  page,
}) => {
  const real = (
    n: number,
    subject: string,
    extra: Record<string, unknown>,
  ) => ({
    id: `imap-test-${n}`,
    from: `Karel Veselý <karel${n}@example.invalid>`,
    provider: "Gmail",
    subject,
    body: "",
    draft: "",
    ...extra,
  });
  const state = {
    ...completed,
    mails: [
      ...completed.mails,
      real(1, "Běžná zpráva", { read: false }),
      real(2, "Reklamace dodávky", { read: true, priority: "high" }),
      real(3, "Může počkat", { read: true, priority: "low" }),
      real(4, "Dotaz na cenu", { read: true, inquiry: true }),
      real(5, "Termín dodání", { read: true, priority: "normal" }),
    ],
    purchases: [
      ...completed.purchases,
      {
        name: "KVH 120 × 160",
        qty: "30 ks",
        supplier: "Dodavatel A – dřevo",
        approved: false,
      },
    ],
  };
  await page.goto("/");
  await page.evaluate(
    ({ key, state }) => localStorage.setItem(key, JSON.stringify(state)),
    { key, state },
  );
  await page.reload();
  const mails = page.locator(".attention-card .attention-row");
  await expect(mails).toHaveText([
    /Reklamace dodávky.*Vysoká priorita/,
    /Nepřečteno: Běžná zpráva/,
    /Termín dodání.*Střední priorita/,
    /Atypické KVH hranoly/,
    /Termín rozvozu/,
  ]);
  await expect(
    page.getByRole("link", { name: /Otevřít první zprávu/ }),
  ).toHaveAttribute("href", "/inbox?mail=imap-test-2");
  await expect(
    page.getByRole("link", { name: /2 další konverzace v e-mailech/ }),
  ).toHaveAttribute("href", "/inbox");
  const steps = page.locator(".steps-card .attention-row");
  await expect(steps).toHaveText([
    /Terasová prkna.*Zařadit do trasy/,
    /OSB desky.*Zařadit do trasy/,
    /KVH hranoly.*Zajistit materiál/,
    /Poptávka – terasová prkna.*Vyfakturovat/,
  ]);
  await expect(page.locator(".steps-count")).toHaveText("4");
  await expect(
    page.getByRole("link", { name: /Schválit nákupy/ }),
  ).toContainText("Návrhy ke schválení: 1");
  await expect(
    page.getByRole("link", { name: /Zkontrolovat zásoby/ }),
  ).toContainText("Pod minimem: 2 · Terasové prkno modřín, KVH 120 × 160");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  }
  await steps.first().click();
  await expect(page).toHaveURL(/\/orders\/demo-order-1$/);
});
test("a deadline set in an order reaches the dashboard and the order list", async ({
  page,
}) => {
  await page.goto("/orders");
  await page.getByRole("link", { name: "KVH hranoly", exact: true }).click();
  const card = page.locator(".due-card");
  await card.getByLabel("Dodat nejpozději").fill("2026-01-05");
  await card.getByRole("button", { name: "Uložit termín" }).click();
  await expect(card.getByRole("status")).toHaveText("Termín uložen.");
  await expect(card.locator(".due-tag")).toHaveText(/^Po termínu/);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  }
  await page.goto("/orders");
  await expect(page.locator("tbody .due-tag")).toHaveText([/^Po termínu/]);
  await page.goto("/");
  await expect(page.locator(".steps-card .attention-row").first()).toHaveText(
    /KVH hranoly.*Zajistit materiál.*Po termínu/,
  );
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole("button", { name: "✦ AI asistent" }).click();
  await page.getByText("Co dnes vyžaduje pozornost?").first().click();
  await expect(page.locator(".chat-answer").last()).toContainText(
    "Zajistit materiál: KVH hranoly",
  );
});
test("an e-mail settled without a reply leaves the dashboard and can be taken back", async ({
  page,
}) => {
  await page.goto("/");
  const count = page.locator(".attention-count");
  const settle = page.getByRole("button", {
    name: "Vyřízeno: Poptávka – terasová prkna",
  });
  const back = page.getByRole("button", { name: "Vrátit zpět" });
  await expect(count).toHaveText("3");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await settle.click();
    await expect(count).toHaveText("2");
    await expect(settle).toHaveCount(0);
    await expect(page.locator(".attention-undo")).toContainText(
      "„Poptávka – terasová prkna“ je vyřízeno.",
    );
    await expect(back, "the keyboard continues here").toBeFocused();
    await expect(page).toHaveTitle("Untangle | Pracovní prostor");
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.keyboard.press("Enter");
    await expect(count).toHaveText("3");
    await expect(back).toHaveCount(0);
  }
  await settle.click();
  await expect(count).toHaveText("2");
  await expect(page.locator(".stage-mini strong").first()).toHaveText("2");

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/inbox?mail=demo-mail-1");
  const state = page.locator(".mail-message-meta .mail-state");
  await expect(state).toHaveText("Vyřízeno bez odpovědi");
  await page.getByRole("button", { name: "Filtr", exact: true }).click();
  const done = page.getByRole("group", { name: "Filtr: Vyřízení" });
  await done.getByRole("button", { name: "Vyřízené", exact: true }).click();
  await expect(page.locator(".mail-list-row")).toHaveCount(1);
  await page.getByRole("button", { name: "Zrušit filtry" }).click();
  await page.locator("h2", { hasText: "Zprávy" }).click();
  await page.getByRole("button", { name: "Vrátit mezi nevyřízené" }).click();
  await expect(state).toHaveText("Čeká na odpověď");
  await expect(
    page.getByRole("button", { name: "Vyřízeno bez odpovědi" }),
  ).toBeVisible();
  await page.goto("/");
  await expect(count).toHaveText("3");
});
test("money, deadlines, a conversation and today's route lead to the right place", async ({
  page,
}) => {
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "Europe/Prague",
  });
  const mail = (n: number, subject: string, day: string) => ({
    id: `imap-pergola-${n}`,
    from: "Karel Veselý <karel@example.invalid>",
    provider: "Gmail",
    subject,
    body: "Dobrý den, jak to vypadá?",
    draft: "",
    receivedAt: `${day}T08:00:00.000Z`,
    read: false,
  });
  const demo = normalizeCaseState(createDemoState());
  const [first, second, third] = demo.orders;
  const state = {
    ...demo,
    mails: [
      ...demo.mails,
      mail(1, "Pergola 4 × 3 m", "2026-01-05"),
      mail(2, "Re: Pergola 4 × 3 m", "2026-01-06"),
    ],
    orders: [
      { ...first, netPrice: "1250000.00" },
      { ...second, netPrice: "42300.00", dueDate: "2026-01-02" },
      { ...third, netPrice: "9450.50", status: "Dokončeno" },
    ],
    route: [],
    routeOrderIds: [first.id],
    deliveryRuns: [
      {
        id: "run-a",
        date: today,
        name: "Brno sever",
        km: 0,
        stops: [first.id],
        driver: "Pepa",
      },
    ],
  };
  await page.goto("/");
  await page.evaluate(
    ({ key, state }) => localStorage.setItem(key, JSON.stringify(state)),
    { key, state },
  );
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.reload();
    await expect(page.locator(".metric-card")).toContainText([
      /Rozpracováno1\s292\s300 Kč2 zakázky/,
      /Nabídky u zákazníků0 KčŽádná nečeká/,
      /Po termínu1/,
      /K fakturaci9\s451 Kč1 hotová zakázka/,
    ]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  }
  const conversation = page
    .locator(".attention-row")
    .filter({ hasText: "Pergola 4 × 3 m" });
  await expect(conversation).toHaveCount(1);
  await expect(conversation).toContainText("2 zprávy");
  await conversation.click();
  await expect(page).toHaveURL("/inbox?mail=imap-pergola-2");

  for (const [card, order] of [
    ["Po termínu", second.name],
    ["K fakturaci", third.name],
  ]) {
    await page.goto("/");
    await page.locator(".metric-card").filter({ hasText: card }).click();
    await expect(page.locator(".order-table-scroll tbody tr")).toHaveCount(1);
    await expect(page.locator(".order-table-scroll tbody")).toContainText(
      order,
    );
  }
  await page.goto("/");
  await page.getByRole("link", { name: /Dnes jede Brno sever · Pepa/ }).click();
  await expect(page.locator("#driver-mode-title")).toContainText("Brno sever");
});
test("the week shows deadlines next to routes and opens the right day", async ({
  page,
}) => {
  const today = pragueDate();
  const monday = mondayOf(today),
    next = shiftDate(monday, 9);
  const demo = normalizeCaseState(createDemoState());
  const [first, second, third] = demo.orders;
  const state = {
    ...demo,
    orders: [
      { ...first, dueDate: next },
      { ...second, dueDate: shiftDate(monday, -3) },
      third,
    ],
    routeOrderIds: [first.id],
    route: [],
    deliveryRuns: [
      {
        id: "run-w",
        date: shiftDate(next, 1),
        name: "Brno sever",
        km: 0,
        stops: [first.id],
        driver: "Pepa",
      },
    ],
  };
  await page.goto("/");
  await page.evaluate(
    ({ key, state }) => localStorage.setItem(key, JSON.stringify(state)),
    { key, state },
  );
  await page.reload();
  await page.getByRole("button", { name: "Týden", exact: true }).click();
  await expect(page).toHaveURL(/\/\?view=week$/);
  await expect(page.locator(".week-day")).toHaveCount(7);
  await expect(page.locator(".week-day.today")).toContainText("dnes");
  await expect(page.locator(".week-overdue")).toContainText(second.name);
  await expect(page.locator(".week-undated")).toContainText(third.name);
  await page.getByRole("button", { name: "Další týden" }).click();
  await expect(page).toHaveURL(`/?view=week&from=${shiftDate(monday, 7)}`);
  await expect(page.locator(".week-overdue")).toHaveCount(0);
  const days = page.locator(".week-day");
  await expect(days.nth(2)).toContainText(first.name);
  await expect(days.nth(2)).toContainText(/Rozvoz až \d+/);
  for (const width of [1440, 1024, 390]) {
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
  await days
    .nth(3)
    .getByRole("link", { name: /Brno sever/ })
    .click();
  await expect(page.getByLabel("Datum rozvozu")).toHaveValue(
    shiftDate(next, 1),
  );
  await expect(page.locator(".delivery-run-tab.active")).toContainText(
    "Brno sever",
  );
  await page.goto("/?view=week&from=nesmysl");
  await expect(page.locator(".week-day.today")).toHaveCount(1);
});
test("pipeline search, stage links, list and case deep links use the same snapshot", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(
    ({ key, state }) => localStorage.setItem(key, JSON.stringify(state)),
    { key, state: completed },
  );
  await page.reload();
  await page.getByRole("button", { name: "1 Dokončeno" }).click();
  await expect(page.getByLabel("Filtrovat fázi")).toHaveValue("6");
  await expect(page.locator(".pipeline-item")).toHaveCount(1);
  await page.getByLabel("Hledat případy").fill("neexistuje");
  await expect(page.locator(".pipeline-item")).toHaveCount(0);
  await page.getByRole("button", { name: "Seznam", exact: true }).click();
  await expect(page.getByText("Žádné odpovídající případy.")).toBeVisible();
  await page.getByLabel("Hledat případy").fill("NOVÁK");
  await page.getByRole("link", { name: "Otevřít N-1001" }).click();
  await expect(page.locator("#title")).toHaveText("Detail zakázky");
});
test("assistant persists fictional chat, preserves focus, and escapes untrusted text", async ({
  page,
}) => {
  await page.goto("/");
  const toggle = page.getByRole("button", { name: "✦ AI asistent" });
  await toggle.click();
  const input = page.getByLabel("Zpráva asistentovi");
  await expect(input).toBeFocused();
  await input.fill("<img src=x onerror=alert(1)> vyhledej na webu");
  await input.press("Enter");
  await expect(page.locator(".chat-answer")).toContainText("nemám přístup");
  await expect(page.locator(".chat-user img")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await page.reload();
  await toggle.click();
  await expect(page.locator(".chat-user")).toHaveCount(1);
  await page.getByRole("button", { name: "Vymazat chat" }).click();
  await expect(page.locator(".chat-user")).toHaveCount(0);
});
test("malformed storage and storage write failure show clear warnings", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate((key) => localStorage.setItem(key, "{}"), key);
  await page.reload();
  await expect(page.getByRole("status")).toContainText("nelze načíst");
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe(
    "{}",
  );
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error("blocked");
    };
  });
  await page.getByRole("button", { name: "✦ AI asistent" }).click();
  await page.getByRole("button", { name: "Co mám objednat?" }).click();
  await expect(page.getByRole("status")).toContainText("nepodařilo uložit");
});
test("keyboard skip link, reduced motion, accessibility and demo network boundaries", async ({
  page,
}, testInfo) => {
  const external: string[] = [];
  page.on("request", (request) => {
    if (
      !request.url().startsWith("http://127.0.0.1:3000") &&
      !request.url().startsWith("data:")
    )
      external.push(request.url());
  });
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Přejít k obsahu" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#view")).toBeFocused();
  expect(
    await page
      .locator("#view")
      .evaluate((el) => getComputedStyle(el.firstElementChild!).animationName),
  ).toBe("none");
  const results = await new AxeBuilder({ page }).analyze();
  await testInfo.attach("accessibility", {
    body: JSON.stringify(results.violations, null, 2),
    contentType: "application/json",
  });
  expect(results.violations).toEqual([]);
  expect(external).toEqual([]);
});

for (const width of [1200, 1440, 1450]) {
  test(`assistant docks without covering the workspace at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await page.getByRole("button", { name: "✦ AI asistent" }).click();
    const assistant = page.getByRole("dialog", {
      name: "AI asistent",
      exact: true,
    });
    await expect(assistant).toHaveAttribute("aria-modal", "false");
    const panel = await assistant.boundingBox(),
      main = await page.locator("main").boundingBox();
    expect(main!.x + main!.width).toBeLessThan(panel!.x);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page
      .getByRole("button", { name: "Průběh zakázek", exact: true })
      .click();
    await expect(page.getByLabel("Hledat případy")).toBeVisible();
    await expect(assistant).toBeVisible();
    await page.getByRole("button", { name: "Zavřít asistenta" }).click();
    await expect(assistant).toHaveCount(0);
  });
}
for (const width of [390, 760, 761, 1199]) {
  test(`assistant is a keyboard-contained modal at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    const toggle = page.getByRole("button", { name: "✦ AI asistent" });
    await toggle.click();
    const assistant = page.getByRole("dialog", {
      name: "AI asistent",
      exact: true,
    });
    await expect(assistant).toHaveAttribute("aria-modal", "true");
    expect(await assistant.evaluate((el) => el.matches(":modal"))).toBe(true);
    expect(
      await page.evaluate(() => document.documentElement.style.overflow),
    ).toBe("hidden");
    await page.getByRole("link", { name: "Připojení AI", exact: true }).focus();
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("button", { name: "Zavřít asistenta" }),
    ).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(
      page.getByRole("link", { name: "Připojení AI", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(assistant).toHaveCount(0);
    await expect(toggle).toBeFocused();
    expect(
      await page.evaluate(() => document.documentElement.style.overflow),
    ).toBe("");
  });
}
test("mobile navigation exposes every module with keyboard and touch-friendly targets", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const navigation = page.getByRole("navigation", { name: "Hlavní navigace" });
  await expect(navigation.getByRole("link", { name: "Zakázky" })).toBeVisible();
  const more = navigation.getByRole("button", { name: "Další", exact: true });
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(more).toHaveAttribute("aria-expanded", "true");
  for (const name of ["Sklad", "Nákup", "Rozvozy", "Nastavení"])
    await expect(
      page.locator("#more-navigation").getByRole("link", { name }),
    ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await expect(page).toHaveScreenshot(["polished", "390-navigation.png"]);
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await expect(page.locator("#more-navigation")).toHaveCount(0);
  await more.click();
  await page
    .locator("#more-navigation")
    .getByRole("link", { name: "Rozvozy" })
    .click();
  await expect(page).toHaveURL(/\/deliveries$/);
  await expect(
    page.getByRole("heading", { name: "Rozvozy", exact: true }),
  ).toBeVisible();
});
test("assistant adapts across modal and dock breakpoints without losing the draft", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1199, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "✦ AI asistent" }).click();
  const input = page.getByLabel("Zpráva asistentovi");
  await input.fill("Fiktivní rozepsaný dotaz");
  await page.setViewportSize({ width: 1200, height: 900 });
  await expect(page.getByRole("dialog")).toHaveAttribute("aria-modal", "false");
  await expect(input).toHaveValue("Fiktivní rozepsaný dotaz");
  expect(
    await page.evaluate(() => document.documentElement.style.overflow),
  ).toBe("");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("dialog")).toHaveAttribute("aria-modal", "true");
  await expect(input).toHaveValue("Fiktivní rozepsaný dotaz");
  await page.mouse.click(2, 2);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
test("pipeline continuation buttons reveal later stages", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?view=pipeline");
  const next = page.getByRole("button", { name: "Další fáze", exact: true });
  await expect(next).toBeEnabled();
  await next.click();
  expect(
    await page.locator(".pipeline-board").evaluate((el) => el.scrollLeft),
  ).toBeGreaterThan(0);
  await expect(
    page.getByRole("button", { name: "Předchozí fáze", exact: true }),
  ).toBeEnabled();
});
for (const width of [390, 1440]) {
  test(`polished dashboard, pipeline and assistant accessibility at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    if (width === 390) {
      await page.getByRole("button", { name: "Další", exact: true }).click();
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await page.keyboard.press("Escape");
    }
    await page
      .getByRole("button", { name: "Průběh zakázek", exact: true })
      .click();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole("button", { name: "Seznam", exact: true }).click();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole("button", { name: "✦ AI asistent" }).click();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}
