// Runs against the Firestore and Storage emulators: `npm run test:firebase`.
// Skipped by `npm run test:unit`, which has no emulators.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createApi } from "../server/api.js";
import { configuration } from "../server/config.js";
import {
  openFirestoreStorage,
  StorageConflict,
} from "../server/firestore-storage.js";
import { bucketBlobs } from "../server/blobs.js";
import { decode } from "../src/state/serialization.js";

const emulated = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const skip = emulated ? false : "needs the Firebase emulators";
const projectId = "demo-synergy";

let firestore, bucket;
if (emulated) {
  const { initializeApp } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  const { getStorage } = await import("firebase-admin/storage");
  initializeApp({ projectId });
  firestore = getFirestore();
  bucket = getStorage().bucket(`${projectId}.appspot.com`);
}

const secret = "m".repeat(40);
// A hosted API on its own Firestore collection, served over HTTP.
async function hostedServer(t, collection) {
  const dir = mkdtempSync(join(tmpdir(), "synergy-firebase-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "unused.sqlite");
  const storage = await openFirestoreStorage(firestore, { collection });
  const api = createApi({
    file,
    config: configuration({
      SYNERGY_DATA_FILE: file,
      SYNERGY_MAINTENANCE_SECRET: secret,
    }),
    storage,
    blobs: bucketBlobs(bucket, `${collection}/`),
  });
  const server = createServer((req, res) =>
    api(req, res, () => {
      res.writeHead(404);
      res.end();
    }),
  );
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => server.close(done)));
  return { base: `http://127.0.0.1:${server.address().port}`, storage };
}

const signup = (base, email) =>
  fetch(`${base}/api/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      firstName: "Alex",
      lastName: "Tester",
      email,
      password: "private-password",
    }),
  });

test(
  "Firestore keeps the workspace and sign-ins across server restarts",
  { skip },
  async (t) => {
    const collection = `records-${randomUUID()}`;
    const first = await hostedServer(t, collection);
    const created = await signup(first.base, "alex@example.com");
    assert.equal(created.status, 200);
    const { token } = decode(await created.text());

    // A new instance, as after a cold start, starts from Firestore.
    const second = await hostedServer(t, collection);
    const state = await fetch(`${second.base}/api/state`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(state.status, 200);
    assert.equal(decode(await state.text()).state.accountName, "Alex Tester");

    // Only token hashes are stored.
    const sessions = decode(
      (await firestore.collection(collection).doc("meta:sessions").get()).get(
        "value",
      ),
    );
    assert.ok(Object.keys(sessions).length >= 1);
    assert.ok(!(token in sessions));

    const out = await fetch(`${second.base}/api/logout`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    assert.equal(out.status, 200);
    const third = await hostedServer(t, collection);
    const after = await fetch(`${third.base}/api/state`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(after.status, 401);
  },
);

test(
  "parallel requests to one hosted server are all saved",
  { skip },
  async (t) => {
    const collection = `records-${randomUUID()}`;
    const { base } = await hostedServer(t, collection);
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        signup(base, `person${index}@example.com`),
      ),
    );
    assert.deepEqual(
      results.map((result) => result.status),
      [200, 200, 200, 200, 200, 200],
    );
    const fresh = await openFirestoreStorage(firestore, { collection });
    const emails = Object.values(fresh.load().accounts).map(
      (account) => account.email,
    );
    for (let index = 0; index < 6; index++)
      assert.ok(emails.includes(`person${index}@example.com`));
  },
);

test(
  "a server that fell behind is refused instead of overwriting newer data",
  { skip },
  async () => {
    const collection = `records-${randomUUID()}`;
    const ahead = await openFirestoreStorage(firestore, { collection });
    const behind = await openFirestoreStorage(firestore, { collection });
    const snapshot = (note) => ({
      version: 1,
      revision: 1,
      accounts: {},
      reports: [],
      note,
    });
    ahead.commit(snapshot("first"), 0);
    assert.equal(await ahead.flush(), true);
    behind.commit(snapshot("second"), 0);
    await assert.rejects(behind.flush(), StorageConflict);
    // The refused server now holds what Firestore holds.
    assert.equal(behind.revision(), 1);
    assert.equal(behind.load().note, "first");
  },
);

test("the maintenance endpoint needs its secret", { skip }, async (t) => {
  const { base } = await hostedServer(t, `records-${randomUUID()}`);
  const call = (authorization) =>
    fetch(`${base}/api/internal/maintenance`, {
      method: "POST",
      headers: authorization ? { authorization } : {},
    });
  assert.equal((await call()).status, 403);
  assert.equal((await call(`Bearer ${"x".repeat(40)}`)).status, 403);
  assert.equal((await call(`Bearer ${secret}`)).status, 200);
});

// The emulator ignores the ifGenerationMatch: 0 precondition that stops a
// write replacing an existing file, so only Cloud Storage itself enforces it.
test("Cloud Storage stores, serves and removes uploads", { skip }, async () => {
  const blobs = bucketBlobs(bucket, `test-${randomUUID()}/`);
  const id = randomUUID();
  await blobs.write(id, Buffer.from("evidence"));
  assert.equal((await blobs.read(id)).toString(), "evidence");
  await blobs.remove(id);
  await assert.rejects(blobs.read(id));
});
