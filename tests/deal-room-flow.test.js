import test from "node:test";
import assert from "node:assert/strict";
import {
  dealMilestoneState,
  nextDealDeadline,
} from "../src/data/room-progress.js";
import { createInitialState } from "../src/data/model.js";
import { transition } from "../src/state/transitions.js";
import { applyRoute } from "../src/state/routes.js";

test("Deal Rooms open on Overview while explicit notification destinations remain intact", () => {
  const state = createInitialState();
  state.authenticated = true;
  state.rooms.r = { id: "r", role: "founder", type: "exchange" };
  transition(state, { action: "open-room", id: "r" });
  assert.equal(state.roomTab, "overview");
  transition(state, { action: "open-room", id: "r", tab: "chat" });
  assert.equal(state.roomTab, "chat");
  applyRoute(state, { page: "room-detail", id: "r" });
  assert.equal(state.roomTab, "overview");
  applyRoute(state, { page: "room-detail", id: "r", tab: "tasks" });
  assert.equal(state.roomTab, "tasks");
});

test("milestone status reflects actual work, confirmations and blocking states", () => {
  assert.equal(dealMilestoneState({}), "Not started");
  assert.equal(dealMilestoneState({}, [{ status: "doing" }]), "In progress");
  assert.equal(dealMilestoneState({ attachment: "Proof" }), "In progress");
  assert.equal(
    dealMilestoneState({ me: true }),
    "Awaiting partner confirmation",
  );
  assert.equal(
    dealMilestoneState({ partner: true }),
    "Needs your confirmation",
  );
  assert.equal(dealMilestoneState({ me: true, partner: true }), "Completed");
  assert.equal(dealMilestoneState({ me: true, disputed: true }), "Disputed");
});

test("both mentorship participants start on Overview and retain explicit schedule links", () => {
  for (const role of ["founder", "mentor"]) {
    const state = createInitialState();
    state.authenticated = true;
    state.role = role;
    state.rooms.r = { id: "r", role, type: "mentorship" };
    transition(state, { action: "open-room", id: "r" });
    assert.equal(state.roomTab, "overview");
    applyRoute(state, { page: "room-detail", id: "r", tab: "schedule" });
    assert.equal(state.roomTab, "schedule");
  }
});

test("Overview prioritizes the earliest unfinished deadline and clears it on completion", () => {
  const room = {
    status: "in-progress",
    milestones: {
      finished: {
        title: "Done",
        dueDate: "2030-01-01",
        me: true,
        partner: true,
      },
      later: { title: "Later", dueDate: "2030-01-04" },
      earlier: { title: "Earlier", dueDate: "2030-01-02" },
    },
  };
  assert.equal(nextDealDeadline(room).id, "earlier");
  room.status = "launched";
  assert.equal(nextDealDeadline(room), null);
});
