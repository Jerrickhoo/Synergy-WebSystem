// Isolated browser-test server with disposable local accounts.
import { createServer } from "vite";
import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { createApi } from "../server/api.js";
import { configuration } from "../server/config.js";

const config = configuration({
  SYNERGY_DEMO_MODE: process.env.SYNERGY_DEMO_MODE || "false",
  SYNERGY_DATA_FILE: process.env.SYNERGY_DATA_FILE,
  SYNERGY_REQUIRE_VERIFICATION: process.env.SYNERGY_REQUIRE_VERIFICATION,
  SYNERGY_SIMULATE_VERIFICATION: process.env.SYNERGY_SIMULATE_VERIFICATION,
  // Off in playwright.config.js: the built-in test logins would appear in
  // every directory a test checks.
  SYNERGY_DEV_ACCOUNTS: process.env.SYNERGY_DEV_ACCOUNTS,
  SYNERGY_ADMIN_EMAILS: "moderator@example.com,settings-moderator@example.com",
});
// Public holidays without the network: one fictional holiday in the
// Philippines five days from now. No other browser test opens a slot that
// day (they use 2, 3 and 4 days, and a weekly slot from 2 days).
const testHoliday = new Date(Date.now() + 5 * 86400000)
  .toISOString()
  .slice(0, 10);
const holidayFetch = async (url) => {
  const path = new URL(url).pathname;
  if (path === "/api/v3/AvailableCountries")
    return Response.json([
      { countryCode: "PH", name: "Philippines" },
      { countryCode: "SG", name: "Singapore" },
      { countryCode: "US", name: "United States" },
    ]);
  const year = /^\/api\/v3\/PublicHolidays\/(\d{4})\/PH$/.exec(path)?.[1];
  return Response.json(
    year && testHoliday.startsWith(year)
      ? [
          {
            date: testHoliday,
            localName: "Araw ng Pagsubok",
            name: "Testing Day",
            global: true,
          },
        ]
      : [],
  );
};
// Sample people without the network: six DummyJSON users, one company each.
const sampleFetch = async () =>
  Response.json({
    users: [
      ["Emily", "Johnson", "Engineering"],
      ["Michael", "Williams", "Marketing"],
      ["Sophia", "Brown", "Accounting"],
      ["James", "Davis", "Sales"],
      ["Emma", "Miller", "Support"],
      ["Olivia", "Wilson", "Training"],
    ].map(([firstName, lastName, department], index) => ({
      id: index + 1,
      firstName,
      lastName,
      university: "Test University",
      company: { name: `${lastName} Labs`, title: "Team lead", department },
    })),
  });
const api = createApi({
  holidayFetch,
  sampleFetch,
  config: {
    ...config,
    mentorApprovalRequired: process.env.SYNERGY_TEST_MENTOR_APPROVAL === "true",
    ...(process.env.SYNERGY_TEST_CLOCK_FILE && {
      now: () =>
        Date.parse(readFileSync(process.env.SYNERGY_TEST_CLOCK_FILE, "utf8")),
    }),
  },
  // This isolated suite creates many accounts on one loopback IP. Production
  // keeps createApi's defaults of 30 authentication requests per minute per
  // address and 10 per email address.
  authAttemptsPerMinute: 300,
  authAttemptsPerEmailPerMinute: 300,
});
const server = await createServer({
  configFile: false,
  cacheDir: `.data/vite-${process.env.PORT || 5181}`,
  base: "./",
  plugins: [
    react(),
    {
      name: "isolated-browser-workspace",
      configureServer(server) {
        server.middlewares.use(api);
      },
    },
  ],
  server: {
    host: "127.0.0.1",
    port: Number(process.env.PORT || 5181),
    strictPort: true,
    watch: { ignored: ["**/.data/**", "**/output/**"] },
  },
});
await server.listen();
server.printUrls();
