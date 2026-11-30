# Synergy

Synergy is a React/Vite prototype for finding startup collaborators and mentors and completing shared work in deal rooms. It runs without third-party API keys or accounts. Choose **Founder** or **Mentor** in **I'm signing in as**, enter any email and password, and select **Sign in**. Sign in again with the same email and password, in any tab, to come back to the same preview account.

## Run locally

Requires Node.js 24+ and npm (SQLite uses the built-in Node database module).

```sh
npm install
npm run dev
```

Open the URL printed by Vite, normally http://localhost:5173. On Windows PowerShell, use `npm.cmd` and `npx.cmd` if script execution is restricted. Vite also runs the local workspace API; no separate backend command is required. `.env` is optional.

For a built version:

```sh
npm run build
npm start
```

This serves the app and local API at http://localhost:4173. `npm run preview` also includes the API. The app needs its Node server to save work; uploading only `dist/` to a static host is insufficient.

## Present the prototype

### Five-minute founder walkthrough

1. Choose **Founder** and sign in with any email and password. Select **Explore with a sample startup**. Open **David Park** from Home or find him in **Matches**.
2. Choose **Single Session**. Describe the problem (“Students leave our budgeting app during onboarding”), what you tried (“We interviewed twelve teams and shortened the first form”), and the question (“Which experiment should we run next?”). Select **Send mentorship request**. Open David Park's profile again, select **Request sent**, then **Simulate acceptance** in the **Prototype only** box under “Mentorship request sent”. The mentorship room opens. On **Requests**, the same button is in the **View request** dialog.
3. In the Mentorship room, add a short note in **Session prep** and select **Share preparation**. Refresh the page and check that the note is still there. To continue, select **Simulate mentor confirming the goal**, then pick a time in **Schedule**.
4. Select **Simulate the session taking place**. Submit the **Founder follow-up**, then select **Write review** and submit it. The fictional mentor reviews back, both reviews are released and the room reaches **Reviewed**.

Every other format can also be finished with a sample mentor. Each step the mentor would take has its own **Prototype only** button:

- **Quick Ask:** **Simulate mentor answering**.
- **Doc/Pitch Review:** share a document link, then **Simulate mentor delivering the review**.
- **Office Hours:** book a slot from Rafael Lim's profile, then **Simulate the session taking place**.
- **Ongoing Advisory:**
  1. **Simulate mentor confirming the goal**.
  2. Propose a check-in time, then **Simulate mentor confirming the check-in time**.
  3. **Simulate the next check-in taking place** once for each check-in.
  4. Submit your cycle review and select **Finish**, then **Simulate mentor's cycle review**.

Simulated answers, sessions and reviews are labelled as simulated in the room.

Every control that stands in for a fictional collaborator or a simulated payment sits in a dashed **Prototype only** box. These shortcuts work only for preview accounts with fictional sample partners in demo mode; real accounts always need the other person. Founders also see sample startups (Fairtab, PaceCircle, StageBolt, Brightlane) that trade commonly needed help, so the founder exchange shows up in Suggested. Brightlane trades go-to-market help for testers and user research, the help founders most often offer, so a founder who sets up their own startup also has an exchange to try. Startup pairs choose one of four collaboration types, each tied to the need and offer tags it serves: **Evaluation and Feedback** (Beta Testers, Product Feedback, User Research), **Audience Swap** (Co-Marketing, Distribution), **Technical Development** (Technical Development, Product Design) and **Funding** (Fundraising, Pricing Strategy). Mentors offer **Mentorship**, with focus areas (Technical, Product, Marketing, Financial) taken from the tags they offer. The suggested type is the one that links what one side offers with what the other needs; a need for testers alone suggests Evaluation and Feedback, and with nothing in common it is Technical Development. A tag can't be both something a startup needs and something it offers. A founder exploring with the sample startup sees whose profile they are using on Home.

The first time a founder signs in with new credentials, Synergy asks how to start: **Set up my startup** opens an empty Edit profile, where needs and offers are picked from the standard tags, and **Explore with a sample startup** uses Maria Santos’s sample company. Mentor previews start ready to mentor, with one sample request. Signing in later with the same email and password returns to the same account, profile and rooms, including room links opened in a new tab; a different password for a used email is refused. The role is account-wide: signing in as the other role asks first, because other open tabs switch too, and a room that belongs to the other role offers **Switch to founder** (or mentor). Preview emails must look like real addresses but receive no mail. The directory is fictional. Use the two-account setup below to see a real founder and mentor work together inside the local workspace. Demo email uses a stub and checkout uses simulated payments.

