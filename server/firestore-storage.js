import { encode, decode } from "../src/state/serialization.js";
import { restoreSnapshot } from "./storage.js";

// Thrown when another server saved after this one last read Firestore.
export class StorageConflict extends Error {
  constructor() {
    super("Another server saved the workspace first.");
    this.name = "StorageConflict";
  }
}

const revisionKey = "meta:revision";

// Firestore storage with the same layout as the SQLite `records` table: one
// document per account (`account:<id>`) and one per other top-level value
// (`meta:<name>`), each holding the encoded value as a string.
//
// The workspace calls storage synchronously, so this keeps a cached copy and
// stages each commit. The API makes the round trips around every request:
// pull() before it, flush() after it, in one transaction that is refused if
// the stored revision moved on.
//
// `singleWriter`: this is the only server, so its cache is current and pull()
// skips the Firestore read (Spark allows 50,000 reads a day, and the browser
// polls often). Every flush still checks the stored revision, so a second
// server, such as the old one during a deploy, is refused instead of
// overwriting, and the refused side reloads.
export async function openFirestoreStorage(
  firestore,
  { collection = "records", singleWriter = false } = {},
) {
  const records = firestore.collection(collection);
  const revisionRef = records.doc(revisionKey);
  const readAll = async () => {
    const snapshot = await records.get();
    return new Map(snapshot.docs.map((doc) => [doc.id, doc.get("value")]));
  };
  const revisionOf = (map) => Number(map.get(revisionKey) || 0);
  let cached = await readAll();
  // Changes not yet in Firestore: the revision they start from, and each
  // document's new value (null deletes it).
  let staged = null;
  // The cache may hold changes Firestore refused; read everything next pull.
  let stale = false;
  let failure = null;

  return {
    remote: true,
    load() {
      const snapshot = { version: 1, revision: 0, accounts: {}, reports: [] };
      for (const [key, value] of cached) {
        const split = key.indexOf(":");
        const kind = key.slice(0, split);
        const id = key.slice(split + 1);
        if (kind === "account") snapshot.accounts[id] = decode(value);
        else snapshot[id] = decode(value);
      }
      return snapshot;
    },
    restore: (live) => restoreSnapshot(cached, live),
    revision: () => revisionOf(cached),
    commit(snapshot, expectedRevision = 0) {
      if (revisionOf(cached) !== expectedRevision)
        throw new Error(
          "Another server changed this database. Run one Synergy server per database and restart to reload it.",
        );
      const next = new Map();
      for (const [id, value] of Object.entries(snapshot)) {
        if (id === "accounts")
          for (const [accountId, account] of Object.entries(value))
            next.set(`account:${accountId}`, encode(account));
        else next.set(`meta:${id}`, encode(value));
      }
      for (const key of next.keys())
        if (key.includes("/"))
          throw new Error(`Record id ${key} cannot be stored in Firestore.`);
      staged ||= { base: expectedRevision, writes: new Map() };
      for (const [key, value] of next)
        if (cached.get(key) !== value) staged.writes.set(key, value);
      for (const key of cached.keys())
        if (!next.has(key)) staged.writes.set(key, null);
      cached = next;
    },
    // Take whatever another server saved since this one last looked.
    async pull() {
      if (staged) await this.flush();
      if (singleWriter && !stale) return;
      const stored = Number((await revisionRef.get()).get("value") || 0);
      if (stale || stored !== revisionOf(cached)) {
        cached = await readAll();
        stale = false;
      }
    },
    // Save the staged changes. On refusal or failure the cache is reset to
    // what Firestore holds and the error is thrown for the caller to report.
    async flush() {
      if (!staged) return false;
      const { base, writes } = staged;
      staged = null;
      if (!writes.size) return false;
      try {
        await firestore.runTransaction(async (transaction) => {
          const stored = Number(
            (await transaction.get(revisionRef)).get("value") || 0,
          );
          if (stored !== base) throw new StorageConflict();
          for (const [key, value] of writes) {
            const ref = records.doc(key);
            if (value === null) transaction.delete(ref);
            else transaction.set(ref, { value });
          }
        });
        failure = null;
        return true;
      } catch (error) {
        if (!(error instanceof StorageConflict)) failure = error;
        stale = true;
        try {
          cached = await readAll();
          stale = false;
        } catch {
          /* Read again on the next pull. */
        }
        throw error;
      }
    },
    health() {
      if (failure) throw failure;
    },
    close() {},
  };
}
