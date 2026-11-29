import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApi } from "../server/api.js";
import { configuration } from "../server/config.js";
import { sampleAccount, sampleProfile } from "../server/sample-accounts.js";
import { createWorkspace } from "../server/workspace.js";
import { createStorage } from "../server/storage.js";
import { mentorRequestValues } from "./mentor-request-fixtures.js";
import { profileCompleteness } from "../src/data/selectors.js";
import { validateProfile } from "../src/state/validation.js";
import { decode } from "../src/state/serialization.js";

const departments = [
  "Engineering",
  "Support",
  "Research and Development",
  "Human Resources",
  "Product Management",
  "Marketing",
  "Services",
  "Accounting",
  "Training",
  "Legal",
  "Sales",
  "Business Development",
  "Something new",
];
const person = (id, department = departments[id % departments.length]) => ({
  id,
  firstName: `First${id}`,
  lastName: `Last${id}`,
  university: "University of Testing",
  company: { name: `Company ${id}`, department, title: "Product Manager" },
});

test("every DummyJSON department becomes a complete startup and mentor profile", () => {
  for (const [index, department] of departments.entries())
    for (const role of ["founder", "mentor"]) {
      const { profile } = sampleProfile(person(index + 1, department), role);
      assert.deepEqual(validateProfile(profile, role), {}, department);
      assert.equal(profileCompleteness(profile, role), 100, department);
    }
  const startup = sampleProfile(person(7, "Marketing"), "founder");
  assert.equal(startup.startupName, "Company 7");
  assert.equal(startup.profile.offer, "Co-Marketing, Distribution");
  assert.ok(!startup.profile.need.includes("Co-Marketing"));
});

