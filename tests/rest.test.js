// The resource endpoints in server/rest.js, over HTTP.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApi } from "../server/api.js";
import { configuration } from "../server/config.js";
import { decode } from "../src/state/serialization.js";
import { matchQueryString, parseMatchQuery } from "../src/data/match-query.js";
import { defaultMatchFilters } from "../src/data/filters.js";
import { devAccounts, devPassword } from "../server/dev-accounts.js";
import { mentorRequestValues } from "./mentor-request-fixtures.js";

const profile = {
  bio: "Student budgeting tools",
  offer: "Product Design",
  need: "Beta Testers",
  industry: "EdTech",
  stage: "idea",
  teamSize: "3",
};

async function fixture(t, { demo = false, users = [], dev = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "synergy-rest-"));
  const config = {
    ...configuration({ SYNERGY_DEMO_MODE: demo ? "true" : "false" }),
    file: join(dir, "workspace.sqlite"),
    devAccounts: dev,
  };
  const handler = createApi({
    file: config.file,
    config,
    sampleFetch: async () => Response.json({ users }),
  });
  const server = createServer((req, res) => handler(req, res));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(
    () =>
      new Promise((done) => {
        server.closeAllConnections();
        server.close(() => {
          // The database closes before its folder goes (Windows locks it).
          handler.close();
          rmSync(dir, { recursive: true });
          done();
        });
      }),
  );
  const base = `http://127.0.0.1:${server.address().port}/api/`;
  const call = async (method, path, body, token, headers = {}) => {
    const response = await fetch(base + path, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return {
      status: response.status,
      allow: response.headers.get("allow"),
      result: decode(await response.text()),
    };
  };
  const signup = async (name, values) => {
    const { result } = await call("POST", "signup", {
      firstName: name,
      lastName: "Example",
      email: `${name.toLowerCase()}@example.com`,
      password: "private-password",
      role: "founder",
    });
    if (values)
      assert.equal(
        (await call("PUT", "profile", { values }, result.token)).status,
        200,
      );
    return { token: result.token, accountId: result.state.accountId };
  };
  return { call, signup };
}

test("a Matches query round-trips through its query string and rejects bad values", () => {
  const filters = {
    ...defaultMatchFilters,
    search: "  budget ",
    industry: "EdTech",
    score: "40",
    freeOnly: true,
  };
  const text = matchQueryString({
    role: "founder",
    tab: "browse",
    sort: "trust",
    page: 2,
    filters,
  });
  const { query } = parseMatchQuery(new URLSearchParams(text));
  assert.equal(query.tab, "browse");
  assert.equal(query.sort, "trust");
  assert.equal(query.page, 2);
  assert.equal(query.filters.search, "budget");
  assert.equal(query.filters.score, "40");
  assert.equal(query.filters.freeOnly, true);
  // Defaults are left out.
  assert.equal(
    matchQueryString({
      tab: "suggested",
      sort: "fit",
      page: 1,
      filters: defaultMatchFilters,
    }),
    "",
  );
  const { errors } = parseMatchQuery(
    new URLSearchParams(
      "tab=all&sort=name&page=0&minFit=101&maxPrice=-1&freeOnly=yes",
    ),
  );
  assert.deepEqual(Object.keys(errors).sort(), [
    "freeOnly",
    "maxPrice",
    "minFit",
    "page",
    "sort",
    "tab",
  ]);
});

