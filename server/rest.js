// Resource endpoints over the workspace, for the main things a person works
// with. Each is a thin layer over the same workspace calls the app makes
// through /api/action, so sessions, ownership and validation are checked in
// one place. Every route needs `Authorization: Bearer <token>`; `role`
// (founder or mentor, default: the account's current role) picks which side
// of the account to read.
//
//   GET   /api/matches              search, filter, sort and page Matches
//   GET   /api/matches/:id          one profile with its fit breakdown
//   GET   /api/profile              your profile
//   PUT   /api/profile              change profile fields (text only)
//   GET   /api/rooms                your rooms, newest activity first
//   GET   /api/rooms/:id            one room
//   POST  /api/rooms/:id/messages   send a message in a room
//   GET   /api/rooms/:id/tasks      a room's tasks (action items in a
//                                   mentorship room)
//   POST  /api/rooms/:id/tasks      add one
//   GET   /api/rooms/:id/tasks/:taskId     read one
//   PATCH /api/rooms/:id/tasks/:taskId     change the fields sent
//   DELETE /api/rooms/:id/tasks/:taskId    delete one
//   GET   /api/notifications        your Updates (?unread=true for unread)
//   PATCH /api/notifications/:id    mark one read: { "read": true }
//   GET   /api/holidays             public holidays (Nager.Date) for
//                                   ?country=PH&year=2026
//   GET   /api/holidays/countries   the countries it covers, and yours
import { WorkspaceError, profilePhotoFields } from "./workspace.js";
import { parseMatchQuery, queryMatches } from "../src/data/match-query.js";
import { createModel } from "../src/data/model.js";
import { withCurrentTypeNames } from "../src/data/collaboration-types.js";
import { profileKeys } from "../src/data/selectors.js";
import { profileOptions } from "../src/data/collaboration.js";
import { holidayCountry } from "./office-hours.js";
import { countryCode } from "./holidays.js";

const roles = ["founder", "mentor"];
const fail = (message, status = 400, fields) => {
  throw new WorkspaceError(message, status, fields);
};
const reply = (status, body, headers) => ({ status, body, headers });
const notAllowed = (allowed) =>
  reply(
    405,
    { error: `Use ${allowed.join(", ")} here.` },
    { Allow: allowed.join(", ") },
  );

const routes = [
  ["matches", /^\/api\/matches$/, ["GET"]],
  ["match", /^\/api\/matches\/([^/]{1,200})$/, ["GET"]],
  // POST /api/profile is the app's own save, with photos (server/api.js).
  ["profile", /^\/api\/profile$/, ["GET", "PUT"], ["POST"]],
  ["rooms", /^\/api\/rooms$/, ["GET"]],
  ["room", /^\/api\/rooms\/([0-9A-Za-z-]{1,80})$/, ["GET"]],
  ["messages", /^\/api\/rooms\/([0-9A-Za-z-]{1,80})\/messages$/, ["POST"]],
  ["tasks", /^\/api\/rooms\/([0-9A-Za-z-]{1,80})\/tasks$/, ["GET", "POST"]],
  [
    "task",
    /^\/api\/rooms\/([0-9A-Za-z-]{1,80})\/tasks\/([0-9A-Za-z-]{1,80})$/,
    ["GET", "PATCH", "DELETE"],
  ],
  ["notifications", /^\/api\/notifications$/, ["GET"]],
  ["notification", /^\/api\/notifications\/([0-9A-Za-z-]{1,80})$/, ["PATCH"]],
  ["holidayCountries", /^\/api\/holidays\/countries$/, ["GET"]],
  ["holidays", /^\/api\/holidays$/, ["GET"]],
];

// What a task's owner can set. The workspace checks the values (title length,
// status, priority, owner, due date, milestone) as it does for the app.
const taskFields = [
  "title",
  "description",
  "status",
  "priority",
  "assignee",
  "dueDate",
  "milestoneId",
];
const newTask = {
  description: "",
  status: "todo",
  priority: "normal",
  assignee: "",
  dueDate: "",
  milestoneId: "",
};

