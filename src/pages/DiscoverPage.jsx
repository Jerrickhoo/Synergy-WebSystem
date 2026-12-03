import InviteCollaborator from "../components/InviteCollaborator.jsx";
import { Fragment, useState, useEffect } from "react";
import { useApp } from "../state/AppContext.jsx";
import {
  activeFilterCount,
  defaultMatchFilters,
  hasActiveFilters,
  validMaxPrice,
  validMinimumFit,
} from "../data/filters.js";
import MatchCard from "../components/MatchCard.jsx";
import { collaborationTypes } from "../data/collaboration-types.js";
import Icon from "../components/Icon.jsx";
import PageHeader from "../components/PageHeader.jsx";
import NextStepCard from "../components/NextStepCard.jsx";
import { verificationStep } from "../data/home.js";
import Overlay from "../components/Overlay.jsx";
import ScoreGuide from "../components/ScoreGuide.jsx";
import SelectField from "../components/SelectField.jsx";
import { profileKeys, profileFieldNames } from "../data/selectors.js";
import { closestProfiles, needLabel, uncoveredNeeds } from "../data/home.js";
import { useMatches } from "../state/useMatches.js";
import SamplePeople from "../components/SamplePeople.jsx";

// One opt-in that adds a match-suggestion Update when a profile offering the
// founder's first need appears. Preferences live in Settings.
function MatchAlert({ need }) {
  const { state, onAction, onSubmit } = useApp();
  const [sending, setSending] = useState(false);
  const on = (state.matchAlerts || []).some(
    (alert) => alert.need.toLowerCase() === need.toLowerCase(),
  );
  const submit = async (enabled) => {
    const form = document.createElement("form");
    form.dataset.form = "match-alert";
    for (const [name, value] of Object.entries({ need, enabled })) {
      const input = document.createElement("input");
      input.name = name;
      input.value = value;
      form.append(input);
    }
    setSending(true);
    await onSubmit({ preventDefault() {}, currentTarget: form });
    setSending(false);
  };
  return on ? (
    <p className="match-alert-on" role="status">
      <Icon name="check" /> You’ll get an Update when someone offers {need}.{" "}
      <button
        className="link-btn"
        onClick={() => onAction({ page: "settings" })}
      >
        Notification preferences
      </button>
    </p>
  ) : (
    <button
      className="btn"
      disabled={state.busy}
      aria-busy={sending}
      onClick={() => submit("on")}
    >
      {sending && <span className="spinner" aria-hidden="true" />}
      Get notified when someone offers {need}
    </button>
  );
}
// Card-shaped placeholders while the first page of Matches loads.
function MatchSkeletons() {
  return (
    <div className="match-skeletons" aria-label="Loading matches" role="status">
      {[0, 1, 2].map((key) => (
        <div key={key} className="match-skeleton" aria-hidden="true">
          <span className="skeleton match-skeleton-avatar" />
          <span className="skeleton match-skeleton-title" />
          <span className="skeleton match-skeleton-line" />
          <span className="skeleton match-skeleton-line short" />
        </div>
      ))}
    </div>
  );
}
export default function DiscoverPage() {
  const { state, model, onAction, onFilter, onTabKeyDown } = useApp();
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState("");
  useEffect(() => {
    setPage(1);
  }, [state.matchTab, JSON.stringify(state.matchFilters), sort]);
  const advancedCount = activeFilterCount(state.matchFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draftFilters, setDraftFilters] = useState(state.matchFilters);
  const [fitInputInvalid, setFitInputInvalid] = useState(false);
  const fitValid = validMinimumFit(draftFilters.score) && !fitInputInvalid;
  const [priceInputInvalid, setPriceInputInvalid] = useState(false);
  const priceValid = validMaxPrice(draftFilters.maxPrice) && !priceInputInvalid;
  const draftValid = fitValid && priceValid;
  const [guideOpen, setGuideOpen] = useState(false);
  const missing = profileKeys(state.role).filter(
    (key) => !String(state.profiles[state.role][key] || "").trim(),
  );
  const verify = verificationStep(state);
  const profilePrompt = missing.length > 0 && (
    <section className="discovery-start" aria-label="Complete your profile">
      <span className="discovery-start-icon">
        <Icon name="people" />
      </span>
      <div>
        <strong>Add a little more to your profile</strong>
        <p>
          Still to add:{" "}
          {missing.map((key) => profileFieldNames[key]).join(", ")}. This helps
          people find you.
        </p>
      </div>
      <button
        className="btn small"
        onClick={() => onAction({ action: "edit-profile" })}
      >
        Edit profile
      </button>
    </section>
  );
  const updateDraft = (key, value) =>
    setDraftFilters((current) => ({ ...current, [key]: value }));
  const hasFilters = hasActiveFilters(state.matchFilters);
  const { rolePeople, savedMatches } = model;
  const savedCount = rolePeople().filter((person) =>
    savedMatches().has(person.id),
  ).length;
  // While searching, results come best match first unless the person picks
  // another order; Best match isn't offered without a search.
  const searching = Boolean(String(state.matchFilters.search || "").trim());
  const order = searching
    ? sort || "relevance"
    : sort === "relevance" || !sort
      ? "fit"
      : sort;
  // Searched, filtered, sorted and paged on the server (GET /api/matches).
  const matches = useMatches({
    tab: state.matchTab,
    sort: order,
    page,
  });
  // An answer for another tab or role isn't shown while the new one loads.
  const result =
    matches.data?.tab === state.matchTab && matches.data?.role === state.role
      ? matches.data
      : null;
  const total = result?.total ?? 0;
  const otherCount = result?.otherCount ?? 0;
  const pageCount = result?.pageCount ?? 1;
  const currentPage = result?.page ?? 1;
  const visibleList = result?.items ?? [];
  const firstOther = visibleList.findIndex((item) => item.other);
  // Paging is at the bottom of the list, so bring the new page's first cards
  // into view instead of leaving the reader at its end.
  const goToPage = (next) => {
    setPage(next);
    const top = document.getElementById("discovery-list");
    if (!top || top.getBoundingClientRect().top >= 0) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    top.scrollIntoView({
      behavior: reduce ? "auto" : "smooth",
      block: "start",
    });
  };
  const industries =
    result?.facets.industries ??
    [
      ...new Set(
        rolePeople()
          .map((person) => person.sector)
          .filter(Boolean),
      ),
    ].sort();
  const emptyKind = result?.empty ?? null;
  const shortlistEmpty = emptyKind === "shortlist";
  const suggestionsEmpty = emptyKind === "suggestions";
  const closest = suggestionsEmpty ? closestProfiles(state) : [];
  // The first stated need no suggestion covers gets the match-alert opt-in.
  const [gap] = missing.length ? [] : uncoveredNeeds(state);
  const need = gap && needLabel(gap);
  const showGap =
    need &&
    !suggestionsEmpty &&
    state.matchTab === "suggested" &&
    !hasFilters &&
    total > 0;
  const emptyCopy = shortlistEmpty
    ? "You haven’t saved anyone yet. Bookmark a match to keep it close."
    : suggestionsEmpty
      ? "There are no suggestions with enough profile fit yet. Browse the directory to explore more people, or add detail to your profile."
      : "No matches fit those filters yet. Try a broader search.";
  if (!model.allPeople().length)
    return (
      <div className="page discovery-page page-enter">
        <PageHeader
          title={state.role === "mentor" ? "Startups" : "Matches"}
          intro={
            state.role === "mentor"
              ? "Find startups that need your expertise."
              : "Find startups and mentors to work with."
          }
        />
        {profilePrompt}
        <section className="card clean-empty-state">
          <h2>No matches yet</h2>
          <p>
            {missing.length
              ? "Complete your profile to appear in Matches, then invite a collaborator. Completed profiles appear here."
              : "Your profile is live. No other completed profiles are available yet. Invite a collaborator, and they will appear here once their profile is complete."}
          </p>
          <InviteCollaborator />
          <button className="btn" onClick={() => onAction({ page: "profile" })}>
            View your profile
          </button>
        </section>
        <SamplePeople />
      </div>
    );
  return (
    <div className="page discovery-page page-enter">
      <PageHeader
        title={state.role === "mentor" ? "Startups" : "Matches"}
        intro={
          state.role === "mentor"
            ? "Ranked by how well their needs fit what you offer."
            : "Ranked by two-way fit: what you get and what they get."
        }
      />
      {profilePrompt}
      {/* Once for the page, not on every card: viewing, saving and
          connecting ask an unverified account to verify first. */}
      {verify?.verification && <NextStepCard next={verify} />}
      <div className="discovery-controls">
        <div className="tabs" role="tablist" aria-label="Match lists">
          {[
            ["suggested", "Suggested"],
            ["saved", "Saved"],
            ["browse", "Browse all"],
          ].map(([key, label]) => (
            <button
              className={"tab " + (state.matchTab === key ? "active" : "")}
              key={key}
              role="tab"
              id={`match-tab-${key}`}
              aria-controls="match-results"
              aria-selected={state.matchTab === key}
              data-action="match-tab"
              data-tab={key}
              onClick={(event) =>
                onAction(
                  {
                    action: "match-tab",
                    tab: key,
                  },
                  event,
                )
              }
              onKeyDown={onTabKeyDown}
              tabIndex={state.matchTab === key ? 0 : -1}
            >
              {label}
              {key === "saved" && savedCount > 0 && (
                <span className="tag">{savedCount}</span>
              )}
            </button>
          ))}
        </div>
        {"\n          "}
        <div className="filters">
          <div className="filter-search field">
            <label className="visually-hidden" htmlFor="match-search">
              Search matches
            </label>
            <Icon name="search" />
            <input
              className="search-input"
              id="match-search"
              type="search"
              value={state.matchFilters.search}
              placeholder="Search by name, skill, goal or industry"
              aria-label="Search matches"
              onChange={(event) => onFilter("search", event.target.value)}
            />
          </div>
          <button
            className="btn filter-toggle"
            aria-expanded={filtersOpen}
            aria-haspopup="dialog"
            aria-controls="advanced-filters"
            onClick={() => {
              setDraftFilters({ ...state.matchFilters });
              setFitInputInvalid(false);
              setPriceInputInvalid(false);
              setFiltersOpen(true);
            }}
          >
            <Icon name="filter" />
            Filters
            {advancedCount > 0 && <span className="tag">{advancedCount}</span>}
          </button>
          {hasFilters && (
            <button
              className="link-btn filter-reset"
              onClick={() => onAction({ action: "clear-filters" })}
            >
              Clear filters
            </button>
          )}
          {filtersOpen && (
            <Overlay
              id="advanced-filters"
              title="Filter matches"
              onClose={() => setFiltersOpen(false)}
              footer={
                <>
                  <button
                    className="link-btn"
                    onClick={() => {
                      setFitInputInvalid(false);
                      setPriceInputInvalid(false);
                      // Reset keeps the search; it clears the dialog only.
                      setDraftFilters({
                        ...defaultMatchFilters,
                        search: draftFilters.search,
                      });
                    }}
                  >
                    Reset filters
                  </button>
                  <button
                    className="btn primary"
                    disabled={!draftValid}
                    onClick={() => {
                      if (!draftValid) return;
                      for (const key of [
                        "type",
                        "industry",
                        "score",
                        "engagement",
                        "availableNow",
                        "freeOnly",
                        "maxPrice",
                      ])
                        onFilter(key, draftFilters[key]);
                      setFiltersOpen(false);
                    }}
                  >
                    Show matches
                  </button>
                </>
              }
            >
              <p className="overlay-intro">
                Narrow your search to the people you want to work with.
              </p>
              {/* One column, most decisive first: industry and type, then
                  collaboration type and fit, then a founder's price and
                  availability filters. */}
              <div className="overlay-filters">
                <div className="field">
                  <label htmlFor="industry-filter">Industry</label>
                  <SelectField
                    className="filter-select"
                    id="industry-filter"
                    aria-label="Filter by industry"
                    value={draftFilters.industry}
                    onChange={(event) =>
                      updateDraft("industry", event.target.value)
                    }
                  >
                    <option value="all">All industries</option>
                    {industries.map((industry) => (
                      <option key={industry} value={industry}>
                        {industry}
                      </option>
                    ))}
                  </SelectField>
                </div>
                <div className="field">
                  <label htmlFor="type-filter">Type</label>
                  <SelectField
                    className="filter-select"
                    id="type-filter"
                    aria-label="Filter by type"
                    value={draftFilters.type}
                    onChange={(event) =>
                      updateDraft("type", event.target.value)
                    }
                  >
                    <option value="all">All types</option>
                    <option value="Startup">Startups</option>
                    <option value="Mentor">Mentors</option>
                  </SelectField>
                </div>
                <div className="field">
                  <label htmlFor="engagement-filter">Collaboration type</label>
                  <SelectField
                    className="filter-select"
                    id="engagement-filter"
                    aria-label="Filter by collaboration type"
                    value={draftFilters.engagement}
                    onChange={(event) =>
                      updateDraft("engagement", event.target.value)
                    }
                  >
                    <option value="all">All collaboration types</option>
                    {collaborationTypes.map((type) => (
                      <option key={type.id} value={type.label}>
                        {type.label}
                      </option>
                    ))}
                  </SelectField>
                </div>
                <div className="field">
                  <label htmlFor="score-filter">Minimum fit (%)</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    id="score-filter"
                    aria-label="Minimum fit (%)"
                    aria-invalid={!fitValid}
                    aria-describedby="score-filter-help score-filter-error"
                    value={draftFilters.score}
                    onInput={(event) =>
                      setFitInputInvalid(event.currentTarget.validity.badInput)
                    }
                    onChange={(event) => {
                      setFitInputInvalid(event.target.validity.badInput);
                      updateDraft("score", event.target.value);
                    }}
                  />
                  <p id="score-filter-help" className="field-help">
                    Includes matches at or above this percentage. Leave empty
                    for any fit.
                  </p>
                  <p
                    id="score-filter-error"
                    className="field-error"
                    role={!fitValid ? "alert" : undefined}
                  >
                    {!fitValid ? "Enter a whole percentage from 0 to 100." : ""}
                  </p>
                </div>
                {state.role === "founder" && (
                  <>
                    <div className="field">
                      <label htmlFor="max-price-filter">
                        Maximum price in PHP
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        inputMode="decimal"
                        id="max-price-filter"
                        aria-invalid={!priceValid}
                        aria-describedby="max-price-filter-help max-price-filter-error"
                        value={draftFilters.maxPrice || ""}
                        onInput={(event) =>
                          setPriceInputInvalid(
                            event.currentTarget.validity.badInput,
                          )
                        }
                        onChange={(event) => {
                          setPriceInputInvalid(event.target.validity.badInput);
                          updateDraft("maxPrice", event.target.value);
                        }}
                      />
                      <p id="max-price-filter-help" className="field-help">
                        Leave empty for any price.
                      </p>
                      <p
                        id="max-price-filter-error"
                        className="field-error"
                        role={!priceValid ? "alert" : undefined}
                      >
                        {!priceValid
                          ? "Enter a price of 0 or more, or leave it empty."
                          : ""}
                      </p>
                    </div>
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={Boolean(draftFilters.freeOnly)}
                        onChange={(e) =>
                          updateDraft("freeOnly", e.target.checked)
                        }
                      />
                      Free only
                    </label>
                  </>
                )}
                {state.role === "founder" && (
                  <div className="filter-check">
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        aria-describedby="available-now-help"
                        checked={Boolean(draftFilters.availableNow)}
                        onChange={(event) =>
                          updateDraft("availableNow", event.target.checked)
                        }
                      />
                      Available now
                    </label>
                    <p id="available-now-help" className="field-help">
                      Only mentors who can take a request today
                    </p>
                  </div>
                )}
              </div>
            </Overlay>
          )}
        </div>
      </div>
      {"\n          "}
      <div className="grid discovery-layout">
        <section
          id="match-results"
          role="tabpanel"
          aria-labelledby={`match-tab-${state.matchTab}`}
        >
          <div className="panel-head">
            <div>
              <h2 id="match-count">
                {state.matchTab === "saved"
                  ? "Saved matches"
                  : state.matchTab === "browse"
                    ? "Browse all"
                    : "Suggested for you"}{" "}
                {result && (
                  <span
                    className="tag"
                    role="status"
                    aria-live="polite"
                    aria-label={`${total} matches found`}
                  >
                    {total}
                  </span>
                )}
                {result && matches.loading && (
                  <span
                    className="spinner match-count-spinner"
                    aria-hidden="true"
                  />
                )}
              </h2>
            </div>
            {(state.role !== "mentor" || total > 0) && (
              <div className="field discovery-sort">
                <SelectField
                  id="match-sort"
                  label="Sort by"
                  value={order}
                  onChange={(event) => setSort(event.target.value)}
                  options={[
                    ...(searching
                      ? [{ value: "relevance", label: "Best match" }]
                      : []),
                    { value: "fit", label: "Highest fit" },
                    { value: "trust", label: "Highest trust rating" },
                  ]}
                />
              </div>
            )}
          </div>
          <div
            className="match-list"
            id="discovery-list"
            key={`${state.matchTab}:${currentPage}`}
            aria-busy={matches.loading}
          >
            {matches.error && result && (
              <p className="match-refresh-error" role="alert">
                Couldn’t update your matches. {matches.error}{" "}
                <button className="link-btn" onClick={matches.retry}>
                  Try again
                </button>
              </p>
            )}
            {!result ? (
              matches.error && !matches.loading ? (
                <section className="empty-state" role="alert">
                  <h3>Couldn’t load your matches</h3>
                  <p>{matches.error}</p>
                  <button className="btn primary" onClick={matches.retry}>
                    Try again
                  </button>
                </section>
              ) : (
                <MatchSkeletons />
              )
            ) : total ? (
              visibleList.map(({ person }, index) => (
                <Fragment key={person.id}>
                  {index === firstOther && (
                    <div className="match-list-break">
                      <h2 className="match-list-break-title">
                        Other matches <span className="tag">{otherCount}</span>
                      </h2>
                      <p>
                        Everyone else in the directory, outside your
                        suggestions.
                      </p>
                    </div>
                  )}
                  <MatchCard person={person} large={true} />
                </Fragment>
              ))
            ) : (
              <section className="empty-state">
                <h3>
                  {shortlistEmpty
                    ? "Keep your shortlist here"
                    : suggestionsEmpty
                      ? "No suggestions yet"
                      : "No matches found"}
                </h3>
                <p>{emptyCopy}</p>
                <div className="suggestion-actions">
                  {suggestionsEmpty && (
                    <button
                      className="btn primary"
                      onClick={() =>
                        onAction({ action: "match-tab", tab: "browse" })
                      }
                    >
                      Browse all profiles
                    </button>
                  )}
                  <button
                    className="btn primary"
                    hidden={!shortlistEmpty}
                    onClick={() => {
                      onAction({ action: "clear-filters" });
                      onAction({ action: "match-tab", tab: "suggested" });
                    }}
                  >
                    Explore matches
                  </button>
                  {hasFilters && !shortlistEmpty && (
                    <button
                      className="btn"
                      onClick={() => onAction({ action: "clear-filters" })}
                    >
                      Clear filters
                    </button>
                  )}
                  {suggestionsEmpty && need && <MatchAlert need={need} />}
                </div>
              </section>
            )}
            {showGap && (
              <section className="match-gap" aria-label="Needs without a match">
                <p>No suggestion covers {need} yet.</p>
                <MatchAlert need={need} />
              </section>
            )}
            {suggestionsEmpty && closest.length > 0 && (
              <section
                className="closest-profiles"
                aria-labelledby="closest-profiles-title"
              >
                <h3 id="closest-profiles-title">Closest profiles so far</h3>
                {closest.map((person) => (
                  <MatchCard key={person.id} person={person} large={true} />
                ))}
              </section>
            )}
          </div>
          {pageCount > 1 && (
            <nav className="pagination" aria-label="Match result pages">
              <button
                className="btn"
                disabled={currentPage <= 1}
                onClick={() => goToPage(currentPage - 1)}
              >
                Previous
              </button>
              <span role="status">
                Page {currentPage} of {pageCount}
              </span>
              <button
                className="btn"
                disabled={currentPage >= pageCount}
                onClick={() => goToPage(currentPage + 1)}
              >
                Next
              </button>
            </nav>
          )}
          <SamplePeople />
        </section>
        {"\n            "}
        <aside className="score-guide">
          <button
            className="link-btn score-help"
            aria-haspopup="dialog"
            aria-expanded={guideOpen}
            aria-controls="score-guide-dialog"
            onClick={() => setGuideOpen(true)}
          >
            <Icon name="info" /> How the score works
          </button>
          {guideOpen && (
            <Overlay
              id="score-guide-dialog"
              title="How the score works"
              onClose={() => setGuideOpen(false)}
            >
              <ScoreGuide role={state.role} />
            </Overlay>
          )}
        </aside>
        {"\n          "}
      </div>
      {"\n        "}
    </div>
  );
}
