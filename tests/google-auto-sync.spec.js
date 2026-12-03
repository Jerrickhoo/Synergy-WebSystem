import { test, expect } from "@playwright/test";
import {
  pair,
  open,
  command,
  getState,
  user,
} from "./founder-browser-helpers.js";
import { mockGoogle } from "./google-browser-fixtures.js";

test("new tasks and meetings auto-sync off Home, with updates, pause and reconnect", async ({
  page,
  request,
}) => {
  test.setTimeout(60000);
  const { a, id } = await pair(request);
  const google = await mockGoogle(page);
  await open(page, a);
  await page
    .getByRole("button", { name: "Connect Google", exact: true })
    .click();
  await expect(page.locator("#google-sync-status")).toContainText(
    "Last synced",
  );
  await page.goto(`/#/rooms/${id}?tab=tasks`);
  await page.getByRole("button", { name: "Add task", exact: true }).click();
  await page
    .getByLabel("Task title", { exact: true })
    .fill("Auto-sync the research task");
  await page.getByRole("button", { name: "Create task", exact: true }).click();
  const syncedTask = () =>
    [...google.tasks.values()].find((t) =>
      t.title.startsWith("Auto-sync the research task"),
    );
  await expect.poll(() => Boolean(syncedTask())).toBe(true);
  const firstId = syncedTask().id;
  const task = (await getState(request, a)).rooms[id].tasks.find(
    (t) => t.title === "Auto-sync the research task",
  );
  const update = await request.patch(`/api/rooms/${id}/tasks/${task.id}`, {
    headers: { Authorization: `Bearer ${a.token}` },
    data: {
      title: "Auto-sync the research task updated",
      version: task.version,
    },
  });
  expect(update.ok()).toBe(true);
  await expect.poll(() => syncedTask()?.title).toContain("updated");
  expect(syncedTask().id).toBe(firstId);
  const date = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  await command(request, a, {
    form: "meeting",
    activeRoomId: id,
    timeZone: "Asia/Manila",
    values: {
      date,
      time: "14:00",
      durationMinutes: "30",
      note: "Automatic calendar check",
    },
  });
  await expect.poll(() => google.events.size).toBeGreaterThan(0);
  expect([...google.events.values()].some((e) => e.start.dateTime)).toBe(true);
  const meeting = (await getState(request, a)).rooms[id].meetings[0];
  await command(request, a, {
    action: "cancel-meeting",
    activeRoomId: id,
    id: meeting.id,
  });
  await expect.poll(() => google.events.size).toBe(0);
  await page.goto("/#/");
  await page
    .getByRole("button", { name: "Pause auto-sync", exact: true })
    .click();
  await command(request, a, {
    form: "task-create",
    activeRoomId: id,
    values: { title: "Task while paused", status: "todo", priority: "normal" },
  });
  await expect(
    page.locator(".home-task").filter({ hasText: "Task while paused" }),
  ).toBeVisible();
  await page.waitForTimeout(1000);
  expect(
    [...google.tasks.values()].some((t) =>
      t.title.startsWith("Task while paused"),
    ),
  ).toBe(false);
  await page
    .getByRole("button", { name: "Resume auto-sync", exact: true })
    .click();
  await expect
    .poll(() =>
      [...google.tasks.values()].some((t) =>
        t.title.startsWith("Task while paused"),
      ),
    )
    .toBe(true);
  google.expire();
  await command(request, a, {
    form: "task-create",
    activeRoomId: id,
    values: { title: "Task after expiry", status: "todo", priority: "normal" },
  });
  await expect(
    page.getByRole("button", { name: "Reconnect Google", exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => window.googleAuthorizations)).toBe(1);
  await page
    .getByRole("button", { name: "Reconnect Google", exact: true })
    .click();
  await expect
    .poll(() =>
      [...google.tasks.values()].some((t) =>
        t.title.startsWith("Task after expiry"),
      ),
    )
    .toBe(true);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Reconnect Google", exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => window.googleAuthorizations)).toBe(0);
});

test("Mentor auto-sync sends new sessions while viewing the room", async ({
  page,
  request,
}) => {
  const founder = await user(request, "SyncFounder");
  const mentor = await user(
    request,
    "SyncMentor",
    {
      bio: "Advising students",
      offer: "Beta testers",
      expertise: "Product feedback",
      startups: "EdTech",
    },
    "mentor",
  );
  await command(request, founder, {
    action: "send-request",
    id: `${mentor.state.accountId}:mentor`,
    values: {
      format: "single-session",
      problem: "Students leave the signup flow early.",
      tried: "We interviewed twelve teams about signup.",
      question: "Which signup experiment should we prioritize?",
      links: [],
    },
  });
  const id = (
    await command(request, mentor, {
      action: "accept-request",
      id: `${founder.state.accountId}:founder`,
    })
  ).state.activeRoomId;
  await command(request, mentor, { action: "confirm-goal", activeRoomId: id });
  const google = await mockGoogle(page);
  await open(page, mentor);
  await page
    .getByRole("button", { name: "Connect Google", exact: true })
    .click();
  await expect(page.locator("#google-sync-status")).toContainText(
    "Last synced",
  );
  await page.goto(`/#/rooms/${id}`);
  const date = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  await command(request, mentor, {
    form: "schedule",
    activeRoomId: id,
    timeZone: "Asia/Manila",
    values: { date, time: "14:00", durationMinutes: "30" },
  });
  await expect.poll(() => google.events.size).toBeGreaterThan(0);
  expect([...google.events.values()].some((e) => e.start.dateTime)).toBe(true);
});
