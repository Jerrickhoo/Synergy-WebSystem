import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useApp } from "../state/AppContext.jsx";
import {
  connectGoogle,
  disconnectGoogle,
  googleConnected,
  syncGoogleCalendar,
  syncGoogleTasks,
} from "../data/google-sync.js";
import { googleSyncPlan } from "../data/google-sync-plan.js";
import { createGoogleAutoSync } from "../data/google-auto-sync.js";

const SyncContext = createContext(null);
const preferenceKey = (scope) => `synergy-google-auto:${scope}`;
const lastKey = (scope) => `synergy-google-sync:${scope}`;
const read = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const save = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Session still works without storage. */
  }
};

export function GoogleSyncProvider({ children }) {
  const { state, notify } = useApp();
  const scope = state.authenticated ? `${state.accountId}:${state.role}` : "";
  const clientId = state.integrations?.googleClientId || "";
  const engine = useRef(null);
  const [enabled, setEnabled] = useState(false);
  const [status, setStatus] = useState({ status: "disconnected" });
  const [, tick] = useState(0);
  const plan = scope
    ? googleSyncPlan(state, `${location.origin}${location.pathname}`)
    : null;
  const latest = useRef(plan);
  latest.current = plan;
  const signature = JSON.stringify(plan);

  useEffect(() => {
    disconnectGoogle({ revoke: false });
    setEnabled(Boolean(scope && read(preferenceKey(scope)) === "on"));
    setStatus({ status: "disconnected", last: scope && read(lastKey(scope)) });
    const controller = createGoogleAutoSync({
      connected: () => googleConnected(scope),
      sync: async ({ tasks, events }) => {
        const run = async () => {
          await syncGoogleTasks(tasks, { scope });
          await syncGoogleCalendar(events, new Date(), { scope });
        };
        if (navigator.locks)
          await navigator.locks.request("synergy-google-sync", run);
        else await run();
      },
      onChange: (next) => {
        if (next.last) save(lastKey(scope), next.last);
        setStatus((previous) => ({
          ...previous,
          ...next,
          error: next.error || "",
        }));
      },
    });
    engine.current = controller;
    if (latest.current) controller.update(latest.current);
    return () => {
      controller.dispose();
      disconnectGoogle({ revoke: false });
    };
  }, [scope]);

  useEffect(() => {
    const controller = engine.current;
    if (!controller) return;
    if (plan && !state.restoring && !state.connectionError)
      controller.update(plan);
    if (
      scope &&
      clientId &&
      enabled &&
      !state.restoring &&
      !state.connectionError
    )
      controller.start();
    else controller.pause();
  }, [
    scope,
    clientId,
    enabled,
    signature,
    state.restoring,
    state.connectionError,
  ]);

  useEffect(() => {
    const timer = setInterval(() => {
      tick((value) => value + 1);
      if (enabled && !googleConnected(scope))
        setStatus((previous) => ({ ...previous, status: "reconnect" }));
    }, 60000);
    const retry = () => engine.current?.retry();
    const preferenceChanged = (event) => {
      if (event.key === preferenceKey(scope))
        setEnabled(event.newValue === "on");
    };
    window.addEventListener("online", retry);
    window.addEventListener("storage", preferenceChanged);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", retry);
      window.removeEventListener("storage", preferenceChanged);
    };
  }, [enabled, scope]);

  const connect = async () => {
    const controller = engine.current;
    setStatus((previous) => ({ ...previous, status: "connecting", error: "" }));
    try {
      if (!googleConnected(scope)) await connectGoogle(clientId, scope);
      if (controller !== engine.current) return;
      save(preferenceKey(scope), "on");
      setEnabled(true);
      controller.update(latest.current);
      controller.start();
      controller.retry();
    } catch (error) {
      if (controller !== engine.current) return;
      setStatus((previous) => ({
        ...previous,
        status: "reconnect",
        error: error.message,
      }));
      notify(error.message, "error", "Couldn't connect Google");
    }
  };
  const pause = () => {
    save(preferenceKey(scope), "off");
    setEnabled(false);
    engine.current?.pause();
  };
  return (
    <SyncContext.Provider
      value={{
        ...status,
        enabled,
        configured: Boolean(clientId),
        connected: googleConnected(scope),
        connect,
        pause,
      }}
    >
      {children}
    </SyncContext.Provider>
  );
}

export const useGoogleSync = () => useContext(SyncContext);
