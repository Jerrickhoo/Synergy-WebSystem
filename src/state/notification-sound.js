let context;
const eventName = "synergy:notification-sound";
const key = (accountId) => `synergy-sound:${accountId}`;
export function soundEnabled(accountId) {
  try {
    return localStorage.getItem(key(accountId)) !== "off";
  } catch {
    return true;
  }
}
export function saveSound(accountId, enabled) {
  try {
    localStorage.setItem(key(accountId), enabled ? "on" : "off");
  } catch {
    /* Keep the in-memory choice through the event. */
  }
  window.dispatchEvent(
    new CustomEvent(eventName, { detail: { accountId, enabled } }),
  );
}
export { eventName as soundPreferenceEvent };
export async function unlockSound() {
  try {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return false;
    context ||= new Audio();
    if (context.state === "suspended") await context.resume();
    return context.state === "running";
  } catch {
    /* Notifications remain available without audio. */
    return false;
  }
}
export function playChime() {
  if (context?.state !== "running") return false;
  try {
    const start = context.currentTime;
    for (const [offset, frequency] of [
      [0, 660],
      [0.12, 880],
    ]) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0, start + offset);
      gain.gain.linearRampToValueAtTime(0.07, start + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + offset + 0.22);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start + offset);
      oscillator.stop(start + offset + 0.24);
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
      };
    }
    return true;
  } catch {
    return false;
  }
}

export function shouldChime(item, state, visible = true) {
  if (
    (item.read && (!item.digested || item.readByUser)) ||
    item.self ||
    item.muted ||
    !item.id
  )
    return false;
  const chat = item.tab === "chat" || item.kind === "message";
  if (
    chat &&
    visible &&
    ((state.page === "room-detail" &&
      state.activeRoomId === item.roomId &&
      state.roomTab === "chat") ||
      (state.floatingChatOpen && state.floatingChatRoomId === item.roomId))
  )
    return false;
  return (
    chat ||
    /^(Session prep|Preparation material) shared\.$/.test(item.text || "") ||
    [
      "request",
      "accepted",
      "declined",
      "returned",
      "referred",
      "check-in-time",
      "session-reminder",
      "session-started",
      "session-scheduled",
      "rescheduled",
      "cancelled",
      "prep-shared",
      "confirmation",
      "review",
      "review-open",
      "followup-due",
    ].includes(item.kind)
  );
}
