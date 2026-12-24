# Free hosting: Vercel + Render + Neon (no server to manage)

Every site below lets you **sign in with GitHub**, and **none needs a card**. Time needed: about 30–40 minutes.

```
Browsers ──▶ Vercel (website, Next.js)  ──server calls──▶ Render (API + live scores) ──▶ Neon (PostgreSQL)
Android app ─────────────────────────────────────────────▶ Render
UptimeRobot pings Render every 5 minutes so the free API never falls asleep.
```

| Service | What it runs | Free plan notes |
|---|---|---|
| **Neon** (neon.tech) | Database | 0.5 GB storage; it pauses when idle and wakes in about a second |
| **Render** (render.com) | API and live score updates | Sleeps after 15 minutes without traffic; UptimeRobot prevents that. 750 hours a month, enough for one service running non-stop |
| **Vercel** (vercel.com) | Website | Never sleeps |
| **UptimeRobot** (uptimerobot.com) | Keep-awake ping | 50 free monitors |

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

## 2. How people sign up (no SMS)
Nothing to set up: there are **no SMS codes**.
* **Sign up:** mobile number, name and a 4-digit PIN.
* **Log in:** mobile number and PIN.
* **Forgot PIN:** the person asks their **village admin**. The admin opens the village → **Manage → Members** and taps **Reset PIN** next to the person's name, then tells them the 6-digit code shown.
  * The code works once, for 24 hours.
  * The person taps **Forgot PIN?** on the login page and enters their number, the code and a new PIN.
  * Village admins reset ordinary members, and the owner also resets admins. Only a platform admin (you) can reset an owner's PIN, from **Admin → Users**.
* **SMS codes later?** See "Turning on SMS codes" at the end of this guide.

## 3. API: Render
1. Go to **https://render.com** and choose **Get Started → GitHub**. Let Render see the **ManaVillageCricket** repository.
2. Click **New + → Blueprint**, pick **ManaVillageCricket**, and click **Connect**. Render reads `render.yaml` and shows the service `mana-village-cricket-api` (free, Singapore).
3. It asks for the values marked "sync: false". For **CORS_ORIGINS**, put `https://example.com` for now; you'll fix it in step 5.

   | Key | Value |
   |---|---|
   | `DATABASE_URL` | the Neon connection string from step 1 |
   | `CORS_ORIGINS` | `https://example.com` for now |
   | `BFF_SHARED_SECRET` | your **BFF secret** |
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
1. Open your **Website address**, tap **New here? Create an account**, and sign up with your own number, your name and a PIN.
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
| Someone forgot their PIN | Their village admin: village → Manage → Members → **Reset PIN**. For a village owner: you, from Admin → Users |
| Live scores don't update instantly | `CORS_ORIGINS` on Render must be exactly the website address; `NEXT_PUBLIC_LIVE_URL` on Vercel must be the API address. Redeploy Vercel after changing it, since it's built into the page |
| API slow on the first visit | UptimeRobot isn't pinging: check the monitor |

## Limits and when to move
* About 0.5 GB of data on Neon's free plan: tens of thousands of matches.
* Render's free instance has 512 MB of memory, plenty for village-scale traffic.
* When you outgrow them, move to Render or Neon paid plans (from about $7 a month), Railway, or a VPS. The `deploy/README.md` kit works unchanged on a VPS; the code doesn't change.

## Turning on SMS codes (optional, later)
To check that each number really belongs to the person signing up:
1. Set up the free **SMS Gateway for Android** app on a phone with a SIM. Turn **Cloud server** on, note the username and password, and set its battery use to Unrestricted.
2. On Render, set:
   * `PHONE_VERIFICATION=sms`
   * `SMS_PROVIDER=android-gateway`
   * `SMS_GATEWAY_USERNAME` and `SMS_GATEWAY_PASSWORD`, from the app.
3. Then save.

Sign-up and "Forgot PIN?" then use a code by SMS. The website and app switch automatically.
