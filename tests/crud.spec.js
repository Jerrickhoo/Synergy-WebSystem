// Tasks and your own sample people, created, read, updated and deleted from
// the app. Each change goes to its own REST route: /api/rooms/:id/tasks
// (server/rest.js) and /api/sample-accounts (server/sample-accounts.js).
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { decode } from "../src/state/serialization.js";
import { pair, open, user } from "./founder-browser-helpers.js";
import { selectValue } from "./ui-helpers.js";

test.setTimeout(60000);

// Each change the page sends to the API, as "METHOD /api/path" with ids
// replaced by :id, plus the bodies sent to /api/action.
function recordChanges(page) {
  const sent = [];
  const actions = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/") || request.method() === "GET") return;
    sent.push(
      `${request.method()} ${url.pathname.replace(
        /\/(rooms|tasks|sample-accounts)\/[^/]+/g,
        "/$1/:id",
      )}`,
    );
    if (url.pathname === "/api/action") actions.push(request.postData() || "");
  });
  return { sent, actions };
}

test("a founder adds, edits, moves and deletes a task, each on its own REST route", async ({
  page,
  request,
}) => {
  const { a, b, id } = await pair(request);
  const { sent, actions } = recordChanges(page);
  await open(page, a, `rooms/${id}?tab=tasks`);
  const board = page.getByRole("region", {
    name: "Collaboration task board",
    exact: true,
  });

  // Create.
  await board.getByRole("button", { name: "Add task", exact: true }).click();
  await page
    .getByLabel("Task title", { exact: true })
    .fill("Draft the interview script");
  await page.getByRole("button", { name: "Create task", exact: true }).click();
  await expect(page.getByText("Task added to the board.")).toBeVisible();
  const card = (title) =>
    board.getByRole("button", { name: title, exact: true });
  await expect(card("Draft the interview script")).toBeVisible();

  // Update from the editor, then read it back after a reload.
  await card("Draft the interview script").click();
  await page
    .getByLabel("Task title", { exact: true })
    .fill("Draft the student interview script");
  await selectValue(
    page.getByRole("combobox", { name: "Priority", exact: true }),
    "high",
  );
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.locator(".task-editor")).toHaveCount(0);
  await page.reload();
  // The board is an optional tool under Milestones, closed on a fresh load.
  await page
    .getByText("Task board · optional room tool", { exact: true })
    .click();
  const renamed = card("Draft the student interview script");
  await expect(renamed).toBeVisible();
  await expect(
    board
      .locator(".task-card")
      .filter({ hasText: "Draft the student interview script" }),
  ).toContainText("High priority");

  // Update the status from the card's menu.
  await selectValue(
    board.getByRole("combobox", {
      name: "Status of Draft the student interview script",
      exact: true,
    }),
    "doing",
  );
  await expect(
    board.getByRole("region", { name: "In progress tasks", exact: true }),
  ).toContainText("Draft the student interview script");

  // The other founder reads the same task.
  const shared = await request.get(`/api/rooms/${id}/tasks`, {
    headers: { Authorization: `Bearer ${b.token}` },
  });
  const [task] = decode(await shared.text()).tasks;
  expect(task).toMatchObject({
    title: "Draft the student interview script",
    priority: "high",
    status: "doing",
    version: 3,
  });

  // Delete, after confirming.
  await renamed.click();
  await page.getByRole("button", { name: "Delete task", exact: true }).click();
  await page
    .getByRole("button", { name: "Confirm delete", exact: true })
    .click();
  await expect(page.getByText("Task deleted.")).toBeVisible();
  await expect(renamed).toHaveCount(0);

  expect(sent.filter((line) => line.includes("/tasks"))).toEqual([
    "POST /api/rooms/:id/tasks",
    "PATCH /api/rooms/:id/tasks/:id",
    "PATCH /api/rooms/:id/tasks/:id",
    "DELETE /api/rooms/:id/tasks/:id",
  ]);
  expect(actions.filter((body) => body.includes('"task-'))).toEqual([]);
});

test("anyone adds, edits and deletes their own sample people from Matches", async ({
  page,
  request,
}) => {
  const founder = await user(request, "SampleOwner");
  const { sent } = recordChanges(page);
  await open(page, founder, "matches");
  const section = page.getByRole("region", {
    name: "Add sample people from DummyJSON",
    exact: true,
  });

  // Create.
  await selectValue(
    section.getByRole("combobox", { name: "How many", exact: true }),
    "2",
  );
  await section
    .getByRole("button", { name: "Add from DummyJSON", exact: true })
    .click();
  await expect(section.getByText("You've added 2 of 20.")).toBeVisible();

  // Read: the list opens from the count.
  const toggle = section.getByRole("button", {
    name: "Edit or delete them",
    exact: true,
  });
  await toggle.click();
  await expect(
    section.getByRole("button", { name: "Hide them", exact: true }),
  ).toHaveAttribute("aria-expanded", "true");
  const rows = section.locator(".sample-row");
  await expect(rows).toHaveCount(2);
  const axe = await new AxeBuilder({ page })
    .include(".sample-people")
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(axe.violations).toEqual([]);

  // Update.
  await rows
    .first()
    .getByRole("button", { name: /^Edit / })
    .click();
  await section
    .getByRole("textbox", { name: "Startup name", exact: true })
    .fill("Renamed Startup");
  await section
    .getByRole("textbox", { name: "Description", exact: true })
    .fill("Edited from Matches");
  await section
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(page.getByText("Saved Renamed Startup.")).toBeVisible();
  await expect(
    section.getByRole("heading", { name: "Renamed Startup", exact: true }),
  ).toBeVisible();
  const browse = await request.get("/api/matches?tab=browse&search=Renamed", {
    headers: { Authorization: `Bearer ${founder.token}` },
  });
  expect(decode(await browse.text()).total).toBe(1);

  // Delete one, after confirming.
  await section
    .getByRole("button", { name: "Delete Renamed Startup", exact: true })
    .click();
  await section
    .getByRole("group", { name: "Confirm delete" })
    .getByRole("button", { name: "Delete Renamed Startup", exact: true })
    .click();
  await expect(page.getByText("Deleted Renamed Startup.")).toBeVisible();
  await expect(rows).toHaveCount(1);
  await expect(section.getByText("You've added 1 of 20.")).toBeVisible();

  expect(sent.filter((line) => line.includes("/sample-accounts"))).toEqual([
    "POST /api/sample-accounts",
    "PUT /api/sample-accounts/:id",
    "DELETE /api/sample-accounts/:id",
  ]);
});
