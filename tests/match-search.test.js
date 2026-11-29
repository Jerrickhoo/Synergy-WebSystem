import test from "node:test";
import assert from "node:assert/strict";
import { fold, searchPerson, searchTerms } from "../src/data/match-search.js";
import { filterPeople, defaultMatchFilters } from "../src/data/filters.js";

const person = (overrides) => ({
  name: "Northwind",
  founderName: "Ada Reyes",
  kind: "Startup",
  sector: "FinTech",
  summary: "Budgeting app for students.",
  goals: "",
  expertise: "",
  offer: ["Product Design"],
  need: ["Fundraising"],
  score: 50,
  ...overrides,
});

test("search words are folded: no case, no accents, no repeats", () => {
  assert.deepEqual(searchTerms("  Café  CAFE, résumé!  "), ["cafe", "resume"]);
  assert.equal(fold("Ñandú"), "nandu");
  assert.deepEqual(searchTerms("   "), []);
});

test("a whole word beats the start of one, which beats part of one", () => {
  const whole = searchPerson(person({ summary: "Pay app" }), "pay");
  const start = searchPerson(person({ summary: "Payroll app" }), "pay");
  const part = searchPerson(person({ summary: "Prepaying app" }), "pay");
  assert.ok(whole.score > start.score);
  assert.ok(start.score > part.score);
});

test("where a word matches counts: a name outranks a tag, a tag the description", () => {
  const inName = searchPerson(person({ name: "Design Lab" }), "design");
  const inTag = searchPerson(person(), "design");
  const inSummary = searchPerson(
    person({ offer: [], summary: "We design budgets." }),
    "design",
  );
  assert.ok(inName.score > inTag.score);
  assert.ok(inTag.score > inSummary.score);
  assert.equal(inName.fields[0], "name");
  assert.deepEqual(inTag.fields, ["offers"]);
});

test("small typos still match from four letters, and every word must match", () => {
  assert.ok(searchPerson(person(), "fundrasing")); // a missing letter
  assert.ok(searchPerson(person(), "budegting")); // swapped letters
  assert.deepEqual(searchPerson(person(), "ada").fields, ["founder"]);
  assert.equal(searchPerson(person(), "fintek pricing"), null);
  assert.ok(searchPerson(person(), "fintech design"));
  // Three letters get no typo allowance: "fon" isn't "fin" or "fun".
  assert.equal(searchPerson(person(), "fon"), null);
  // One letter only matches a word of one letter.
  assert.equal(searchPerson(person(), "a"), null);
});

test("matches report the words as written, for highlighting", () => {
  const found = searchPerson(
    person({ summary: "A café for students." }),
    "cafe stud",
  );
  assert.deepEqual(found.words.sort(), ["café", "students"]);
  assert.ok(found.fields.includes("description"));
});

test("filterPeople keeps only people every word matches", () => {
  const people = [
    person({ name: "Northwind" }),
    person({ name: "Southpaw", sector: "EdTech", need: ["Beta Testers"] }),
  ];
  const names = (search) =>
    filterPeople(people, { ...defaultMatchFilters, search }).map(
      (item) => item.name,
    );
  assert.deepEqual(names("northwnd"), ["Northwind"]);
  assert.deepEqual(names("edtech beta"), ["Southpaw"]);
  assert.deepEqual(names("   "), ["Northwind", "Southpaw"]);
});
