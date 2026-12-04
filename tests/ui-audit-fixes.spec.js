import { test, expect } from "@playwright/test";
import sharp from "sharp";
import {
  user,
  command,
  open,
  pair,
  founderProfile,
} from "./founder-browser-helpers.js";

test("compact rooms preserve actions, stage guidance and sender previews", async ({
  page,
  request,
}) => {
  const { a, id } = await pair(request);
  await open(page, a, "rooms");
  const compact = page.getByRole("button", {
    name: "Compact view",
    exact: true,
  });
  await compact.click();
  await expect(compact).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".room-list-compact")).toBeVisible();
  await expect(page.locator(".room-step").first()).toContainText(
    /Step \d of \d: .+/,
  );
  await page
    .locator(".room-list-card")
    .first()
    .getByRole("button", { name: /Open Deal Room/ })
    .click();
  await expect(page.locator(".room-stage-summary")).toContainText(
    "Current stage:",
  );
  await expect(page.locator(".room-stage-summary")).toContainText(
    "Next stage:",
  );
  await page.goto(`/#/rooms/${id}?tab=chat`);
  await page
    .getByRole("textbox", { name: "Write a message" })
    .fill("An update for our collaboration");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator(".chat-messages")).toContainText(
    "An update for our collaboration",
  );
  await page.getByRole("button", { name: /^Conversations/ }).click();
  const back = page.getByRole("button", { name: "Back to conversations" });
  if (await back.isVisible()) await back.click();
  await expect(page.locator(".floating-chat-preview").first()).toContainText(
    "You: An update for our collaboration",
  );
  await page.setViewportSize({ width: 320, height: 844 });
  await page.screenshot({
    path: "output/playwright/ui-audit-fixes/chat-preview-320.png",
  });
});

const mentorProfile = {
  bio: "Advising student teams",
  offer: "Beta testers",
  expertise: "Product feedback",
  startups: "EdTech",
};

