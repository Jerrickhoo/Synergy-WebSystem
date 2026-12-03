import { terminalStatuses } from "./collaboration.js";
import { roomNextAction } from "./selectors.js";
import { mentorFormat } from "./mentor-formats.js";
import { typeLabel } from "./collaboration-types.js";

export function conversationLabel(room) {
  if (!room) return "Room conversation";
  const type =
    room.type === "mentorship"
      ? mentorFormat(room.terms?.draft?.format).label
      : typeLabel(room.engagementType);
  const name = room.name || room.title || room.terms?.draft?.goal;
  return name ? `${type} · ${name}` : type || "Deal Room";
}
export function notificationIdentity(item, state, people) {
  const room = state.rooms?.[item.roomId];
  const partner = people.find((person) => person.id === room?.partnerId);
  const chat = item.tab === "chat" || item.kind === "message";
  const sender =
    item.actorName ||
    (chat &&
      item.text?.match(/^(.+?) sent (?:a message|\d+ messages)\./)?.[1]) ||
    partner?.name ||
    "Your collaborator";
  return {
    sender,
    title: chat ? `Message from ${sender}` : notificationKind(item.kind)[0],
    room: room?.role === state.role ? conversationLabel(room) : null,
  };
}

export function notificationPopupContent(item, state, people) {
  const identity = notificationIdentity(item, state, people);
  const message = notificationType(item) === "messages";
  const room = state.rooms?.[item.roomId];
  const original =
    room?.role === state.role && item.messageId
      ? room.messages?.find(
          (entry) => entry.id === item.messageId && entry.who === "partner",
        )
      : null;
  const preview = original?.text;
  if (message)
    return {
      ...identity,
      title: identity.sender,
      body: preview
        ? preview.length > 200
          ? `${preview.slice(0, 200)}…`
          : preview
        : "Sent you a message. Open the conversation to read it.",
    };
  if (item.kind === "prep-shared")
    return {
      ...identity,
      title: `${identity.sender} shared preparation`,
      body: "Review the shared materials before your session.",
    };
  if (item.kind === "check-in-time")
    return {
      ...identity,
      title: `${identity.sender} proposed a check-in time`,
      body: "Review the proposed schedule, then confirm it or suggest another time.",
    };
  return {
    ...identity,
    body:
      item.actorName && !item.text.includes(item.actorName)
        ? `${item.actorName}: ${item.text}`
        : item.text,
  };
}

export const notificationTypes = [
  ["all", "All types"],
  ["messages", "Messages"],
  ["requests", "Requests"],
  ["sessions", "Sessions & scheduling"],
  ["preparation", "Preparation"],
  ["reviews", "Reviews & follow-ups"],
  ["collaboration", "Collaboration & tasks"],
  ["matches", "Matches"],
  ["payments", "Payments"],
  ["account", "Account & moderation"],
  ["other", "Other updates"],
];
export function notificationType(item) {
  const kind = item.kind || "";
  if (item.tab === "chat" || kind === "message") return "messages";
  if (
    kind === "prep-shared" ||
    kind === "prep-missing" ||
    /^(Session prep|Preparation material) shared\.$/.test(item.text || "")
  )
    return "preparation";
  if (/^(payment|payout|refund)/.test(kind)) return "payments";
  if (
    /^request/.test(kind) ||
    ["accepted", "declined", "expired", "returned", "referred"].includes(kind)
  )
    return "requests";
  if (/^review/.test(kind) || /^followup/.test(kind)) return "reviews";
  if (
    item.tab === "schedule" ||
    /^session/.test(kind) ||
    [
      "check-in-time",
      "attendance-needed",
      "booking",
      "slot-closed",
      "rescheduled",
      "cancelled",
    ].includes(kind)
  )
    return "sessions";
  if (kind === "match") return "matches";
  if (
    item.page === "moderation" ||
    item.page === "onboarding" ||
    /^(mentor-|approval-|guidelines)/.test(kind)
  )
    return "account";
  if (
    ["terms", "milestones", "tasks", "notes"].includes(item.tab) ||
    [
      "activity",
      "confirmation",
      "reminder",
      "mentoring",
      "note-shared",
    ].includes(kind)
  )
    return "collaboration";
  return "other";
}