async function fixture(
  t,
  users = Array.from({ length: 30 }, (_, i) => person(i + 1)),
) {
  const dir = mkdtempSync(join(tmpdir(), "synergy-samples-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const calls = [];
  let reachable = true;
  const sampleFetch = async (url) => {
    calls.push(url);
    if (!reachable) throw new Error("offline");
    assert.equal(new URL(url).searchParams.get("limit"), "0");
    return Response.json({ users, total: users.length });
  };
  const config = {
    ...configuration({ SYNERGY_DEMO_MODE: "false" }),
    file: join(dir, "workspace.json"),
    devAccounts: false,
    adminEmails: ["mod@example.com"],
  };
  const handler = createApi({ file: config.file, config, sampleFetch });
  const server = createServer((req, res) => handler(req, res));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(
    () =>
      new Promise((done) => {
        server.closeAllConnections();
        server.close(() => {
          handler.close();
          done();
        });
      }),
  );
  const base = `http://127.0.0.1:${server.address().port}/api/`;
  const call = async (method, path, body, token) => {
    const response = await fetch(base + path, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, result: decode(await response.text()) };
  };
  const signup = async (email, role = "founder") =>
    (
      await call("POST", "signup", {
        firstName: "Test",
        lastName: "Person",
        email,
        password: "private-password",
        role,
      })
    ).result.token;
  return {
    call,
    signup,
    calls,
    offline: () => {
      reachable = false;
    },
  };
}

test("moderators create, read, update and delete sample accounts over HTTP", async (t) => {
  const { call, signup, calls } = await fixture(t);
  const mod = await signup("mod@example.com");

  // Create
  const created = await call(
    "POST",
    "sample-accounts",
    { role: "founder", count: 2 },
    mod,
  );
  assert.equal(created.status, 201);
  assert.equal(created.result.accounts.length, 2);
  assert.match(calls[0], /^https:\/\/dummyjson\.com\/users\?/);
  const mentors = await call(
    "POST",
    "sample-accounts",
    { role: "mentor", count: 1 },
    mod,
  );
  assert.equal(mentors.status, 201);
  const [startup] = created.result.accounts;
  assert.equal(startup.role, "founder");
  assert.equal(startup.source, "dummyjson");

  // Read
  const list = await call("GET", "sample-accounts", undefined, mod);
  assert.equal(list.status, 200);
  assert.equal(list.result.accounts.length, 3);
  const one = await call(
    "GET",
    `sample-accounts/${startup.id}`,
    undefined,
    mod,
  );
  assert.equal(
    one.result.account.profile.startupName,
    startup.profile.startupName,
  );

  // Sample accounts show up in Matches like anyone else.
  const founder = await signup("founder@example.com");
  const directory = (await call("GET", "state", undefined, founder)).result
    .state.directory;
  assert.ok(
    directory.founders.some((p) => p.name === startup.profile.startupName),
  );
  assert.ok(
    directory.mentors.some((p) => p.name === mentors.result.accounts[0].name),
  );

  // Update
  const edited = await call(
    "PUT",
    `sample-accounts/${startup.id}`,
    { values: { startupName: "Renamed Labs", bio: "A new description." } },
    mod,
  );
  assert.equal(edited.status, 200);
  assert.equal(edited.result.account.profile.startupName, "Renamed Labs");
  assert.ok(edited.result.account.updatedAt);
  const invalid = await call(
    "PUT",
    `sample-accounts/${startup.id}`,
    { values: { stage: "unicorn", bio: "" } },
    mod,
  );
  assert.equal(invalid.status, 400);
  assert.ok(invalid.result.fields.stage);
  assert.ok(invalid.result.fields.bio);
  // A refused edit changes nothing.
  assert.equal(
    (await call("GET", `sample-accounts/${startup.id}`, undefined, mod)).result
      .account.profile.bio,
    "A new description.",
  );

  // Delete
  const removed = await call(
    "DELETE",
    `sample-accounts/${startup.id}`,
    undefined,
    mod,
  );
  assert.equal(removed.status, 200);
  assert.equal(
    (await call("GET", `sample-accounts/${startup.id}`, undefined, mod)).status,
    404,
  );
  assert.equal(
    (await call("GET", "sample-accounts", undefined, mod)).result.accounts
      .length,
    2,
  );
  const after = (await call("GET", "state", undefined, founder)).result.state
    .directory;
  assert.ok(!after.founders.some((p) => p.name === "Renamed Labs"));
});

test("only moderators add sample people for everyone, and a failed import adds nothing", async (t) => {
  const { call, signup, offline } = await fixture(t);
  const founder = await signup("founder@example.com");
  assert.equal((await call("GET", "sample-accounts")).status, 401);
  // Anyone else sees only the private people they added: none yet.
  assert.deepEqual(
    (await call("GET", "sample-accounts", undefined, founder)).result.accounts,
    [],
  );
  assert.equal(
    (
      await call(
        "POST",
        "sample-accounts",
        { role: "founder", count: 1, visibility: "everyone" },
        founder,
      )
    ).status,
    403,
  );
  const mod = await signup("mod@example.com");
  const tooMany = await call(
    "POST",
    "sample-accounts",
    { role: "mentor", count: 50 },
    mod,
  );
  assert.equal(tooMany.status, 400);
  assert.ok(tooMany.result.fields.count);
  assert.equal(
    (await call("POST", "sample-accounts", { role: "admin" }, mod)).status,
    400,
  );
  assert.equal(
    (await call("PUT", "sample-accounts", { role: "founder" }, mod)).status,
    405,
  );
  offline();
  const failed = await call(
    "POST",
    "sample-accounts",
    { role: "founder", count: 2 },
    mod,
  );
  assert.equal(failed.status, 502);
  assert.match(failed.result.error, /DummyJSON/);
  assert.equal(
    (await call("GET", "sample-accounts", undefined, mod)).result.accounts
      .length,
    0,
  );
});

test("the same DummyJSON person isn't imported twice for one role", async (t) => {
  const { call, signup } = await fixture(t, [person(1), person(2)]);
  const mod = await signup("mod@example.com");
  const first = await call(
    "POST",
    "sample-accounts",
    { role: "mentor", count: 2 },
    mod,
  );
  assert.equal(first.result.accounts.length, 2);
  const again = await call(
    "POST",
    "sample-accounts",
    { role: "mentor", count: 1 },
    mod,
  );
  assert.equal(again.status, 409);
  // The other role can still use them.
  const startups = await call(
    "POST",
    "sample-accounts",
    { role: "founder", count: 2 },
    mod,
  );
  assert.equal(startups.result.accounts.length, 2);
});

// Workspace-level fixture: a moderator adds sample accounts, a real founder
// works with them.
function workspaceFixture(t, file) {
  const dir = mkdtempSync(join(tmpdir(), "synergy-samples-"));
  file ||= join(dir, "workspace.json");
  const w = createWorkspace(file, {
    demoMode: false,
    adminEmails: ["mod@example.com"],
  });
  t.after(() => {
    w.close();
    rmSync(dir, { recursive: true });
  });
  const signup = (name, email = `${name.toLowerCase()}@example.com`) =>
    w.login(
      {
        firstName: name,
        lastName: "Tester",
        email,
        password: "private-password",
        role: "founder",
      },
      true,
    );
  const act = (user, command) =>
    w.act(user.token, { role: "founder", ...command });
  const directory = (user) => w.get(user.token).state.directory;
  const founder = signup("Justin");
  act(founder, {
    form: "profile-form",
    values: {
      name: "Shiftly",
      bio: "Staff scheduling software for independent restaurants.",
      offer: "Product feedback",
      need: "Pricing strategy, Beta testing",
      industry: "SaaS",
      stage: "seed",
      teamSize: "6",
    },
  });
  const mod = signup("Mod", "mod@example.com");
  const add = (role, user) =>
    w.sampleAccounts.create(mod.token, role, [user]).accounts[0];
  return { w, signup, act, directory, founder, add };
}

test("a real founder can simulate a sample startup accepting an introduction", (t) => {
  const { act, directory, founder, add } = workspaceFixture(t);
  const sample = add("founder", person(5, "Marketing"));
  const target = () =>
    directory(founder).founders.find(
      (item) => item.name === sample.profile.startupName,
    );
  assert.equal(target().canSimulateAcceptance, false);
  act(founder, { action: "interest", id: target().id, engagementType: "beta" });
  assert.equal(target().canSimulateAcceptance, true);
  assert.equal(target().prototypePartner, true);
  const state = act(founder, {
    action: "simulate-acceptance",
    id: target().id,
  }).state;
  assert.equal(state.rooms[state.activeRoomId].partnerAccountId, sample.id);
});

test("a real founder can simulate a sample mentor accepting a request", (t) => {
  const { act, directory, founder, add } = workspaceFixture(t);
  const sample = add("mentor", person(8, "Accounting"));
  const mentor = directory(founder).mentors.find(
    (item) => item.name === sample.name,
  );
  act(founder, {
    action: "send-request",
    id: mentor.id,
    values: mentorRequestValues,
  });
  const state = act(founder, {
    action: "simulate-acceptance",
    id: mentor.id,
  }).state;
  const room = state.rooms[state.activeRoomId];
  assert.equal(room.type, "mentorship");
  assert.equal(room.partnerAccountId, sample.id);
  const goal = act(founder, {
    action: "simulate-goal-confirmation",
    activeRoomId: room.id,
  }).state.rooms[room.id].milestones.goal;
  assert.equal(goal.me && goal.partner, true);
});

test("simulated acceptance never stands in for a real person", (t) => {
  const { signup, act, directory, founder } = workspaceFixture(t);
  const robin = signup("Robin");
  act(robin, {
    form: "profile-form",
    values: {
      name: "Robin",
      bio: "A study planner for students.",
      offer: "Beta testing",
      need: "Co-marketing",
      industry: "EdTech",
      stage: "idea",
      teamSize: "2",
    },
  });
  const target = () =>
    directory(founder).founders.find((item) => item.name === "Robin");
  act(founder, { action: "interest", id: target().id, engagementType: "swap" });
  assert.equal(target().canSimulateAcceptance, false);
  assert.equal(target().prototypePartner, false);
  assert.throws(
    () => act(founder, { action: "simulate-acceptance", id: target().id }),
    /fictional prototype collaborator/,
  );
});

test("showcase accounts left from before are deleted at start-up, sample accounts stay", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "synergy-retire-"));
  const file = join(dir, "workspace.json");
  t.after(() => rmSync(dir, { recursive: true }));
  // A database saved by an older version: one showcase account, one sample.
  const storage = createStorage(file);
  const db = storage.load();
  const old = sampleAccount(person(3), "founder");
  delete old.sample;
  Object.assign(old, {
    id: "showcase-brightlane",
    showcase: true,
    email: "brightlane@showcase.test",
  });
  old.state.profiles.founder.startupName = "Brightlane";
  const kept = sampleAccount(person(4), "founder");
  db.accounts[old.id] = old;
  db.accounts[kept.id] = kept;
  const expected = db.revision;
  db.revision += 1;
  storage.commit(db, expected);
  storage.close();

  const { w, founder } = workspaceFixture(t, file);
  const names = w
    .get(founder.token)
    .state.directory.founders.map((item) => item.name);
  assert.ok(!names.includes("Brightlane"));
  assert.ok(names.includes(kept.state.profiles.founder.startupName));
  assert.throws(() =>
    w.login({ email: "brightlane@showcase.test", password: "synergy-demo" }),
  );
});

