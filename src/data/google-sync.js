// Google Calendar and Google Tasks, straight from the browser. The person
// signs in to Google in a pop-up (Google Identity Services) and grants
// access; the access token stays in this tab's memory and is never sent to
// Synergy's server. Each sync is idempotent: Synergy's own tasks and events
// carry the Synergy id, so a second sync updates them instead of adding
// copies, ticks off tasks that are done and removes upcoming events that no
// longer exist. A task the person ticks off in Google stays ticked off.
import { localDateKey } from "./planning.js";

const scriptUrl = "https://accounts.google.com/gsi/client";
const api = "https://www.googleapis.com";
export const googleScopes = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/tasks",
];
const taskListTitle = "Synergy";
const dayMs = 86400000;

let loading = null;
let token = null;
let connectionVersion = 0;

function loadScript() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  loading ||= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = scriptUrl;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(
        new Error(
          "Couldn't reach Google. Check your connection and try again.",
        ),
      );
    };
    document.head.append(script);
  });
  return loading;
}

// Loads Google sign-in as soon as the person shows intent (hover or focus
// on the button), so the consent pop-up opens straight from their click and
// pop-up blockers let it through.
export const preloadGoogle = () => loadScript().catch(() => {});

export const googleConnected = (scope) =>
  Boolean(
    token && token.expiresAt > Date.now() && (!scope || token.scope === scope),
  );

// Opens Google's consent pop-up, or reuses a grant this browser already
// gave without showing it again.
export async function connectGoogle(clientId, scope) {
  const version = ++connectionVersion;
  if (!clientId)
    throw new Error(
      "Google Calendar and Tasks aren't set up on this server yet.",
    );
  await loadScript();
  const oauth = window.google.accounts.oauth2;
  return new Promise((resolve, reject) => {
    const client = oauth.initTokenClient({
      client_id: clientId,
      scope: googleScopes.join(" "),
      callback: (response) => {
        if (version !== connectionVersion)
          return reject(
            new Error("The active account changed. Connect Google again."),
          );
        if (response.error)
          return reject(
            new Error(
              response.error === "access_denied"
                ? "Google access wasn't granted, so nothing was synced."
                : response.error_description ||
                    "Google didn't grant access. Try again.",
            ),
          );
        if (!oauth.hasGrantedAllScopes(response, ...googleScopes))
          return reject(
            new Error(
              "Allow both Google Calendar and Google Tasks to sync your work.",
            ),
          );
        token = {
          scope,
          value: response.access_token,
          expiresAt:
            Date.now() + (Number(response.expires_in) || 3600) * 1000 - 60000,
        };
        resolve();
      },
      error_callback: (error) =>
        reject(
          new Error(
            error?.type === "popup_closed"
              ? "The Google window closed before access was granted."
              : "Couldn't open Google sign-in. Allow pop-ups for this site and try again.",
          ),
        ),
    });
    client.requestAccessToken({ prompt: "" });
  });
}

export function disconnectGoogle({ revoke = true } = {}) {
  connectionVersion += 1;
  if (token && revoke) window.google?.accounts?.oauth2?.revoke?.(token.value);
  token = null;
}

async function call(
  path,
  { method = "GET", body, query, session = token } = {},
) {
  if (!session || token !== session || !googleConnected())
    throw new Error(
      "Your Google sign-in expired. Reconnect Google to resume automatic sync.",
    );
  const url = new URL(path, api);
  for (const [key, value] of Object.entries(query || {}))
    if (value !== undefined && value !== "")
      url.searchParams.set(key, String(value));
  const response = await fetch(url, {
    method,
    signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: `Bearer ${session.value}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 401) {
    if (token === session) token = null;
    throw new Error(
      "Your Google sign-in expired. Reconnect Google to resume automatic sync.",
    );
  }
  if (!response.ok) {
    const detail = await response.json().catch(() => null);
    throw new Error(
      detail?.error?.message
        ? `Google said: ${detail.error.message}`
        : `Google couldn't complete the sync (${response.status}).`,
    );
  }
  return response.status === 204 ? null : response.json();
}