### Five-minute mentor walkthrough

1. Choose **Mentor** and sign in with a new email and password. You are **Alex Navarro**, a preview mentor. Home and **Requests** show four requests from fictional startups, one per format: **AccessLearn** (Single Session), **CampusKit** (Quick Ask), **LedgerLeaf** (Doc/Pitch Review) and **ClinicBridge** (Ongoing Advisory).
2. Open AccessLearn's request, read the problem, what they tried and their question, then select **Accept**. The mentorship room opens with the request inside it.
3. In **Mentorship goal**, select **Confirm goal**. Open **Schedule** and pick a time.
4. Select **Simulate the session taking place**. AccessLearn shares a simulated follow-up, and your private review opens. Select **Write review** and submit it. The fictional founder reviews back, and the room reaches **Reviewed**.

Each other format can be finished the same way. Every step the founder would take has its own **Prototype only** button:

- **Quick Ask:** **Deliver response**, then **Simulate founder marking it helpful**.
- **Doc/Pitch Review:** **Simulate founder sharing the document**, deliver your review, then **Simulate founder logging revisions**.
- **Ongoing Advisory:**
  1. **Confirm goal**, then **Simulate founder proposing a check-in time**, then **Confirm check-in time**.
  2. **Simulate the next check-in taking place** once for each check-in.
  3. Submit your cycle review, then **Simulate founder's cycle review**, then **Finish**.
- **Office Hours:** open a slot in **Calendar**, select **Simulate a founder booking this slot**, then **Simulate the session taking place**. If you cancel the booked session, **Simulate founder booking another slot** books your next open one.
- **Upgrade:** after a delivered answer or a held session, propose an upgrade, then choose **Simulate acceptance** or **Simulate decline**. An upgrade to a format you priced can only be declined here, because a fictional founder can't pay; use two accounts to try a paid upgrade.

When Requests is empty, **Get another sample request** brings one in, in a format you offer. In chat and action items, a note reminds you that fictional founders don't reply.

Mentors can also reach out first: **Startups** in the sidebar lists startups ranked by the needs you can help with, and **Simulate acceptance** opens a room that starts from the startup's own goal.

### Two-account walkthrough

1. Set `SYNERGY_DEMO_MODE=false`, restart the server, and create separate Founder and Mentor accounts. Submit the mentor application and approve it with a configured moderator account. Use a separate local database for this walkthrough.
2. Give both accounts complete profiles, with the mentor offering the type of help the founder needs.
3. From Matches, send a structured mentorship request or start a founder exchange. Open the mentor's Requests inbox to accept, decline or refer. Founders can also book public Office Hours slots directly.
4. Agree on terms and confirm milestones for founder exchanges. In a Mentorship Room, use the format-specific controls for goals, prep, scheduling, attendance, shared notes and action items.
5. Submit private reviews when the review window opens. Feedback is released after both reviews arrive or the window closes. Single Sessions prompt for a founder follow-up. Ongoing Advisory reserves four check-ins over eight weeks by default and uses a cycle review to decide whether to continue.
6. Use Updates for unread activity, match suggestions, deadlines and upcoming-session reminders. Settings provides Light/Dark appearance, confirmed active-profile switching, unblocking, **Download my data** (a JSON export) and a collapsed Danger zone containing profile visibility, session management and account deletion.

Prototype Matches includes 33 fictional collaborators: 19 startups and 14 mentors, with a mix of local illustrated avatars and initials. Every standard tag is offered by at least two of them. Suggested shows eligible profiles with at least 30% fit that also offer at least one of your stated needs (for mentors: that need help the mentor offers); Browse all also includes weak and zero-fit profiles, and an empty Suggested list shows the closest profiles. When a stated need is not covered by any suggestion, Matches offers **Get notified when someone offers** that need. Scores use the normal matching algorithm. Restart an already-running server to load the expanded directory. Versioned fixture refreshes preserve edited sample profiles and existing references. See the [Phase 2 delivery notes](docs/ux/PHASE-2-DELIVERY.md) for sparse/no-suggestion reference scenarios and verification.

