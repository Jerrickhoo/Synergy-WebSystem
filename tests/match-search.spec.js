import { test, expect } from "@playwright/test";
import { founderProfile, open, user } from "./founder-browser-helpers.js";

test("Matches search forgives a typo, ranks best match first and marks what matched", async ({
  page,
  request,
}) => {
  const me = await user(request, "SearchFounder");
  // A word nobody else in the shared test workspace uses.
  const word = `Quokkaboard${Date.now().toString(36)}`;
  await user(request, "SearchPartner", {
    ...founderProfile,
    bio: `${word} helps campus clubs plan budgets.`,
    offer: founderProfile.need,
    need: founderProfile.offer,
  });
  await open(page, me, "matches");
  await page.getByRole("tab", { name: "Browse all" }).click();
  // One letter wrong, in lower case.
  const typo = `${word.slice(0, 5)}x${word.slice(6)}`.toLowerCase();
  await page.getByRole("searchbox", { name: "Search matches" }).fill(typo);
  const cards = page.locator("#discovery-list .match-card");
  await expect(cards).toHaveCount(1);
  await expect(cards.first().locator("mark.search-hit")).toHaveText(word);
  // Searching orders by best match unless another order is chosen.
  await expect(page.getByRole("combobox", { name: "Sort by" })).toContainText(
    "Best match",
  );
});
