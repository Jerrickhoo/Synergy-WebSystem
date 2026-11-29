// Sample accounts: fictional startups and mentors imported from the public
// DummyJSON API (https://dummyjson.com/docs/users) and managed by moderators
// through /api/sample-accounts (create, read, update, delete). DummyJSON
// supplies names, job titles, departments and universities; Synergy's own
// fields (industry, stage, needs, offers) are derived from them so the
// accounts match like any other profile. They never receive email, cannot
// sign in, and accept requests on their own through Simulate acceptance.
import { randomBytes, randomUUID } from "node:crypto";
import { defaultPreferences } from "./features.js";
import { mentorConfig, mentorDefaults } from "../src/data/mentor-rules.js";
import { canonicalTags, defaultVocabulary } from "../src/data/collaboration.js";
import { createInitialState } from "../src/data/model.js";
import { industryOptions } from "../src/data/profile-presentation.js";
import { stages, validateProfile } from "../src/state/validation.js";

export const dummyJsonUsers = "https://dummyjson.com/users";
export const maxImport = 10;
export const sampleRoles = ["founder", "mentor"];

// DummyJSON department -> [industry, what a mentor from it teaches, what a
// startup working in it can offer other startups].
const departments = {
  Engineering: [
    "SaaS",
    ["Technical Development", "Product Design"],
    ["Technical Development", "Product Feedback"],
  ],
  Support: [
    "SaaS",
    ["Product Feedback", "User Research"],
    ["Product Feedback", "Beta Testers"],
  ],
  "Research and Development": [
    "AI and Machine Learning",
    ["Technical Development", "User Research"],
    ["User Research", "Technical Development"],
  ],
  "Human Resources": [
    "HR and Work",
    ["User Research", "Product Feedback"],
    ["User Research", "Beta Testers"],
  ],
  "Product Management": [
    "SaaS",
    ["Product Design", "Pricing Strategy"],
    ["Product Design", "Product Feedback"],
  ],
  Marketing: [
    "Media and Entertainment",
    ["Co-Marketing", "Distribution"],
    ["Co-Marketing", "Distribution"],
  ],
  Services: [
    "Marketplace",
    ["Distribution", "Product Feedback"],
    ["Beta Testers", "Product Feedback"],
  ],
  Accounting: [
    "FinTech",
    ["Pricing Strategy", "Fundraising"],
    ["Beta Testers", "User Research"],
  ],
  Training: [
    "EdTech",
    ["User Research", "Product Design"],
    ["Beta Testers", "User Research"],
  ],
  Legal: [
    "Other",
    ["Fundraising", "Pricing Strategy"],
    ["Product Feedback", "User Research"],
  ],
  Sales: [
    "E-commerce",
    ["Distribution", "Pricing Strategy"],
    ["Distribution", "Co-Marketing"],
  ],
  "Business Development": [
    "Marketplace",
    ["Distribution", "Fundraising"],
    ["Distribution", "Co-Marketing"],
  ],
};
const fallbackDepartment = [
  "Other",
  ["Product Feedback", "Mentorship"],
  ["Product Feedback", "Beta Testers"],
];
const availabilities = ["Weekly sessions", "Twice a month", "Monthly sessions"];
const stageGroups = ["Idea and pre-seed teams", "Seed teams", "Growth teams"];

const text = (value, limit = 200) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);

// One DummyJSON user as a Synergy profile for `role`. Choices that DummyJSON
// has no field for (stage, needs, availability) follow from the user's id, so
// the same person always becomes the same profile.
export function sampleProfile(user, role) {
  const id = Number(user.id) || 0;
  const name = text(`${text(user.firstName, 40)} ${text(user.lastName, 40)}`);
  const company = text(user.company?.name, 80) || `${name}'s team`;
  const title = text(user.company?.title, 80);
  const university = text(user.university, 120);
  const [industry, teaches, offers] =
    departments[user.company?.department] || fallbackDepartment;
  if (role === "mentor") {
    const expertise = teaches.join(", ");
    return {
      name,
      profile: {
        bio: `${title || "Operator"} at ${company}${university ? `, studied at ${university}` : ""}. Mentors early teams on ${teaches.join(" and ").toLowerCase()}.`,
        offer: expertise,
        expertise,
        startups: `${industry === "Other" ? "Any industry" : industry}, ${stageGroups[id % stageGroups.length]}`,
        availability: availabilities[id % availabilities.length],
        pastExperience: title ? `${title} at ${company}.` : "",
        goals: `Help founders make progress on ${teaches[0].toLowerCase()}`,
        engagementPreference: "either",
      },
    };
  }
  // A startup needs two things it doesn't offer, picked by id.
  const pool = defaultVocabulary.filter((tag) => !offers.includes(tag));
  const needs = [pool[id % pool.length], pool[(id + 3) % pool.length]];
  const stage = stages[id % stages.length];
  const teamSize = String(2 + (id % 9));
  return {
    name,
    startupName: company,
    profile: {
      startupName: company,
      bio: `${company} is a ${teamSize}-person ${industry === "Other" ? "" : `${industry} `}startup led by ${name}. Looking for help with ${needs.join(" and ").toLowerCase()}.`,
      offer: offers.join(", "),
      need: [...new Set(needs)].join(", "),
      industry,
      stage,
      teamSize,
      goals: `Find partners for ${needs[0].toLowerCase()}`,
      engagementPreference: "either",
    },
  };
}