async function pages(path, query, session = token) {
  const items = [];
  let pageToken;
  do {
    const page = await call(path, { query: { ...query, pageToken }, session });
    items.push(...(page?.items || []));
    pageToken = page?.nextPageToken;
  } while (pageToken);
  return items;
}

const nextDay = (key) => {
  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day) + dayMs);
  return date.toISOString().slice(0, 10);
};
const idLine = (id) => `synergy-id: ${id}`;
const idFrom = (notes = "") => notes.match(/synergy-id: (\S+)/)?.[1] || "";
// Added to a task's notes when Synergy ticks it off, so a later sync can
// tell its own ticks (reopened if the task is open in Synergy again) from
// ones the person made in Google (left done).
const closedLine = "closed-by: synergy";
const closedBySynergy = (notes = "") => notes.includes(closedLine);
// The calendar day an event starts on, in this browser's time zone, to
// match the local dates the Home calendar uses.
const eventDay = (item) =>
  item.start?.dateTime
    ? localDateKey(new Date(item.start.dateTime))
    : item.start?.date || "";

async function synergyTaskList(session) {
  const lists = await pages(
    "/tasks/v1/users/@me/lists",
    { maxResults: 100 },
    session,
  );
  const found = lists.find((list) => list.title === taskListTitle);
  if (found) return found.id;
  const created = await call("/tasks/v1/users/@me/lists", {
    method: "POST",
    body: { title: taskListTitle },
    session,
  });
  return created.id;
}

