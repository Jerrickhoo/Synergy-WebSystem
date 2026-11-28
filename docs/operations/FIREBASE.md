# Deployment: Render and Firestore

Synergy-WebSystem runs on two free services. One Render web service serves both the site and the API, and Firebase Firestore (Spark plan) holds all data, uploads included. Without Firestore, Render's free plan would wipe every account and upload on each deploy or restart. [DEPLOYMENT.md](DEPLOYMENT.md) still covers local runs, backups and the Synergy-HCI deployment.

| Part                   | Where                                                                            | Code                                                                       |
| ---------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Site and API           | Render web service `synergy-websystem`, Singapore, free plan, one instance       | [render.yaml](../../render.yaml), [server/start.js](../../server/start.js) |
| Workspace data         | Firestore collection `records` in project `synergy-websystem`, `asia-southeast1` | [server/firestore-storage.js](../../server/firestore-storage.js)           |
| Uploads and photos     | Firestore collection `uploads`                                                   | [server/blobs.js](../../server/blobs.js)                                   |
| Email and upkeep       | The server's own minute timer                                                    | [server/start.js](../../server/start.js)                                   |
| Firestore access rules | Deny all browser access                                                          | [firebase/firestore.rules](../../firebase/firestore.rules)                 |

The server uses Firestore when `FIREBASE_SERVICE_ACCOUNT` is set ([server/hosted.js](../../server/hosted.js)). Without it, as in local development and the tests, it uses the SQLite file as before.

## How saving works

The workspace code is the same as the local server's: the whole workspace is kept in memory and saved synchronously. Firestore holds the same records as the SQLite `records` table. There is one document per account (`account:<id>`) and one per other top-level value (`meta:<name>`).

Requests and the minute timer take turns. Each one runs, then writes every change in one Firestore transaction, and the reply is sent only after that write succeeds. The transaction checks the stored revision first. If another server saved in the meantime, for example the old instance during a deploy, the write is refused. The request then gets `409 Someone else saved at the same moment. Please try again.`, and the server reloads from Firestore.

Because one server does all the writing, it trusts its own copy and does not read Firestore before each request. That keeps the frequent browser polling inside Spark's 50,000 reads a day. The cost is that a change made directly in the Firebase console is seen only after the next restart or refused save.

Sign-in sessions are stored with the workspace as hashes of the token, so restarts keep people signed in. Each upload is split into documents of up to 900 KB (the Firestore limit is 1 MiB), all written in one batch. The server keeps up to 64 MB of recently used files in memory to save reads.

## One-time setup

1. **Firebase key.** In the Firebase console, open Project settings → Service accounts → Generate new private key. This downloads a JSON file that gives full access to the project. Never commit it or share it. If it leaks, delete it in the same screen and generate a new one.
2. **Firestore rules.** From the repository root, run `npm ci`, then `npx firebase login`, then `npm run deploy:rules`. The rules deny all browser access, which matches Firestore's production default. Only the server, using the key, reads and writes.
3. **Render.** In Render, choose New → Blueprint, then select the Synergy-WebSystem repository. Render reads [render.yaml](../../render.yaml) and asks for:
   - `FIREBASE_SERVICE_ACCOUNT`: paste the entire contents of the JSON file.
   - `BREVO_API_KEY`, `EMAIL_FROM` (a verified Brevo sender) and `GOOGLE_CLIENT_ID`.
   - `SYNERGY_ADMIN_EMAILS`: the email of at least one password account that moderates. Founders need a moderator to approve their affiliation before they can send or accept requests, because verification is required and nobody can approve their own. The built-in founder test account starts verified.

   Render generates `BREVO_WEBHOOK_SECRET` itself.

4. **Google sign-in.** In Google Cloud → APIs & Services → Credentials, open the OAuth client. Add `https://synergy-websystem.onrender.com` to its Authorized JavaScript origins.
5. **Brevo webhook.** In Brevo → Transactional → Settings → Webhooks, add `https://synergy-websystem.onrender.com/api/email/brevo-webhook`. Use the `BREVO_WEBHOOK_SECRET` value from Render's Environment tab as the bearer token. Pick the events listed under Mentorship email in [DEPLOYMENT.md](DEPLOYMENT.md#mentorship-email).

If Render gives the service a different address, replace `synergy-websystem.onrender.com` in `SYNERGY_PUBLIC_URL` in render.yaml and in steps 4 and 5.

## Deploying changes

Render deploys `main` automatically after each push. After a deploy, check:

```sh
curl -s https://synergy-websystem.onrender.com/api/health
```

The Render log shows `Workspace storage: Firestore (synergy-websystem).` at start-up. Then run the [founder](../testing/FOUNDER-RUNDOWN-HOSTED.md) and [mentor](../testing/MENTOR-RUNDOWN-HOSTED.md) hosted rundowns against the new address.

## Testing locally

`npm run test:firebase` runs [tests/firebase.test.js](../../tests/firebase.test.js) against the Firestore emulator, which needs Java 21 or newer. It covers restarts, stored sessions, parallel saves with the minute timer, refused stale writes, the deploy overlap, and uploads larger than one document. `npm run test:unit` skips those tests.

## Limits

- **Sleep.** After 15 idle minutes Render stops the free service. The next visit wakes it in about a minute and reloads the workspace from Firestore. While it sleeps, scheduled emails wait.
- **Spark quotas.** Each day Spark allows 50,000 reads, 20,000 writes and 20,000 deletes, with 1 GiB stored. Every save writes its changed documents, and every start-up reads the whole workspace. A class demo stays far below these limits. Check the Firestore usage tab if many people use it at once.
- **One instance.** Keep `numInstances: 1`. A second server would be refused on almost every save.
- **Document size.** A Firestore document holds up to 1 MiB. The largest local account record was 43 KB and the outbox 37 KB when this was written.