The sidebar button next to the logo collapses the sidebar to an icon rail on desktop, and each browser remembers the choice. On tablets the rail opens the full sidebar over the page; see the [collapsible sidebar delivery](docs/ux/COLLAPSIBLE-SIDEBAR-DELIVERY.md).

Match details now lead with identity, relevant support and a collaboration action panel, with the numerical fit breakdown available on demand. Profile viewing and editing have separate layouts for founders and mentors; drafts stay in the current browser tab and role until saved or canceled. Updates supports All/Unread filtering, date groups, relative times and the same rows in the header preview. Generated updates retain their first-seen time across polling and server restarts; session times and UTC deadlines remain separate. See the [Phase 3 delivery notes](docs/ux/PHASE-3-DELIVERY.md).

Founder exchange rooms include a **Task board** with cards, priorities, milestones and deadlines. Mentorship rooms use founder-owned action items. Mentors manage recurring Office Hours in **Calendar**, and both participants can download session files or subscribe to a private calendar feed. The server checks scheduling conflicts and capacity. Sessions display in the viewer's time zone.

Mentor Home shows ranked requests, today's sessions, attendance, follow-ups and capacity. **Mentees** groups active rooms by stage. **Impact** shows mentoring stats, badges, agreed testimonials and a certificate with volunteer and paid hours. The moderation area covers approvals, disputes, safety, attendance and payments, along with mentoring settings and launch metrics. [Mentor-side roadmap](docs/product/MENTOR-ROADMAP.md)

v1.1 adds simulated paid mentoring. Complete simulated payout setup in Settings, set a format price, then use separate founder and mentor accounts to request, accept and pay. Checkout offers success, failure and expiry controls. Payment records cover session payouts, refunds, advisory cycles and moderator disputes. Set `PAYMENTS_PROVIDER=simulated` and set `PAYMENTS_WEBHOOK_SECRET` to verify signed callbacks. The [v1.1 checklist](docs/product/V1.1-IMPLEMENTATION.md) tracks verification and the live-provider requirements.

Post-test polish phases A–F are complete: custom dropdowns across the app, compact Updates, a notification preview positioned below the header, a quiet workspace background, a dedicated Danger zone, confirmed voluntary sign-out and simpler profiles with one completion ring. Active profile switching now lives in Settings. The [baseline](docs/ux/POST-TEST-POLISH-BASELINE.md) inventories the controls; [A–B delivery](docs/ux/POST-TEST-POLISH-DELIVERY.md), [C–D delivery](docs/ux/POST-TEST-POLISH-CD-DELIVERY.md) and [E–F cleanup/release review](docs/ux/POST-TEST-POLISH-EF-DELIVERY.md) record acceptance. Documentation is categorized, obsolete native-dropdown CSS is removed, and the final unit/browser/build checks pass.

Matching, profile editing, in-app notifications, uploads and collaboration run locally. The durable outbox uses a stub by default. A deployed workspace can enable Brevo for mentorship emails and sign-in emails: signup verification (a new account waits on "Check your inbox" until the address is verified), password reset and new sign-in alerts. New request emails default to a daily digest at 08:00 in the mentor's time zone, with an instant option in Settings. Actions that need attention remain visible in Updates. [Email setup](docs/operations/DEPLOYMENT.md#mentorship-email)

`SYNERGY_REQUIRE_VERIFICATION=false` is the local default; Render enables it. When enabled, affiliation verification by a moderator is required to send or accept introductions. Browsing, searching, profile editing and saving remain available. Accelerator, university, community and referral evidence are supported without a business domain. Preview accounts remain exempt. Moderation queues and escalated disputes show three-weekday due dates and overdue status. Pair scores use symmetric factors (`reciprocal-v3`), with unchanged weights and the existing uneven-audience cap; saved room snapshots retain their original algorithm. See the [founder audit delivery](docs/ux/FOUNDER-UX-AUDIT-DELIVERY.md).

`SYNERGY_DEMO_MODE=true` is the default locally and in Render. Set it to `false` only if you want to use local signup and password validation instead of simulated sign-in. This does not enable external authentication. Local passwords are salted and hashed with scrypt. A role-preview password only reopens that preview account; deleting one requires its current session and typing DELETE, without a password prompt.

