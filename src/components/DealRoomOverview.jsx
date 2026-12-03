import { useApp } from "../state/AppContext.jsx";
import { dealMilestoneState, nextDealDeadline } from "../data/room-progress.js";
import { milestoneDate } from "../data/selectors.js";
import { localDateKey } from "../data/planning.js";
import Icon from "./Icon.jsx";

export default function DealRoomOverview({ room, partnerName }) {
  const { onAction } = useApp();
  const deadline = nextDealDeadline(room);
  const agreed = room.terms.locked && room.terms.partnerLocked;
  const completed = ["launched", "reviewed"].includes(room.status);
  const closed = room.status === "cancelled";
  const entries = Object.entries(room.milestones);
  const done = entries.filter(([, item]) => item.me && item.partner).length;
  const open = (tab, id) => {
    onAction({ action: "room-tab", tab });
    if (id)
      requestAnimationFrame(() =>
        document
          .getElementById(`milestone-${id}`)
          ?.scrollIntoView({ block: "center" }),
      );
  };
  return (
    <div className="deal-overview">
      <section className="card panel">
        <p className="section-eyebrow">Shared goal</p>
        <h2>
          {room.terms.draft.goal || "Define what you want to achieve together"}
        </h2>
        <p>
          {room.terms.draft.scope ||
            "Agree on the work, what each side contributes, and what success looks like before starting."}
        </p>
        <dl className="deal-overview-facts">
          <div>
            <dt>Current stage</dt>
            <dd>
              {closed
                ? "Closed"
                : room.status === "reviewed"
                  ? "Completed and reviewed"
                  : completed
                    ? "Work completed · Reviews pending"
                    : agreed
                      ? "Work in progress"
                      : "Agreeing terms"}
            </dd>
          </div>
          <div>
            <dt>Milestones</dt>
            <dd>
              {done} of {entries.length} confirmed by both
            </dd>
          </div>
          <div>
            <dt>Next deadline</dt>
            <dd>
              {deadline ? (
                <button
                  className="link-btn"
                  onClick={() => open("milestones", deadline.id)}
                >
                  {deadline.title} · {milestoneDate(deadline.date)}
                  {deadline.date < localDateKey(new Date()) ? " · Overdue" : ""}
                </button>
              ) : completed || closed ? (
                "No outstanding work"
              ) : (
                "No milestone deadline set"
              )}
            </dd>
          </div>
        </dl>
        <button className="btn" onClick={() => open("terms")}>
          {agreed ? "View agreement" : "Review terms"}
        </button>
      </section>
      <section className="card panel">
        <h2>Your collaboration plan</h2>
        <p>
          Work moves forward when both collaborators confirm the same milestone.
          Tasks help organize the work; they do not replace milestone
          confirmation.
        </p>
        <ol className="deal-overview-milestones">
          {entries.map(([id, item]) => {
            const status = dealMilestoneState(
              item,
              (room.tasks || []).filter((task) => task.milestoneId === id),
            );
            return (
              <li key={id}>
                <span>
                  <strong>{item.title}</strong>
                  <small>
                    {status}
                    {item.dueDate
                      ? ` · Due ${milestoneDate(item.dueDate)}`
                      : ""}
                  </small>
                </span>
                <button
                  className="btn small"
                  onClick={() => open("milestones", id)}
                >
                  {item.partner && !item.me
                    ? "Review milestone"
                    : "View milestone"}
                </button>
              </li>
            );
          })}
        </ol>
        {!entries.length && (
          <p>
            No milestones have been defined yet. Start by reviewing the
            agreement.
          </p>
        )}
      </section>
      <section className="card panel">
        <h2>
          {closed
            ? "Collaboration closed"
            : room.status === "reviewed"
              ? "Collaboration complete"
              : completed
                ? "Finish with a private review"
                : "What happens after the work?"}
        </h2>
        <p>
          {closed
            ? "The agreement, work history and conversation remain available for reference."
            : room.status === "reviewed"
              ? "The work and review stage are complete. Your agreement, evidence and released feedback remain available."
              : completed
                ? "Your shared work is complete. Submit your private review; feedback is released when both reviews are in or the review window closes."
                : "After both of you confirm every required milestone, completion is recorded automatically and the private review stage opens. Completed work becomes read-only."}
        </p>
        {completed && (
          <button className="btn" onClick={() => onAction({ page: "review" })}>
            {room.status === "reviewed"
              ? "Read reviews"
              : room.review.me
                ? "View your review"
                : "Write review"}
          </button>
        )}
        {!closed && !completed && (
          <button className="btn" onClick={() => open("chat")}>
            <Icon name="chat" /> Message {partnerName}
          </button>
        )}
      </section>
    </div>
  );
}