const startupProfile = {
  bio: "Student budgeting tools",
  offer: "Product Design",
  need: "Beta Testers",
  industry: "EdTech",
  stage: "idea",
  teamSize: "3",
};

test("anyone adds a few private sample people that only they see in Matches", async (t) => {
  const { call, signup } = await fixture(t);
  const alex = await signup("alex@example.com");
  const blair = await signup("blair@example.com");
  for (const token of [alex, blair])
    assert.equal(
      (await call("PUT", "profile", { values: startupProfile }, token)).status,
      200,
    );
  const browse = async (token) =>
    (await call("GET", "matches?tab=browse", undefined, token)).result;
  assert.equal((await browse(alex)).total, 1); // Blair

  // A private import defaults for anyone who isn't a moderator.
  const added = await call(
    "POST",
    "sample-accounts",
    { role: "founder", count: 3 },
    alex,
  );
  assert.equal(added.status, 201);
  assert.equal(added.result.accounts.length, 3);
  assert.ok(added.result.accounts.every((account) => account.private));
  assert.equal((await browse(alex)).total, 4);
  assert.equal((await browse(blair)).total, 1); // Alex only
  // Over the per-import limit.
  const tooMany = await call(
    "POST",
    "sample-accounts",
    { role: "founder", count: 6 },
    alex,
  );
  assert.equal(tooMany.status, 400);
  assert.ok(tooMany.result.fields.count);

  // Only the owner reads, edits and deletes them.
  const [first] = added.result.accounts;
  assert.equal(
    (await call("GET", `sample-accounts/${first.id}`, undefined, blair)).status,
    404,
  );
  assert.equal(
    (
      await call(
        "PUT",
        `sample-accounts/${first.id}`,
        { values: { bio: "Changed" } },
        blair,
      )
    ).status,
    404,
  );
  assert.equal(
    (await call("DELETE", `sample-accounts/${first.id}`, undefined, blair))
      .status,
    404,
  );
  assert.equal(
    (await call("GET", "sample-accounts", undefined, alex)).result.accounts
      .length,
    3,
  );
  // The owner edits one, under the same rules as any profile.
  const edited = await call(
    "PUT",
    `sample-accounts/${first.id}`,
    { values: { name: "Renamed Person", bio: "Changed by its owner" } },
    alex,
  );
  assert.equal(edited.status, 200);
  assert.equal(edited.result.account.name, "Renamed Person");
  assert.equal(edited.result.account.profile.bio, "Changed by its owner");
  assert.ok(edited.result.account.private);
  assert.equal(
    (
      await call(
        "PUT",
        `sample-accounts/${first.id}`,
        { values: { bio: "   " } },
        alex,
      )
    ).status,
    400,
  );
  // The change shows in Alex's Matches.
  assert.ok(
    (await browse(alex)).items.some(({ person }) =>
      JSON.stringify(person).includes("Changed by its owner"),
    ),
  );
  assert.equal(
    (await call("DELETE", `sample-accounts/${first.id}`, undefined, alex))
      .status,
    200,
  );
  assert.equal((await browse(alex)).total, 3);

  // Deleting the account deletes the people it added.
  assert.equal(
    (
      await call(
        "POST",
        "account/delete",
        { password: "private-password", confirmation: "DELETE" },
        alex,
      )
    ).status,
    200,
  );
  const mod = await signup("mod@example.com");
  assert.deepEqual(
    (await call("GET", "sample-accounts", undefined, mod)).result.accounts,
    [],
  );
});

test("a personal import stops at 20 people", async (t) => {
  const { call, signup } = await fixture(t);
  const alex = await signup("alex@example.com");
  for (let i = 0; i < 4; i++)
    assert.equal(
      (
        await call(
          "POST",
          "sample-accounts",
          { role: i % 2 ? "mentor" : "founder", count: 5 },
          alex,
        )
      ).status,
      201,
    );
  const full = await call(
    "POST",
    "sample-accounts",
    { role: "founder", count: 1 },
    alex,
  );
  assert.equal(full.status, 409);
  assert.match(full.result.error, /20/);
  const listed = (await call("GET", "sample-accounts", undefined, alex)).result;
  assert.equal(listed.accounts.length, 20);
  assert.equal(listed.limit, 20);
});
