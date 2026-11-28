import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Uploaded files and profile photos, stored by id. Local servers keep them in
// a folder beside the database; the Firebase deployment uses Cloud Storage.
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

// `bucket` is a firebase-admin Storage bucket. Files are private: the API
// checks access and serves them itself.
export function bucketBlobs(bucket, prefix = "uploads/") {
  const file = (id) => bucket.file(prefix + id);
  return {
    write: (id, bytes) =>
      file(id).save(bytes, {
        resumable: false,
        contentType: "application/octet-stream",
        // Never replace an existing file, like the local `wx` flag.
        preconditionOpts: { ifGenerationMatch: 0 },
      }),
    read: async (id) => (await file(id).download())[0],
    remove: (id) => file(id).delete(),
  };
}
