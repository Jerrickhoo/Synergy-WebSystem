import { isMentorRoom, mentorshipCardSummary } from "../data/mentor-room.js";
import SelectField from "../components/SelectField.jsx";
import { Fragment, useState } from "react";
import { useApp } from "../state/AppContext.jsx";
import Avatar from "../components/Avatar.jsx";
import Icon from "../components/Icon.jsx";
import PageHeader from "../components/PageHeader.jsx";
import Introductions from "../components/Introductions.jsx";
import { milestoneDate, roomNextAction } from "../data/selectors.js";
import { personVerified } from "../data/collaboration.js";
import { typeLabel } from "../data/collaboration-types.js";
import { roomFinished, roomStep } from "../data/room-progress.js";
import StepDots from "../components/StepDots.jsx";

const shortDate = (value) =>
  new Date(value).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

const sorts = [
  ["active", "Active first"],
  ["updated", "Recently updated"],
  ["opened", "Recently opened"],
  ["finished", "Recently completed"],
  ["name", "Name A–Z"],
];
export default function RoomsPage() {
  const { state, model, onAction } = useApp();
  const { allPeople, roomStatusLabel } = model;
  const mentor = state.role === "mentor";
  const noun = mentor ? "mentorships" : "rooms";
  const header = mentor ? (
    <PageHeader
      title="Mentees"
      intro="Each mentorship holds one founder's goal, your sessions and the follow-up actions you agreed."
    />
  ) : (
    <PageHeader
      title="Rooms"
      intro="Each room holds one collaboration: a Deal Room with a startup or a mentorship room with a mentor, with whose turn it is."
    />
  );
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("active");
  const [compact, setCompact] = useState(false);
  const rooms = Object.values(state.rooms).filter(
    (room) => room.role === state.role,
  );
  const partnerOf = (room) =>
    allPeople().find((person) => person.id === room.partnerId);
  // Active: still being worked on, including a finished one waiting for
  // reviews. Completed: finished and reviewed. Closed: ended early. (D11, QA
  // run Nov 30: a reviewed room is a success, not a closed one.)
  const group = (room) =>
    room.status === "reviewed"
      ? "completed"
      : room.status === "cancelled"
        ? "closed"
        : "active";
  // Search reads the partner's name, the collaboration type and the goal.
  const words = query.trim().toLowerCase();
  const matches = (room) =>
    !words ||
    [
      partnerOf(room)?.name,
      room.type === "mentorship"
        ? "mentorship"
        : typeLabel(room.engagementType),
      room.terms.draft.goal,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(words);
  const time = (value) => Date.parse(value || "") || 0;
  const touched = (room) => time(room.updatedAt || room.createdAt);
  const newest = (field) => (a, b) => field(b) - field(a);
  const compare = {
    active: (a, b) =>
      (group(a) !== "active") - (group(b) !== "active") ||
      touched(b) - touched(a),
    updated: newest(touched),
    opened: newest((room) => time(room.createdAt)),
    // Rooms still running have no completion date, so they go last.
    finished: newest((room) => time(roomFinished(room)?.at)),
    name: (a, b) =>
      (partnerOf(a)?.name || "").localeCompare(partnerOf(b)?.name || ""),
  }[sort];
  const visibleRooms = rooms
    .filter((room) => filter === "all" || group(room) === filter)
    .filter(matches)
    .sort(compare);
  if (!rooms.length)
    return (
      <div className="page page-enter">
        {header}
        <section className="card clean-empty-state">
          <h2>{mentor ? "No mentees yet" : "No rooms yet"}</h2>
          <p>
            {state.role === "mentor"
              ? "A mentorship opens when you accept a founder's request. You'll agree the goal, hold sessions and track follow-up here."
              : "A Deal Room opens when someone accepts your request, or you accept theirs."}
          </p>
          <button
            className="btn primary"
            onClick={() => onAction({ page: mentor ? "waiting" : "discover" })}
          >
            {mentor ? "Review requests" : "Explore matches"}
          </button>
        </section>
        <Introductions compact />
      </div>
    );
  return (
    <div className="page page-enter">
      {header}
      <Introductions compact />
      <div className="requests-filters rooms-filters">
        <div className="filter-search field">
          <label className="visually-hidden" htmlFor="rooms-search">
            Search {noun}
          </label>
          <Icon name="search" />
          <input
            className="search-input"
            id="rooms-search"
            type="search"
            value={query}
            placeholder="Search by name, type or goal"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <SelectField
          id="room-filter"
          aria-label={`Show ${noun}`}
          className="requests-select"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        >
          <option value="all">All {noun}</option>
          <option value="active">Active</option>
          <option value="completed">Completed</option>
          <option value="closed">Closed</option>
        </SelectField>
        <SelectField
          id="room-sort"
          aria-label={`Sort ${noun}`}
          className="requests-select"
          value={sort}
          onChange={(event) => setSort(event.target.value)}
        >
          {sorts.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </SelectField>
      </div>
      <p className="muted rooms-count" role="status">
        {visibleRooms.length} {visibleRooms.length === 1 ? "room" : "rooms"}
      </p>
      <button
        type="button"
        className="btn small rooms-density"
        aria-pressed={compact}
        onClick={() => setCompact((value) => !value)}
      >
        Compact view
      </button>
      {!visibleRooms.length && (
        <section className="card clean-empty-state">
          <h2>
            {words
              ? `No ${noun} match “${query.trim()}”`
              : `No ${filter === "all" ? "" : `${filter} `}${noun}`}
          </h2>
          <p>
            {words
              ? "Try another name, collaboration type or goal."
              : "Choose another view to see your other collaborations."}
          </p>
          <button
            className="btn"
            onClick={() => {
              setQuery("");
              setFilter("all");
            }}
          >
            Show all {noun}
          </button>
        </section>
      )}
      <div className={`grid room-list${compact ? " room-list-compact" : ""}`}>
        {visibleRooms.map((room) => {
          const partner = partnerOf(room);
          const step = roomStep(room);
          const finished = roomFinished(room);
          const next = roomNextAction(room, partner?.name);
          const summary = isMentorRoom(room)
            ? mentorshipCardSummary(room)
            : null;
          return (
            <Fragment key={room.id}>
              <article className="card room-list-card">
                <div className="room-list-person">
                  <Avatar
                    image={partner?.image}
                    name={partner?.name}
                    identity={partner?.accountId || room.partnerId}
                    verified={personVerified(partner)}
                    color={partner?.color || ""}
                  />
                  <div>
                    {(room.createdAt || finished) && (
                      <p className="room-opened">
                        {room.createdAt && (
                          <>
                            Opened{" "}
                            <time dateTime={room.createdAt}>
                              {shortDate(room.createdAt)}
                            </time>
                          </>
                        )}
                        {room.createdAt && finished && " · "}
                        {finished && (
                          <>
                            {finished.kind}{" "}
                            <time dateTime={finished.at}>
                              {shortDate(finished.at)}
                            </time>
                          </>
                        )}
                      </p>
                    )}
                    {room.type === "mentorship" ? (
                      <h2>
                        Mentorship with {partner?.name || "your collaborator"}
                      </h2>
                    ) : (
                      <>
                        <h2>{typeLabel(room.engagementType)}</h2>
                        <p className="panel-subtitle">
                          {"With "}
                          {partner?.name || room.partnerId}
                        </p>
                      </>
                    )}
                  </div>
                  {/* (Nov 22, round 3) A mentorship card names its stage
                      once, in the summary line below. */}
                  {!summary && (
                    <span
                      className={`status ${["launched", "reviewed"].includes(room.status) ? "green" : ""}`}
                    >
                      {roomStatusLabel(
                        room.status,
                        partner?.name || room.partnerId,
                        room.terms.confirmedByMe,
                        room.type,
                      )}
                    </span>
                  )}
                </div>
                <p>
                  {room.terms.draft.goal ||
                    (room.status === "cancelled"
                      ? "Your agreement and conversation are available for reference."
                      : "Set a shared goal and agree on your first milestones.")}
                </p>
                {step && (
                  <p className="room-step" aria-hidden="true">
                    Step {step.number} of {step.total}: {step.label}
                  </p>
                )}
                {step && (
                  <StepDots
                    {...step}
                    name={`Collaboration progress with ${partner?.name || room.partnerId}`}
                  />
                )}
                {!next.done && (
                  <p className={`room-next${next.mine ? " mine" : ""}`}>
                    <strong>
                      {next.mine
                        ? "Your turn"
                        : next.upNext
                          ? "Up next"
                          : "Their turn"}
                      :
                    </strong>{" "}
                    {next.text.replace(/^Your turn: /, "")}
                    {next.due ? ` · due ${milestoneDate(next.due)}` : ""}
                  </p>
                )}
                <div className="completion-row">
                  <span>
                    {summary
                      ? summary.text
                      : `${room.progress}% of milestones confirmed`}
                  </span>
                  <button
                    className="btn primary small"
                    data-action="open-room"
                    data-id={room.id}
                    onClick={(event) =>
                      onAction(
                        {
                          action: "open-room",
                          id: room.id,
                        },
                        event,
                      )
                    }
                  >
                    {room.type === "mentorship"
                      ? "Open room"
                      : "Open Deal Room"}
                    <span className="visually-hidden">
                      {" "}
                      with {partner?.name || "collaborator"}
                    </span>
                  </button>
                </div>
              </article>
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