// Fetches up to `count` DummyJSON users picked at random, leaving out ids in
// `skipIds` (people already imported). The whole list is small (about 200
// short records), so it is read in one call (`limit=0` means all) and the
// pick happens here. Fails with a plain message when the API can't be
// reached, so the moderator knows nothing was added.
export async function fetchDummyUsers(
  count,
  { fetch = globalThis.fetch, skipIds = new Set(), random = Math.random } = {},
) {
  const url = `${dummyJsonUsers}?limit=0&select=firstName,lastName,university,company`;
  let users;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`DummyJSON answered ${response.status}`);
    users = (await response.json()).users;
  } catch {
    throw Object.assign(
      new Error(
        "Couldn't reach DummyJSON to get sample people. Nothing was added. Try again in a moment.",
      ),
      { status: 502 },
    );
  }
  if (!Array.isArray(users))
    throw Object.assign(
      new Error("DummyJSON sent an unexpected answer. Nothing was added."),
      { status: 502 },
    );
  const fresh = users.filter(
    (user) => user && Number.isInteger(user.id) && !skipIds.has(user.id),
  );
  // Fisher-Yates shuffle, so each import brings different people.
  for (let i = fresh.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [fresh[i], fresh[j]] = [fresh[j], fresh[i]];
  }
  return fresh.slice(0, count);
}

// Anyone signed in can add a few people for themselves (shown only in their
// own Matches); moderators add them for everyone.
export const maxPersonalImport = 5;
export const maxPersonalSamples = 20;

// A new account record for one imported person. With `ownerId`, the person
// is private to that account: only its owner sees them in Matches.
export function sampleAccount(user, role, at = Date.now(), ownerId = null) {
  const stamp = new Date(at).toISOString();
  const { name, profile } = sampleProfile(user, role);
  const id = `sample-${randomUUID()}`;
  const email = `${id}@sample.test`;
  const state = createInitialState();
  state.role = role;
  state.accountName = name;
  state.accountEmail = email;
  state.profileDone = true;
  Object.assign(state.profiles.mentor, mentorDefaults());
  Object.assign(state.profiles[role], profile);
  if (role === "mentor")
    Object.assign(state.profiles.mentor, {
      formats: [
        { id: "single-session", price: 0 },
        { id: "ongoing-advisory", price: 0 },
      ],
      topics: canonicalTags(profile.expertise).join(", "),
      noConflicts: true,
      guidelinesVersion: mentorConfig.guidelinesVersion,
      guidelinesAcceptedAt: stamp,
      mentorApprovedAt: stamp,
      mentorApprovedBy: "sample-accounts",
    });
  return {
    id,
    sample: {
      source: "dummyjson",
      sourceId: user.id,
      role,
      createdAt: stamp,
      ...(ownerId ? { ownerId } : {}),
    },
    email,
    // Random, unusable credentials: sample accounts can't be signed in to.
    salt: randomBytes(16).toString("hex"),
    passwordHash: randomBytes(64).toString("hex"),
    emailVerifiedAt: stamp,
    createdAt: stamp,
    notificationPreferences: { ...defaultPreferences },
    state,
  };
}

export const isSampleAccount = (account) =>
  Boolean(account?.sample && !account.deletedAt);

// The fields a moderator may read and edit, per role.
export const editableFields = {
  founder: [
    "startupName",
    "bio",
    "offer",
    "need",
    "industry",
    "stage",
    "teamSize",
  ],
  mentor: [
    "bio",
    "offer",
    "expertise",
    "startups",
    "availability",
    "pastExperience",
  ],
};
const limits = { bio: 600, pastExperience: 2000 };

// What the API returns for one sample account.
export function sampleSummary(account) {
  const { role } = account.sample;
  const profile = account.state.profiles[role];
  return {
    id: account.id,
    role,
    name: account.state.accountName,
    source: account.sample.source,
    sourceId: account.sample.sourceId,
    createdAt: account.sample.createdAt,
    updatedAt: account.sample.updatedAt || null,
    // Private: shown only in the Matches of the account that added it.
    private: Boolean(account.sample.ownerId),
    profile: Object.fromEntries(
      editableFields[role].map((key) => [key, profile[key] ?? ""]),
    ),
  };
}

// Applies a moderator's edit, or returns field errors and changes nothing.
export function applySampleEdit(account, values, at = Date.now()) {
  if (!values || typeof values !== "object" || Array.isArray(values))
    return { errors: { form: "Send the fields to change." } };
  const { role } = account.sample;
  const errors = {};
  const next = { ...account.state.profiles[role] };
  let name = account.state.accountName;
  if ("name" in values) {
    name = text(values.name, 200);
    if (!name) errors.name = "Name is required.";
    else if (name.length > 80) errors.name = "Keep the name to 80 characters.";
  }
  for (const key of editableFields[role]) {
    if (!(key in values)) continue;
    const value = String(values[key] ?? "").trim();
    const limit = limits[key] || 200;
    if (value.length > limit)
      errors[key] = `Keep this to ${limit.toLocaleString("en-US")} characters.`;
    next[key] = value;
  }
  if (role === "founder") {
    if (!next.startupName?.trim())
      errors.startupName = "Startup name is required.";
    if (!industryOptions.includes(next.industry))
      errors.industry = "Choose one of the standard industries.";
  }
  Object.assign(errors, validateProfile(next, role));
  if (Object.keys(errors).length) return { errors };
  account.state.accountName = name;
  account.state.profiles[role] = next;
  if (role === "mentor")
    next.topics = canonicalTags(`${next.expertise} ${next.offer}`).join(", ");
  account.sample.updatedAt = new Date(at).toISOString();
  return { errors: null };
}
