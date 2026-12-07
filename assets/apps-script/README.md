# Playverse photo cleanup (Google Apps Script)

This small script deletes players' optional profile photos from Cloudinary.
It is the **only** place your Cloudinary API secret is stored.

It does two jobs:

| Job | When | What |
|---|---|---|
| `doPost` (web app) | The host ends a room | Verifies the request with Firebase, then deletes that room's photos |
| `scheduledCleanup` | Every 6 hours | Retries failures and deletes photos of ended, abandoned or deleted rooms (target: within 24 h) |

Everything here runs on free Google Apps Script quotas. No billing account is needed.

---

## 1. Create the project

1. Go to <https://script.google.com> → **New project**. Name it `Playverse Cleanup`.
2. Delete the sample code in `Code.gs` and paste in the contents of `assets/apps-script/Code.gs`.
3. **Project Settings** (⚙️) → tick **Show "appsscript.json" manifest file in editor**.
4. Open `appsscript.json` in the editor and replace it with `assets/apps-script/appsscript.json`.
5. Click **Save** 💾.

## 2. Add Script Properties

**Project Settings → Script Properties → Add script property** for each:

| Property | Value | Where to find it |
|---|---|---|
| `CLOUDINARY_CLOUD_NAME` | e.g. `dxyz123` | Cloudinary Console → Dashboard |
| `CLOUDINARY_API_KEY` | e.g. `123456789012345` | Cloudinary Console → Settings → API Keys |
| `CLOUDINARY_API_SECRET` | your secret | Same page. **Secret — only ever put it here.** |
| `FIREBASE_DATABASE_URL` | e.g. `https://your-project-default-rtdb.asia-southeast1.firebasedatabase.app` | Firebase → Realtime Database (top of the Data tab) |
| `FIREBASE_API_KEY` | the `apiKey` from `js/config.js` | Firebase → Project settings → Your apps. This key is public, not a secret. |
| `ROOT_FOLDER` *(optional)* | `Playverse` | Must match `cloudinary.rootFolder` in `config.js` |

Never put the API secret in `Code.gs`, `config.js`, GitHub, Firebase or Google Sheets.

## 3. Check the setup

1. In the editor's function dropdown choose **`testSetup`** → **Run**.
2. Approve the permissions prompt. It asks to connect to external services and to manage triggers.
   - Google may say the app is unverified, because it's your own script. Click **Advanced → Go to Playverse Cleanup**.
3. Open **Execution log**. You want to see:
   - ✅ Cloudinary OK
   - Firebase HTTP 401 (reachable and locked by rules)
   - ✅ Janitor sign-in OK

## 4. Deploy as a web app

1. **Deploy → New deployment** → ⚙️ **Select type → Web app**.
2. **Execute as:** *Me*. **Who has access:** *Anyone*.
   - Players are anonymous and can't sign in to Google, so the web app must accept anonymous requests.
   - It still refuses anything that Firebase can't verify as "the host of an ended room".
3. **Deploy**. Copy the **Web app URL**. It ends in `/exec`.
4. Paste it into `js/config.js` → `appsScript.cleanupEndpoint`, then commit to GitHub.

**After editing the code later:** use **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**. This keeps the same URL. A *New deployment* would create a new URL.

## 5. Turn on scheduled cleanup

Choose **`setupTrigger`** → **Run**. Check it under **Triggers** (⏰ in the left bar): you should see `scheduledCleanup`, time-driven, every 6 hours.

## 6. Optional: let the janitor purge stale room data

Photo cleanup works without this. The janitor additionally deletes old room *data* from Firebase so your free database stays tidy.

1. Run **`setupJanitor`** and copy the **Janitor UID** from the log.
2. In `assets/firebase/database.rules.json`, replace `JANITOR_UID_NOT_SET` with that UID.
3. Re-publish the rules (Firebase → Realtime Database → Rules → paste → **Publish**).

The janitor can list rooms. It may delete a room only when the database rules allow it: the room ended over 1 hour ago, or has been idle for 24 hours.

## 7. Test it

1. Create a room on your site, upload a photo, and check it appears in Cloudinary under `Playverse/rooms/<CODE>/`.
2. End the room as host. The ended screen should say Cloudinary confirmed deletion.
3. Check Cloudinary → Media Library: the photo is gone.
4. **Simulate a failure:** temporarily change `CLOUDINARY_API_SECRET` to something wrong, end a new room, and see the "will retry" message.
   - Restore the secret and run **`runCleanupNow`**. The log should show `retry-done`.
5. **Abandoned room:** upload a photo, close every tab without ending the room, and run `runCleanupNow` after 18+ hours (or wait for the trigger). The log should show `swept … abandoned`.

## Monitoring

- **Executions** (left bar) lists every run, with errors.
- **`showLog`** prints the last 40 cleanup events and the retry queue. It never logs tokens, secrets or player names.
- A `quota` event means a free quota was reached. Nothing is lost: queued rooms are retried on later runs, and the games keep working with emoji avatars.

## Limits

- Apps Script has daily quotas, for example on URL fetches and trigger run time. Playverse's usage is small, but cleanup can be delayed if a quota runs out.
- Cloudinary's free plan has limited credits and Admin API calls per hour. Deletions that fail are retried for up to 20 runs, about 5 days. After that they're logged as `gave-up` for you to check by hand.
- Deletion is requested and retried but **not guaranteed to be instant**. Cloudinary may keep backups or CDN-cached copies according to its own policies.
