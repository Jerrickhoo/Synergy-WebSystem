import test from "node:test";
import assert from "node:assert/strict";
import { seedDevAccounts } from "../server/dev-accounts.js";

test("the founder dev account starts verified; the mentor is approved instead", () => {
  const accounts = {};
  assert.equal(
    seedDevAccounts(accounts, Date.parse("2026-11-29T00:00:00Z")),
    2,
  );
  assert.equal(accounts["dev-startup"].affiliation.status, "verified");
  assert.equal(accounts["dev-mentor"].affiliation, undefined);
  assert.ok(accounts["dev-mentor"].state.profiles.mentor.mentorApprovedAt);
  // Seeding again changes nothing.
  assert.equal(seedDevAccounts(accounts), 0);
});

test("an existing founder dev account without verification is verified at start-up", () => {
  const accounts = {};
  seedDevAccounts(accounts);
  const founder = accounts["dev-startup"];
  founder.affiliation = { organization: "Mine", status: "pending" };
  founder.state.accountName = "Changed while testing";
  assert.equal(seedDevAccounts(accounts), 1);
  assert.equal(founder.affiliation.status, "verified");
  // Other work done while testing is kept.
  assert.equal(founder.state.accountName, "Changed while testing");
});
