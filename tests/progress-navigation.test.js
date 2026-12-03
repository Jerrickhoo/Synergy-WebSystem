import test from "node:test";
import assert from "node:assert/strict";
import {
  progressNavigation,
  nextActionOutcome,
} from "../src/data/progress-navigation.js";
import { mentorTemplate, milestoneSet } from "../src/data/mentor-room.js";

test("Deal Room stages expose agreement first, then work and private review", () => {
  const room = {
    type: "exchange",
    status: "matched",
    terms: { draft: {}, locked: false },
    milestones: {},
    review: {},
  };
  const initial = progressNavigation(room);
  assert.equal(initial[1].available, true);
  assert.equal(initial[1].tab, "terms");
  assert.equal(initial[2].available, false);
  assert.match(initial[2].reason, /accept the agreement/);
  assert.equal(initial[4].available, false);
  room.status = "launched";
  const completed = progressNavigation(room);
  assert.equal(completed[4].available, true);
  assert.equal(completed[4].review, true);
});

test("mentorship stages allow the next required action without unlocking later stages", () => {
  const room = {
    type: "mentorship",
    template: mentorTemplate("single-session"),
    role: "mentor",
    status: "in-progress",
    terms: { draft: { format: "single-session" } },
    milestones: milestoneSet("single-session"),
    mentorship: {},
    review: {},
  };
  const stages = progressNavigation(room);
  const goal = stages.find((step) => step.target === "room-goal");
  assert.equal(goal.available, true);
  assert.equal(goal.tab, "overview");
  assert.equal(
    stages.find((step) => step.target === "room-schedule").available,
    false,
  );
  room.milestones.goal.me = room.milestones.goal.partner = true;
  assert.equal(
    progressNavigation(room).find((step) => step.target === "room-schedule")
      .available,
    true,
  );
  room.mentorship.reviewOpenedAt = "2031-01-01T00:00:00Z";
  assert.equal(
    progressNavigation(room).find((step) => step.review).available,
    true,
  );
});

test("next-action guidance explains results without asking waiting users to act", () => {
  assert.equal(nextActionOutcome({}, { mine: false, tab: "terms" }), null);
  assert.match(
    nextActionOutcome({}, { mine: true, target: "room-prep" }),
    /mentor will see/,
  );
  assert.match(
    nextActionOutcome({}, { mine: true, milestoneId: "proof" }),
    /both collaborators/,
  );
});

test("a cycle awaiting the other private review stays pending and navigates to the review form", () => {
  const room = {
    type: "mentorship",
    template: mentorTemplate("ongoing-advisory"),
    role: "founder",
    status: "in-progress",
    terms: { draft: { format: "ongoing-advisory" } },
    milestones: milestoneSet("ongoing-advisory"),
    mentorship: {},
    review: {},
    cycle: {
      phase: "review",
      confirmedAt: "2031-01-01",
      checkIns: 4,
      reviews: { founder: {} },
    },
  };
  room.milestones.progress.me = room.milestones.progress.partner = true;
  const steps = progressNavigation(room);
  const current = steps.find((step) => step.current);
  assert.equal(current.label, "Cycle review");
  assert.equal(current.done, false);
  assert.equal(current.target, "room-cycle");
  assert.equal(current.available, true);
  assert.equal(steps.find((step) => step.review).available, false);
});
