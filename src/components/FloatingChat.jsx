import { useEffect, useRef, useState } from "react";
import { useApp } from "../state/AppContext.jsx";
import ChatPanel from "./ChatPanel.jsx";
import Avatar from "./Avatar.jsx";
import Icon from "./Icon.jsx";
import { relativeTime, conversationLabel } from "../data/notifications.js";

export default function FloatingChat() {
  const { state, model, onAction } = useApp();
  const [drafts, setDrafts] = useState({});
  const [visible, setVisible] = useState(() => !document.hidden);
  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  const root = useRef(null);
  const launcher = useRef(null);
  const open = Boolean(state.floatingChatOpen);
  const people = model.allPeople();
  const rooms = Object.values(state.rooms)
    .filter(
      (room) =>
        room.role === state.role &&
        !["reviewed", "cancelled", "launched"].includes(room.status),
    )
    .sort(
      (a, b) =>
        Date.parse(
          b.messages.at(-1)?.timestamp || b.updatedAt || b.createdAt || 0,
        ) -
        Date.parse(
          a.messages.at(-1)?.timestamp || a.updatedAt || a.createdAt || 0,
        ),
    );
  const selected = rooms.find((room) => room.id === state.floatingChatRoomId);
  const unread = (state.notifications || []).filter(
    (item) =>
      !item.self &&
      !item.muted &&
      !item.read &&
      (item.tab === "chat" || item.kind === "message"),
  );
  const show = (id = null) =>
    onAction({ action: "floating-chat", open: true, id });
  const minimize = () => {
    onAction({ action: "floating-chat", open: false, id: selected?.id });
    const mobile = matchMedia("(max-width: 760px)").matches;
    (mobile
      ? document.querySelector(".mobile-conversations")
      : launcher.current
    )?.focus();
  };
  useEffect(() => {
    if (open)
      root.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [open, selected?.id]);
  useEffect(() => {
    if (!open || !selected || state.busy || !visible) return;
    const ids = unread
      .filter((item) => item.roomId === selected.id)
      .map((item) => item.id);
    if (ids.length) onAction({ action: "read-notifications", ids });
  }, [open, selected?.id, state.notifications, state.busy, visible]);
  if (!state.authenticated) return null;
  return (
    <>
      {open && (
        <section
          id="floating-chat-panel"
          className="floating-chat-panel"
          ref={root}
          role="region"
          aria-label="Conversations"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              minimize();
            }
          }}
        >
          <header className="floating-chat-header">
            {selected && (
              <button
                type="button"
                className="icon-btn"
                aria-label="Back to conversations"
                onClick={() => show()}
              >
                <Icon name="back" />
              </button>
            )}
            <h2>
              {selected
                ? people.find((person) => person.id === selected.partnerId)
                    ?.name || "Collaborator"
                : "Conversations"}
            </h2>
            <button
              type="button"
              className="icon-btn"
              aria-label="Minimize conversations"
              onClick={minimize}
            >
              <Icon name="close" />
            </button>
          </header>
          {selected ? (
            <>
              <p className="floating-chat-room-context">
                {conversationLabel(selected)}
              </p>
              <button
                type="button"
                className="link-btn floating-chat-room"
                onClick={() => {
                  onAction({
                    action: "open-room",
                    id: selected.id,
                    tab: "chat",
                  });
                  minimize();
                }}
              >
                Open room <Icon name="arrow" />
              </button>
              <ChatPanel
                key={`${state.role}:${selected.id}`}
                room={selected}
                floating
                draft={drafts[selected.id] || ""}
                onDraftChange={(value) =>
                  setDrafts((previous) => ({
                    ...previous,
                    [selected.id]: value,
                  }))
                }
              />
            </>
          ) : (
            <div className="floating-chat-list">
              {!rooms.length && (
                <p>
                  No ongoing conversations yet. Accept a request to start a room
                  chat.
                </p>
              )}
              {rooms.map((room) => {
                const partner = people.find(
                  (person) => person.id === room.partnerId,
                );
                const last = room.messages.at(-1);
                const count = unread.filter(
                  (item) => item.roomId === room.id,
                ).length;
                return (
                  <button
                    type="button"
                    className="floating-chat-conversation"
                    key={room.id}
                    onClick={() => show(room.id)}
                  >
                    <Avatar
                      name={partner?.name || "Collaborator"}
                      image={partner?.image}
                      identity={room.partnerId}
                    />
                    <span>
                      <strong>{partner?.name || "Collaborator"}</strong>
                      <small className="floating-chat-room-name">
                        {conversationLabel(room)}
                      </small>
                      <span className="floating-chat-preview">
                        {last
                          ? `${last.who === "me" ? "You" : last.name || partner?.name || "Collaborator"}: ${last.text || ""}`
                              .replace(/\s+/g, " ")
                              .trim()
                          : "Start a conversation"}
                      </span>
                      {last?.timestamp && (
                        <small>{relativeTime(last.timestamp)}</small>
                      )}
                    </span>
                    {count > 0 && (
                      <span
                        className="floating-chat-count"
                        aria-label={`${count} unread messages`}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}
      <button
        ref={launcher}
        type="button"
        className="floating-chat-launcher"
        aria-label={`Conversations${unread.length ? `, ${unread.length} unread` : ""}`}
        aria-expanded={open}
        aria-controls="floating-chat-panel"
        onClick={() => (open ? minimize() : show(state.floatingChatRoomId))}
      >
        <Icon name="chat" />
        {!open && unread.length > 0 && (
          <span className="floating-chat-count">{unread.length}</span>
        )}
      </button>
    </>
  );
}
