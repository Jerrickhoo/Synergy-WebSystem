import { isMentorRoom, stageMarks } from "./mentor-room.js";
import { dealStageLabels, roomStep } from "./room-progress.js";
import { roomNextAction } from "./selectors.js";

export function progressNavigation(room) {
  const next = roomNextAction(room);
  if (!isMentorRoom(room)) {
    const current = (roomStep(room)?.number || 1) - 1;
    return dealStageLabels(room).map((label, index) => ({
      label,
      done: index < current || room.status === "reviewed",
      current: index === current,
      tab:
        index < 1 || index === 3
          ? "overview"
          : index === 1
            ? "terms"
            : "milestones",
      review: index === 4,
      available:
        index <= current ||
        index === 1 ||
        (index === 4 && room.status === "launched"),
      reason:
        index === 2
          ? "Both collaborators must accept the agreement before starting work."
          : index === 4
            ? "Complete the required milestones to open private reviews."
            : "Complete the earlier stages first. Your next action is shown below.",
    }));
  }
  return stageMarks(room).map((stage) => {
    const label = stage.label.toLowerCase();
    const review = label === "reviewed";
    const schedule = /session held|check-ins|booked/.test(label);
    const target = label.includes("goal")
      ? "room-goal"
      : label.includes("follow-up")
        ? "room-followup"
        : label.includes("progress") || label === "cycle review"
          ? "room-cycle"
          : schedule
            ? "room-schedule"
            : undefined;
    const actionable =
      target &&
      (next.target === target || (schedule && next.tab === "schedule"));
    return {
      ...stage,
      review,
      tab: schedule ? "schedule" : "overview",
      target,
      available:
        stage.done ||
        stage.current ||
        Boolean(actionable) ||
        (label === "delivered" && /deliver-/.test(next.kind || "")) ||
        (review && Boolean(next.review)),
      reason: review
        ? "Complete the mentoring and follow-up steps to open private reviews."
        : `This stage is not ready yet. ${next.text}.`,
    };
  });
}

export function nextActionOutcome(room, next) {
  if (next.done || !next.mine) return null;
  if (next.review)
    return "Your feedback stays private until reviews are released.";
  if (next.pay) return "The mentorship can proceed once payment is confirmed.";
  if (next.target === "room-prep")
    return "Your mentor will see the preparation you share.";
  if (next.kind === "goal")
    return "Confirming the goal lets you plan the session together.";
  if (next.tab === "terms")
    return "Both collaborators must accept the same agreement before work begins.";
  if (next.milestoneId)
    return "The milestone is completed once both collaborators confirm it.";
  if (next.kind === "check-in")
    return "The proposed time needs the other participant’s confirmation before check-ins are booked.";
  return null;
}

export function nextActionOwner(next, partnerName = "your collaborator") {
  if (next.done) return "No further action required";
  if (next.upNext) return "Scheduled for both participants";
  if (next.mine) return "Action owner: You";
  return /waiting for|waiting on/i.test(next.text || "")
    ? `Waiting on: ${partnerName}`
    : "No action needed right now";
}
