import {
  mentorSessions,
  roomFormat,
  stageMarks,
  mentorshipStageText,
  followupEngagement,
} from "../data/mentor-room.js";
import { mentorFormat } from "../data/mentor-formats.js";
import { scheduleInstant, scheduleLabel } from "../data/selectors.js";
import { formatDateTime } from "../data/dates.js";
import { useApp } from "../state/AppContext.jsx";

export function mentorshipOverviewDetails(room, now = Date.now()) {
  const format = mentorFormat(roomFormat(room));
  const closed = ["launched", "reviewed", "cancelled"].includes(room.status);
  const sessions = mentorSessions(room);
  const nextSession = closed
    ? null
    : sessions
        .filter(
          (session) =>
            !session.cancelledAt &&
            !session.outcome &&
            scheduleInstant(session).getTime() +
              (session.durationMinutes || 60) * 60000 >
              now,
        )
        .sort((a, b) => scheduleInstant(a) - scheduleInstant(b))[0];
  const followup = followupEngagement(room)?.followup;
  const deadlines = ["reviewed", "cancelled"].includes(room.status)
    ? []
    : [
        !room.review.me &&
          room.mentorship.reviewClosesAt && {
            label: "Review deadline",
            at: room.mentorship.reviewClosesAt,
          },
        followup &&
          !followup.submittedAt &&
          followup.overdueAt && {
            label: "Follow-up deadline",
            at: followup.overdueAt,
          },
        room.cycle?.phase === "active" &&
          room.cycle.dueAt && { label: "Cycle ends", at: room.cycle.dueAt },
      ]
        .filter((item) => item && Number.isFinite(Date.parse(item.at)))
        .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return {
    format,
    nextSession,
    deadline: deadlines[0],
    held: sessions.filter((session) => session.outcome === "held").length,
  };
}

export default function MentorshipOverview({ room }) {
  const { onAction } = useApp();
  const { format, nextSession, deadline, held } =
    mentorshipOverviewDetails(room);
  const finished = ["launched", "reviewed", "cancelled"].includes(room.status);
  const open = (tab) => onAction({ action: "room-tab", tab });
  return (
    <section className="card panel mentorship-overview-summary">
      <p className="section-eyebrow">Your mentorship at a glance</p>
      <h2>{format.label}</h2>
      <p>{format.summary}</p>
      <dl className="deal-overview-facts">
        <div>
          <dt>Current stage</dt>
          <dd>
            {room.status === "cancelled" ? "Closed" : mentorshipStageText(room)}
          </dd>
        </div>
        <div>
          <dt>{format.sync ? "Next session" : "How you work together"}</dt>
          <dd>
            {format.sync ? (
              nextSession ? (
                <button className="link-btn" onClick={() => open("schedule")}>
                  {scheduleLabel(nextSession, { showZone: true })}
                </button>
              ) : finished ? (
                "No upcoming sessions"
              ) : (
                "Not scheduled yet"
              )
            ) : (
              "Written guidance in this room — no call required"
            )}
          </dd>
        </div>
        <div>
          <dt>
            {deadline?.label ||
              (room.cycle ? "Check-in progress" : "Preparation")}
          </dt>
          <dd>
            {deadline
              ? formatDateTime(deadline.at)
              : room.cycle
                ? `${held} of ${room.cycle.checkIns} check-ins held`
                : room.mentorship.prep?.sharedAt
                  ? "Shared with your collaborator"
                  : format.sync
                    ? "Founder shares preparation before the session"
                    : "Use the goal and materials below"}
          </dd>
        </div>
      </dl>
      <details>
        <summary>How this mentorship progresses</summary>
        <ol className="mentorship-flow-steps">
          {stageMarks(room).map((stage) => (
            <li
              key={stage.label}
              aria-current={stage.current ? "step" : undefined}
            >
              <strong>{stage.label}</strong>
              <span>
                {stage.done
                  ? "Completed"
                  : stage.current
                    ? "Current step"
                    : "Upcoming"}
              </span>
            </li>
          ))}
        </ol>
        <p>
          {room.status === "cancelled"
            ? "This mentorship is closed. Previously shared materials remain available for reference."
            : room.status === "reviewed"
              ? "The mentorship and review stage are complete. Shared materials and released feedback remain available."
              : format.id === "ongoing-advisory"
                ? "Agree the goal and check-in schedule, hold your check-ins, then review the cycle and decide together whether to continue or finish."
                : format.sync
                  ? "Confirm the goal where required, prepare and attend the session, then record actions and complete any follow-up and private reviews."
                  : "Share the question or review materials, receive the mentor's response, then complete the feedback and review steps shown above."}
        </p>
      </details>
    </section>
  );
}
