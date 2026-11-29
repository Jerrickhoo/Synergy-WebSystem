// Public holidays from the Nager.Date API (https://date.nager.at), which is
// free and needs no key. Office Hours uses them to warn a mentor who opens a
// slot on a public holiday (server/office-hours.js).
//
// Opening a slot is checked synchronously inside the workspace, so the API
// fetches what it needs first (prefetch) and the check reads the cache
// (lookup). Answers are kept for a day; a failure is remembered for a few
// minutes so a down API isn't asked on every request, and lookup() then says
// "unknown" so the slot still opens.
export const nagerDate = "https://date.nager.at/api/v3";
const dayMs = 86400000;

// Two-letter country codes as Nager.Date uses them.
export const countryCode = (value) =>
  typeof value === "string" && /^[A-Z]{2}$/.test(value) ? value : null;

export function createHolidays({
  fetch = globalThis.fetch,
  now = Date.now,
  ttlMs = dayMs,
  failureTtlMs = 5 * 60000,
  timeoutMs = 5000,
  log = console,
} = {}) {
  // `${country}:${year}` -> { at, holidays } | { at, failed: true }.
  // `holidays` is null for a country Nager.Date doesn't cover.
  const years = new Map();
  let countries = null;
  const inFlight = new Map();

  async function getJson(path) {
    const response = await fetch(`${nagerDate}${path}`, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: "application/json" },
    });
    // 404: a country it has no holidays for. 204: none that year.
    if (response.status === 404 || response.status === 204) return null;
    if (!response.ok) throw new Error(`Nager.Date answered ${response.status}`);
    return response.json();
  }
  const fresh = (entry) =>
    entry && now() - entry.at < (entry.failed ? failureTtlMs : ttlMs);

  // Fetches one country's year unless the cache already has it. Never throws:
  // a failure is cached and lookup() reports it as unknown.
  function load(country, year) {
    const key = `${country}:${year}`;
    if (fresh(years.get(key))) return Promise.resolve();
    if (inFlight.has(key)) return inFlight.get(key);
    const task = getJson(`/PublicHolidays/${year}/${country}`)
      .then((list) => {
        if (list !== null && !Array.isArray(list))
          throw new Error("Nager.Date sent an unexpected answer");
        years.set(key, {
          at: now(),
          holidays:
            list === null
              ? null
              : list
                  .filter(
                    (item) =>
                      item &&
                      /^\d{4}-\d{2}-\d{2}$/.test(item.date) &&
                      typeof item.name === "string",
                  )
                  .map((item) => ({
                    date: item.date,
                    name: item.name,
                    localName: item.localName || item.name,
                    // Regional holidays (one state or province) don't count
                    // as the whole country's.
                    nationwide: item.global !== false,
                  })),
        });
      })
      .catch((error) => {
        years.set(key, { at: now(), failed: true });
        log.warn?.("holidays_unavailable", country, year, error.message);
      })
      .finally(() => inFlight.delete(key));
    inFlight.set(key, task);
    return task;
  }

  return {
    // Makes sure the years of `dates` (YYYY-MM-DD) are cached for `country`.
    async prefetch(country, dates) {
      if (!countryCode(country)) return;
      const wanted = new Set(
        dates.filter(Boolean).map((date) => date.slice(0, 4)),
      );
      await Promise.all([...wanted].map((year) => load(country, year)));
    },
    // Nationwide holidays on `dates`, from the cache only:
    //   { known: true, holidays: [{ date, name, localName }] }
    //   { known: false } when a year couldn't be fetched (or wasn't).
    lookup(country, dates) {
      if (!countryCode(country)) return { known: true, holidays: [] };
      const found = [];
      for (const date of dates) {
        const entry = years.get(`${country}:${date.slice(0, 4)}`);
        if (!entry || entry.failed) return { known: false };
        for (const item of entry.holidays || [])
          if (item.date === date && item.nationwide)
            found.push({
              date,
              name: item.name,
              localName: item.localName,
            });
      }
      return { known: true, holidays: found };
    },
    // One country's year for GET /api/holidays. Throws when Nager.Date
    // can't be reached, so the caller can answer 502.
    async year(country, year) {
      await load(country, year);
      const entry = years.get(`${country}:${year}`);
      if (!entry || entry.failed)
        throw Object.assign(
          new Error(
            "Couldn't reach the public holiday service. Try again in a moment.",
          ),
          { status: 502 },
        );
      return entry.holidays;
    },
    // The countries Nager.Date covers, for the Office Hours country choice.
    async countries() {
      if (countries && now() - countries.at < ttlMs) return countries.list;
      let list;
      try {
        list = await getJson("/AvailableCountries");
      } catch (error) {
        log.warn?.("holiday_countries_unavailable", error.message);
        list = undefined;
      }
      if (!Array.isArray(list)) {
        // An older list beats none.
        if (countries) return countries.list;
        throw Object.assign(
          new Error(
            "Couldn't reach the public holiday service. Try again in a moment.",
          ),
          { status: 502 },
        );
      }
      countries = {
        at: now(),
        list: list
          .filter((item) => countryCode(item?.countryCode) && item.name)
          .map((item) => ({ code: item.countryCode, name: item.name }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      };
      return countries.list;
    },
  };
}
