import { test, expect } from "@playwright/test";
test("list: inquiry icon, filters and bulk actions on real mail", async ({
  page,
}) => {
  await page.goto("/login");
  await page
    .getByLabel("E-mail", { exact: true })
    .fill("tester@example.invalid");
  await page.getByLabel("Heslo", { exact: true }).fill("fixture-password-only");
  await page.getByRole("button", { name: "Přihlásit se", exact: true }).click();
  await expect(page).toHaveURL("http://127.0.0.1:3000/");
  const w = await (await page.request.get("/api/workspace")).json();
  const state = w.state;
  state.mailboxes = [
    ...(state.mailboxes ?? []),
    {
      id: "mbx-list",
      label: "Obchod",
      address: "obchod@firma.cz",
      provider: "Seznam",
      connection: "connected",
    },
  ];
  for (const [n, subject] of [
    [1, "Dotaz na terasu"],
    [2, "Newsletter prosinec"],
    [3, "Faktura 2026-12"],
  ] as const)
    state.mails.push({
      id: `imap-${String(n).repeat(40)}`,
      from: `Odesílatel ${n} <s${n}@example.cz>`,
      provider: "Seznam",
      mailboxId: "mbx-list",
      recipientAddress: "obchod@firma.cz",
      subject,
      body: `Text ${n}`,
      draft: "",
      read: false,
      receivedAt: `2026-12-1${n}T08:00:00.000Z`,
    });
  const r = await page.request.put("/api/workspace", {
    headers: { origin: "http://127.0.0.1:3000" },
    data: {
      revision: w.revision,
      state,
      scope: { tenantId: w.tenantId, selectionVersion: w.selectionVersion },
    },
  });
  expect(r.status()).toBe(200);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(
    "/inbox?recipient=obchod%40firma.cz&mail=imap-3333333333333333333333333333333333333333",
  );
  const row = (subject: string) =>
    page.locator(".mail-list-row", { hasText: subject });
  // Inquiry straight from the list.
  await row("Dotaz na terasu").hover();
  await row("Dotaz na terasu")
    .getByRole("button", { name: "Označit jako poptávku" })
    .click();
  await expect(row("Dotaz na terasu").locator(".mail-state")).toHaveText(
    "Poptávka",
  );
  // Filter: inquiries only.
  await page.getByRole("button", { name: "Filtr", exact: true }).click();
  await page
    .getByRole("group", { name: "Filtr: Poptávka" })
    .getByRole("button", { name: "Poptávky" })
    .click();
  await expect(page.locator(".mail-list-row")).toHaveCount(1);
  await page.getByRole("button", { name: "Zrušit filtry" }).click();
  // A click outside closes the filter panel.
  await page.locator("h2", { hasText: "Zprávy" }).click();
  await expect(page.locator(".mail-filter-panel")).toBeHidden();
  await expect(page.locator(".mail-list-row")).toHaveCount(3);
  // Search by subject or sender.
  const search = page.getByLabel("Hledat podle předmětu nebo odesílatele");
  await search.fill("faktura");
  await expect(page.locator(".mail-list-row")).toHaveCount(1);
  await search.fill("s2@example");
  await expect(page.locator(".mail-list-row")).toHaveCount(1);
  await expect(row("Newsletter prosinec")).toBeVisible();
  await search.fill("");
  await expect(page.locator(".mail-list-row")).toHaveCount(3);
  // Bulk: select all, mark read.
  await page.getByLabel("Označit vše").check();
  await expect(page.getByText("Vybráno 3")).toBeVisible();
  await page.getByRole("button", { name: "Přečteno", exact: true }).click();
  await expect(page.locator(".mail-list-row.unread")).toHaveCount(0);
  await page.getByRole("button", { name: "Filtr", exact: true }).click();
  await page
    .getByRole("group", { name: "Filtr: Přečtení" })
    .getByRole("button", { name: "Nepřečtené" })
    .click();
  await expect(page.locator(".mail-list-row")).toHaveCount(0);
  await page
    .getByRole("group", { name: "Filtr: Přečtení" })
    .getByRole("button", { name: "Vše" })
    .click();
  await page.locator("h2", { hasText: "Zprávy" }).click();
  await page.getByRole("button", { name: "Zrušit výběr" }).click();
  // Settled without a reply: the whole conversation leaves the open ones.
  await page.getByLabel("Vybrat: Newsletter prosinec").check();
  await page.getByRole("button", { name: "Vyřízeno", exact: true }).click();
  await expect(row("Newsletter prosinec").locator(".mail-state")).toHaveText(
    "Vyřízeno",
  );
  await page.getByRole("button", { name: "Zrušit výběr" }).click();
  // Bulk delete two from the app only.
  await page.getByLabel("Vybrat: Newsletter prosinec").check();
  await page.getByLabel("Vybrat: Faktura 2026-12").check();
  await page.getByRole("button", { name: "Smazat…" }).click();
  await page.getByRole("button", { name: "Smazat jen z aplikace" }).click();
  // This test server has no mail key, so the delete is refused and the rows come back.
  await expect(page.locator(".inbox-list .inbox-feedback.error")).toContainText(
    "není na serveru zapnuté",
  );
  await expect(page.locator(".mail-list-row")).toHaveCount(3);
  await page.reload();
  await expect(page.locator(".mail-list-row")).toHaveCount(3);
  const after = await (await page.request.get("/api/workspace")).json();
  expect(
    after.state.mails.find(
      (m: { id: string }) =>
        m.id === "imap-1111111111111111111111111111111111111111",
    ).inquiry,
  ).toBe(true);
});
