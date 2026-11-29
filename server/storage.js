import { DatabaseSync } from "node:sqlite";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync,
  existsSync,
  chmodSync,
} from "node:fs";
import { dirname, join, basename } from "node:path";
import { randomUUID } from "node:crypto";
import { encode, decode } from "../src/state/serialization.js";
const empty = () => ({ version: 1, revision: 0, accounts: {}, reports: [] });

// The last committed workspace, from a storage cache of encoded records
// ("account:<id>" and "meta:<field>"), without reading the disk. The
// workspace rolls back to it when an action is refused or a save fails, so a
// save never has to copy the whole workspace first. A record `live` still
// holds unchanged is kept as it is; only changed records are decoded, and a
// refused action has usually changed none.
export function restoreSnapshot(cached, live = {}) {
  const snapshot = empty();
  for (const [key, value] of cached) {
    const split = key.indexOf(":");
    const id = key.slice(split + 1);
    const account = key.slice(0, split) === "account";
    const current = account ? live.accounts?.[id] : live[id];
    const item =
      current !== undefined && encode(current) === value
        ? current
        : decode(value);
    if (account) snapshot.accounts[id] = item;
    else snapshot[id] = item;
  }
  return snapshot;
}
const sqliteFile = (file) => /\.(sqlite|db)$/i.test(file);

function readSqlite(database) {
  const rows = database.prepare("SELECT kind, id, value FROM records").all();
  const snapshot = empty();
  for (const row of rows) {
    if (row.kind === "account") snapshot.accounts[row.id] = decode(row.value);
    else snapshot[row.id] = decode(row.value);
  }
  return snapshot;
}
export function readWorkspaceSnapshot(file) {
  if (!sqliteFile(file)) return decode(readFileSync(file, "utf8"));
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    database.exec("BEGIN");
    const snapshot = readSqlite(database);
    database.exec("COMMIT");
    return snapshot;
  } finally {
    database.close();
  }
}

export function createStorage(file) {
  if (!sqliteFile(file)) {
    // The text last read or written, to roll back to even when the file
    // can't be read (the write that failed may be why).
    let last = encode(empty());
    return {
      load() {
        const snapshot = existsSync(file)
          ? readWorkspaceSnapshot(file)
          : empty();
        last = encode(snapshot);
        return snapshot;
      },
      restore: () => decode(last),
      commit(snapshot) {
        const temporary = `${file}.${randomUUID()}.tmp`;
        const text = encode(snapshot);
        try {
          mkdirSync(dirname(file), { recursive: true });
          writeFileSync(temporary, text, { mode: 0o600 });
          for (let attempt = 0; ; attempt++) {
            try {
              renameSync(temporary, file);
              break;
            } catch (error) {
              if (
                !["EPERM", "EBUSY", "EACCES"].includes(error.code) ||
                attempt >= 10
              )
                throw error;
              Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
            }
          }
        } catch (error) {
          try {
            unlinkSync(temporary);
          } catch {
            /* Preserve the original error. */
          }
          throw error;
        }
        last = text;
      },
      health() {
        if (existsSync(file)) readWorkspaceSnapshot(file);
      },
      // The JSON file has no shared revision to compare.
      revision: () => null,
      close() {},
    };
  }
  mkdirSync(dirname(file), { recursive: true });
  const database = new DatabaseSync(file);
  database.exec(
    "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=1000; CREATE TABLE IF NOT EXISTS records (kind TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(kind, id));",
  );
  chmodSync(file, 0o600);
  const rows = () =>
    new Map(
      database
        .prepare("SELECT kind, id, value FROM records")
        .all()
        .map((row) => [`${row.kind}:${row.id}`, row.value]),
    );
  // What this process last read or wrote, so a commit writes only changes.
  let cached = rows();
  const upsert = database.prepare(
    "INSERT INTO records(kind,id,value) VALUES (?,?,?) ON CONFLICT(kind,id) DO UPDATE SET value=excluded.value",
  );
  const remove = database.prepare("DELETE FROM records WHERE kind=? AND id=?");
  const revision = database.prepare(
    "SELECT value FROM records WHERE kind='meta' AND id='revision'",
  );
  const storage = {
    load() {
      database.exec("BEGIN");
      try {
        const snapshot = readSqlite(database);
        cached = rows();
        database.exec("COMMIT");
        return snapshot;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
    restore: (live) => restoreSnapshot(cached, live),
    // The revision on disk, which another server sharing the file may have
    // moved on.
    revision: () => Number(revision.get()?.value || 0),
    commit(snapshot, expectedRevision = 0) {
      const next = new Map();
      for (const [id, value] of Object.entries(snapshot)) {
        if (id === "accounts")
          for (const [accountId, account] of Object.entries(value))
            next.set(`account:${accountId}`, encode(account));
        else next.set(`meta:${id}`, encode(value));
      }
      database.exec("BEGIN IMMEDIATE");
      try {
        if (Number(revision.get()?.value || 0) !== expectedRevision)
          throw new Error(
            "Another server changed this database. Run one Synergy server per database and restart to reload it.",
          );
        for (const [key, value] of next)
          if (cached.get(key) !== value) {
            const split = key.indexOf(":");
            upsert.run(key.slice(0, split), key.slice(split + 1), value);
          }
        for (const key of cached.keys())
          if (!next.has(key)) {
            const split = key.indexOf(":");
            remove.run(key.slice(0, split), key.slice(split + 1));
          }
        database.exec("COMMIT");
        cached = next;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
    health() {
      if (database.prepare("PRAGMA quick_check").get().quick_check !== "ok")
        throw new Error("Storage integrity check failed");
    },
    close: () => database.close(),
  };
  // Import the previous default once, leaving its original JSON file intact.
  const legacy = join(dirname(file), "synergy.json");
  if (
    cached.size === 0 &&
    basename(file) === "synergy.sqlite" &&
    existsSync(legacy)
  ) {
    try {
      const snapshot = readWorkspaceSnapshot(legacy);
      if (snapshot.version !== 1 || !snapshot.accounts)
        throw new Error("Invalid legacy workspace. Migration stopped.");
      storage.commit(snapshot, 0);
    } catch (error) {
      storage.close();
      throw error;
    }
  }
  return storage;
}
