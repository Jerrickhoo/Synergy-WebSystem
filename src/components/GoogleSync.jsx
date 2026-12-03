import Icon from "./Icon.jsx";
import { preloadGoogle } from "../data/google-sync.js";
import { useGoogleSync } from "./GoogleSyncProvider.jsx";

export default function GoogleSync() {
  const sync = useGoogleSync();
  const connecting = sync.status === "connecting";
  const active = sync.enabled && sync.connected;
  const last =
    sync.last &&
    new Date(sync.last).toLocaleString(undefined, {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    });
  const message = !sync.configured
    ? "Google Calendar and Tasks aren't configured on this server."
    : sync.status === "syncing"
      ? "Syncing tasks and calendar changes..."
      : sync.error
        ? sync.error
        : active
          ? `Auto-sync on${last ? ` · Last synced ${last}` : ""}`
          : sync.enabled
            ? "Reconnect Google to resume automatic sync."
            : sync.connected
              ? "Automatic sync is paused."
              : "Connect once to automatically sync new tasks and scheduled events.";
  return (
    <div className="google-sync">
      <button
        className="btn small google-sync-button"
        disabled={!sync.configured || connecting}
        aria-describedby="google-sync-status"
        onPointerEnter={
          sync.configured && !sync.connected ? preloadGoogle : undefined
        }
        onFocus={sync.configured && !sync.connected ? preloadGoogle : undefined}
        onClick={active ? sync.pause : sync.connect}
      >
        <Icon name="sync" />
        {!sync.configured
          ? "Google sync unavailable"
          : connecting
            ? "Connecting..."
            : active
              ? "Pause auto-sync"
              : sync.connected
                ? "Resume auto-sync"
                : sync.enabled
                  ? "Reconnect Google"
                  : "Connect Google"}
      </button>
      {active && sync.status === "error" && (
        <button className="link-btn" onClick={sync.connect}>
          Retry Google sync
        </button>
      )}
      <span
        id="google-sync-status"
        className="google-sync-status"
        role="status"
      >
        {message}
      </span>
    </div>
  );
}
