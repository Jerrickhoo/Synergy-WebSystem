import { activeRooms } from "./selectors.js";
import { partnerName } from "./home.js";
import { homeTasks } from "./home-planner.js";
import {
  attendanceOpen,
  followupEngagement,
  mentorSessions,
} from "./mentor-room.js";
import { calendarEvents, localDateKey } from "./planning.js";
import { calendarOnly } from "./google-sync.js";

const roomLink = (base, room, tab) =>
  `${base}#/rooms/${encodeURIComponent(room.id)}${tab ? `?tab=${encodeURIComponent(tab)}` : ""}`;

// The same personal work shown on Home, calculated on every app page.
export function googleSyncPlan(state, base, now = new Date()) {
  const rooms = activeRooms(state);
  const nameOf = (room) => partnerName(state, room);
  const extras = [];
  if (state.role === "mentor") {
    for (const room of rooms.filter((room) => room.type === "mentorship")) {
      if (
        room.cycle?.phase === "active" &&
        room.cycle.proposedTime &&
        room.cycle.proposedTime.proposedBy !== "mentor" &&
        !room.cycle.confirmedAt
      )
        extras.push({
          id: `${room.id}:check-in`,
          title: "Confirm the proposed check-in time",
          due: room.cycle.proposedTime.date || "",
          who: nameOf(room),
          room,
          tab: "schedule",
        });
      if (
        mentorSessions(room).some((session) =>
          attendanceOpen(
            session,
            "mentor",
            now.getTime(),
            state.mentorConfig?.attendanceAutoConfirmHours,
          ),
        )
      )
        extras.push({
          id: `${room.id}:attendance`,
          title: "Report attendance",
          due: "",
          who: nameOf(room),
          room,
          tab: "schedule",
        });
    }
    const followups = rooms
      .filter((room) => room.type === "mentorship")
      .map((room) => ({ room, followup: followupEngagement(room)?.followup }))
      .filter((item) => item.followup?.submittedAt)
      .sort((a, b) =>
        b.followup.submittedAt.localeCompare(a.followup.submittedAt),
      )
      .slice(0, 3);
    for (const { room } of followups)
      extras.push({
        id: `${room.id}:follow-up`,
        title: "Read the follow-up",
        due: "",
        who: nameOf(room),
        room,
        tab: "overview",
      });
  }
  const tasks = homeTasks(state, rooms, nameOf, extras).map((task) => ({
    id:
      task.tab === "tasks"
        ? task.id
        : `${task.id}:${encodeURIComponent(task.title).slice(0, 120)}`,
    title: `${task.title} — ${task.who}`,
    due: task.due || "",
    link: roomLink(base, task.room, task.tab),
  }));
  const today = localDateKey(now);
  const events = calendarOnly(
    calendarEvents(state),
    tasks.map((task) => task.id),
  )
    .filter((event) => event.room && event.date >= today)
    .map((event) => ({
      id: event.id,
      title: event.instant
        ? `${event.title} with ${nameOf(event.room)}`
        : `${event.kind === "task" ? "Task" : "Due"}: ${event.title} — ${nameOf(event.room)}`,
      date: event.date,
      start: event.instant || undefined,
      minutes: event.durationMinutes,
      link: roomLink(base, event.room, event.tab),
    }));
  return { tasks, events };
}
