import test from "node:test";
import assert from "node:assert/strict";

// Local dates are worked out in Manila (UTC+8), where the hours from local
// midnight to 8am still fall on the previous UTC day.
process.env.TZ = "Asia/Manila";

const { calendarOnly, connectGoogle, syncGoogleCalendar, syncGoogleTasks } =
  await import("../src/data/google-sync.js");

// An in-memory stand-in for the Google Tasks and Calendar APIs.
function fakeGoogle() {
  let next = 0;
  const lists = [];
  const tasks = new Map();
  const events = new Map();
  const reply = (status, body) => ({
    status,
    ok: status < 400,
    json: async () => body,
  });
  globalThis.fetch = async (url, { method = "GET", body } = {}) => {
    const { pathname } = new URL(url);
    const data = body ? JSON.parse(body) : {};
    const parts = pathname.split("/").map(decodeURIComponent);
    if (pathname === "/tasks/v1/users/@me/lists") {
      if (method === "GET") return reply(200, { items: lists });
      const list = { id: `list${++next}`, title: data.title };
      lists.push(list);
      return reply(200, list);
    }
    if (parts[1] === "tasks") {
      const id = parts[6];
      if (method === "GET") return reply(200, { items: [...tasks.values()] });
      if (method === "POST") {
        const task = { status: "needsAction", ...data, id: `task${++next}` };
        tasks.set(task.id, task);
        return reply(200, task);
      }
      Object.assign(tasks.get(id), data);
      return reply(200, tasks.get(id));
    }
    const id = parts[6];
    if (method === "GET") return reply(200, { items: [...events.values()] });
    if (method === "POST") {
      const event = { ...data, id: `event${++next}`, status: "confirmed" };
      events.set(event.id, event);
      return reply(200, event);
    }
    if (method === "DELETE") {
      events.delete(id);
      return reply(204, null);
    }
    Object.assign(events.get(id), data);
    return reply(200, events.get(id));
  };
  return { tasks, events };
}

globalThis.window = {
  google: {
    accounts: {
      oauth2: {
        initTokenClient: ({ callback }) => ({
          requestAccessToken: () =>
            callback({ access_token: "token", expires_in: 3600 }),
        }),
        hasGrantedAllScopes: () => true,
      },
    },
  },
};
await connectGoogle("client-id");

const taskA = { id: "r1:task:a", title: "Send the deck — Fairtab", due: "" };
const taskB = { id: "r1:task:b", title: "Book testers — Fairtab", due: "" };
const byTitle = (tasks, title) =>
  [...tasks.values()].find((task) => task.title.startsWith(title));

test("a task ticked off in Google stays done while it is open in Synergy", async () => {
  const google = fakeGoogle();
  await syncGoogleTasks([taskA, taskB]);
  byTitle(google.tasks, "Send the deck").status = "completed";

  const counts = await syncGoogleTasks([taskA, taskB]);
  assert.deepEqual(counts, { created: 0, updated: 0, completed: 0 });
  assert.equal(byTitle(google.tasks, "Send the deck").status, "completed");

  // A rename in Synergy still reaches Google without reopening the task.
  await syncGoogleTasks([{ ...taskA, title: "Send the final deck — Fairtab" }]);
  const renamed = byTitle(google.tasks, "Send the final deck");
  assert.equal(renamed.status, "completed");
});

test("a task Synergy ticked off reopens when it is open in Synergy again", async () => {
  const google = fakeGoogle();
  await syncGoogleTasks([taskA, taskB]);
  const closed = await syncGoogleTasks([taskA]);
  assert.equal(closed.completed, 1);
  assert.equal(byTitle(google.tasks, "Book testers").status, "completed");

  const reopened = await syncGoogleTasks([taskA, taskB]);
  assert.equal(reopened.updated, 1);
  const task = byTitle(google.tasks, "Book testers");
  assert.equal(task.status, "needsAction");
  assert.doesNotMatch(task.notes, /closed-by/);
});

test("before 8am in Manila, yesterday's events stay in Google as a record", async () => {
  const google = fakeGoogle();
  // 30 Nov, 3am in Manila: still 29 Nov in UTC.
  const now = new Date("2026-11-29T19:00:00.000Z");
  await syncGoogleCalendar(
    [
      { id: "r1:due:yesterday", title: "Due: Scope", date: "2026-11-29" },
      {
        id: "r1:meeting:yesterday",
        title: "Meeting with Fairtab",
        date: "2026-11-29",
        start: new Date("2026-11-29T10:00:00+08:00"),
        minutes: 30,
      },
      { id: "r1:due:later", title: "Due: Launch", date: "2026-12-02" },
    ],
    now,
  );
  assert.equal(google.events.size, 3);

  // Nothing is wanted any more: only the upcoming event is removed.
  const counts = await syncGoogleCalendar([], now);
  assert.equal(counts.removed, 1);
  assert.deepEqual(
    [...google.events.values()].map((event) => event.summary).sort(),
    ["Due: Scope", "Meeting with Fairtab"],
  );
});

test("a task sent to Google Tasks gets no duplicate all-day event", () => {
  const events = [
    { id: "r1:session:0", kind: "session", date: "2026-12-02" },
    { id: "r1:milestone:scope", kind: "milestone", date: "2026-12-03" },
    { id: "r1:task:mine", kind: "task", date: "2026-12-03" },
    // Assigned to the partner, so it is not in this person's Google Tasks.
    { id: "r1:task:theirs", kind: "task", date: "2026-12-04" },
  ];
  assert.deepEqual(
    calendarOnly(events, ["r1:task:mine", "r1:next:Book"]).map((e) => e.id),
    ["r1:session:0", "r1:milestone:scope", "r1:task:theirs"],
  );
});

test("account scopes never complete or delete another account's Google items", async () => {
  const google = fakeGoogle();
  const date = "2035-12-04";
  await connectGoogle("client-id", "founder-a");
  await syncGoogleTasks([taskA], { scope: "founder-a" });
  await syncGoogleCalendar(
    [{ id: "event-a", title: "First account", date }],
    new Date("2035-12-01"),
    { scope: "founder-a" },
  );
  await connectGoogle("client-id", "founder-b");
  await syncGoogleTasks([taskB], { scope: "founder-b" });
  await syncGoogleCalendar(
    [{ id: "event-b", title: "Second account", date }],
    new Date("2035-12-01"),
    { scope: "founder-b" },
  );
  assert.equal(google.events.size, 2);
  assert.equal(byTitle(google.tasks, "Send the deck").status, "needsAction");
  await syncGoogleTasks([], { scope: "founder-b" });
  await syncGoogleCalendar([], new Date("2035-12-01"), { scope: "founder-b" });
  assert.equal(google.events.size, 1);
  assert.equal([...google.events.values()][0].summary, "First account");
  assert.equal(byTitle(google.tasks, "Send the deck").status, "needsAction");
  await assert.rejects(
    syncGoogleTasks([taskA], { scope: "founder-a" }),
    /Reconnect/,
  );
});

test("a replaced Google grant stops an in-flight sync before further writes", async () => {
  const google = fakeGoogle();
  const fetch = globalThis.fetch;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  globalThis.fetch = async (...args) => {
    await gate;
    return fetch(...args);
  };
  await connectGoogle("client-id", "old-account");
  const pending = syncGoogleTasks([taskA], { scope: "old-account" });
  await connectGoogle("client-id", "new-account");
  release();
  await assert.rejects(pending, /expired/);
  assert.equal(google.tasks.size, 0);
});