// The task fields in a POST or PATCH body ({ "title": "…" } or
// { "values": { "title": "…" } }) and the version it was based on.
function taskInput(input) {
  const values = input.values ?? input;
  if (!values || typeof values !== "object" || Array.isArray(values))
    fail('Send the task fields, like { "title": "…" }.');
  const changes = Object.fromEntries(
    Object.entries(values).filter(
      ([key]) => !["role", "version"].includes(key),
    ),
  );
  const errors = {};
  for (const [key, value] of Object.entries(changes))
    if (!taskFields.includes(key)) errors[key] = "Not a task field.";
    else if (typeof value !== "string") errors[key] = "Use text.";
  const version = taskVersion(input.version ?? values.version, errors);
  if (Object.keys(errors).length)
    fail("Check the highlighted task fields.", 400, errors);
  return { changes, version };
}

// The version a change was based on, if one was sent. The workspace answers
// 409 when the task has changed since then, so nobody overwrites a change
// they haven't seen; without one, the change applies to the latest version.
function taskVersion(value, errors) {
  if (value === undefined || value === null) return undefined;
  const version = Number(value);
  if (value === "" || !Number.isSafeInteger(version) || version < 1) {
    errors.version = "Use the version number the task was read with.";
    return undefined;
  }
  return version;
}

// A room as listed: who it's with, what kind, where it stands.
function roomSummary(room, partners) {
  const partner = partners.get(room.partnerId);
  return {
    id: room.id,
    role: room.role,
    type: room.type,
    engagementType: room.engagementType,
    status: room.status,
    partner: partner
      ? { id: partner.id, name: partner.name, kind: partner.kind }
      : { id: room.partnerId, name: null, kind: null },
    messages: room.messages?.length || 0,
    lastMessageAt: room.messages?.at(-1)?.timestamp || null,
    createdAt: room.createdAt || null,
    updatedAt: room.updatedAt || null,
  };
}

