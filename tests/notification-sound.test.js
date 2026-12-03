import test from "node:test";
import assert from "node:assert/strict";
import { shouldChime } from "../src/state/notification-sound.js";

test("sounds exclude read, self, muted and the visible active conversation", () => {
  const state = { page: "room-detail", activeRoomId: "r", roomTab: "chat" };
  const message = { id: "new", roomId: "r", tab: "chat" };
  assert.equal(shouldChime(message, state), false);
  assert.equal(shouldChime(message, state, false), true);
  assert.equal(
    shouldChime(message, {
      page: "home",
      floatingChatOpen: true,
      floatingChatRoomId: "r",
    }),
    false,
  );
  assert.equal(
    shouldChime(message, {
      page: "home",
      floatingChatOpen: false,
      floatingChatRoomId: "r",
    }),
    true,
  );
  assert.equal(shouldChime({ ...message, roomId: "other" }, state), true);
  for (const field of ["read", "self", "muted"])
    assert.equal(
      shouldChime({ ...message, roomId: "other", [field]: true }, state),
      false,
    );
  for (const kind of [
    "request",
    "session-reminder",
    "prep-shared",
    "check-in-time",
  ])
    assert.equal(shouldChime({ id: kind, kind }, state), true);
  assert.equal(shouldChime({ id: "match", kind: "match" }, state), false);
  const prep = {
    id: "prep",
    kind: "prep-shared",
    read: true,
    digested: true,
    readByUser: false,
  };
  assert.equal(shouldChime(prep, state), true);
  assert.equal(shouldChime({ ...prep, readByUser: true }, state), false);
  assert.equal(
    shouldChime(
      { ...prep, kind: "mentoring", text: "Session prep shared." },
      state,
    ),
    true,
  );
});
