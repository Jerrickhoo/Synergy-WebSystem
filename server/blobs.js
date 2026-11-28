import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Uploaded files and profile photos, stored by id and never changed once
// written. Local servers keep them in a folder beside the database; the
// hosted server keeps them in Firestore.
export function diskBlobs(directory) {
  return {
    async write(id, bytes) {
      mkdirSync(directory, { recursive: true });
      writeFileSync(join(directory, id), bytes, { flag: "wx", mode: 0o600 });
    },
    read: async (id) => readFileSync(join(directory, id)),
    remove: async (id) => unlinkSync(join(directory, id)),
  };
}

// Firestore documents hold at most 1 MiB, so each file is split into pieces:
// `<collection>/<id>` records how many, `<collection>/<id>.<n>` holds each.
// All of a file's documents are created or deleted in one batch, and
// creating fails if the file already exists.
const pieceBytes = 900 * 1024;
export function firestoreBlobs(
  firestore,
  { collection = "uploads", cacheBytes = 64 * 1024 * 1024 } = {},
) {
  const files = firestore.collection(collection);
  // Recently read or written files, newest last, to spare Firestore reads.
  const cache = new Map();
  let cached = 0;
  const remember = (id, bytes) => {
    if (bytes.length > cacheBytes) return;
    cache.delete(id);
    cache.set(id, bytes);
    cached += bytes.length;
    for (const [oldest, value] of cache) {
      if (cached <= cacheBytes) break;
      cache.delete(oldest);
      cached -= value.length;
    }
  };
  const forget = (id) => {
    if (!cache.has(id)) return;
    cached -= cache.get(id).length;
    cache.delete(id);
  };
  return {
    async write(id, bytes) {
      const count = Math.max(1, Math.ceil(bytes.length / pieceBytes));
      const batch = firestore.batch();
      batch.create(files.doc(id), { pieces: count, size: bytes.length });
      for (let index = 0; index < count; index++)
        batch.create(files.doc(`${id}.${index}`), {
          bytes: bytes.subarray(index * pieceBytes, (index + 1) * pieceBytes),
        });
      await batch.commit();
      remember(id, bytes);
    },
    async read(id) {
      if (cache.has(id)) {
        const bytes = cache.get(id);
        remember(id, bytes);
        return bytes;
      }
      const head = await files.doc(id).get();
      if (!head.exists) throw new Error("File not found.");
      const pieces = await firestore.getAll(
        ...Array.from({ length: head.get("pieces") }, (_, index) =>
          files.doc(`${id}.${index}`),
        ),
      );
      if (pieces.some((piece) => !piece.exists))
        throw new Error("File is incomplete.");
      const bytes = Buffer.concat(pieces.map((piece) => piece.get("bytes")));
      remember(id, bytes);
      return bytes;
    },
    async remove(id) {
      forget(id);
      const head = await files.doc(id).get();
      if (!head.exists) return;
      const batch = firestore.batch();
      batch.delete(files.doc(id));
      for (let index = 0; index < head.get("pieces"); index++)
        batch.delete(files.doc(`${id}.${index}`));
      await batch.commit();
    },
  };
}