export function notificationResolved(item, state) {
  if (item.handled) return true;
  if (!item.roomId) return false;
  const room = state.rooms?.[item.roomId];
  if (
    !room ||
    room.role !== state.role ||
    ["reviewed", "cancelled"].includes(room.status)
  )
    return true;
  if (item.kind === "check-in-time") return Boolean(room.cycle?.confirmedAt);
  if (["review", "review-open"].includes(item.kind))
    return Boolean(room.review?.me || room.review?.windowClosed);
  if (item.kind === "prep-missing")
    return Boolean(room.mentorship?.prep?.sharedAt);
  if (item.kind === "followup-due")
    return Boolean(room.mentorship?.followup?.submittedAt);
  if (item.kind === "confirmation") {
    const next = roomNextAction(room);
    return !next.mine || next.done || (item.tab && next.tab !== item.tab);
  }
  return false;
}
export const unreadNotifications = (items) =>
  (items || []).filter((item) => !item.self && !item.muted && !item.read);

export function groupMessageNotifications(items) {
  const result = [];
  for (const item of items) {
    const previous = result.at(-1);
    const chat = item.tab === "chat" || item.kind === "message";
    const sameDay =
      previous &&
      new Date(previous.timestamp).toDateString() ===
        new Date(item.timestamp).toDateString();
    if (
      chat &&
      previous &&
      (previous.tab === "chat" || previous.kind === "message") &&
      item.roomId &&
      item.roomId === previous.roomId &&
      item.actorName === previous.actorName &&
      item.read === previous.read &&
      sameDay &&
      Math.abs(
        Date.parse(previous.lastMessageAt || previous.timestamp) -
          Date.parse(item.timestamp),
      ) <= 300000
    ) {
      previous.groupedIds.push(item.id);
      previous.lastMessageAt = item.timestamp;
      previous.text = `${item.actorName || "Your collaborator"} sent ${previous.groupedIds.length} messages.`;
    } else result.push({ ...item, groupedIds: [item.id] });
  }
  return result;
}

const kinds = {
  "prep-shared": ["Preparation shared", "check"],
  "answer-delivered": ["Mentor response", "inbox"],
  "session-scheduled": ["Session scheduled", "calendar"],
  "note-shared": ["Session notes", "inbox"],
  "followup-update": ["Follow-up shared", "check"],
  rescheduled: ["Session rescheduled", "calendar"],
  cancelled: ["Session canceled", "calendar"],
  "payment-due": ["Payment due", "clock"],
  "payment-lapsed": ["Payment expired", "clock"],
  "payment-received": ["Payment received", "check"],
  "payout-released": ["Payout released", "check"],
  refund: ["Payment refund", "check"],
  "payment-dispute": ["Payment dispute", "clock"],
  match: ["Match suggestion", "spark"],
  activity: ["Collaboration activity", "handshake"],
  review: ["Review requested", "star"],
  "review-release": ["Reviews are in", "star"],
  confirmation: ["Needs your reply", "check"],
  reminder: ["Reminder", "clock"],
  "guidelines-required": ["Mentor guidelines", "check"],
  capacity: ["Mentoring capacity", "clock"],
  mentoring: ["Mentoring", "bell"],
  request: ["New mentorship request", "inbox"],
  "request-digest": ["Mentorship request digest", "inbox"],
  "request-expiring": ["Request expiring", "clock"],
  declined: ["Request declined", "inbox"],
  expired: ["Request expired", "clock"],
  returned: ["Request returned", "inbox"],
  referred: ["Mentor referral", "people"],
  accepted: ["Request accepted", "check"],
  "session-reminder": ["Session reminder", "calendar"],
  "session-started": ["Session starting now", "calendar"],
  "attendance-needed": ["Attendance needed", "clock"],
  "prep-missing": ["Preparation needed", "clock"],
  "followup-due": ["Follow-up due", "check"],
  "review-open": ["Private review", "star"],
  badge: ["Badge earned", "star"],
  "mentor-approved": ["Mentor approved", "check"],
  "mentor-rejected": ["Mentor application", "inbox"],
  "approval-queue": ["Mentor approval queue", "clock"],
  "mentor-unavailable": ["Mentor unavailable", "people"],
  "check-in-time": ["Check-in time proposed", "calendar"],
  "slot-closed": ["Office Hours slot closed", "calendar"],
  booking: ["Office Hours booked", "calendar"],
};
// Items that ask the reader to do something, shown first on Updates. A
// declined, expired or returned request asks the founder to choose another
// mentor; a proposed check-in time asks the mentor to confirm it.
export const needsAction = (item, state) =>
  !item.self &&
  !item.muted &&
  !item.handled &&
  (!state || !notificationResolved(item, state)) &&
  [
    "confirmation",
    "review",
    "reminder",
    "guidelines-required",
    "request",
    "request-digest",
    "request-expiring",
    "referred",
    "declined",
    "expired",
    "returned",
    "check-in-time",
    "slot-closed",
    "review-open",
    "attendance-needed",
    "prep-missing",
    "followup-due",
  ].includes(item.kind) &&
  (!item.read || Boolean(state && item.roomId));
