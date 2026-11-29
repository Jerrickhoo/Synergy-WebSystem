// Office Hours and public holidays: a mentor confirms before opening a slot
// on a holiday, and weekly slots can skip them. Nager.Date is a stand-in.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorkspace } from "../server/workspace.js";
import { createApi } from "../server/api.js";
import { configuration } from "../server/config.js";
import { createHolidays } from "../server/holidays.js";
import { decode } from "../src/state/serialization.js";

const philippines2026 = [
  {
    date: "2026-06-12",
    localName: "Araw ng Kalayaan",
    name: "Independence Day",
    global: true,
  },
  {
    date: "2026-06-19",
    localName: "Regional",
    name: "A regional holiday",
    global: false,
  },
  { date: "2026-06-26", localName: "Test", name: "Founders Day", global: true },
];
function nager(state = { up: true }) {
  const calls = [];
  const fetch = async (url) => {
    calls.push(url);
    if (!state.up) throw new Error("down");
    const path = new URL(url).pathname;
    if (path === "/api/v3/PublicHolidays/2026/PH")
      return Response.json(philippines2026);
    if (path === "/api/v3/AvailableCountries")
      return Response.json([
        { countryCode: "SG", name: "Singapore" },
        { countryCode: "PH", name: "Philippines" },
      ]);
    return new Response(null, { status: 404 });
  };
  return { fetch, calls, state };
}
const mentorValues = {
  bio: "Product mentor for student teams.",
  offer: "Product strategy",
  need: "Focused questions",
  expertise: "Product strategy",
  startups: "EdTech student tools",
};
const capacity = {
  maxMentees: 3,
  monthlyHours: 40,
  maxOpenAsync: 3,
  responseDays: 3,
  "format-office-hours": "on",
  timeZone: "Asia/Manila",
};
const now = Date.parse("2026-06-01T02:00:00Z");

function setup(t, service = nager()) {
  const dir = mkdtempSync(join(tmpdir(), "synergy-holidays-"));
  const holidays = createHolidays({ fetch: service.fetch, log: { warn() {} } });
  const workspace = createWorkspace(join(dir, "workspace.json"), {
    now: () => now,
    mentorApprovalRequired: false,
    holidays,
  });
  t.after(() => {
    workspace.close();
    rmSync(dir, { recursive: true });
  });
  const mentor = workspace.login(
    {
      firstName: "Pat",
      lastName: "Test",
      email: "pat@example.com",
      password: "private-password",
      role: "mentor",
    },
    true,
  );
  const act = (command) =>
    workspace.act(mentor.token, { role: "mentor", ...command });
  act({ form: "profile-form", values: mentorValues });
  act({ form: "accept-guidelines", values: { version: 2 } });
  act({ form: "mentor-capacity", values: capacity });
  // As api.js does: fetch the holidays the slot needs, then act.
  const open = async (values) => {
    const input = { role: "mentor", action: "open-office-slot", values };
    const plan = workspace.holidayPlan(mentor.token, input);
    if (plan) await holidays.prefetch(plan.country, plan.dates);
    return workspace.act(mentor.token, input).state;
  };
  return { workspace, mentor, open, service };
}
const slot = (extra = {}) => ({
  date: "2026-06-12",
  time: "10:00",
  durationMinutes: 30,
  ...extra,
});

test("a one-off slot on a public holiday waits for the mentor to confirm", async (t) => {
  const { open } = setup(t);
  const asked = await open(slot());
  assert.equal(asked.officeSlotCheck.reason, "holiday");
  assert.equal(asked.officeSlotCheck.country, "PH");
  assert.equal(
    asked.officeSlotCheck.message,
    "Fri, Jun 12 is Independence Day, a public holiday in the Philippines.",
  );
  assert.equal(asked.profiles.mentor.officeHours.length, 0);
  // A one-off slot can't skip its only date.
  await assert.rejects(open(slot({ confirmHoliday: "skip" })), /another date/);
  const opened = await open(slot({ confirmHoliday: "keep" }));
  assert.equal(opened.officeSlotCheck, undefined);
  assert.equal(opened.profiles.mentor.officeHours.length, 1);
  assert.equal(opened.toast, "Office Hours slot opened.");
  // A day that isn't a holiday opens at once.
  const plain = await open(slot({ date: "2026-06-15" }));
  assert.equal(plain.profiles.mentor.officeHours.length, 2);
});

