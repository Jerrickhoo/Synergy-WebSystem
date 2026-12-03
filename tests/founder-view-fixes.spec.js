import { test, expect } from "@playwright/test";
import { user, open, pair, founderProfile } from "./founder-browser-helpers.js";

test("Founder profile accepts only whole-number team size input", async ({
  page,
  request,
}) => {
  const founder = await user(request, "TeamSize");
  await open(page, founder, "profile");
  await page.getByRole("button", { name: "Edit profile", exact: true }).click();
  const size = page.getByLabel("Team size", { exact: true });
  await size.fill("12");
  await size.press("End");
  await size.pressSequentially("-+eE.,abc");
  await expect(size).toHaveValue("12");
  const pasteAllowed = await size.evaluate((input) => {
    const data = new DataTransfer();
    data.setData("text/plain", "12-");
    // Firefox drops clipboard data passed to a synthetic ClipboardEvent.
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", { value: data });
    return input.dispatchEvent(paste);
  });
  expect(pasteAllowed).toBe(false);
  await expect(size).toHaveValue("12");
  await size.fill("");
  expect(await size.evaluate((input) => input.validity.valueMissing)).toBe(
    true,
  );
  await size.fill("0");
  expect(await size.evaluate((input) => input.validity.rangeUnderflow)).toBe(
    true,
  );
});

test("Founder browsing preserves separate tabs and keeps room scrolling aligned", async ({
  page,
  request,
}) => {
  const { a, id } = await pair(request);
  await open(page, a, "matches");
  await expect(
    page.getByRole("tab", { name: "Suggested", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("tab", { name: "Browse all", exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Browse all", exact: true }).click();
  await expect(page.locator(".match-card").first()).toBeVisible();
  await page
    .locator(".match-card")
    .first()
    .getByRole("button", { name: /View match/ })
    .click();
  await page.getByRole("tab", { name: "Match breakdown", exact: true }).click();
  expect(
    await page
      .locator(".score-breakdown")
      .evaluate(
        (cards) =>
          cards.getBoundingClientRect().top -
          document.querySelector(".fit-sentence").getBoundingClientRect()
            .bottom,
      ),
  ).toBeGreaterThanOrEqual(20);
  await page
    .getByRole("tab", { name: "Collaboration focus", exact: true })
    .click();
  expect(
    await page
      .locator(".focus-sides")
      .evaluate(
        (cards) =>
          cards.getBoundingClientRect().top -
          document.querySelector(".focus-summary").getBoundingClientRect()
            .bottom,
      ),
  ).toBeGreaterThanOrEqual(20);
  await page.goto(`/#/rooms/${id}`);
  await page.getByRole("tab", { name: "Milestones", exact: true }).click();
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  await expect
    .poll(() =>
      page
        .locator(".sidebar")
        .evaluate((el) => Math.abs(el.getBoundingClientRect().top)),
    )
    .toBeLessThanOrEqual(1);
  expect(
    await page
      .locator("main")
      .evaluate((el) =>
        Math.abs(el.getBoundingClientRect().bottom - innerHeight),
      ),
  ).toBeLessThanOrEqual(1);
  await page.screenshot({ path: "output/founder-room-bottom.png" });
});

test("Founder without suggestions keeps browse and alert actions spaced on phones", async ({
  page,
  request,
}) => {
  const founder = await user(request, "UnmetNeed", {
    ...founderProfile,
    need: "Specialized telescope optics",
  });
  await user(request, "BrowseCandidate");
  await open(page, founder, "matches");
  const actions = page.locator(".suggestion-actions").filter({
    has: page.getByRole("button", {
      name: "Browse all profiles",
      exact: true,
    }),
  });
  await expect(
    actions.getByRole("button", { name: /Get notified/ }),
  ).toBeVisible();
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const [browse, alert] = await actions
      .getByRole("button")
      .evaluateAll((buttons) =>
        buttons.map((button) => button.getBoundingClientRect().toJSON()),
      );
    expect(
      alert.left - browse.right >= 10 || alert.top - browse.bottom >= 10,
    ).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `output/founder-suggestion-actions-${width}.png`,
    });
  }
});