export const notificationKind = (kind) =>
  kinds[kind] || ["Workspace update", "bell"];
export function notificationDestination(item, state, people) {
  if (item.kind === "request-digest")
    return { label: "Open requests", command: { page: "requests" } };
  if (item.requestId && !item.roomId)
    return {
      label: "Open request",
      context: "Requests",
      command: {
        action: "mentor-request-link",
        page: item.page,
        requestId: item.requestId,
      },
    };
  if (item.page === "home")
    return { label: "Open Home", command: { page: "home" } };
  if (item.page === "onboarding" || item.page === "moderation")
    return {
      label:
        item.page === "onboarding"
          ? "View mentor application"
          : "Open moderation",
      command: { page: item.page },
    };
  if (["impact", "profile"].includes(item.page))
    return {
      label: item.page === "impact" ? "View impact" : "View profile",
      command: { page: item.page },
    };
  if (item.page === "settings")
    return {
      label: "Open mentoring settings",
      context: "Settings",
      command: { page: "settings" },
    };
  if (item.page === "discover")
    return {
      label: "Find another mentor",
      context: "Matches",
      command: { page: "discover" },
    };
  if (item.roomId) {
    const room = state.rooms[item.roomId];
    if (room?.role === state.role) {
      const partner = people.find((p) => p.id === room.partnerId);
      const reviewLink =
        item.review ||
        ["review", "review-release", "review-open"].includes(item.kind);
      const prep =
        item.kind === "prep-shared" ||
        /^(Session prep|Preparation material) shared\.$/.test(item.text || "");
      const tab =
        item.tab ||
        (prep || item.kind === "prep-missing"
          ? "overview"
          : [
                "session-reminder",
                "session-started",
                "check-in-time",
                "attendance-needed",
                "rescheduled",
                "cancelled",
                "booking",
              ].includes(item.kind)
            ? "schedule"
            : item.kind === "followup-due" || item.kind === "followup-update"
              ? "overview"
              : undefined);
      const sectionLabel =
        item.kind === "session-started"
          ? "Open session"
          : item.kind === "answer-delivered"
            ? "Read response"
            : prep
              ? "View preparation"
              : item.kind === "check-in-time"
                ? "Review proposed time"
                : item.kind === "attendance-needed"
                  ? "Record attendance"
                  : item.kind === "prep-missing"
                    ? "Share preparation"
                    : item.kind === "review-open"
                      ? "Write a review"
                      : item.kind === "followup-update"
                        ? "Read follow-up"
                        : tab === "chat"
                          ? "Read message"
                          : tab === "terms"
                            ? "Review agreement"
                            : tab === "schedule"
                              ? "View schedule"
                              : tab === "milestones"
                                ? "View milestones"
                                : tab === "notes"
                                  ? "Read notes"
                                  : undefined;
      return {
        label:
          item.kind === "review-release" ||
          (item.review && room.status === "reviewed")
            ? "Read feedback"
            : item.kind === "review"
              ? "Write a review"
              : item.kind === "followup-due"
                ? "Add your follow-up"
                : sectionLabel ||
                  (room.type === "mentorship" ? "Open room" : "Open Deal Room"),
        context: partner
          ? `With ${partner.name}`
          : room.engagementType || "Collaboration",
        command: {
          action: "open-room",
          id: room.id,
          tab,
          review: reviewLink,
        },
      };
    }
    return {
      label: "View rooms",
      context: "This room is no longer available.",
      command: { page: "rooms" },
    };
  }
  if (item.matchId) {
    const person = people.find((p) => p.id === item.matchId);
    // An older match update for someone you now work with opens that room.
    const room = openRoomWith(state.rooms, state.role, item.matchId);
    if (room)
      return {
        label: room.type === "mentorship" ? "Open room" : "Open Deal Room",
        context: person ? `With ${person.name}` : "Collaboration",
        command: { action: "open-room", id: room.id },
      };
    return person
      ? {
          label: "View match",
          context: person.sector || person.kind,
          command: { action: "match-detail", id: item.matchId },
        }
      : {
          label: "Browse matches",
          context: "This profile is no longer available in Matches.",
          command: { page: "discover" },
        };
  }
  return {};
}
const openRoomWith = (rooms, role, partnerId) =>
  Object.values(rooms || {}).find(
    (room) =>
      room.role === role &&
      room.partnerId === partnerId &&
      !terminalStatuses.includes(room.status),
  );
