// The public holiday service (server/holidays.js) with a stand-in for
// Nager.Date, so the tests never call the real API.
import test from "node:test";
import assert from "node:assert/strict";
import { createHolidays } from "../server/holidays.js";
import { holidayCountry, slotDates } from "../server/office-hours.js";

const philippines2026 = [
  {
    date: "2026-06-12",
    localName: "Araw ng Kalayaan",
    name: "Independence Day",
    global: true,
  },
  {
    date: "2026-06-19",
    localName: "Regional day",
    name: "A regional holiday",
    global: false,
  },
];
function fakeNager(responses = {}) {
  const calls = [];
  const fetch = async (url) => {
    calls.push(url);
    const path = new URL(url).pathname;
    const answer = responses[path];
    if (answer instanceof Error) throw answer;
    if (answer === undefined) return new Response(null, { status: 404 });
    if (typeof answer === "number")
      return new Response(null, { status: answer });
    return Response.json(answer);
  };
  return { fetch, calls };
}
const quiet = { warn() {} };

test("holidays are fetched once per country and year, and only nationwide ones count", async () => {
  const { fetch, calls } = fakeNager({
    "/api/v3/PublicHolidays/2026/PH": philippines2026,
  });
  const holidays = createHolidays({ fetch, log: quiet });
  // Not fetched yet: unknown, so a slot isn't held up.
  assert.deepEqual(holidays.lookup("PH", ["2026-06-12"]), { known: false });
  await holidays.prefetch("PH", ["2026-06-12", "2026-06-19"]);
  await holidays.prefetch("PH", ["2026-06-26"]);
  assert.equal(calls.length, 1);
  assert.deepEqual(
    holidays.lookup("PH", ["2026-06-12", "2026-06-19", "2026-06-26"]),
    {
      known: true,
      holidays: [
        {
          date: "2026-06-12",
          name: "Independence Day",
          localName: "Araw ng Kalayaan",
        },
      ],
    },
  );
  // A country Nager.Date doesn't cover has no holidays rather than failing.
  await holidays.prefetch("ZZ", ["2026-01-01"]);
  assert.deepEqual(holidays.lookup("ZZ", ["2026-01-01"]), {
    known: true,
    holidays: [],
  });
  // No country: nothing to check.
  assert.deepEqual(holidays.lookup(null, ["2026-06-12"]), {
    known: true,
    holidays: [],
  });
});

test("a failed fetch is remembered briefly, then tried again", async () => {
  let time = 0;
  const responses = { "/api/v3/PublicHolidays/2026/PH": new Error("down") };
  const { fetch, calls } = fakeNager(responses);
  const holidays = createHolidays({
    fetch,
    now: () => time,
    failureTtlMs: 1000,
    log: quiet,
  });
  await holidays.prefetch("PH", ["2026-06-12"]);
  assert.deepEqual(holidays.lookup("PH", ["2026-06-12"]), { known: false });
  await holidays.prefetch("PH", ["2026-06-12"]);
  assert.equal(calls.length, 1);
  await assert.rejects(
    holidays.year("PH", "2026"),
    (error) => error.status === 502,
  );
  time = 2000;
  responses["/api/v3/PublicHolidays/2026/PH"] = philippines2026;
  await holidays.prefetch("PH", ["2026-06-12"]);
  assert.equal(calls.length, 2);
  assert.equal(holidays.lookup("PH", ["2026-06-12"]).holidays.length, 1);
  // An unexpected answer counts as a failure.
  const odd = createHolidays({
    fetch: fakeNager({ "/api/v3/PublicHolidays/2027/PH": { nope: true } })
      .fetch,
    log: quiet,
  });
  await odd.prefetch("PH", ["2027-01-01"]);
  assert.deepEqual(odd.lookup("PH", ["2027-01-01"]), { known: false });
});

test("countries come sorted by name, and an older list outlives a failure", async () => {
  let time = 0;
  const responses = {
    "/api/v3/AvailableCountries": [
      { countryCode: "SG", name: "Singapore" },
      { countryCode: "PH", name: "Philippines" },
      { countryCode: "bad", name: "Ignored" },
    ],
  };
  const holidays = createHolidays({
    fetch: fakeNager(responses).fetch,
    now: () => time,
    ttlMs: 1000,
    log: quiet,
  });
  assert.deepEqual(await holidays.countries(), [
    { code: "PH", name: "Philippines" },
    { code: "SG", name: "Singapore" },
  ]);
  time = 5000;
  responses["/api/v3/AvailableCountries"] = new Error("down");
  assert.equal((await holidays.countries()).length, 2);
  const none = createHolidays({
    fetch: fakeNager({ "/api/v3/AvailableCountries": 500 }).fetch,
    log: quiet,
  });
  await assert.rejects(none.countries(), (error) => error.status === 502);
});

test("a slot's dates and country", () => {
  const now = Date.parse("2026-06-01T00:00:00Z");
  assert.deepEqual(slotDates({ date: "2026-06-12" }, now, 30), ["2026-06-12"]);
  assert.deepEqual(
    slotDates({ date: "2026-06-12", recurring: "on" }, now, 30),
    ["2026-06-12", "2026-06-19", "2026-06-26"],
  );
  assert.deepEqual(slotDates({ date: "2026-02-30" }, now, 30), []);
  assert.equal(holidayCountry({ timeZone: "Asia/Manila" }), "PH");
  assert.equal(
    holidayCountry({ timeZone: "Asia/Manila", holidayCountry: "SG" }),
    "SG",
  );
  assert.equal(
    holidayCountry({ timeZone: "Asia/Manila" }, { holidayCountry: "none" }),
    null,
  );
  assert.equal(holidayCountry({ timeZone: "UTC" }), null);
});
