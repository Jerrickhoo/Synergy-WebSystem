// Cloud Functions entry point (see firebase.json and docs/operations/FIREBASE.md).
// `api` serves every /api request that Firebase Hosting rewrites to it;
// `maintenance` calls it once a minute for email delivery and upkeep.
import { onRequest } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { defineSecret } from "firebase-functions/params";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { createApi } from "./api.js";
import { configuration } from "./config.js";
import { openFirestoreStorage } from "./firestore-storage.js";
import { bucketBlobs } from "./blobs.js";

const region = "asia-southeast1";
// Set with `firebase functions:secrets:set NAME`. The rest of the settings
// are plain variables in firebase/functions.env.
const maintenanceSecret = defineSecret("SYNERGY_MAINTENANCE_SECRET");
const secrets = [
  defineSecret("BREVO_API_KEY"),
  defineSecret("BREVO_WEBHOOK_SECRET"),
  defineSecret("EMAIL_FROM"),
  defineSecret("GOOGLE_CLIENT_ID"),
  maintenanceSecret,
];

let ready;
// One workspace per server instance, loaded from Firestore on first use.
const workspaceApi = () =>
  (ready ||= (async () => {
    initializeApp();
    const config = configuration();
    const storage = await openFirestoreStorage(getFirestore());
    const api = createApi({
      config,
      storage,
      blobs: bucketBlobs(getStorage().bucket()),
    });
    // Save anything added while starting (showcase and test accounts).
    await storage.flush();
    return api;
  })().catch((error) => {
    ready = undefined;
    throw error;
  }));

export const api = onRequest(
  {
    region,
    secrets,
    // One instance keeps a single writer; it still serves requests in parallel
    // up to the point where each one saves.
    maxInstances: 1,
    memory: "512MiB",
    timeoutSeconds: 60,
  },
  async (req, res) => {
    const handler = await workspaceApi();
    await handler(req, res, () => {
      res.statusCode = 404;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "Endpoint unavailable." }));
    });
  },
);

export const maintenance = onSchedule(
  {
    region,
    schedule: "every 1 minutes",
    secrets: [maintenanceSecret],
    timeoutSeconds: 120,
    retryCount: 0,
  },
  async () => {
    const response = await fetch(
      `${process.env.SYNERGY_PUBLIC_URL}/api/internal/maintenance`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${maintenanceSecret.value()}`,
        },
      },
    );
    if (!response.ok)
      throw new Error(`Maintenance request returned ${response.status}.`);
  },
);