const counted = (count, one, many) => `${count} ${count === 1 ? one : many}`;
// The digest for one period: match updates as people, newest-best first, and
// the rest as activity. People you already have an open room with are left
// out, as Suggested leaves them out. Match updates come from 70%+ profile fits
// and from match alerts, and the summary names which, so a lower suggestion
// missing here isn't a surprise.
export function digestContent(items, { people, rooms, role, now, span }) {
  const recent = items.filter(
    (item) => !item.muted && now - Date.parse(item.timestamp) <= span,
  );
  const seen = new Set();
  const matches = recent
    .filter((item) => item.kind === "match")
    .map((item) => people.find((person) => person.id === item.matchId))
    .filter(
      (person) =>
        person &&
        !openRoomWith(rooms, role, person.id) &&
        !seen.has(person.id) &&
        seen.add(person.id),
    )
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const strong = matches.filter((person) => person.score >= 70).length;
  const alerts = matches.length - strong;
  // Items that need a reply stay in "Needs you" and are never digested.
  const activity = recent.filter(
    (item) => item.kind !== "match" && item.category !== "action",
  );
  const summary = [
    strong && `${counted(strong, "strong match", "strong matches")} (70%+ fit)`,
    alerts && counted(alerts, "match alert", "match alerts"),
    activity.length &&
      counted(activity.length, "collaboration update", "collaboration updates"),
  ].filter(Boolean);
  return { matches, activity, summary };
}
export function relativeTime(timestamp, now = Date.now()) {
  const time = Date.parse(timestamp);
  if (!Number.isFinite(time)) return "Time unavailable";
  const elapsed = now - time;
  if (Math.abs(elapsed) < 60000) return "Just now";
  const [unit, divisor] =
    Math.abs(elapsed) < 3600000
      ? ["minute", 60000]
      : Math.abs(elapsed) < 86400000
        ? ["hour", 3600000]
        : ["day", 86400000];
  return new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(
    -Math.sign(elapsed) * Math.floor(Math.abs(elapsed) / divisor),
    unit,
  );
}
export function groupNotifications(items, now = Date.now()) {
  const dayKey = (date) =>
    `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  const today = new Date(now);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const groups = new Map([
    ["Today", []],
    ["Yesterday", []],
    ["Earlier", []],
    ["Date unavailable", []],
  ]);
  for (const item of [...items].sort(
    (a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0),
  )) {
    const date = new Date(Date.parse(item.timestamp));
    const group = !Number.isFinite(date.getTime())
      ? "Date unavailable"
      : dayKey(date) === dayKey(today)
        ? "Today"
        : dayKey(date) === dayKey(yesterday)
          ? "Yesterday"
          : "Earlier";
    groups.get(group).push(item);
  }
  return [...groups].filter(([, values]) => values.length);
}
