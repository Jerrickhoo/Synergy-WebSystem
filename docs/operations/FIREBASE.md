# Firebase deployment

Synergy-WebSystem runs entirely on Firebase. Hosting serves the built frontend and sends every `/api/**` request to one Cloud Function, so the browser stays on a single origin as it did with Netlify and Render. This replaces the Render and Netlify setup in [DEPLOYMENT.md](DEPLOYMENT.md), which still describes local runs, backups and the Synergy-HCI deployment.

| Part               | Service                                         | Code                                                                                                               |
| ------------------ | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Frontend           | Firebase Hosting (`dist/`)                      | [firebase.json](../../firebase.json)                                                                               |
| API                | Cloud Function `api`, `asia-southeast1`         | [server/firebase.js](../../server/firebase.js), packaged by [build-functions.js](../../scripts/build-functions.js) |
| Workspace data     | Firestore, collection `records`                 | [server/firestore-storage.js](../../server/firestore-storage.js)                                                   |
| Uploads and photos | Cloud Storage, `uploads/` in the default bucket | [server/blobs.js](../../server/blobs.js)                                                                           |
| Email and upkeep   | Cloud Function `maintenance`, every minute      | Calls `POST /api/internal/maintenance` on the API                                                                  |
| Secrets            | Secret Manager                                  | Declared in `server/firebase.js`                                                                                   |
| Other settings     | Plain variables                                 | [firebase/functions.env](../../firebase/functions.env)                                                             |

## How saving works

The workspace code is unchanged from the local server: it keeps the whole workspace in memory and saves synchronously. Firestore holds the same records as the SQLite `records` table, one document per account (`account:<id>`) and one per other top-level value (`meta:<name>`).

For each request the API reads the stored revision and reloads if another server saved since. It then runs the request and writes every change in one transaction. It replies only after that write succeeds. A request that would overwrite newer data gets `409 Someone else saved at the same moment` instead. Requests on one instance run one at a time, and `maxInstances: 1` keeps a single writer, so that refusal should not happen in practice.

Sign-in sessions are stored with the workspace as hashes of the token, so cold starts and redeploys keep people signed in. Firestore and Storage rules deny all browser access; only the API reads and writes them.

## One-time setup

You need a Google account with a payment card. Cloud Functions requires the Blaze (pay as you go) plan. A prototype at this size should stay inside the free allowances, and a budget alert tells you if it does not.

1. In the [Firebase console](https://console.firebase.google.com), create a project with the ID `synergy-websystem`, which gives `synergy-websystem.web.app`. If that ID is taken, choose another and replace `synergy-websystem` in [firebase/functions.env](../../firebase/functions.env).
2. Upgrade the project to **Blaze**, then add a budget alert in Google Cloud Billing → Budgets & alerts, for example 5 USD a month.
3. **Firestore Database → Create database**: location `asia-southeast1 (Singapore)`, production rules.
4. **Storage → Get started**: location `asia-southeast1`, production rules.
5. From the repository root:

   ```sh
   npm ci
   npx firebase login
   npx firebase use --add        # pick the project, alias "default"; commit the .firebaserc it writes
   ```

6. Set the secrets. Each command asks for the value:

   ```sh
   npx firebase functions:secrets:set BREVO_API_KEY
   npx firebase functions:secrets:set BREVO_WEBHOOK_SECRET        # 32+ random characters
   npx firebase functions:secrets:set EMAIL_FROM                  # a verified Brevo sender
   npx firebase functions:secrets:set GOOGLE_CLIENT_ID
   npx firebase functions:secrets:set SYNERGY_MAINTENANCE_SECRET  # 32+ random characters
   ```

   To generate a random value: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

7. Deploy: `npm run deploy`. The first deploy asks to enable the Google Cloud APIs it needs (Cloud Functions, Cloud Build, Artifact Registry, Cloud Run, Cloud Scheduler, Secret Manager). Answer yes.
8. Outside Firebase:
   - **Google Cloud → APIs & Services → Credentials**, on the OAuth client: add `https://synergy-websystem.web.app` and `https://synergy-websystem.firebaseapp.com` to Authorized JavaScript origins.
   - **Brevo → Transactional → Settings → Webhooks**: add `https://synergy-websystem.web.app/api/email/brevo-webhook` with the `BREVO_WEBHOOK_SECRET` value as the bearer token, for the events listed under Mentorship email in [DEPLOYMENT.md](DEPLOYMENT.md#mentorship-email).

## Deploying changes

`npm run deploy` builds the frontend (`npm run build`), packages the API into `build/functions` (`npm run build:functions`), and deploys Hosting, both functions and both rules files. Use `npx firebase deploy --only hosting` for a frontend-only change.

After a deploy, check:

```sh
curl -s https://synergy-websystem.web.app/api/health
curl -sI https://synergy-websystem.web.app/ | grep -i content-security-policy
```

Then run the [founder](../testing/FOUNDER-RUNDOWN-HOSTED.md) and [mentor](../testing/MENTOR-RUNDOWN-HOSTED.md) hosted rundowns against the new URL.

Logs: `npx firebase functions:log`, or Cloud Run → `api` → Logs in the Google Cloud console.

## Testing locally

`npm run test:firebase` runs [tests/firebase.test.js](../../tests/firebase.test.js) against the Firestore and Storage emulators (Java 21+). It covers restarts, stored sessions, parallel saves, refused stale writes, the maintenance secret and uploads. `npm run test:unit` skips those tests.

To try the whole deployment locally, package the API and give the emulator dummy secrets:

```sh
npm run build && npm run build:functions
cd build/functions && npm install --omit=dev
# build/functions/.secret.local: one NAME=value line per secret above
# build/functions/.env.local: EMAIL_PROVIDER=stub, so no email reaches Brevo
cd ../.. && npx firebase emulators:start --only hosting,functions,firestore,storage --project demo-synergy
```

The app is then at `http://127.0.0.1:5000`. `npm run build:functions` empties `build/functions`, so repeat the install and the two files after each repackage. The Hosting emulator does not apply the `headers` in `firebase.json`; the live site does.

## Limits

- **One API instance.** It handles every save in turn, so a slow request (a large upload or photo) delays others briefly. Raise `maxInstances` only together with a design for several writers.
- **Cold starts.** After about 15 idle minutes the instance stops. The next request reloads the workspace from Firestore, a few seconds at most. The minute maintenance call usually keeps it running.
- **Request size.** Uploads are limited to 5 MB and profile saves to 14 MB, below the 32 MB Cloud Run request limit. Hosting allows 60 seconds per request.
- **Sign-in emails** are sent before the reply (about half a second), because work after the reply is paused on Cloud Functions.
- **Document size.** A Firestore document holds up to 1 MiB. The largest local account record was 43 KB and the outbox 37 KB when this was written.