// Returns { status, body, headers } for a resource route, or null when the
// path isn't one (server/api.js then carries on with its own routes).
export async function restRoute({
  holidays,
  req,
  url,
  token,
  workspace,
  readJson,
  foreignOrigin,
}) {
  const match = routes
    .map(([name, pattern, methods, others = []]) => {
      const found = pattern.exec(url.pathname);
      return found && { name, id: found[1], taskId: found[2], methods, others };
    })
    .find(Boolean);
  if (!match) return null;
  const { name, methods, others } = match;
  if (others.includes(req.method)) return null;
  if (!methods.includes(req.method)) return notAllowed([...methods, ...others]);
  if (req.method !== "GET" && foreignOrigin())
    return reply(403, { error: "Use the same origin as the workspace." });
  let id, taskId;
  try {
    id = match.id && decodeURIComponent(match.id);
    taskId = match.taskId && decodeURIComponent(match.taskId);
  } catch {
    fail("Invalid id.");
  }
  const roleFrom = (value) => {
    if (value === undefined || value === null || value === "") return undefined;
    if (!roles.includes(value))
      fail("Choose founder or mentor.", 400, {
        role: "Use founder or mentor.",
      });
    return value;
  };
  const queryRole = roleFrom(url.searchParams.get("role"));
  // The person's workspace as the app sees it.
  const view = (role = queryRole) => {
    const { state } = workspace.get(token, role);
    return { ...state, ...withCurrentTypeNames(state) };
  };

  if (name === "matches") {
    workspace.get(token); // 401 before 400 for a signed-out caller.
    const parsed = parseMatchQuery(url.searchParams);
    if (parsed.errors)
      fail("Check the highlighted query parameters.", 400, parsed.errors);
    const state = view();
    return reply(200, {
      role: state.role,
      ...queryMatches(state, parsed.query),
    });
  }

  if (name === "match") {
    const state = view();
    const model = createModel(state);
    const person = model.allPeople().find((item) => item.id === id);
    if (!person) fail("That profile isn't in your Matches.", 404);
    const room = model.existingRoomFor(state.role, person.id);
    return reply(200, {
      role: state.role,
      person,
      fit: {
        score: person.score,
        factors: model.scoreFactors(person).map(([label, index]) => ({
          label,
          score: person.factorScores?.[index] ?? null,
          detail: person.factorDetails?.[index] ?? null,
        })),
        why: person.why || [],
      },
      saved: model.savedMatches().has(person.id),
      roomId: room?.id || null,
    });
  }

  if (name === "profile") {
    if (req.method === "GET") {
      const state = view();
      return reply(200, {
        role: state.role,
        name: state.accountName,
        profile: state.profiles[state.role],
      });
    }
    const input = await readJson();
    const role = roleFrom(input.role) ?? queryRole;
    const state = view(role);
    const values = input.values ?? input;
    if (!values || typeof values !== "object" || Array.isArray(values))
      fail('Send the fields to change, like { "values": { "bio": "…" } }.');
    const editable = new Set([
      "name",
      ...profileKeys(state.role),
      ...profileOptions,
      "need",
    ]);
    const changes = Object.fromEntries(
      Object.entries(values).filter(([key]) => key !== "role"),
    );
    const unknown = Object.keys(changes).filter((key) => !editable.has(key));
    if (unknown.length)
      fail(
        `These fields can't be changed here: ${unknown.join(", ")}.`,
        400,
        Object.fromEntries(
          unknown.map((key) =>
            profilePhotoFields.includes(key)
              ? [key, "Change photos from Edit profile in the app."]
              : [key, "Not a profile field."],
          ),
        ),
      );
    // Fields not sent keep their saved value.
    const current = state.profiles[state.role];
    const merged = Object.fromEntries(
      [...editable]
        .filter((key) => key !== "name" && current[key] != null)
        .map((key) => [key, String(current[key])]),
    );
    const command = {
      role: state.role,
      form: "profile-form",
      values: { ...merged, ...changes },
    };
    workspace.authorizeProfile(token, command);
    const result = workspace.act(token, command);
    if (result.state.formErrors)
      fail(
        "Check the highlighted fields.",
        422,
        result.state.formErrors.fields || {},
      );
    return reply(200, {
      role: result.state.role,
      name: result.state.accountName,
      profile: result.state.profiles[result.state.role],
    });
  }

  if (name === "rooms" || name === "room") {
    const state = view();
    const partners = new Map(
      createModel(state)
        .allPeople()
        .map((person) => [person.id, person]),
    );
    const rooms = Object.values(state.rooms).filter(
      (room) => room.role === state.role,
    );
    if (name === "rooms")
      return reply(200, {
        role: state.role,
        rooms: rooms
          .map((room) => roomSummary(room, partners))
          .sort((a, b) =>
            String(b.updatedAt).localeCompare(String(a.updatedAt)),
          ),
      });
    const room = rooms.find((item) => item.id === id);
    if (!room) fail("That room isn't one of yours.", 404);
    return reply(200, {
      role: state.role,
      room: { ...room, ...roomSummary(room, partners) },
    });
  }

  if (name === "messages") {
    const input = await readJson();
    const role = roleFrom(input.role) ?? queryRole;
    const message = input.message;
    if (typeof message !== "string" || !message.trim())
      fail("Write a message before sending.", 400, {
        message: "Write a message before sending.",
      });
    if (message.length > 3000)
      fail("Keep messages to 3,000 characters.", 400, {
        message: "Keep messages to 3,000 characters.",
      });
    const before = view(role);
    const room = before.rooms[id];
    if (!room || room.role !== before.role)
      fail("That room isn't one of yours.", 404);
    const sent = room.messages.length;
    const result = workspace.act(token, {
      role: before.role,
      form: "chat-form",
      activeRoomId: id,
      values: {
        message,
        // A mentorship message that looks unsafe (contact details, payment
        // off the platform) is held until the sender confirms it.
        acknowledgeSafety: input.acknowledgeSafety === true,
      },
    });
    const after = result.state.rooms[id];
    if (!after || after.messages.length <= sent)
      fail(
        result.state.toast || "The message wasn't sent.",
        422,
        result.state.formErrors?.fields,
      );
    return reply(201, { roomId: id, message: after.messages.at(-1) });
  }

  if (name === "tasks" || name === "task") {
    const input = ["POST", "PATCH"].includes(req.method)
      ? await readJson()
      : {};
    const role = roleFrom(input.role) ?? queryRole;
    const state = view(role);
    const room = state.rooms[id];
    if (!room || room.role !== state.role)
      fail("That room isn't one of yours.", 404);
    // Mentorship rooms call them action items.
    const noun = room.type === "mentorship" ? "action item" : "task";
    const tasks = room.tasks || [];
    if (name === "tasks" && req.method === "GET")
      return reply(200, { role: state.role, roomId: id, tasks });
    const task = taskId ? tasks.find((item) => item.id === taskId) : null;
    if (name === "task" && !task) fail(`That ${noun} isn't in this room.`, 404);
    if (req.method === "GET") return reply(200, { roomId: id, task });
    // The same room commands the app used to send through /api/action, so
    // membership, closed rooms and every field rule are checked in one place.
    const run = (form, values) => {
      const { state: after } = workspace.act(token, {
        role: state.role,
        form,
        activeRoomId: id,
        ...(task && { id: task.id }),
        values,
      });
      if (after.formErrors)
        fail(
          after.toast || `Check the ${noun}.`,
          422,
          after.formErrors.fields || {},
        );
      return after;
    };
    if (req.method === "DELETE") {
      const errors = {};
      const version = taskVersion(
        url.searchParams.get("version") ?? undefined,
        errors,
      );
      if (errors.version) fail(errors.version, 400, errors);
      const after = run("task-delete", {
        version: String(version ?? task.version),
      });
      return reply(200, { roomId: id, deleted: task.id, message: after.toast });
    }
    const { changes, version } = taskInput(input);
    if (req.method === "POST") {
      if (!changes.title?.trim())
        fail(`Give the ${noun} a title.`, 400, {
          title: "Write what needs to happen.",
        });
      const before = new Set(tasks.map((item) => item.id));
      const after = run("task-create", { ...newTask, ...changes });
      const created = (after.rooms[id]?.tasks || []).find(
        (item) => !before.has(item.id),
      );
      if (!created) fail(after.toast || `The ${noun} wasn't added.`, 422);
      return reply(201, { roomId: id, task: created, message: after.toast });
    }
    // PATCH: fields not sent keep their saved value.
    if (!Object.keys(changes).length)
      fail(`Send at least one ${noun} field to change.`);
    const saved = Object.fromEntries(
      taskFields.map((key) => [key, String(task[key] ?? "")]),
    );
    const after = run("task-update", {
      ...saved,
      ...changes,
      version: String(version ?? task.version),
    });
    return reply(200, {
      roomId: id,
      task: after.rooms[id].tasks.find((item) => item.id === task.id),
      message: after.toast,
    });
  }

  if (name === "notifications") {
    const unread = url.searchParams.get("unread");
    if (unread !== null && !["true", "false"].includes(unread))
      fail("Use unread=true or unread=false.", 400, {
        unread: "Use true or false.",
      });
    const state = view();
    const all = state.notifications || [];
    return reply(200, {
      role: state.role,
      unread: all.filter((item) => !item.read).length,
      notifications:
        unread === null
          ? all
          : all.filter((item) => !item.read === (unread === "true")),
    });
  }

  if (name === "notification") {
    const input = await readJson();
    if (input.read !== true)
      fail('Send { "read": true } to mark an update read.', 400, {
        read: "Only marking an update read is supported.",
      });
    const role = roleFrom(input.role) ?? queryRole;
    const state = view(role);
    if (!(state.notifications || []).some((item) => item.id === id))
      fail("That update isn't one of yours.", 404);
    const result = workspace.act(token, {
      role: state.role,
      action: "read-notifications",
      id,
    });
    return reply(200, {
      notification: result.state.notifications.find((item) => item.id === id),
    });
  }
  if (name === "holidayCountries") {
    const state = view();
    const saved = state.profiles.mentor?.holidayCountry;
    let countries;
    try {
      countries = await holidays.countries();
    } catch (error) {
      fail(error.message, 502);
    }
    return reply(200, {
      countries,
      // The country Office Hours checks for this person: their choice, or
      // their time zone's country; "none" when they turned it off.
      selected:
        saved === "none"
          ? "none"
          : holidayCountry(state.profiles.mentor) || "none",
    });
  }

  if (name === "holidays") {
    const state = view();
    const asked = url.searchParams.get("country");
    const country = asked
      ? countryCode(asked.toUpperCase())
      : holidayCountry(state.profiles.mentor);
    if (!country)
      fail("Choose a country, like ?country=PH.", 400, {
        country: "Use a two-letter country code.",
      });
    const yearText =
      url.searchParams.get("year") || String(new Date().getUTCFullYear());
    const year = Number(yearText);
    if (!/^\d{4}$/.test(yearText) || year < 2000 || year > 2100)
      fail("Choose a year from 2000 to 2100.", 400, {
        year: "Use a four-digit year.",
      });
    let list;
    try {
      list = await holidays.year(country, yearText);
    } catch (error) {
      fail(error.message, 502);
    }
    return reply(200, {
      country,
      year,
      // null: a country the holiday service doesn't cover.
      covered: list !== null,
      holidays: list || [],
    });
  }
  return null;
}
