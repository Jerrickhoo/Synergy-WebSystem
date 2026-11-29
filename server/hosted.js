// The hosted server keeps the workspace and uploads in Firestore instead of
// local files, which Render's free plan wipes on every deploy and restart.
import { cert, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { createApi } from "./api.js";
import { openFirestoreStorage } from "./firestore-storage.js";
import { firestoreBlobs } from "./blobs.js";

export async function createHostedApi(config) {
  const key = config.firebaseServiceAccount;
  const app = initializeApp({
    credential: cert(key),
    projectId: key.project_id,
  });
  const firestore = getFirestore(app);
  // One Render instance is the only writer (render.yaml: numInstances 1).
  const storage = await openFirestoreStorage(firestore, { singleWriter: true });
  const api = createApi({ config, storage, blobs: firestoreBlobs(firestore) });
  // Save anything changed while starting (test accounts added, retired
  // showcase accounts deleted).
  await storage.flush();
  console.log(`Workspace storage: Firestore (${key.project_id}).`);
  return api;
}