test("a weekly slot lists every nationwide holiday ahead and can skip them", async (t) => {
  const { open } = setup(t);
  const asked = await open(slot({ recurring: "on" }));
  const dates = asked.officeSlotCheck.holidays.map((item) => item.date);
  // The regional holiday on Jun 19 doesn't count.
  assert.ok(dates.includes("2026-06-12") && dates.includes("2026-06-26"));
  assert.ok(!dates.includes("2026-06-19"));
  assert.match(
    asked.officeSlotCheck.message,
    /public holidays in the Philippines: Fri, Jun 12 \(Independence Day\) and Fri, Jun 26 \(Founders Day\)\./,
  );
  const opened = await open(slot({ recurring: "on", confirmHoliday: "skip" }));
  const [weekly] = opened.profiles.mentor.officeHours;
  assert.deepEqual(weekly.closedDates, ["2026-06-12", "2026-06-26"]);
  assert.match(opened.toast, /Skipped 2 public holidays\./);
});

test("the mentor picks the country, or turns the check off", async (t) => {
  const { open } = setup(t);
  // Singapore has none of these holidays (the stand-in knows no SG dates).
  const singapore = await open(slot({ holidayCountry: "SG" }));
  assert.equal(singapore.profiles.mentor.officeHours.length, 1);
  assert.equal(singapore.profiles.mentor.holidayCountry, "SG");
  const off = await open(slot({ date: "2026-06-26", holidayCountry: "none" }));
  assert.equal(off.officeSlotCheck, undefined);
  assert.equal(off.profiles.mentor.holidayCountry, "none");
  // The saved choice holds for the next slot too.
  const next = await open(slot({ time: "15:00" }));
  assert.equal(next.officeSlotCheck, undefined);
  await assert.rejects(open(slot({ holidayCountry: "Philippines" })), (error) =>
    Boolean(error.fields?.holidayCountry),
  );
});

test("when the holiday service is down, the slot opens and says so", async (t) => {
  const service = nager({ up: false });
  const { open } = setup(t, service);
  const opened = await open(slot());
  assert.equal(opened.profiles.mentor.officeHours.length, 1);
  assert.equal(
    opened.toast,
    "Office Hours slot opened. Public holidays couldn't be checked right now.",
  );
});

test("GET /api/holidays and the Office Hours check over HTTP", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "synergy-holidays-http-"));
  const service = nager();
  const config = {
    ...configuration({ SYNERGY_DEMO_MODE: "false" }),
    file: join(dir, "workspace.json"),
    devAccounts: false,
    mentorApprovalRequired: false,
    now: () => now,
  };
  const api = createApi({
    file: config.file,
    config,
    holidayFetch: service.fetch,
  });
  const server = createServer((req, res) => api(req, res));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(
    () =>
      new Promise((done) => {
        server.closeAllConnections();
        server.close(() => {
          api.close();
          rmSync(dir, { recursive: true });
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
  assert.equal((await call("GET", "holidays?country=PH")).status, 401);
  const { token } = (
    await call("POST", "signup", {
      firstName: "Pat",
      lastName: "Test",
      email: "pat@example.com",
      password: "private-password",
      role: "mentor",
    })
  ).result;
  const act = (command) =>
    call("POST", "action", { role: "mentor", ...command }, token);
  await act({ form: "profile-form", values: mentorValues });
  await act({ form: "accept-guidelines", values: { version: 2 } });
  await act({ form: "mentor-capacity", values: capacity });

  const year = await call(
    "GET",
    "holidays?country=PH&year=2026",
    undefined,
    token,
  );
  assert.equal(year.status, 200);
  assert.equal(year.result.covered, true);
  assert.equal(year.result.holidays.length, 3);
  // The country defaults to the mentor's time zone's.
  assert.equal(
    (await call("GET", "holidays?year=2026", undefined, token)).result.country,
    "PH",
  );
  const uncovered = await call(
    "GET",
    "holidays?country=ZZ&year=2026",
    undefined,
    token,
  );
  assert.equal(uncovered.result.covered, false);
  assert.equal(
    (await call("GET", "holidays?country=PH&year=26", undefined, token)).status,
    400,
  );
  const countries = await call("GET", "holidays/countries", undefined, token);
  assert.deepEqual(
    countries.result.countries.map((item) => item.code),
    ["PH", "SG"],
  );
  assert.equal(countries.result.selected, "PH");

  // /api/action fetches the slot's holidays before checking it.
  const asked = await act({ action: "open-office-slot", values: slot() });
  assert.equal(asked.result.state.officeSlotCheck.reason, "holiday");
  const fetched = service.calls.filter((url) =>
    url.endsWith("/PublicHolidays/2026/PH"),
  );
  assert.equal(fetched.length, 1); // Cached from GET /api/holidays above.

  service.state.up = false;
  assert.equal(
    (await call("GET", "holidays?country=SG&year=2026", undefined, token))
      .status,
    502,
  );
});
