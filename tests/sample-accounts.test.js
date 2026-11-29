import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApi } from "../server/api.js";
import { configuration } from "../server/config.js";
import { sampleProfile } from "../server/sample-accounts.js";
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

test("only moderators reach sample accounts, and a failed import adds nothing", async (t) => {
  const { call, signup, offline } = await fixture(t);
  const founder = await signup("founder@example.com");
  assert.equal((await call("GET", "sample-accounts")).status, 401);
  assert.equal(
    (await call("GET", "sample-accounts", undefined, founder)).status,
    403,
  );
  assert.equal(
    (
      await call(
        "POST",
        "sample-accounts",
        { role: "founder", count: 1 },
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
