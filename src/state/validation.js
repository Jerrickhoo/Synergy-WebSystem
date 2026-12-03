import { profileKeys, scheduleInstant } from "../data/selectors.js";
import { weeklySchedules, zonedDateKey } from "../data/planning.js";
import { normalizeProfile, profileEntries } from "../data/profile-content.js";

export const stages = ["idea", "pre-seed", "seed", "growth"];
export const cleanValues = (values) =>
  Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      String(value ?? "").trim(),
    ]),
  );
const labels = {
  bio: "About me",
  offer: "What I offer",
  need: "What I need",
  industry: "Industry",
  stage: "Stage",
  teamSize: "Team size",
  expertise: "Expertise areas",
  availability: "Availability",
  startups: "Startups I want to help",
  goal: "Shared goal",
  scope: "Scope and deliverables",
  timeline: "Timeline",
  commitment: "Commitment",
  compensation: "Exchange",
  attachment: "Evidence description",
  firstName: "First name",
  lastName: "Last name",
  name: "Your name",
  story: "Your story",
};
// A founder's Edit profile names these fields after the startup.
const founderLabels = {
  bio: "Description",
  need: "What your startup needs",
  offer: "What your startup can offer",
};
export function requiredFields(values, keys, names = {}) {
  return Object.fromEntries(
    keys
      .filter((key) => !String(values[key] || "").trim())
      .map((key) => [key, `${names[key] || labels[key] || key} is required.`]),
  );
}
export function validateProfile(profile, role) {
  profile = normalizeProfile(profile);
  const errors = requiredFields(
    profile,
    profileKeys(role),
    role === "founder" ? founderLabels : {},
  );
  if (String(profile.pastExperience || "").length > 2000)
    errors.pastExperience =
      "Keep past experience to 2,000 characters or fewer.";
  if (
    profile.audienceSize &&
    (!/^\d+$/.test(profile.audienceSize) ||
      !Number.isSafeInteger(Number(profile.audienceSize)))
  )
    errors.audienceSize = "Audience size must be a non-negative whole number.";
  if (
    profile.engagementPreference &&
    !["one-off", "ongoing", "either"].includes(profile.engagementPreference)
  )
    errors.engagementPreference = "Choose a valid engagement preference.";
  // Something you need can't also be something you offer.
  const offered = new Set(
    profileEntries(profile.offerTags).map((tag) => tag.toLowerCase()),
  );
  const both = profileEntries(profile.needTags).filter((tag) =>
    offered.has(tag.toLowerCase()),
  );
  if (both.length && !errors.offer)
    errors.offer = `${both.join(", ")} can't be both something you need and something you offer. Remove it from one of them.`;
  if (role === "founder") {
    if (!stages.includes(profile.stage)) errors.stage = "Choose a valid stage.";
    if (
      !/^\d+$/.test(String(profile.teamSize)) ||
      Number(profile.teamSize) < 1 ||
      !Number.isSafeInteger(Number(profile.teamSize))
    )
      errors.teamSize = "Team size must be a positive whole number.";
  }
  return errors;
}
export function validateTerms(values) {
  const errors = requiredFields(values, [
    "goal",
    "scope",
    "timeline",
    "commitment",
    "compensation",
  ]);
  // A timeline picked as dates ("2026-12-01 to 2026-12-14") needs both
  // ends, in order. Older terms written as text are left as they are.
  const [start = "", end = ""] = String(values.timeline || "")
    .split(" to ")
    .map((part) => part.trim());
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (!errors.timeline && (day.test(start) || day.test(end))) {
    if (!day.test(start) || !day.test(end))
      errors.timeline = "Choose both a start and an end date.";
    else if (end < start)
      errors.timeline = "The timeline must end on or after its start date.";
  }
  return errors;
}
export function validateCredentials(values, signup = false) {
  const errors = signup
    ? requiredFields(values, ["firstName", "lastName"])
    : {};
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email || ""))
    errors.email = "Enter a valid email address.";
  if (String(values.password || "").trim().length < (signup ? 8 : 4))
    errors.password = `Use at least ${signup ? 8 : 4} characters for your password.`;
  if (typeof values.password !== "string" || values.password.length > 1024)
    errors.password = "Use a password with at most 1,024 characters.";
  if (String(values.email || "").length > 254)
    errors.email = "Enter a valid email address.";
  return errors;
}
export function validateSchedule(values, now = new Date()) {
  const count = Number(
    values.count === undefined || values.count === "" ? 1 : values.count,
  );
  if (!Number.isInteger(count) || count < 1 || count > 12)
    return { count: "Schedule between 1 and 12 weekly sessions." };
  if (
    values.durationMinutes !== undefined &&
    values.durationMinutes !== "" &&
    ![15, 30, 45, 60, 90, 120].includes(Number(values.durationMinutes))
  )
    return {
      durationMinutes:
        "Choose a session duration of 15, 30, 45, 60, 90 or 120 minutes.",
    };
  const validDate =
    /^\d{4}-\d{2}-\d{2}$/.test(values.date || "") &&
    !Number.isNaN(Date.parse(`${values.date}T00:00`)) &&
    new Date(`${values.date}T00:00`).getDate() ===
      Number(values.date.slice(-2));
  const validTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(values.time || "");
  if (!validDate) return { date: "Enter a valid session date." };
  if (!validTime) return { time: "Enter a valid session time." };
  const instant = scheduleInstant(values);
  if (Number.isNaN(instant.getTime()))
    return {
      time: "Choose a valid local session time and timezone. Clock-change gaps cannot be scheduled.",
    };
  if (
    weeklySchedules(values, count).some((schedule) =>
      Number.isNaN(scheduleInstant(schedule).getTime()),
    )
  )
    return {
      time: "A weekly session falls in a clock-change gap. Choose another starting time.",
    };
  if (instant <= now) {
    const today = zonedDateKey(
      now,
      values.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
    return values.date < today
      ? { date: "Choose today or a future date." }
      : { time: "Choose a future time." };
  }
  return {};
}
// A meeting is one session with an optional note for the collaborator.
export function validateMeeting(values, now = new Date()) {
  const errors = validateSchedule({ ...values, count: 1 }, now);
  if (Object.keys(errors).length) return errors;
  if (String(values.note || "").length > 500)
    return { note: "Keep the note to 500 characters or fewer." };
  return {};
}
