import { useEffect, useRef, useState } from "react";
import { useApp } from "../state/AppContext.jsx";
import Icon from "./Icon.jsx";
import Avatar from "./Avatar.jsx";
import { scheduleLabel } from "../data/selectors.js";
import {
  notificationDestination,
  notificationPopupContent,
  notificationType,
  relativeTime,
} from "../data/notifications.js";
import {
  soundEnabled,
  saveSound,
  soundPreferenceEvent,
  unlockSound,
  playChime,
  shouldChime,
} from "../state/notification-sound.js";

function TimedNotification({ children, onDismiss, leaving, onExited }) {
  const duration = 8000;
  const [remaining, setRemaining] = useState(duration);
  const hovered = useRef(false);
  const focused = useRef(false);
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  const exited = useRef(onExited);
  exited.current = onExited;
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(
      () => exited.current(),
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 260,
    );
    return () => clearTimeout(timer);
  }, [leaving]);
  useEffect(() => {
    let left = duration;
    let last = performance.now();
    const resetClock = () => {
      last = performance.now();
    };
    const timer = setInterval(() => {
      const now = performance.now();
      if (!document.hidden && !hovered.current && !focused.current) {
        left = Math.max(0, left - (now - last));
        setRemaining(left);
        if (!left) {
          clearInterval(timer);
          dismiss.current();
        }
      }
      last = now;
    }, 100);
    document.addEventListener("visibilitychange", resetClock);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resetClock);
    };
  }, []);
  return (
    <div
      className={`incoming-notification-slot${leaving ? " is-leaving" : ""}`}
      inert={leaving || undefined}
    >
      <div className="incoming-notification-clip">
        <section
          className="incoming-notification"
          onMouseEnter={() => {
            hovered.current = true;
          }}
          onMouseLeave={() => {
            hovered.current = false;
          }}
          onFocusCapture={() => {
            focused.current = true;
          }}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget))
              focused.current = false;
          }}
        >
          {children}
          <span className="visually-hidden">
            Dismisses automatically after 8 seconds. Pauses while hovered or
            focused.
          </span>
          <div className="incoming-notification-timer" aria-hidden="true">
            <span style={{ transform: `scaleX(${remaining / duration})` }} />
          </div>
        </section>
      </div>
    </div>
  );
}

