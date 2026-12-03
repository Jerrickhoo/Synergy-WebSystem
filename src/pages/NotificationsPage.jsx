import { useState } from "react";
import { useApp } from "../state/AppContext.jsx";
import PageHeader from "../components/PageHeader.jsx";
import SelectField from "../components/SelectField.jsx";
import NotificationRow, {
  useUpdateClock,
} from "../components/NotificationRow.jsx";
import {
  digestContent,
  groupNotifications,
  needsAction,
  groupMessageNotifications,
  unreadNotifications,
  notificationType,
  notificationTypes,
} from "../data/notifications.js";
import Icon from "../components/Icon.jsx";
import Avatar from "../components/Avatar.jsx";
import { personVerified } from "../data/collaboration.js";

function digestPeriod(daily, now) {
  if (daily) return "Last 24 hours";
  const format = (time) =>
    new Date(time).toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
    });
  return `${format(now - 6 * 86400000)} – ${format(now)}`;
}

function Digest({ items, prefs, now }) {
  const { state, onAction, model } = useApp();
  if (!prefs || prefs.digest === "off") return null;
  const daily = prefs.digest === "daily";
  const span = daily ? 86400000 : 7 * 86400000;
  // Count what Updates lists for this period, so the summary matches the rows.
  const { matches, summary } = digestContent(items, {
    people: model.rolePeople(),
    rooms: state.rooms,
    role: state.role,
    now,
    span,
  });
  return (
    <section className="digest-card" aria-labelledby="digest-title">
      <div className="digest-head">
        <div>
          <h2 id="digest-title">Your {daily ? "daily" : "weekly"} digest</h2>
          <p className="digest-summary">
            {summary.length
              ? new Intl.ListFormat("en", { type: "conjunction" }).format(
                  summary,
                )
              : `Nothing new ${daily ? "today" : "this week"}`}
            <span className="digest-period"> · {digestPeriod(daily, now)}</span>
          </p>
        </div>
        {matches.length > 0 && (
          <button
            className="link-btn digest-all"
            onClick={() => onAction({ page: "discover" })}
          >
            See all matches <Icon name="arrow" />
          </button>
        )}
      </div>
      {matches.length > 0 && (
        <ol className="digest-matches">
          {matches.slice(0, 3).map((person) => (
            <li className="digest-match" key={person.id}>
              <Avatar
                image={person.image}
                name={person.name}
                identity={person.accountId || person.id}
                verified={personVerified(person)}
                color={person.color}
              />
              <div className="digest-match-copy">
                <a
                  href={`#/matches/${encodeURIComponent(person.id)}`}
                  onClick={(event) => {
                    event.preventDefault();
                    onAction({ action: "match-detail", id: person.id });
                  }}
                >
                  {person.name}
                </a>
                <span>
                  {[person.kind, person.sector].filter(Boolean).join(" · ")}
                </span>
              </div>
              <span
                className="fit-ring digest-ring"
                style={{ "--fit": `${person.score}%` }}
              >
                <strong>
                  {person.score}
                  <small>%</small>
                  <span className="visually-hidden"> fit</span>
                </strong>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export default function NotificationsPage() {
  const { state, onAction } = useApp();
  const [filter, setFilter] = useState("all");
  const [type, setType] = useState("all");
  // Only animate the list after the founder switches filters, not on load.
  const [switched, setSwitched] = useState(false);
  const choose = (value) => {
    if (value === filter) return;
    setSwitched(true);
    setFilter(value);
  };
  const now = useUpdateClock();
  // Updates shows what others did and what needs you. Your own actions are
  // in the Activity page's log.
  const others = (state.notifications || []).filter((item) => !item.self);
  const items = others.filter(
    (item) =>
      !item.muted && (type === "all" || notificationType(item) === type),
  );
  const unread = unreadNotifications(items).length;
  const grouped = groupMessageNotifications(items);
  const actions = grouped.filter((item) => needsAction(item, state));
  const visibleActions =
    filter === "unread" ? actions.filter((item) => !item.read) : actions;
  const rest = grouped.filter((item) => !needsAction(item, state));
  const groups = groupNotifications(
    filter === "action"
      ? []
      : filter === "unread"
        ? rest.filter((item) => !item.read)
        : rest,
    now,
  );
  return (
    <div className="page updates-page page-enter">
      <PageHeader
        title="Updates"
        intro={
          <>
            <span role="status">
              {unread} unread {unread === 1 ? "update" : "updates"}
            </span>
            {actions.length
              ? `. ${actions.length} ${actions.length === 1 ? "needs" : "need"} you first.`
              : unread
                ? "."
                : ". You’re all caught up."}
          </>
        }
        actions={
          <button
            className="link-btn updates-settings"
            onClick={() => onAction({ page: "settings" })}
          >
            <Icon name="settings" />
            Notification preferences
          </button>
        }
      />
      {filter === "all" && type === "all" && (
        <Digest
          items={others}
          prefs={state.notificationPreferences}
          now={now}
        />
      )}
      <div className="updates-toolbar">
        <div className="field notification-type-filter">
          <label htmlFor="notification-type">Notification type</label>
          <SelectField
            id="notification-type"
            value={type}
            onChange={(event) => {
              setType(event.target.value);
              setSwitched(true);
            }}
          >
            {notificationTypes.map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </SelectField>
        </div>
        <div className="update-filters" role="group" aria-label="Update filter">
          <button
            className="btn"
            aria-pressed={filter === "all"}
            onClick={() => choose("all")}
          >
            All
          </button>
          <button
            className="btn"
            aria-pressed={filter === "action"}
            onClick={() => choose("action")}
          >
            Needs action ({actions.length})
          </button>
          <button
            className="btn"
            aria-pressed={filter === "unread"}
            onClick={() => choose("unread")}
          >
            Unread ({unread})
          </button>
        </div>
        <div className="updates-toolbar-actions">
          {state.incomingByRole[state.role].size > 0 && (
            <button
              className="link-btn updates-intros"
              onClick={() => onAction({ page: "waiting" })}
            >
              Respond to requests{" "}
              <span className="update-count">
                {state.incomingByRole[state.role].size}
              </span>
            </button>
          )}
          <button
            className="btn"
            disabled={state.busy || !unread}
            onClick={() =>
              onAction({
                action: "read-notifications",
                ids: items
                  .filter(
                    (item) => filter !== "action" || needsAction(item, state),
                  )
                  .map((item) => item.id),
              })
            }
          >
            {type === "all" && filter !== "action"
              ? "Mark all as read"
              : "Mark filtered as read"}
          </button>
        </div>
      </div>
      {visibleActions.length > 0 && (
        <section className="update-group needs-you" aria-labelledby="needs-you">
          <h2 id="needs-you">
            Needs action{" "}
            <span className="update-count">{visibleActions.length}</span>
          </h2>
          <div className="card update-list">
            {visibleActions.map((item) => (
              <NotificationRow key={item.id} item={item} now={now} />
            ))}
          </div>
        </section>
      )}
      <div
        key={`${filter}:${type}`}
        className={`update-feed ${switched ? "update-feed-enter" : ""}`}
      >
        {groups.length
          ? groups.map(([label, values]) => (
              <section className="update-group" key={label} aria-label={label}>
                <h2>{label}</h2>
                <div className="card update-list">
                  {values.map((item) => (
                    <NotificationRow key={item.id} item={item} now={now} />
                  ))}
                </div>
              </section>
            ))
          : !visibleActions.length && (
              <section className="card update-empty">
                <Icon name="check" />
                <h2>
                  {filter === "action"
                    ? "No actions waiting"
                    : filter === "unread"
                      ? "You’re all caught up"
                      : type !== "all"
                        ? "No updates of this type"
                        : "No updates yet"}
                </h2>
                <p>
                  {filter === "action"
                    ? "There is nothing requiring your action right now."
                    : filter === "unread"
                      ? "Every update has been read. Switch to All to revisit your activity."
                      : type !== "all"
                        ? "Choose another notification type or return to All types."
                        : "Requests, collaboration activity and reminders will appear here."}
                </p>
              </section>
            )}
      </div>
    </div>
  );
}
