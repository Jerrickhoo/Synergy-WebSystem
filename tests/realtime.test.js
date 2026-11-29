// Server-side efficiency: per-person poll fingerprints, rollback without a
// full copy per save, and the /api/events change stream.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { createWorkspace } from "../server/workspace.js";
import { createApi } from "../server/api.js";
import { configuration } from "../server/config.js";
import { decode } from "../src/state/serialization.js";

const profile = {
  bio: "Student budgeting tools",
  offer: "Product Design",
  need: "Beta Testers",
  industry: "EdTech",
  stage: "idea",
  teamSize: "3",
};

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), "synergy-realtime-"));
  const w = createWorkspace(join(dir, "workspace.sqlite"));
  t.after(() => {
    w.close();
    rmSync(dir, { recursive: true });
  });
  const signup = (name) => {
    const user = w.login(
      {
        firstName: name,
        lastName: "Example",
        email: `${name.toLowerCase()}@example.com`,
        password: "private-password",
        role: "founder",
      },
      true,
    );
    w.act(user.token, {
      role: "founder",
      form: "profile-form",
      values: profile,
    });
    return user;
  };
  return { w, signup };
}

test("a poll sends state only when this person's view changed", (t) => {
  const { w, signup } = workspace(t);
  const a = signup("Alex");
  const b = signup("Blair");
  const first = w.get(a.token, "founder");
  // Blair's save moves the shared revision but changes nothing Alex sees.
  w.act(b.token, { role: "founder", action: "read-notifications" });
  assert.ok(w.revision() > first.revision);
  const quiet = w.poll(a.token, "founder", first.revision, first.refreshKey);
  assert.equal(quiet.unchanged, true);
  assert.equal(quiet.state, undefined);
  assert.equal(quiet.revision, w.revision());
  // The new key answers the next poll without building the view.
  assert.equal(
    w.poll(a.token, "founder", quiet.revision, quiet.refreshKey).unchanged,
    true,
  );
  // Blair's new bio is in Alex's Matches, so Alex's view changed.
  w.act(b.token, {
    role: "founder",
    form: "profile-form",
    values: { ...profile, bio: "Campus food delivery" },
  });
  const changed = w.poll(a.token, "founder", quiet.revision, quiet.refreshKey);
  assert.ok(changed.state);
  assert.notEqual(changed.refreshKey, quiet.refreshKey);
  // Old-style keys without a fingerprint still get the state.
  assert.ok(w.poll(a.token, "founder", changed.revision, "1:founder:1").state);
});

test("a refused action rolls back what it changed, and saves still persist", (t) => {
  const { w, signup } = workspace(t);
  const a = signup("Alex");
  const before = w.get(a.token, "founder");
  assert.throws(() =>
    w.act(a.token, {
      role: "founder",
      action: "lock-terms",
      activeRoomId: "missing",
    }),
  );
  const after = w.get(a.token, "founder");
  assert.equal(after.revision, before.revision);
  assert.equal(after.state.profiles.founder.bio, profile.bio);
  w.act(a.token, {
    role: "founder",
    form: "profile-form",
    values: { ...profile, bio: "Saved after a refusal" },
  });
  assert.equal(
    w.get(a.token, "founder").state.profiles.founder.bio,
    "Saved after a refusal",
  );
});

async function nextEvent(reader, decoder, buffer) {
  for (;;) {
    const end = buffer.text.indexOf("\n\n");
    if (end >= 0) {
      const block = buffer.text.slice(0, end);
      buffer.text = buffer.text.slice(end + 2);
      if (block.startsWith(":")) continue;
      const type = /^event: (.+)$/m.exec(block)?.[1];
      const data = /^data: (.+)$/m.exec(block)?.[1];
      return { type, data: Number(data) };
    }
    const { value, done } = await reader.read();
    if (done) return { type: "end" };
    buffer.text += decoder.decode(value, { stream: true });
  }
}

test("GET /api/events pushes a change after a save and ends on sign-out", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "synergy-events-"));
  const file = join(dir, "workspace.sqlite");
  const api = createApi({
    file,
    config: configuration({ SYNERGY_DATA_FILE: file }),
  });
  const server = createServer((req, res) => api(req, res));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(async () => {
    api.close();
    await new Promise((done) => server.close(done));
    rmSync(dir, { recursive: true });
  });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const post = async (path, body, token) =>
    decode(
      await (
        await fetch(`${base}/${path}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(body),
        })
      ).text(),
    );

  assert.equal((await fetch(`${base}/events`)).status, 401);
  assert.equal((await fetch(`${base}/events`, { method: "POST" })).status, 405);
  const { token } = await post("signup", {
    firstName: "Alex",
    lastName: "Tester",
    email: "alex@example.com",
    password: "private-password",
  });
  const stream = await fetch(`${base}/events`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(stream.status, 200);
  assert.match(stream.headers.get("content-type"), /^text\/event-stream/);
  const reader = stream.body.getReader();
  const decoder = new TextDecoder();
  const buffer = { text: "" };
  const ready = await nextEvent(reader, decoder, buffer);
  assert.equal(ready.type, "ready");

  await post(
    "action",
    { role: "founder", action: "read-notifications" },
    token,
  );
  const change = await nextEvent(reader, decoder, buffer);
  assert.equal(change.type, "change");
  assert.ok(change.data > ready.data);

  await post("logout", {}, token);
  // Signing out saves, which ends this session's stream.
  assert.equal((await nextEvent(reader, decoder, buffer)).type, "end");
});