Outside production the server also adds two dev logins for testing: `startup@gmail.com` (a founder) and `mentor@gmail.com` (an approved mentor), both with the password `123123123` and a finished profile. They sign in only with `SYNERGY_DEMO_MODE=false`: in demo mode the sign-in form opens a preview account for any email, these included, and previews never see them in Matches, since nobody could answer their requests. They never receive email. Set `SYNERGY_DEV_ACCOUNTS=false` to turn them off: they are not added, and ones already saved cannot sign in, keep a session or appear in Matches. Set `true` to add them in production; `render.yaml` leaves them off.

With demo mode off, Matches lists only other real accounts, so it starts empty. To fill it for a demo, add private sample people from the bottom of Matches, or have a moderator add sample accounts for everyone (below). In **Requests**, select **Simulate acceptance** on a pending request or mentorship request to a sample account. From there a sample account behaves like a demo-mode sample: in a Deal Room it answers terms, milestones and reviews on its own, and a Mentorship room offers the _Prototype only_ buttons to confirm the goal and hold the session. The fictional showcase accounts that used to fill Matches (`npm run seed:showcase`, `SYNERGY_SHOWCASE_PROFILES`) are gone: the server deletes any still saved when it starts, closing their rooms and requests.

### Sample accounts API

Matches can be filled with sample startups and mentors from the public [DummyJSON users API](https://dummyjson.com/docs/users). It needs no key.

- **Anyone signed in**, including a preview account in demo mode: at the bottom of **Matches**, under **Add sample people from DummyJSON**, choose **Startups** or **Mentors** (mentors get startups) and how many (1–5), then select **Add from DummyJSON**. These people are private: they show only in your own Matches, up to 20 per account. **Edit or delete them** lists them, each with **Edit** and **Delete**, and **Remove all** deletes every one. Deleting your account deletes them too.
- **Moderators** add people for everyone: open **Moderation**, find **Sample accounts**, choose a role and how many (1–10), and select **Add from DummyJSON**. Each row can be edited or deleted.

DummyJSON supplies each person's name, job title, department, company and university. Synergy builds the rest of the profile from them: the industry and offers come from the department, and the stage, team size and needs come from the person's id. That way the accounts score in Matches like any finished profile. Sample accounts can't sign in and never receive email, and they accept requests through the **Simulate acceptance** shortcut. A person you can already see isn't imported again for the same role. If DummyJSON can't be reached, nothing is added and the error says so (502).

Every route needs a session (`Authorization: Bearer <token>`). Moderators manage the shared sample accounts and their own private ones; everyone else manages only their own, and someone else's private ones read as not found (404).

| Method   | Path                       | Does                                                                                                                                                                 |
| -------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/sample-accounts`     | Lists the sample accounts you manage                                                                                                                                 |
| `GET`    | `/api/sample-accounts/:id` | Reads one                                                                                                                                                            |
| `POST`   | `/api/sample-accounts`     | Imports people from DummyJSON: `{ "role": "founder", "count": 3, "visibility": "private" }`. `visibility` is `private` (1–5 people) or `everyone` (moderators, 1–10) |
| `PUT`    | `/api/sample-accounts/:id` | Edits the name and profile fields: `{ "values": { "bio": "…" } }`                                                                                                    |
| `DELETE` | `/api/sample-accounts/:id` | Deletes one, closing its rooms and requests like any account deletion                                                                                                |

Imports are limited to 6 a minute per account, as DummyJSON is a free service. The code is in `server/sample-accounts.js`, and `tests/sample-accounts.test.js` and `tests/rest.test.js` cover every route.

### Workspace resources

The main things a person works with are also resources. Each is a thin layer over the same workspace calls the app makes through `POST /api/action`, so sessions, ownership and validation are checked in one place. Every route needs `Authorization: Bearer <token>`. `role` (`founder` or `mentor`, defaulting to the account's current role) picks which side of the account to read. Bad input answers 400 with a message per field, a failed profile check 422, something that isn't yours 404, and the wrong method 405 with an `Allow` header.

| Method   | Path                                 | Does                                                                                                                                                                                                                                          |
| -------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/matches`                       | One page (12) of Matches, searched, filtered and sorted on the server: `tab` (suggested, saved, browse), `search`, `type`, `industry`, `engagement`, `minFit`, `maxPrice`, `availableNow`, `freeOnly`, `sort` (fit, trust, relevance), `page` |
| `GET`    | `/api/matches/:id`                   | One profile with its fit score, the factors behind it, whether you saved it and your room with them                                                                                                                                           |
| `GET`    | `/api/profile`                       | Your profile                                                                                                                                                                                                                                  |
| `PUT`    | `/api/profile`                       | Changes profile fields: `{ "values": { "bio": "…" } }`. Fields you don't send keep their value. Photos change from Edit profile                                                                                                               |
| `GET`    | `/api/rooms`                         | Your rooms, most recent activity first                                                                                                                                                                                                        |
| `GET`    | `/api/rooms/:id`                     | One room                                                                                                                                                                                                                                      |
| `POST`   | `/api/rooms/:id/messages`            | Sends a message: `{ "message": "…" }` (201)                                                                                                                                                                                                   |
| `GET`    | `/api/rooms/:id/tasks`               | The room's tasks (action items in a mentorship room)                                                                                                                                                                                          |
| `POST`   | `/api/rooms/:id/tasks`               | Adds one: `{ "title": "…" }` (201). `description`, `status` (todo, doing, done), `priority` (low, normal, high), `assignee`, `dueDate` and `milestoneId` are optional                                                                         |
| `GET`    | `/api/rooms/:id/tasks/:taskId`       | One task                                                                                                                                                                                                                                      |
| `PATCH`  | `/api/rooms/:id/tasks/:taskId`       | Changes the fields sent: `{ "status": "doing", "version": 2 }`. Fields you don't send keep their value                                                                                                                                        |
| `DELETE` | `/api/rooms/:id/tasks/:taskId`       | Deletes one; `?version=2` is optional                                                                                                                                                                                                         |
| `GET`    | `/api/notifications`                 | Your Updates; `?unread=true` for unread only                                                                                                                                                                                                  |
| `PATCH`  | `/api/notifications/:id`             | Marks one read: `{ "read": true }`                                                                                                                                                                                                            |
| `GET`    | `/api/holidays?country=PH&year=2026` | Public holidays from Nager.Date (below); `country` defaults to the one your Office Hours are checked against                                                                                                                                  |
| `GET`    | `/api/holidays/countries`            | The countries Nager.Date covers, and the one your Office Hours are checked against                                                                                                                                                            |

Search in Matches ranks results by how well they match (`src/data/match-search.js`). Every word typed must match somewhere. A whole word counts most, then the start of a word ("budg" finds "budgeting"), then part of one, then, from four letters on, a word with a small typo ("fundrasing" finds "fundraising"). Case and accents are ignored. Where a word matches counts too: a name outranks a tag, and a tag outranks the description. While searching, **Sort by** offers **Best match** and uses it unless another order is chosen (`sort=relevance` in the API). Each result carries `search` with its score, the fields it matched in and the words to highlight, so the card marks them, and says where it matched when none of those words is on the card.

The **Matches** page uses `GET /api/matches`: typing a search waits 250 ms for a pause, other changes ask at once, a newer request replaces an older one, and a live update asks again. The first page loads behind placeholder cards; after that the last results stay on screen while the next load, and a failed request offers **Try again**. The code is in `server/rest.js` and `src/data/match-query.js` (shared by the server and the page), and `tests/rest.test.js` covers every route.

Both people in a room create, read, update and delete its tasks, and the room's task board uses these routes for every change. Each task has a `version` that goes up on every change. A `PATCH` or `DELETE` that sends the version it was read with is refused with 409 if the other person changed the task since, so nobody overwrites a change they haven't seen; without one, it applies to the latest. The workspace's own rules still apply: a title of 1–160 characters, a status and priority from the lists above, an owner who is in the room, and in a mentorship room the founder owns every action item and only they mark one done (403). A closed room's tasks can be read but not changed. `tests/rest.test.js` covers the routes and `tests/crud.spec.js` the board and sample people in the browser.

### Office Hours and public holidays

Opening an Office Hours slot checks the [Nager.Date public holiday API](https://date.nager.at), which is free and needs no key. If the slot's date is a public holiday, nothing opens yet: the form says which one ("Fri, Jun 12 is Independence Day, a public holiday in the Philippines.") and offers **Open slot anyway** or **Change the slot**. A weekly slot checks every date in the 30-day booking window and lists each holiday it finds, with **Open and skip those dates** (they're skipped like **Skip a date**), **Open on every date** or **Change the slot**. Only nationwide holidays count; regional ones don't.

The country is the one chosen under **Warn me about public holidays in**, kept with the mentor's profile. It defaults to the country of the mentor's time zone, from the IANA time zone table in `src/data/time-zone-countries.json` (`node scripts/generate-time-zone-countries.js zone.tab` rebuilds it). **Don't check holidays** turns the check off.

`/api/action` fetches the holidays a slot needs before checking it, and keeps each country's year for a day. If Nager.Date can't be reached, the slot opens anyway and the message says holidays couldn't be checked; a failure is remembered for five minutes so a down service isn't asked on every request. The code is in `server/holidays.js` and `server/office-hours.js`; `tests/holidays.test.js` and `tests/office-holidays.test.js` use a stand-in for Nager.Date, as does the browser test server.

### Live updates

Open tabs hear about changes from the server instead of asking every second and a half:

| Method | Path                           | Does                                                                                                                                                                                    |
| ------ | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/events`                  | A Server-Sent Events stream. It sends `ready` on connect and `change` with the new revision after each save; saves less than 30 ms apart are sent as one. It carries no workspace data. |
| `GET`  | `/api/state?role=&since=&key=` | The signed-in person's workspace, or `{ "unchanged": true }` when what they see is the same as their last copy.                                                                         |

A tab opens the stream with its usual `Authorization: Bearer` header (it reads it with `fetch`, so the token never appears in a URL). On `change`, it asks `/api/state`. The `key` it sends includes a fingerprint of the view it already has, so when someone else saves something this person doesn't see, the answer is `unchanged` instead of the whole workspace again. A background tab closes its stream, and signing out ends it. Tabs check once a minute anyway, and if the stream can't open (a proxy that won't stream, for example), they go back to checking every 1.5 seconds until it reconnects. The code is in `server/events.js` and `src/state/events.js`, and `tests/realtime.test.js` covers both.

A save writes only the records that changed. When an action is refused or a write fails, the workspace is rebuilt from the storage cache of the last commit, decoding only the records that changed. Before, every save kept a full extra copy of the workspace for that.

## Storage and account controls

New workspaces use transactional SQLite with WAL at `.data/synergy.sqlite`. The previous neighboring `synergy.json` is imported once when an empty default database is opened; its original is preserved. Explicit JSON paths remain supported. Uploads live beside the database in `uploads/`. Set `SYNERGY_DATA_FILE` to change the location. Run one application writer per database.

The local API requires an account session and enforces profile ownership and room membership. Simulated partner behavior exists only for prototype preview accounts working with server-verified fictional fixtures, with demo mode enabled. A fictional partner can accept a pending introduction or mentorship request, and a fictional mentor can confirm a mentorship goal, through explicit simulation actions. Goal simulation uses the same confirm-goal rule as a real mentor. Fictional exchange partners can also respond to terms, milestones, revisions and reviews. Repeated requests reuse the same room. Real accounts, real counterpart profiles, other preview accounts, withdrawn introductions and hidden or blocked profiles cannot use this exception, and terms, confirmations, dispute resolutions and reviews between real accounts always require the other participant. Tokens are scoped to a browser tab and survive refreshes. Sessions are saved with the workspace, keyed by a hash of the token, so they also survive a server restart. Prototype accounts and edits remain in the database after sign-out and are not automatically deleted. Preview passwords are salted and hashed with scrypt, and the preview email is stored apart from password sign-in, so it never becomes a local account login. To present an empty workspace, use a new data file.

Light is the first-visit appearance, independently of the operating system. Settings persists an explicit Light/Dark choice in browser local storage and applies it before React renders. Profiles keep unpublished drafts separately per account, role and tab. Typing, blur and Enter in a text field do not publish changes; activate **Save profile** explicitly. Enter in a multiline field inserts a newline. Cancel restores the published profile. Role switching confirms the current and target profiles and keeps separate drafts. Successful sign-out clears this tab's drafts; a failed request keeps the session, drafts and retryable dialog.

**Change photo** accepts JPEG, PNG and WebP up to 5 MB, with preview, replacement and removal. Photos remain part of the draft until Save profile succeeds. The server decodes and validates photos with Sharp, rejects corrupt, animated or over-40-megapixel images, removes metadata and stores a bounded WebP beside the database using the existing file infrastructure. Images are served only to an authenticated owner, an eligible viewer or an existing collaborator; old/replaced photos are no longer served. Include uploads in backups as usual. Blank offer/need entries are discarded and whitespace-only About me remains subject to the existing required-field rule.

Match filters accept any whole minimum-fit percentage from 0 to 100 inclusive; an empty field or Reset means no minimum. Apply narrows the current Suggested, Browse or Saved list without changing scores or eligibility. Saved state persists across cards, details, Saved and Home. **Report collaborator** in match details' Safety and privacy and room reporting both save to the moderator queue, including the authenticated reporter and reported profile IDs. Reporting requires a reason, accepts optional details, and does not block. Blocking remains a separate confirmed action. See the [R1–R19 delivery record](docs/ux/UI-INTERACTION-DELIVERY.md) for implementation and verification evidence.

Visibility pauses discovery and pending introductions. Blocking withdraws introductions, closes unfinished rooms and prevents further chat. Deletion removes private account details, revokes sessions and anonymizes names in shared history; agreements, evidence, messages and released reviews remain available to collaborators. Backup snapshots follow the operator's retention policy.

Matching uses Unicode-aware word coverage and separately recorded algorithm and weight versions. Exchanges score both directions of need/offer coverage; mentorship compares founder needs with mentor offers and expertise. Missing inputs earn no positive signal. Scores describe provisional profile fit.

Set `SYNERGY_ADMIN_EMAILS` to allow specific local password accounts to moderate. Moderation supports reports, disputes, account suspension, affiliation review, proposed vocabulary, reusable engagement templates and versioned matching weights. Role-preview accounts receive no moderator privileges. Decisions are audited.

This repository deploys to one free Render service with its data in Firebase Firestore; see [FIREBASE.md](docs/operations/FIREBASE.md). [DEPLOYMENT.md](docs/operations/DEPLOYMENT.md) covers local runs, backups and recovery. `npm run benchmark` runs a disposable synthetic local concurrency check.

## Checks

For a full manual walkthrough with test accounts, steps and expected results, see the [test-case runthrough](docs/testing/TEST-CASE-RUNTHROUGH.md).

```sh
npx playwright install chromium firefox webkit
npm run check:references
npm run check:format
npm run test:unit
npm run test:e2e
npm run build
```

Checks cover account isolation, simulated sign-in and role selection, profile editing, matching, shared terms, evidence, milestone revisions, blind reviews, moderation, unread updates, private files, backups, storage failures and accessibility. Four browser projects use isolated databases on ports 5181–5184. Verification and mentor approval have separate servers on ports 5185 and 5186, and simulated payments one on port 5187 with a test clock. They include both mentorship initiation directions, keyboard task cards, milestone menus and dialogs, phone reflow and accessibility preferences. Removed service endpoints are checked to return 404.

## Source layout

- `server/workspace.js`: accounts, matching, introductions, shared rooms, sessions and simulated sign-in and role selection.
- `server/api.js`: local JSON API and Vite integration.
- `server/features.js`: collaboration lifecycle, moderation and in-app notifications.
- `server/delivery.js` and `server/mentor-email.js`: durable outbox, email stub, Brevo adapter and suppression.
- `server/storage.js`: transactional SQLite persistence and atomic JSON compatibility.
- `server/accounts.js`: visibility, blocking, exports, sessions and deletion.
- `server/operations.js` and `server/backup.js`: storage readiness and consistent backups.
- `server/start.js`: server for the built app.
- `src/state/`: UI state, local API synchronization, routing and validation.
- `src/data/`: matching, collaboration rules and reusable engagement templates.
- `src/components/` and `src/pages/`: interface and workflows.
- `tests/`: state, backend, local API and browser checks.

The [documentation index](docs/README.md) links product references, operations, architecture plans, UX delivery and archived reviews. [Source and stylesheet ownership](docs/maintenance/SOURCE-LAYOUT.md) explains the CSS cascade and generated/data boundaries. [Historical audits](docs/archive/AUDIT.md) and [QA records](docs/archive/QA-REPORT.md) retain earlier development results; their integration descriptions do not describe the current prototype.
