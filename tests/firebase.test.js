// Runs against the Firestore emulator: `npm run test:firebase`.
// Skipped by `npm run test:unit`, which has no emulator.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { createApi } from "../server/api.js";
import { configuration } from "../server/config.js";
import {
  openFirestoreStorage,
  StorageConflict,
} from "../server/firestore-storage.js";
import { firestoreBlobs } from "../server/blobs.js";
import { decode } from "../src/state/serialization.js";

const emulated = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const skip = emulated ? false : "needs the Firestore emulator";

let firestore;
if (emulated) {
  const { initializeApp } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  initializeApp({ projectId: "demo-synergy" });
  firestore = getFirestore();
}

// A hosted API on its own Firestore collections, served over HTTP, set up as
// server/hosted.js does.
async function hostedServer(t, collection) {
  const dir = mkdtempSync(join(tmpdir(), "synergy-firebase-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "unused.sqlite");
  const storage = await openFirestoreStorage(firestore, {
    collection,
    singleWriter: true,
  });
  const api = createApi({
    file,
    config: configuration({ SYNERGY_DATA_FILE: file }),
    storage,
    blobs: firestoreBlobs(firestore, { collection: `${collection}-uploads` }),
  });
  await storage.flush();
  const server = createServer((req, res) =>
    api(req, res, () => {
      res.writeHead(404);
      res.end();
    }),
  );
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => new Promise((done) => server.close(done)));
  return { base: `http://127.0.0.1:${server.address().port}`, storage, api };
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
const stored = async (collection) =>
  (await openFirestoreStorage(firestore, { collection })).load();

test(
  "Firestore keeps the workspace and sign-ins across server restarts",
  { skip },
  async (t) => {
    const collection = `records-${randomUUID()}`;
    const first = await hostedServer(t, collection);
    const created = await signup(first.base, "alex@example.com");
    assert.equal(created.status, 200);
    const { token } = decode(await created.text());

    // A new server, as after Render wakes or redeploys, starts from Firestore.
    const second = await hostedServer(t, collection);
    const state = await fetch(`${second.base}/api/state`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(state.status, 200);
    assert.equal(decode(await state.text()).state.accountName, "Alex Tester");

    // Only token hashes are stored.
    const { sessions } = await stored(collection);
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
  "parallel requests and the minute tick on one server are all saved",
  { skip },
  async (t) => {
    const collection = `records-${randomUUID()}`;
    const { base, api, storage } = await hostedServer(t, collection);
    const [ticked, ...results] = await Promise.all([
      api.runOperations(),
      ...Array.from({ length: 6 }, (_, index) =>
        signup(base, `person${index}@example.com`),
      ),
      api.runOperations(),
    ]);
    assert.equal(ticked, undefined);
    assert.deepEqual(
      results.slice(0, 6).map((result) => result.status),
      [200, 200, 200, 200, 200, 200],
    );
    const saved = await stored(collection);
    const emails = Object.values(saved.accounts).map(
      (account) => account.email,
    );
    for (let index = 0; index < 6; index++)
      assert.ok(emails.includes(`person${index}@example.com`));
    // Nothing the server holds is missing from Firestore.
    assert.equal(saved.revision, storage.revision());
  },
);

test(
  "a server that fell behind is refused instead of overwriting newer data",
  { skip },
  async () => {
    const collection = `records-${randomUUID()}`;
    const options = { collection, singleWriter: true };
    const ahead = await openFirestoreStorage(firestore, options);
    const behind = await openFirestoreStorage(firestore, options);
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

test(
  "during a deploy overlap the newer server gets one 409, then continues",
  { skip },
  async (t) => {
    const collection = `records-${randomUUID()}`;
    const current = await hostedServer(t, collection);
    // The old server, still running, saves first.
    const old = await hostedServer(t, collection);
    assert.equal((await signup(old.base, "old@example.com")).status, 200);

    const refused = await signup(current.base, "new@example.com");
    assert.equal(refused.status, 409);
    assert.match(decode(await refused.text()).error, /try again/);
    assert.equal((await signup(current.base, "new@example.com")).status, 200);
    const emails = Object.values((await stored(collection)).accounts).map(
      (account) => account.email,
    );
    assert.ok(emails.includes("old@example.com"));
    assert.ok(emails.includes("new@example.com"));
  },
);

test(
  "Firestore uploads round-trip large files and never replace one",
  { skip },
  async () => {
    const collection = `uploads-${randomUUID()}`;
    const blobs = firestoreBlobs(firestore, { collection });
    const small = randomUUID();
    await blobs.write(small, Buffer.from("evidence"));
    assert.equal((await blobs.read(small)).toString(), "evidence");
    await assert.rejects(blobs.write(small, Buffer.from("replaced")));

    // Larger than one document holds: stored in pieces.
    const large = randomUUID();
    const bytes = randomBytes(2.5 * 1024 * 1024);
    await blobs.write(large, bytes);
    const pieces = (
      await firestore.collection(collection).doc(large).get()
    ).get("pieces");
    assert.equal(pieces, 3);
    // A fresh store has no cache, so this reads Firestore.
    const fresh = firestoreBlobs(firestore, { collection });
    assert.ok((await fresh.read(large)).equals(bytes));

    await fresh.remove(large);
    await assert.rejects(fresh.read(large));
    assert.equal(
      (await firestore.collection(collection).doc(`${large}.0`).get()).exists,
      false,
    );
  },
);
