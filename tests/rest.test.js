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

const profile = {
  bio: "Student budgeting tools",
  offer: "Product Design",
  need: "Beta Testers",
  industry: "EdTech",
  stage: "idea",
  teamSize: "3",
};

async function fixture(t, { demo = false, users = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "synergy-rest-"));
  const config = {
    ...configuration({ SYNERGY_DEMO_MODE: demo ? "true" : "false" }),
    file: join(dir, "workspace.sqlite"),
    devAccounts: false,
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

test("rooms, messages and Updates as resources", async (t) => {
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
  const roomId = accepted.result.state.activeRoomId;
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
