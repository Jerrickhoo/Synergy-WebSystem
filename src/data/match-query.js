// The Matches list as a query: which tab, search and filters, sort and page.
// The server answers GET /api/matches with queryMatches (server/rest.js) and
// the Matches page asks for it with matchQueryString, so search, filtering,
// sorting and paging all happen on the server.
import { createModel } from "./model.js";
import {
  defaultMatchFilters,
  emptyStateKind,
  filterPeople,
  validMaxPrice,
  validMinimumFit,
} from "./filters.js";
import { withCurrentTypeNames } from "./collaboration-types.js";
import { searchPerson, searchTerms } from "./match-search.js";

export const matchTabs = ["suggested", "saved", "browse"];
// "relevance" (Best match) ranks by the search; with no search it is fit.
export const matchSorts = ["fit", "trust", "relevance"];
export const matchPageSize = 12;
const maxSearch = 200;

// Query parameter -> filter key, for the filters that are plain text.
const textParams = { search: "search", type: "type", industry: "industry" };

// The query string for a Matches request, leaving out defaults.
export function matchQueryString({ role, tab, sort, page, filters }) {
  const params = new URLSearchParams();
  if (role) params.set("role", role);
  if (tab && tab !== "suggested") params.set("tab", tab);
  if (sort && sort !== "fit") params.set("sort", sort);
  if (page > 1) params.set("page", String(page));
  const search = String(filters.search || "")
    .trim()
    .slice(0, maxSearch);
  if (search) params.set("search", search);
  for (const key of ["type", "industry", "engagement"])
    if (filters[key] && filters[key] !== "all") params.set(key, filters[key]);
  if (Number(filters.score) > 0) params.set("minFit", String(filters.score));
  if (String(filters.maxPrice ?? "").trim())
    params.set("maxPrice", String(filters.maxPrice).trim());
  if (filters.availableNow) params.set("availableNow", "true");
  if (filters.freeOnly) params.set("freeOnly", "true");
  return params.toString();
}

// Reads a Matches query. Returns { query } or { errors } naming each bad
// parameter, so the API can answer 400 with field messages.
export function parseMatchQuery(params) {
  const errors = {};
  const tab = params.get("tab") || "suggested";
  if (!matchTabs.includes(tab))
    errors.tab = `Use one of: ${matchTabs.join(", ")}.`;
  const sort = params.get("sort") || "fit";
  if (!matchSorts.includes(sort))
    errors.sort = `Use one of: ${matchSorts.join(", ")}.`;
  const pageText = params.get("page") || "1";
  const page = Number(pageText);
  if (!/^\d+$/.test(pageText) || page < 1)
    errors.page = "Use a page number of 1 or more.";
  const filters = { ...defaultMatchFilters };
  for (const [param, key] of Object.entries(textParams)) {
    const value = params.get(param);
    if (value === null) continue;
    if (value.length > maxSearch)
      errors[param] = `Keep this to ${maxSearch} characters.`;
    filters[key] = value || defaultMatchFilters[key];
  }
  const engagement = params.get("engagement");
  if (engagement) filters.engagement = engagement.slice(0, maxSearch);
  const minFit = params.get("minFit");
  if (minFit !== null) {
    if (!validMinimumFit(minFit))
      errors.minFit = "Use a whole number from 0 to 100.";
    filters.score = minFit || "0";
  }
  const maxPrice = params.get("maxPrice");
  if (maxPrice !== null) {
    if (!validMaxPrice(maxPrice))
      errors.maxPrice = "Use an amount of 0 or more, like 25 or 12.50.";
    filters.maxPrice = maxPrice;
  }
  for (const key of ["availableNow", "freeOnly"]) {
    const value = params.get(key);
    if (value === null) continue;
    if (!["true", "false"].includes(value)) errors[key] = "Use true or false.";
    filters[key] = value === "true";
  }
  return Object.keys(errors).length
    ? { errors }
    : { query: { tab, sort, page, filters } };
}

// Highest trust rating: average review first (unrated last), then the number
// of reviewers and completed collaborations, then fit. Highest fit: score,
// then name. Best match: how well the search matched, then fit.
const rating = (person) => person.trust?.averageRating ?? -1;
const byFit = (a, b) => b.score - a.score || a.name.localeCompare(b.name);
const orderFor = (sort) => (a, b) =>
  sort === "trust"
    ? rating(b) - rating(a) ||
      (b.trust?.distinctReviewers || 0) - (a.trust?.distinctReviewers || 0) ||
      (b.trust?.completed || 0) - (a.trust?.completed || 0) ||
      b.score - a.score
    : sort === "relevance"
      ? (b.search?.score || 0) - (a.search?.score || 0) || byFit(a, b)
      : byFit(a, b);
// Each person with what the search matched (`search`), for ranking and for
// the card to highlight.
const withSearch = (people, terms) =>
  terms.length
    ? people.map((person) => ({
        ...person,
        search: searchPerson(person, terms),
      }))
    : people;

// One page of Matches for the person whose workspace `state` is.
export function queryMatches(state, { tab, sort, page, filters }) {
  const model = createModel({ ...state, ...withCurrentTypeNames(state) });
  const saved = model.savedMatches();
  const available =
    tab === "browse"
      ? model.browsePeople()
      : tab === "saved"
        ? model.rolePeople()
        : model.suggestedMatches();
  const candidates =
    tab === "saved"
      ? available.filter((person) => saved.has(person.id))
      : available;
  const order = orderFor(sort);
  const terms = searchTerms(filters.search);
  const list = withSearch(filterPeople(candidates, filters), terms).sort(order);
  // Suggested carries on, after a break, into everyone else in the
  // directory, so the list never just stops.
  const suggestedIds = new Set(
    model.suggestedMatches().map((person) => person.id),
  );
  const others =
    tab === "suggested" && list.length
      ? withSearch(
          filterPeople(
            [
              ...new Map(
                model
                  .browsePeople()
                  .filter((person) => !suggestedIds.has(person.id))
                  .map((person) => [person.id, person]),
              ).values(),
            ],
            filters,
          ),
          terms,
        ).sort(order)
      : [];
  const combined = [
    ...list.map((person) => ({ person, other: false })),
    ...others.map((person) => ({ person, other: true })),
  ];
  const pageCount = Math.max(1, Math.ceil(combined.length / matchPageSize));
  const current = Math.min(page, pageCount);
  return {
    tab,
    sort,
    // The words searched for, as the server read them.
    terms,
    page: current,
    pageCount,
    pageSize: matchPageSize,
    // Matches in the tab itself; `otherCount` follows them on Suggested.
    total: list.length,
    otherCount: others.length,
    items: combined.slice(
      (current - 1) * matchPageSize,
      current * matchPageSize,
    ),
    empty: emptyStateKind({ tab, filters, candidates, list }),
    facets: {
      industries: [
        ...new Set(
          model
            .rolePeople()
            .map((person) => person.sector)
            .filter(Boolean),
        ),
      ].sort(),
    },
  };
}