for (const role of ["founder", "mentor"]) {
  test(`${role} verified portrait photos stay inside their avatars`, async ({
    page,
    request,
  }) => {
    const account = await user(
      request,
      `Portrait${role}`,
      role === "mentor" ? mentorProfile : undefined,
      role,
    );
    const png = await sharp(
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="240"><rect width="80" height="240" fill="#087f83"/><circle cx="40" cy="50" r="28" fill="#efc39e"/></svg>',
      ),
    )
      .png()
      .toBuffer();
    const portrait = `data:image/png;base64,${png.toString("base64")}`;
    const upload = await request.post("/api/profile", {
      headers: { Authorization: `Bearer ${account.token}` },
      data: {
        role,
        form: "profile-form",
        values: {
          ...(role === "founder" ? founderProfile : mentorProfile),
          image: portrait,
          ...(role === "founder"
            ? { personImage: portrait, startupName: "Portrait Demo Startup" }
            : {}),
        },
      },
    });
    expect(upload.ok()).toBe(true);
    const saved = await upload.json();
    expect(saved.state.profiles[role].image).toMatch(/^\/api\/avatars\//);
    let verified = false;
    await page.route("**/api/state*", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      if (body.state) {
        body.state.verification = verified ? "verified" : "unverified";
      }
      await route.fulfill({ response, json: body });
    });
    await open(page, account, "profile");
    if (role === "founder")
      await expect(page.locator(".own-identity-person img")).toBeVisible();
    await expect(page.locator(".account-button .avatar-check")).toHaveCount(0);
    verified = true;
    await page.reload();
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 900 });
      const images = page.locator(
        ".account-button .avatar img, .own-identity-panel .avatar img",
      );
      await expect(images.first()).toBeVisible();
      for (const img of await images.all()) {
        await expect
          .poll(() =>
            img.evaluate(
              (image) =>
                image.complete && image.naturalHeight > image.naturalWidth,
            ),
          )
          .toBe(true);
        const bounds = await img.evaluate((image) => {
          const photo = image.getBoundingClientRect();
          const frame = image.parentElement;
          const avatar = frame.closest(".avatar").getBoundingClientRect();
          return {
            contained:
              photo.top >= avatar.top - 1 &&
              photo.left >= avatar.left - 1 &&
              photo.bottom <= avatar.bottom + 1 &&
              photo.right <= avatar.right + 1,
            square: Math.abs(photo.width - photo.height) <= 1,
            fit: getComputedStyle(image).objectFit,
            clipped:
              frame.classList.contains("avatar-photo") &&
              getComputedStyle(frame).overflow === "hidden",
          };
        });
        expect(bounds).toEqual({
          contained: true,
          square: true,
          fit: "cover",
          clipped: true,
        });
      }
      await expect(page.locator(".account-button .avatar-check")).toBeVisible();
      await page.screenshot({
        path: `output/playwright/ui-audit-fixes/${role}-portrait-${width}.png`,
        fullPage: true,
      });
    }
  });

  test(`${role} payment settings explain an empty history`, async ({
    page,
    request,
  }) => {
    const account = await user(
      request,
      `EmptyPayments${role}`,
      role === "mentor" ? mentorProfile : undefined,
      role,
    );
    await open(page, account, "settings");
    const panel = page.locator("#settings-payouts");
    await expect(panel).toBeVisible();
    await expect(panel).toContainText(
      role === "mentor" ? "No payout activity yet" : "No payments yet",
    );
    await expect(panel).toContainText("free mentorships");
  });

  test(`${role} mobile profile fits and docked conversations leave calendar controls clear`, async ({
    page,
    request,
  }) => {
    const account = await user(
      request,
      `Layout${role}`,
      role === "mentor" ? mentorProfile : undefined,
      role,
    );
    await page.route("**/api/state*", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      if (body.state) {
        body.state.verification = "verified";
        body.state.affiliation = {
          status: "verified",
          organization: "Synergy test account with a longer organization name",
        };
      }
      await route.fulfill({ response, json: body });
    });
    await open(page, account, "profile");
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(page.locator(".own-identity-verified")).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      const brand = await page
        .locator(".mobile-brand .brand > div")
        .boundingBox();
      const actions = await page.locator(".top-actions").boundingBox();
      expect(brand.x + brand.width).toBeLessThanOrEqual(actions.x);
      await expect(page.locator(".floating-chat-launcher")).toBeHidden();
      const launcher = page.getByRole("button", { name: /^Conversations/ });
      await launcher.click();
      await expect(
        page.getByRole("region", { name: "Conversations", exact: true }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(launcher).toBeFocused();
      await page.screenshot({
        path: `output/playwright/ui-audit-fixes/${role}-profile-${width}.png`,
        fullPage: true,
      });
    }
    await page.goto("/#/");
    const day = page.getByRole("button", { name: /^Sunday, / }).first();
    if (await day.count()) await day.click({ trial: true });
  });

  test(`${role} older reviewed mentorship has readable feedback instead of an unavailable review form`, async ({
    page,
    request,
  }) => {
    const founder = await user(request, `LegacyFounder${role}`);
    const mentor = await user(
      request,
      `LegacyMentor${role}`,
      mentorProfile,
      "mentor",
    );
    await command(request, founder, {
      action: "send-request",
      id: `${mentor.state.accountId}:mentor`,
      values: {
        format: "single-session",
        problem: "Students are leaving our signup flow.",
        tried: "We interviewed twelve students about signup.",
        question: "Which experiment should we run next?",
        links: [],
      },
    });
    const id = (
      await command(request, mentor, {
        action: "accept-request",
        id: `${founder.state.accountId}:founder`,
      })
    ).state.activeRoomId;
    await page.route("**/api/state*", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      const room = body.state?.rooms[id];
      if (room) {
        room.status = "reviewed";
        room.review = {
          ...room.review,
          me: false,
          partner: false,
          windowClosed: false,
        };
        room.mentorship.reviewOpenedAt = null;
      }
      await route.fulfill({ response, json: body });
    });
    await open(page, role === "founder" ? founder : mentor, `rooms/${id}`);
    await expect(page.locator(".room-safety > summary")).toHaveText(
      "Safety and room controls",
    );
    await page
      .getByRole("button", { name: "Read reviews", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Mentorship feedback", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Your feedback", exact: true }),
    ).toBeVisible();
    await expect(page.locator("#review-form")).toHaveCount(0);
    await expect(page.getByText(/The review opens once/)).toHaveCount(0);
  });
}
