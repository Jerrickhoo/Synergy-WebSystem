import { useEffect, useRef, useState } from "react";
import { useApp } from "./AppContext.jsx";
import { matchQueryString } from "../data/match-query.js";

// Everything in a query except the search, to tell typing from other changes.
const withoutSearch = (query) => {
  const params = new URLSearchParams(query);
  params.delete("search");
  params.delete("page");
  return params.toString();
};

// One page of Matches from GET /api/matches (server/rest.js): the server
// searches, filters, sorts and pages. While someone types a search it waits
// 250 ms for them to pause; other changes ask at once. A newer request
// replaces an older one, and live updates to the directory, saved list or
// rooms ask again. The last answer stays on screen while the next loads.
export function useMatches({ tab, sort, page }) {
  const { state, integrationRequest } = useApp();
  const query = matchQueryString({
    role: state.role,
    tab,
    sort,
    page,
    filters: state.matchFilters,
  });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const sequence = useRef(0);
  const asked = useRef(null);
  useEffect(() => {
    const id = ++sequence.current;
    const typing =
      asked.current !== null &&
      asked.current !== query &&
      withoutSearch(asked.current) === withoutSearch(query);
    asked.current = query;
    setLoading(true);
    const timer = setTimeout(
      async () => {
        try {
          const result = await integrationRequest(`matches?${query}`);
          if (id !== sequence.current) return;
          setData(result);
          setError("");
        } catch (failure) {
          if (id !== sequence.current) return;
          setError(
            failure.message || "We couldn't load your matches. Try again.",
          );
        } finally {
          if (id === sequence.current) setLoading(false);
        }
      },
      typing ? 250 : 0,
    );
    return () => clearTimeout(timer);
    // integrationRequest is a new function each render; the query and the
    // data it reads from are what decide when to ask again.
  }, [
    query,
    attempt,
    state.directory,
    state.savedByRole,
    state.rooms,
    state.profiles,
  ]);
  return {
    data,
    loading,
    error,
    retry: () => setAttempt((value) => value + 1),
  };
}