// tasks: [{ id, title, due: "YYYY-MM-DD" | "", link }]
export async function syncGoogleTasks(tasks, { scope } = {}) {
  if (!googleConnected(scope))
    throw new Error("Reconnect Google to resume automatic sync.");
  const session = token;
  const send = (path, options) => call(path, { ...options, session });
  const list = await synergyTaskList(session);
  const path = `/tasks/v1/lists/${encodeURIComponent(list)}/tasks`;
  const existing = new Map();
  const wantedIds = new Set(tasks.map((task) => task.id));
  for (const item of await pages(
    path,
    {
      maxResults: 100,
      showCompleted: true,
      showHidden: true,
    },
    session,
  )) {
    const id = idFrom(item.notes);
    const owner = item.notes?.match(/synergy-scope: (\S+)/)?.[1];
    if (scope && owner !== scope && (owner || !wantedIds.has(id))) continue;
    if (id) existing.set(id, item);
  }
  const counts = { created: 0, updated: 0, completed: 0 };
  const open = new Set();
  for (const task of tasks) {
    open.add(task.id);
    const body = {
      title: task.title,
      notes: `${task.link ? `Open in Synergy: ${task.link}\n` : ""}${idLine(task.id)}${scope ? `\nsynergy-scope: ${scope}` : ""}`,
      status: "needsAction",
      due: task.due ? `${task.due}T00:00:00.000Z` : null,
    };
    const current = existing.get(task.id);
    if (!current) {
      if (!body.due) delete body.due;
      await send(path, { method: "POST", body });
      counts.created += 1;
      continue;
    }
    // Ticked off in Google by the person: it stays done there, even though
    // the task is still open in Synergy.
    if (current.status === "completed" && !closedBySynergy(current.notes))
      body.status = "completed";
    if (
      current.title !== body.title ||
      (current.due || "").slice(0, 10) !== (task.due || "") ||
      current.status !== body.status ||
      current.notes !== body.notes
    ) {
      await send(`${path}/${encodeURIComponent(current.id)}`, {
        method: "PATCH",
        body,
      });
      counts.updated += 1;
    }
  }
  // A task that is no longer open in Synergy is ticked off in Google.
  for (const [id, item] of existing)
    if (!open.has(id) && item.status !== "completed") {
      await send(`${path}/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        body: { status: "completed", notes: `${item.notes}\n${closedLine}` },
      });
      counts.completed += 1;
    }
  return counts;
}

// Google Calendar already shows Google Tasks with a due date, so a task
// sent there gets no all-day event of its own. Other dated items stay, such
// as milestones and tasks that belong to the partner.
export const calendarOnly = (events, taskIds) => {
  const sent = new Set(taskIds);
  return events.filter(
    (event) => !(event.kind === "task" && sent.has(event.id)),
  );
};

// events: [{ id, title, date: "YYYY-MM-DD", start?: Date, minutes?, link }]
// Timed events (sessions and meetings) keep their time; due dates are
// all-day events that don't show you as busy.
export function googleEvent(event) {
  const description = `${event.link ? `Open in Synergy: ${event.link}\n` : ""}Added by Synergy.`;
  const extendedProperties = {
    private: { synergy: "1", synergyId: event.id },
  };
  if (event.start)
    return {
      summary: event.title,
      description,
      start: { dateTime: event.start.toISOString() },
      end: {
        dateTime: new Date(
          event.start.getTime() + (event.minutes || 60) * 60000,
        ).toISOString(),
      },
      extendedProperties,
    };
  return {
    summary: event.title,
    description,
    start: { date: event.date },
    end: { date: nextDay(event.date) },
    transparency: "transparent",
    extendedProperties,
  };
}

const sameEvent = (current, next) =>
  current.summary === next.summary &&
  (current.start?.dateTime
    ? Date.parse(current.start.dateTime) === Date.parse(next.start.dateTime)
    : current.start?.date === next.start.date) &&
  (current.end?.dateTime
    ? Date.parse(current.end.dateTime) === Date.parse(next.end.dateTime)
    : current.end?.date === next.end.date);

export async function syncGoogleCalendar(
  events,
  now = new Date(),
  { scope } = {},
) {
  if (!googleConnected(scope))
    throw new Error("Reconnect Google to resume automatic sync.");
  const session = token;
  const send = (path, options) => call(path, { ...options, session });
  const path = "/calendar/v3/calendars/primary/events";
  const existing = new Map();
  const wantedIds = new Set(events.map((event) => event.id));
  for (const item of await pages(
    path,
    {
      privateExtendedProperty: "synergy=1",
      maxResults: 250,
      singleEvents: true,
    },
    session,
  )) {
    const id = item.extendedProperties?.private?.synergyId;
    const owner = item.extendedProperties?.private?.synergyScope;
    if (scope && owner !== scope && (owner || !wantedIds.has(id))) continue;
    if (id && item.status !== "cancelled") existing.set(id, item);
  }
  const counts = { created: 0, updated: 0, removed: 0 };
  const wanted = new Set();
  for (const event of events) {
    wanted.add(event.id);
    const body = googleEvent(event);
    if (scope) body.extendedProperties.private.synergyScope = scope;
    const current = existing.get(event.id);
    if (!current) {
      await send(path, { method: "POST", body });
      counts.created += 1;
    } else if (
      !sameEvent(current, body) ||
      current.description !== body.description ||
      (scope && current.extendedProperties?.private?.synergyScope !== scope)
    ) {
      await send(`${path}/${encodeURIComponent(current.id)}`, {
        method: "PATCH",
        body,
      });
      counts.updated += 1;
    }
  }
  // Upcoming events Synergy no longer has (finished, cancelled, moved to a
  // closed room) are removed; past ones stay as a record.
  const today = localDateKey(now);
  for (const [id, item] of existing) {
    if (wanted.has(id)) continue;
    if (eventDay(item) < today) continue;
    await send(`${path}/${encodeURIComponent(item.id)}`, { method: "DELETE" });
    counts.removed += 1;
  }
  return counts;
}