test("GET /api/matches searches, filters, sorts and pages on the server", async (t) => {
  const { call, signup } = await fixture(t);
  const me = await signup("Alex", profile);
  const people = [];
  for (let i = 0; i < 13; i++)
    people.push(
      await signup(`Person${String.fromCharCode(97 + i)}`, {
        ...profile,
        bio:
          i === 4
            ? "Campus food delivery for night owls"
            : "Student budgeting tools",
        offer: "Beta Testers",
        need: "Product Design",
        industry: i % 2 ? "FinTech" : "EdTech",
      }),
    );
  assert.equal((await call("GET", "matches")).status, 401);
  const first = await call("GET", "matches?tab=browse", undefined, me.token);
  assert.equal(first.status, 200);
  assert.equal(first.result.total, 13);
  assert.equal(first.result.pageCount, 2);
  assert.equal(first.result.items.length, 12);
  assert.deepEqual(first.result.facets.industries, ["EdTech", "FinTech"]);
  const second = await call(
    "GET",
    "matches?tab=browse&page=2",
    undefined,
    me.token,
  );
  assert.equal(second.result.items.length, 1);
  // A page past the end is the last page.
  assert.equal(
    (await call("GET", "matches?tab=browse&page=9", undefined, me.token)).result
      .page,
    2,
  );
  const search = await call(
    "GET",
    "matches?tab=browse&search=night%20owls",
    undefined,
    me.token,
  );
  assert.equal(search.result.total, 1);
  assert.equal(search.result.items[0].person.summary.includes("night"), true);
  // Typos are forgiven, results come best match first, and each says what
  // matched so the card can mark it.
  const typo = await call(
    "GET",
    "matches?tab=browse&search=nigt%20owl&sort=relevance",
    undefined,
    me.token,
  );
  assert.equal(typo.result.total, 1);
  assert.deepEqual(typo.result.terms, ["nigt", "owl"]);
  assert.deepEqual(typo.result.items[0].person.search.words.sort(), [
    "night",
    "owls",
  ]);
  const ranked = await call(
    "GET",
    "matches?tab=browse&search=budgeting&sort=relevance",
    undefined,
    me.token,
  );
  assert.equal(ranked.result.total, 12);
  const scores = ranked.result.items.map(({ person }) => person.search.score);
  assert.deepEqual(
    scores,
    [...scores].sort((a, b) => b - a),
  );
  const industry = await call(
    "GET",
    "matches?tab=browse&industry=FinTech",
    undefined,
    me.token,
  );
  assert.equal(industry.result.total, 6);
  assert.ok(
    industry.result.items.every(({ person }) => person.sector === "FinTech"),
  );
  const none = await call(
    "GET",
    "matches?tab=browse&search=zzz",
    undefined,
    me.token,
  );
  assert.equal(none.result.total, 0);
  assert.equal(none.result.empty, "filtered");
  const saved = await call("GET", "matches?tab=saved", undefined, me.token);
  assert.equal(saved.result.empty, "shortlist");
  const bad = await call(
    "GET",
    "matches?tab=nope&minFit=abc",
    undefined,
    me.token,
  );
  assert.equal(bad.status, 400);
  assert.ok(bad.result.fields.tab && bad.result.fields.minFit);
  const wrongRole = await call(
    "GET",
    "matches?role=admin",
    undefined,
    me.token,
  );
  assert.equal(wrongRole.status, 400);
  const post = await call("POST", "matches", {}, me.token);
  assert.equal(post.status, 405);
  assert.equal(post.allow, "GET");

  // One profile with its fit breakdown.
  const id = first.result.items[0].person.id;
  const one = await call(
    "GET",
    `matches/${encodeURIComponent(id)}`,
    undefined,
    me.token,
  );
  assert.equal(one.status, 200);
  assert.equal(one.result.person.id, id);
  assert.equal(one.result.fit.score, one.result.person.score);
  assert.ok(one.result.fit.factors.length >= 4);
  assert.equal(one.result.saved, false);
  assert.equal(
    (await call("GET", "matches/missing", undefined, me.token)).status,
    404,
  );
});

test("GET and PUT /api/profile change only profile fields and report invalid ones", async (t) => {
  const { call, signup } = await fixture(t);
  const me = await signup("Alex", profile);
  const read = await call("GET", "profile", undefined, me.token);
  assert.equal(read.result.profile.bio, profile.bio);
  // Fields not sent keep their value.
  const partial = await call(
    "PUT",
    "profile",
    { values: { bio: "Budgeting for students" } },
    me.token,
  );
  assert.equal(partial.status, 200);
  assert.equal(partial.result.profile.bio, "Budgeting for students");
  assert.equal(partial.result.profile.industry, "EdTech");
  const invalid = await call(
    "PUT",
    "profile",
    { values: { bio: "" } },
    me.token,
  );
  assert.equal(invalid.status, 422);
  assert.ok(invalid.result.fields.bio);
  const unknown = await call(
    "PUT",
    "profile",
    { values: { image: "data:x", admin: true } },
    me.token,
  );
  assert.equal(unknown.status, 400);
  assert.deepEqual(Object.keys(unknown.result.fields).sort(), [
    "admin",
    "image",
  ]);
  assert.equal(
    (
      await call("PUT", "profile", { values: { bio: "x" } }, me.token, {
        Origin: "https://elsewhere.example",
      })
    ).status,
    403,
  );
  const removed = await call("DELETE", "profile", undefined, me.token);
  assert.equal(removed.status, 405);
  assert.equal(removed.allow, "GET, PUT, POST");
});