export default function NotificationSound() {
  const { state, model, onAction } = useApp();
  const [popups, setPopups] = useState([]);
  const memory = useRef({ scope: null, seen: new Set() });
  const enabled = useRef(true);
  const pending = useRef(false);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    enabled.current = soundEnabled(state.accountId);
    const changed = (event) => {
      if (event.detail.accountId === state.accountId) {
        enabled.current = event.detail.enabled;
        if (!enabled.current) {
          pending.current = false;
          setBlocked(false);
        }
      }
    };
    const storage = () => {
      enabled.current = soundEnabled(state.accountId);
    };
    window.addEventListener(soundPreferenceEvent, changed);
    window.addEventListener("storage", storage);
    const activate = async () => {
      const ready = await unlockSound();
      if (ready && enabled.current && pending.current) {
        pending.current = false;
        playChime();
      }
      if (ready) setBlocked(false);
    };
    window.addEventListener("pointerdown", activate);
    window.addEventListener("keydown", activate);
    return () => {
      window.removeEventListener(soundPreferenceEvent, changed);
      window.removeEventListener("storage", storage);
      window.removeEventListener("pointerdown", activate);
      window.removeEventListener("keydown", activate);
    };
  }, [state.accountId]);
  useEffect(() => {
    const scope = state.authenticated
      ? `${state.accountId}:${state.role}`
      : null;
    const items = state.notifications || [];
    if (!scope || memory.current.scope !== scope) {
      memory.current = { scope, seen: new Set(items.map((item) => item.id)) };
      pending.current = false;
      setBlocked(false);
      setPopups([]);
      return;
    }
    const fresh = items.filter((item) => !memory.current.seen.has(item.id));
    for (const item of fresh) memory.current.seen.add(item.id);
    const incoming = fresh.filter((item) =>
      shouldChime(item, state, document.visibilityState === "visible"),
    );
    const validIds = new Set(items.map((item) => item.id));
    setPopups((previous) =>
      [
        ...previous.filter(
          (item) =>
            !["session-started", "session-reminder"].includes(item.kind) ||
            validIds.has(item.id),
        ),
        ...incoming.toReversed(),
      ].sort(
        (a, b) =>
          (b.kind === "session-started") - (a.kind === "session-started"),
      ),
    );
    if (enabled.current && incoming.length) {
      if (!playChime()) {
        pending.current = true;
        setBlocked(true);
      }
    }
  }, [
    state.notifications,
    state.authenticated,
    state.accountId,
    state.role,
    state.page,
    state.activeRoomId,
    state.roomTab,
    state.floatingChatOpen,
    state.floatingChatRoomId,
  ]);
  return (
    <>
      {popups.length > 0 && (
        <aside
          className="incoming-notifications"
          aria-label="Incoming notifications"
        >
          {popups.slice(0, 3).map((item) => {
            const destination = notificationDestination(
              item,
              state,
              model.rolePeople(),
            );
            const identity = notificationPopupContent(
              item,
              state,
              model.rolePeople(),
            );
            const room = state.rooms[item.roomId];
            const partner = model
              .rolePeople()
              .find((person) => person.id === room?.partnerId);
            const message = notificationType(item) === "messages";
            const dismiss = () =>
              setPopups((previous) =>
                previous.map((notice) =>
                  notice.id === item.id ? { ...notice, leaving: true } : notice,
                ),
              );
            const remove = () =>
              setPopups((previous) =>
                previous.filter((notice) => notice.id !== item.id),
              );
            return (
              <TimedNotification
                key={item.id}
                onDismiss={dismiss}
                leaving={Boolean(item.leaving)}
                onExited={remove}
              >
                <div className="notification-app-line">
                  <span className="notification-app-dot" />
                  Synergy<span>· {message ? "Message" : "Update"}</span>
                  <time dateTime={item.timestamp}>
                    {relativeTime(item.timestamp)}
                  </time>
                </div>
                <div className="notification-card-body" role="status">
                  <div className="notification-card-avatar">
                    {partner ? (
                      <Avatar
                        name={partner.name}
                        image={partner.image}
                        identity={partner.accountId || partner.id}
                        size={40}
                      />
                    ) : (
                      <span className="notification-event-icon">
                        <Icon name={message ? "chat" : "bell"} />
                      </span>
                    )}
                  </div>
                  <div className="notification-card-copy">
                    <strong>{identity.title}</strong>
                    {identity.room && (
                      <p className="notification-room-context">
                        In {identity.room}
                      </p>
                    )}
                    <p
                      className={
                        message ? "notification-message-preview" : undefined
                      }
                    >
                      {identity.body}
                    </p>
                    {item.sessionAt && (
                      <p className="field-help">
                        {scheduleLabel(item.sessionAt, { showZone: true })}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className="icon-btn incoming-notification-close"
                  aria-label="Dismiss incoming notification"
                  onClick={dismiss}
                >
                  <Icon name="close" />
                </button>
                {destination.command && (
                  <button
                    type="button"
                    className="notification-open-action"
                    disabled={state.busy}
                    onClick={async () => {
                      const success = await onAction(destination.command);
                      if (success === false) return;
                      dismiss();
                      if (!item.readByUser)
                        onAction({ action: "read-notifications", id: item.id });
                    }}
                  >
                    {message ? "Open chat" : destination.label}
                    <Icon name="arrow" />
                  </button>
                )}
              </TimedNotification>
            );
          })}
        </aside>
      )}
      {blocked && enabled.current ? (
        <button
          type="button"
          className="btn small notification-audio-prompt"
          onClick={async () => {
            if (await unlockSound()) {
              if (pending.current) playChime();
              pending.current = false;
              setBlocked(false);
            }
          }}
        >
          Enable notification audio
        </button>
      ) : null}
    </>
  );
}

export function NotificationSoundSettings() {
  const { state } = useApp();
  const [enabled, setEnabled] = useState(() => soundEnabled(state.accountId));
  return (
    <div className="field">
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => {
            const next = event.target.checked;
            setEnabled(next);
            saveSound(state.accountId, next);
            if (next) unlockSound();
          }}
        />{" "}
        Notification sounds
      </label>
      <p className="field-help">
        Chime for new messages, requests and session updates. Saved
        automatically for this account in this browser. Your open conversation
        stays quiet.
      </p>
      <button
        type="button"
        className="btn small"
        disabled={!enabled}
        onClick={async () => {
          if (await unlockSound()) playChime();
        }}
      >
        Test sound
      </button>
    </div>
  );
}
