# Free hosting: Vercel + Render + Neon (no server to manage)

Every site below lets you **sign in with GitHub**, and **none needs a card**. Time needed: about 30–40 minutes.

```
Browsers ──▶ Vercel (website, Next.js)  ──server calls──▶ Render (API + live scores) ──▶ Neon (PostgreSQL)
Android app ─────────────────────────────────────────────▶ Render                    └─▶ SMS Gateway ─▶ your phone ─▶ SMS
UptimeRobot pings Render every 5 minutes so the free API never falls asleep.
```

| Service | What it runs | Free plan notes |
|---|---|---|
| **Neon** (neon.tech) | Database | 0.5 GB storage; it pauses when idle and wakes in about a second |
| **Render** (render.com) | API and live score updates | Sleeps after 15 minutes without traffic; UptimeRobot prevents that. 750 hours a month, enough for one service running non-stop |
| **Vercel** (vercel.com) | Website | Never sleeps |
| **UptimeRobot** (uptimerobot.com) | Keep-awake ping | 50 free monitors |
| **SMS Gateway for Android** (sms-gate.app) | Sign-up and forgot-PIN codes | Free; uses your SIM's normal SMS plan |

You'll need **one random secret** shared by Render and Vercel. Make it now and keep it in Notepad until step 4:
```powershell
# PowerShell on your computer: prints 64 random characters
-join ((1..64) | ForEach-Object { '{0:x}' -f (Get-Random -Max 16) })
```
Call it **BFF secret**.

---

## 1. Database: Neon
1. Go to **https://neon.tech**, choose Sign up, then **Continue with GitHub**.
2. Create a project:
   * Name: `mana-village-cricket`.
   * Postgres version: **16**.
   * Region: **AWS Asia Pacific (Singapore)**.
3. On the project dashboard, click **Connect**:
   1. Turn **Connection pooling off**, to get a direct connection.
   2. Copy the connection string. It looks like `postgresql://neondb_owner:xxxx@ep-xxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`.
   3. Call it **DATABASE_URL**.

## 2. SMS phone
1. On an Android phone with a SIM, install **SMS Gateway for Android** from the Play Store or https://sms-gate.app.
2. Allow SMS permission, turn **Cloud server** on, and tap **Online**.
3. Note the **username** and **password** the app shows.
4. Set the app's battery use to **Unrestricted** (Android settings → Apps → SMS Gateway → Battery). Keep the phone charged and connected.

## 3. API: Render
1. Go to **https://render.com** and choose **Get Started → GitHub**. Let Render see the **ManaVillageCricket** repository.
2. Click **New + → Blueprint**, pick **ManaVillageCricket**, and click **Connect**. Render reads `render.yaml` and shows the service `mana-village-cricket-api` (free, Singapore).
3. It asks for the values marked "sync: false". For **CORS_ORIGINS**, put `https://example.com` for now; you'll fix it in step 5.

   | Key | Value |
   |---|---|
   | `DATABASE_URL` | the Neon connection string from step 1 |
   | `CORS_ORIGINS` | `https://example.com` for now |
   | `BFF_SHARED_SECRET` | your **BFF secret** |
   | `SMS_GATEWAY_USERNAME` | from the app |
   | `SMS_GATEWAY_PASSWORD` | from the app |
4. Click **Apply**. The first build takes about 5 minutes. It then creates all the tables, including the official LGD state, district and mandal lists.
5. When it says **Live**, copy the service address, for example `https://mana-village-cricket-api.onrender.com`. Call it **API address**.
6. Check it by opening `https://<API address>/api/v1/health` in a browser. It should show `{"status":"ok",…}`.

## 4. Website: Vercel
1. Go to **https://vercel.com** and choose **Sign Up → Continue with GitHub**.
2. Click **Add New → Project** and **Import** ManaVillageCricket.
3. Set **Root Directory** to `apps/web` (click Edit, then choose the folder). The framework is detected as **Next.js**.
4. Add these **Environment Variables**:

   | Key | Value |
   |---|---|
   | `BACKEND_URL` | your **API address**, e.g. `https://mana-village-cricket-api.onrender.com` (no trailing slash) |
   | `NEXT_PUBLIC_LIVE_URL` | the same **API address** |
   | `BFF_SHARED_SECRET` | your **BFF secret** (the same as on Render) |
5. Click **Deploy**. It takes about 3 minutes.
6. Copy your website address, for example `https://mana-village-cricket.vercel.app`. Call it **Website address**.

## 5. Connect them
1. On Render, open the API service and go to **Environment**.
2. Set **CORS_ORIGINS** to your **Website address**, for example `https://mana-village-cricket.vercel.app`, with no trailing slash.
3. Click **Save, rebuild and deploy**. This lets browsers receive live score updates.

## 6. Keep the API awake: UptimeRobot
1. Go to **https://uptimerobot.com** and sign up for free.
2. Click **New monitor**:
   * Type **HTTP(s)**.
   * URL `https://<API address>/api/v1/health/live`.
   * Interval **5 minutes**.
3. This check doesn't touch the database, so Neon can still pause when nobody is using the app.

## 7. Try it, and make yourself admin
1. Open your **Website address**, tap **New here? Sign up with OTP**, and sign up with your own number. The code comes by SMS from your gateway phone. Then create your PIN and enter your name.
2. Make yourself platform admin. On your computer, in PowerShell:
   ```powershell
   cd "C:\Users\rama.chandra_homelan\Documents\mana village circket\services\backend"
   $env:DATABASE_URL = "<the Neon connection string>"
   npm run admin:grant -- +91XXXXXXXXXX "Your Name"
   Remove-Item Env:DATABASE_URL
   ```
3. Log out and log in again. **Admin** appears in the menu.

## 8. Android app for your server
```powershell
cd "C:\Users\rama.chandra_homelan\Documents\mana village circket\apps\android"
flutter build apk --release --dart-define=API_BASE_URL=https://<API address>/api/v1 --dart-define=WEB_BASE_URL=https://<Website address>
```
Share `build\app\outputs\flutter-apk\app-release.apk` with testers.

---

## Updating
Push to GitHub (`git push`), and **both Render and Vercel redeploy automatically**. Database migrations run when the API starts.

## Backups
* Neon's free plan keeps a short restore history: open your Neon project → **Backup & Restore**.
* For a copy you keep, back up regularly from your computer with PostgreSQL's `pg_dump`, which is installed with PostgreSQL:
  ```powershell
  & "C:\Program Files\PostgreSQL\16\bin\pg_dump.exe" -Fc -d "<the Neon connection string>" -f "mvc-$(Get-Date -Format yyyyMMdd).dump"
  ```

## When something goes wrong
| Problem | Where to look |
|---|---|
| Website shows "server is unreachable" | Render → service → **Logs**. Is it Live? Is `BACKEND_URL` on Vercel correct? |
| No SMS arrives | Render logs show "SMS gateway …". Check the phone is Online in the app and the username and password are right |
| Live scores don't update instantly | `CORS_ORIGINS` on Render must be exactly the website address; `NEXT_PUBLIC_LIVE_URL` on Vercel must be the API address. Redeploy Vercel after changing it, since it's built into the page |
| API slow on the first visit | UptimeRobot isn't pinging: check the monitor |

## Limits and when to move
* About 0.5 GB of data on Neon's free plan: tens of thousands of matches.
* Render's free instance has 512 MB of memory, plenty for village-scale traffic.
* When you outgrow them, move to Render or Neon paid plans (from about $7 a month), Railway, or a VPS. The `deploy/README.md` kit works unchanged on a VPS; the code doesn't change.