// Two founders with an exchange room between them.
async function exchangeRoom(t) {
  const { call, signup } = await fixture(t);
  const alex = await signup("Alex", profile);
  const blair = await signup("Blair", {
    ...profile,
    offer: "Beta Testers",
    need: "Product Design",
  });
  await call(
    "POST",
    "action",
    {
      role: "founder",
      action: "interest",
      id: `${blair.accountId}:founder`,
      engagementType: "beta",
    },
    alex.token,
  );
  const accepted = await call(
    "POST",
    "action",
    {
      role: "founder",
      action: "accept-interest",
      id: `${alex.accountId}:founder`,
    },
    blair.token,
  );
  return {
    call,
    signup,
    alex,
    blair,
    roomId: accepted.result.state.activeRoomId,
  };
}

test("rooms, messages and Updates as resources", async (t) => {
  const { call, alex, blair, roomId } = await exchangeRoom(t);
  const rooms = await call("GET", "rooms", undefined, alex.token);
  assert.equal(rooms.status, 200);
  assert.equal(rooms.result.rooms.length, 1);
  assert.equal(rooms.result.rooms[0].id, roomId);
  assert.equal(rooms.result.rooms[0].partner.name, "Blair Example");
  const room = await call("GET", `rooms/${roomId}`, undefined, alex.token);
  assert.equal(room.result.room.id, roomId);
  assert.ok(room.result.room.milestones);
  assert.equal(
    (await call("GET", "rooms/not-a-room", undefined, alex.token)).status,
    404,
  );

  const sent = await call(
    "POST",
    `rooms/${roomId}/messages`,
    { message: "Can we start on Monday?" },
    alex.token,
  );
  assert.equal(sent.status, 201);
  assert.equal(sent.result.message.text, "Can we start on Monday?");
  const updates = await call("GET", "notifications", undefined, blair.token);
  const messageNotice = updates.result.notifications.find(
    (item) => item.roomId === roomId && item.tab === "chat",
  );
  assert.equal(messageNotice.messageId, sent.result.message.id);
  assert.equal(
    (
      await call(
        "POST",
        `rooms/${roomId}/messages`,
        { message: "   " },
        alex.token,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await call(
        "POST",
        "rooms/not-a-room/messages",
        { message: "Hello" },
        alex.token,
      )
    ).status,
    404,
  );

  const unread = await call(
    "GET",
    "notifications?unread=true",
    undefined,
    blair.token,
  );
  assert.ok(unread.result.notifications.every((item) => !item.read));
  // Alex's request to connect waits, unread, in Blair's Updates.
  const notice = unread.result.notifications.find((item) =>
    /wants to connect/.test(item.text),
  );
  assert.ok(notice);
  assert.equal(unread.result.unread, unread.result.notifications.length);
  // Activity, such as the message just sent, is listed too.
  assert.ok(
    (
      await call("GET", "notifications", undefined, blair.token)
    ).result.notifications.some(
      (item) => item.roomId === roomId && /message/.test(item.text),
    ),
  );
  const marked = await call(
    "PATCH",
    `notifications/${notice.id}`,
    { read: true },
    blair.token,
  );
  assert.equal(marked.status, 200);
  assert.equal(marked.result.notification.read, true);
  assert.ok(
    !(
      await call("GET", "notifications?unread=true", undefined, blair.token)
    ).result.notifications.some((item) => item.id === notice.id),
  );
  assert.equal(
    (
      await call(
        "PATCH",
        `notifications/${notice.id}`,
        { read: false },
        blair.token,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await call(
        "PATCH",
        `notifications/${notice.id}`,
        { read: true },
        alex.token,
      )
    ).status,
    404,
  );
});

test("a room's tasks are created, read, updated and deleted as a resource", async (t) => {
  const { call, signup, alex, blair, roomId } = await exchangeRoom(t);
  const tasks = `rooms/${roomId}/tasks`;
  const empty = await call("GET", tasks, undefined, alex.token);
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.result.tasks, []);

  // Create: only the title is needed; the rest takes the board's defaults.
  const created = await call(
    "POST",
    tasks,
    { title: "Write the onboarding survey" },
    alex.token,
  );
  assert.equal(created.status, 201);
  const task = created.result.task;
  assert.equal(task.title, "Write the onboarding survey");
  assert.equal(task.status, "todo");
  assert.equal(task.priority, "normal");
  assert.equal(task.version, 1);
  assert.equal(created.result.message, "Task added to the board.");

  // Read: both people in the room see it.
  const listed = await call("GET", tasks, undefined, blair.token);
  assert.deepEqual(
    listed.result.tasks.map((item) => item.id),
    [task.id],
  );
  const one = await call("GET", `${tasks}/${task.id}`, undefined, blair.token);
  assert.equal(one.status, 200);
  assert.equal(one.result.task.title, "Write the onboarding survey");

  // Update: fields not sent keep their value, and the version goes up.
  const moved = await call(
    "PATCH",
    `${tasks}/${task.id}`,
    { status: "doing", assignee: blair.accountId, version: 1 },
    blair.token,
  );
  assert.equal(moved.status, 200);
  assert.equal(moved.result.task.status, "doing");
  assert.equal(moved.result.task.assignee, blair.accountId);
  assert.equal(moved.result.task.title, "Write the onboarding survey");
  assert.equal(moved.result.task.version, 2);
  // A change based on the old version is refused, not applied over Blair's.
  const stale = await call(
    "PATCH",
    `${tasks}/${task.id}`,
    { priority: "high", version: 1 },
    alex.token,
  );
  assert.equal(stale.status, 409);
  // Without a version it applies to the latest.
  const latest = await call(
    "PATCH",
    `${tasks}/${task.id}`,
    { values: { priority: "high" } },
    alex.token,
  );
  assert.equal(latest.result.task.priority, "high");
  assert.equal(latest.result.task.status, "doing");

  // Delete, also refused for an old version.
  assert.equal(
    (
      await call(
        "DELETE",
        `${tasks}/${task.id}?version=1`,
        undefined,
        alex.token,
      )
    ).status,
    409,
  );
  const deleted = await call(
    "DELETE",
    `${tasks}/${task.id}?version=3`,
    undefined,
    alex.token,
  );
  assert.equal(deleted.status, 200);
  assert.equal(deleted.result.deleted, task.id);
  assert.deepEqual(
    (await call("GET", tasks, undefined, alex.token)).result.tasks,
    [],
  );
  assert.equal(
    (await call("GET", `${tasks}/${task.id}`, undefined, alex.token)).status,
    404,
  );

  // Someone outside the room can't see or change its tasks.
  const casey = await signup("Casey", profile);
  assert.equal((await call("GET", tasks, undefined, casey.token)).status, 404);
  assert.equal(
    (await call("POST", tasks, { title: "Not mine" }, casey.token)).status,
    404,
  );
  assert.equal((await call("GET", tasks)).status, 401);
});

test("the task routes explain bad input", async (t) => {
  const { call, alex, roomId } = await exchangeRoom(t);
  const tasks = `rooms/${roomId}/tasks`;
  const missing = await call("POST", tasks, { status: "todo" }, alex.token);
  assert.equal(missing.status, 400);
  assert.ok(missing.result.fields.title);
  const wrong = await call(
    "POST",
    tasks,
    { title: "Plan", colour: "red", priority: 3, version: "x" },
    alex.token,
  );
  assert.equal(wrong.status, 400);
  assert.deepEqual(Object.keys(wrong.result.fields).sort(), [
    "colour",
    "priority",
    "version",
  ]);
  // The workspace's own rules still apply.
  const status = await call(
    "POST",
    tasks,
    { title: "Plan", status: "someday" },
    alex.token,
  );
  assert.equal(status.status, 400);
  assert.match(status.result.error, /valid task status/);
  const long = await call(
    "POST",
    tasks,
    { title: "x".repeat(161) },
    alex.token,
  );
  assert.equal(long.status, 400);
  const { task } = (await call("POST", tasks, { title: "Plan" }, alex.token))
    .result;
  assert.equal(
    (await call("PATCH", `${tasks}/${task.id}`, {}, alex.token)).status,
    400,
  );
  assert.equal(
    (await call("PATCH", `${tasks}/missing-task`, { title: "x" }, alex.token))
      .status,
    404,
  );
  const put = await call(
    "PUT",
    `${tasks}/${task.id}`,
    { title: "x" },
    alex.token,
  );
  assert.equal(put.status, 405);
  assert.equal(put.allow, "GET, PATCH, DELETE");
  assert.equal(
    (
      await call(
        "DELETE",
        `${tasks}/${task.id}?version=0`,
        undefined,
        alex.token,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await call("POST", tasks, { title: "Plan" }, alex.token, {
        Origin: "https://elsewhere.example",
      })
    ).status,
    403,
  );
});

test("in a mentorship room the founder owns action items and only they finish one", async (t) => {
  const { call } = await fixture(t, { dev: true });
  // The dev founder and the dev mentor (approved, with finished profiles).
  const login = async (role) => {
    const dev = devAccounts.find((account) => account.role === role);
    const { result } = await call("POST", "login", {
      email: dev.email,
      password: devPassword,
    });
    return { token: result.token, accountId: result.state.accountId };
  };
  const founder = await login("founder");
  const mentor = await login("mentor");
  await call(
    "POST",
    "action",
    {
      role: "founder",
      action: "send-request",
      id: `${mentor.accountId}:mentor`,
      values: mentorRequestValues,
    },
    founder.token,
  );
  const accepted = await call(
    "POST",
    "action",
    {
      role: "mentor",
      action: "accept-request",
      id: `${founder.accountId}:founder`,
    },
    mentor.token,
  );
  const roomId = accepted.result.state.activeRoomId;
  assert.ok(roomId);
  const tasks = (role) => `rooms/${roomId}/tasks?role=${role}`;
  const task = (id, role) => `rooms/${roomId}/tasks/${id}?role=${role}`;

  // The mentor adds one; the founder owns it whoever is named.
  const created = await call(
    "POST",
    tasks("mentor"),
    { title: "Interview five students", assignee: mentor.accountId },
    mentor.token,
  );
  assert.equal(created.status, 201);
  assert.equal(created.result.message, "Action item added.");
  assert.equal(created.result.task.kind, "action");
  assert.equal(created.result.task.assignee, founder.accountId);
  const { id } = created.result.task;
  assert.deepEqual(
    (
      await call("GET", tasks("founder"), undefined, founder.token)
    ).result.tasks.map((item) => item.id),
    [id],
  );

  // Only the founder marks it done.
  assert.equal(
    (await call("PATCH", task(id, "mentor"), { status: "done" }, mentor.token))
      .status,
    403,
  );
  const done = await call(
    "PATCH",
    task(id, "founder"),
    { status: "done" },
    founder.token,
  );
  assert.equal(done.status, 200);
  assert.equal(done.result.task.status, "done");
  const gone = await call(
    "GET",
    task("missing-item", "founder"),
    undefined,
    founder.token,
  );
  assert.equal(gone.status, 404);
  assert.equal(gone.result.error, "That action item isn't in this room.");
});

test("a preview account's own DummyJSON people show in its Matches and accept through Simulate acceptance", async (t) => {
  const users = Array.from({ length: 5 }, (_, i) => ({
    id: i + 1,
    firstName: `First${i}`,
    lastName: `Last${i}`,
    university: "University of Testing",
    company: {
      name: `Company ${i}`,
      department: "Product Management",
      title: "Product Manager",
    },
  }));
  const { call } = await fixture(t, { demo: true, users });
  const preview = await call("POST", "demo", {
    role: "founder",
    email: "preview@example.com",
    password: "preview-password",
  });
  const token = preview.result.token;
  await call(
    "POST",
    "action",
    {
      role: "founder",
      action: "first-run-choice",
      values: { start: "sample" },
    },
    token,
  );
  const added = await call(
    "POST",
    "sample-accounts",
    { role: "founder", count: 2, visibility: "private" },
    token,
  );
  assert.equal(added.status, 201);
  const ids = new Set(added.result.accounts.map((account) => account.id));
  const browse = await call(
    "GET",
    "matches?tab=browse&search=Company",
    undefined,
    token,
  );
  const mine = browse.result.items.filter(({ person }) =>
    ids.has(person.accountId),
  );
  assert.equal(mine.length, 2);
  assert.ok(mine.every(({ person }) => person.prototypePartner));
  // A request to one of them, then Simulate acceptance opens a room.
  const target = mine[0].person;
  await call(
    "POST",
    "action",
    {
      role: "founder",
      action: "interest",
      id: target.id,
      engagementType: "beta",
    },
    token,
  );
  const ready = await call(
    "GET",
    `matches/${encodeURIComponent(target.id)}`,
    undefined,
    token,
  );
  assert.equal(ready.result.person.canSimulateAcceptance, true);
  const accepted = await call(
    "POST",
    "action",
    { role: "founder", action: "simulate-acceptance", id: target.id },
    token,
  );
  assert.equal(accepted.status, 200);
  const { state } = accepted.result;
  assert.equal(
    state.rooms[state.activeRoomId].partnerAccountId,
    target.accountId,
  );
});
