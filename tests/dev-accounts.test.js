import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  devAccounts,
  devPassword,
  seedDevAccounts,
} from "../server/dev-accounts.js";
import { createWorkspace } from "../server/workspace.js";
import { mentorRequestValues } from "./mentor-request-fixtures.js";

test("both dev accounts start verified, and the mentor is approved", () => {
  const accounts = {};
  assert.equal(
    seedDevAccounts(accounts, Date.parse("2026-11-29T00:00:00Z")),
    2,
  );
  assert.equal(accounts["dev-startup"].affiliation.status, "verified");
  // Mentor approval alone does not let a mentor accept requests where
  // verification is required; a verified affiliation does.
  assert.equal(accounts["dev-mentor"].affiliation.status, "verified");
  assert.ok(accounts["dev-mentor"].state.profiles.mentor.mentorApprovedAt);
  // Seeding again changes nothing.
  assert.equal(seedDevAccounts(accounts), 0);
});

test("an existing dev account without verification is verified at start-up", () => {
  const accounts = {};
  seedDevAccounts(accounts);
  const founder = accounts["dev-startup"];
  const mentor = accounts["dev-mentor"];
  founder.affiliation = { organization: "Mine", status: "pending" };
  founder.state.accountName = "Changed while testing";
  delete mentor.affiliation;
  assert.equal(seedDevAccounts(accounts), 2);
  assert.equal(founder.affiliation.status, "verified");
  assert.equal(mentor.affiliation.status, "verified");
  // Other work done while testing is kept.
  assert.equal(founder.state.accountName, "Changed while testing");
});

test("where verification is required, the dev mentor can accept the dev founder's request", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "synergy-dev-accounts-"));
  const workspace = createWorkspace(join(dir, "workspace.json"), {
    demoMode: false,
    devAccounts: true,
    requireVerification: true,
  });
  t.after(() => {
    workspace.close();
    rmSync(dir, { recursive: true });
  });
  const login = (role) => {
    const dev = devAccounts.find((account) => account.role === role);
    return workspace.login({ email: dev.email, password: devPassword });
  };
  const founder = login("founder");
  const mentor = login("mentor");
  workspace.act(founder.token, {
    role: "founder",
    action: "send-request",
    id: "dev-mentor:mentor",
    values: mentorRequestValues,
  });
  const accepted = workspace.act(mentor.token, {
    role: "mentor",
    action: "accept-request",
    id: "dev-startup:founder",
  }).state;
  assert.ok(accepted.rooms[accepted.activeRoomId]);
});

test("with dev accounts turned off, saved dev accounts cannot sign in or stay signed in", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "synergy-dev-accounts-"));
  const file = join(dir, "workspace.json");
  t.after(() => rmSync(dir, { recursive: true }));
  const founder = devAccounts.find((account) => account.role === "founder");
  const credentials = { email: founder.email, password: devPassword };

  const on = createWorkspace(file, { demoMode: false, devAccounts: true });
  const { token } = on.login(credentials);
  on.close();

  const off = createWorkspace(file, { demoMode: false, devAccounts: false });
  t.after(() => off.close());
  assert.throws(
    () => off.login(credentials),
    (error) => error.status === 401,
  );
  assert.throws(
    () => off.get(token, "founder"),
    (error) => error.status === 403,
  );
  // Other people no longer find the dev mentor in Matches.
  const person = off.login(
    {
      firstName: "Real",
      lastName: "Founder",
      email: "real@example.com",
      password: "private-password",
      role: "founder",
    },
    true,
  );
  const mentors = person.state.directory?.mentors || [];
  assert.equal(
    mentors.some((mentor) => mentor.id.startsWith("dev-mentor")),
    false,
  );
});

// D2 (QA run, Nov 30): in demo mode the dev logins showed as top matches to
// previews, though nobody can sign in to them there, so requests dead-ended.
test("previews never see or request dev accounts, even with dev accounts on in demo mode", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "synergy-dev-accounts-"));
  const workspace = createWorkspace(join(dir, "workspace.json"), {
    demoMode: true,
    devAccounts: true,
  });
  t.after(() => {
    workspace.close();
    rmSync(dir, { recursive: true });
  });
  for (const role of ["founder", "mentor"]) {
    const { state } = workspace.openDemo(role);
    const people = [
      ...(state.directory?.mentors || []),
      ...(state.directory?.founders || []),
    ];
    assert.ok(people.length > 0, `${role} preview has a directory`);
    assert.equal(
      people.some((person) => person.id.startsWith("dev-")),
      false,
      `${role} preview lists a dev account`,
    );
    // Every listed person is fictional, so Simulate acceptance works for them.
    assert.ok(people.every((person) => person.prototypePartner));
  }
  const founder = workspace.openDemo("founder");
  assert.throws(
    () =>
      workspace.act(founder.token, {
        role: "founder",
        action: "send-request",
        id: "dev-mentor:mentor",
        values: mentorRequestValues,
      }),
    (error) => error.status === 409 || error.status === 404,
  );
});
