import { expect, type Page } from "@playwright/test";

/** What the today view reports; browser tests follow it through whole workflows. */
export async function expectToday(
  page: Page,
  expected: {
    /** Conversations waiting for someone. */
    mails: number;
    /** Cases from the inquiry to the delivery. */
    open: number;
    lowStock: number;
    /** Words of the delivery tile. */
    delivery: string;
  },
) {
  await expect(page.locator(".attention-count")).toHaveText(
    String(expected.mails),
  );
  const stages = await page.locator(".stage-mini strong").allTextContents();
  expect(
    stages.slice(0, 6).reduce((sum, count) => sum + Number(count), 0),
  ).toBe(expected.open);
  await expect(
    page.getByRole("link", { name: /Zkontrolovat zásoby/ }),
  ).toContainText(
    expected.lowStock
      ? `Pod minimem: ${expected.lowStock} ·`
      : "Všechny položky jsou nad minimem",
  );
  await expect(
    page.locator('.operation-link[href="/deliveries"]'),
  ).toContainText(expected.delivery);
}
