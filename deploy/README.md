# Deploying Mana Village Cricket (free, no Docker)

> **Two ways to host:**
> 1. **Recommended: free hosted services** (Vercel + Render + Neon). Nothing to install or manage; see **[FREE_HOSTING.md](FREE_HOSTING.md)**.
> 2. **Your own Linux server** (Oracle Cloud free VM or any VPS): this page.

Everything runs on **one free Linux server**: the API, the website, PostgreSQL, and Caddy for automatic HTTPS. People sign up with their mobile number, name and a PIN; there are no SMS codes. A forgotten PIN is reset with a one-time code from a village admin. The monthly cost is **₹0**.

```
Phones / browsers ──HTTPS──▶ Caddy (:443) ──▶ website  (Next.js, 127.0.0.1:3000)
                                         └──▶ API      (NestJS, 127.0.0.1:4000) ──▶ PostgreSQL 16
```

| What | Free option used here |
|---|---|
| Server | Oracle Cloud "Always Free" Ampere A1 VM (Ubuntu 24.04) |
| Web address | DuckDNS subdomain, e.g. `manacricket.duckdns.org`. Any domain works |
| HTTPS certificate | Let's Encrypt, obtained and renewed automatically by Caddy |
| Sign-up | Mobile number + name + PIN, no SMS (optional SMS codes: step 6) |

Time needed: about 1 hour the first time.

---

## 1. Create the free server (Oracle Cloud)

1. Sign up at **https://cloud.oracle.com**. A card is needed for identity checks only; Always Free resources are not charged. Choose a **home region** near you, such as Mumbai or Hyderabad. It can't be changed later.
2. Go to **Menu → Compute → Instances → Create instance**:
   * **Image:** Canonical **Ubuntu 24.04**.
   * **Shape:** Change shape → **Ampere → VM.Standard.A1.Flex**, **2 OCPU, 12 GB memory**. This is within the free allowance of 4 OCPU and 24 GB.
     * If it says "out of capacity", try another availability domain or try again later.
   * **Networking:** keep "Assign a public IPv4 address" ticked.
   * **SSH keys:** "Generate a key pair for me" → **download the private key** and keep it safe.
   * Click **Create**, then note the **Public IP address**.
3. Open the web ports:
   1. Go to **Instance → Subnet → Default Security List → Add Ingress Rules**.
   2. Source `0.0.0.0/0`, TCP, destination port **80**.
   3. Add another rule for port **443**.
   4. The setup script opens the same ports in the server's own firewall.

## 2. Get a web address (DuckDNS)

1. Go to **https://www.duckdns.org**, sign in with Google or GitHub, and create a subdomain, for example `manacricket`.
2. Put the server's **public IP** in the "current ip" box and click **update ip**.
3. Your address is now `manacricket.duckdns.org`. Wait a minute, then check with `ping manacricket.duckdns.org`.

## 3. Log in to the server

From your computer (Windows: PowerShell):
```bash
ssh -i path/to/ssh-key.key ubuntu@<PUBLIC_IP>
```

## 4. Get the code onto the server

The repository is private, so use a GitHub **personal access token**:
1. Go to GitHub → Settings → Developer settings → Fine-grained tokens.
2. Give the token read access to the repository's **Contents**.
3. Use it as the password when cloning:

```bash
git clone https://github.com/Ramachandra9618/ManaVillageCricket.git ~/mana-village-cricket
```

## 5. Install everything (one time)

```bash
cd ~/mana-village-cricket
sudo DOMAIN=manacricket.duckdns.org ADMIN_EMAIL=you@example.com bash deploy/setup-server.sh
```
This does the following:
* Installs Node.js 22, PostgreSQL 16 and Caddy.
* Creates the database with a random password.
* Writes the settings to `/etc/mvc/api.env` and `/etc/mvc/web.env`, with freshly generated secrets.
* Sets up HTTPS for your address and opens ports 80 and 443.
* Installs both services, so they start on boot and restart after a crash.
* Schedules a daily database backup.

## 6. Optional: SMS codes at sign-up
Skip this unless you want each number checked by SMS. Without it, people sign up with number, name and PIN, and village admins reset forgotten PINs. To use SMS, set `PHONE_VERIFICATION=sms` in `/etc/mvc/api.env` and set up the phone below.


1. On an Android phone with a SIM, preferably one that stays plugged in at home, install **SMS Gateway for Android** from the Play Store or https://sms-gate.app.
2. Open the app:
   1. Allow SMS permission.
   2. Turn **Cloud server** on, then tap **Online**.
   3. The app shows a **username and password**.
3. Put them on the server:
   ```bash
   sudo nano /etc/mvc/api.env
   # SMS_GATEWAY_USERNAME=<from the app>
   # SMS_GATEWAY_PASSWORD=<from the app>
   ```
4. **Keep the phone charged and online.** Turn off battery optimisation for the app: Android settings → Apps → SMS Gateway → Battery → Unrestricted.
5. **Check your SIM's SMS allowance.** Most prepaid plans include 100 SMS a day. Codes are only needed at sign-up and for "Forgot PIN"; every other login uses the PIN.

## 7. Build and start

```bash
sudo bash deploy/deploy.sh
```
Open **https://manacricket.duckdns.org**. The first visit may take a few seconds while Caddy gets the certificate.

Then create your platform admin account:
1. Sign up on the website with your own mobile number.
2. Run:
   ```bash
   cd /opt/mvc/app/services/backend
   sudo -u mvc bash -c 'set -a; source /etc/mvc/api.env; set +a; npm run admin:grant -- +919876543210 "Your Name"'
   ```

## 8. Android app pointing at your server

On your development computer:
```bash
cd apps/android
flutter build apk --release --dart-define=API_BASE_URL=https://manacricket.duckdns.org/api/v1 --dart-define=WEB_BASE_URL=https://manacricket.duckdns.org
```
Share `build/app/outputs/flutter-apk/app-release.apk` with testers, for example on WhatsApp. To publish on Google Play, build an AAB with `flutter build appbundle …`; that needs a Play Console account, which costs a one-time $25.

---

## Updating to a new version
```bash
cd ~/mana-village-cricket && git pull && sudo bash deploy/deploy.sh
```
`deploy.sh` backs up the database before applying migrations. Migrations never delete match history.

## Backups
* Automatic every night at 02:30 into `/var/backups/mvc`, kept for 14 days, plus one before every deploy.
* **Copy them off the server now and then:**
  ```bash
  scp -i key ubuntu@<IP>:/var/backups/mvc/*.dump .
  ```
* Make a backup now: `sudo -u postgres mvc-backup manual`.
* Restore one: `sudo mvc-restore /var/backups/mvc/<file>.dump`. It asks for confirmation and saves the current data first.

## Looking after it
| Task | Command |
|---|---|
| Status | `systemctl status mvc-api mvc-web caddy` |
| API log | `journalctl -u mvc-api -f` |
| Website log | `journalctl -u mvc-web -f` |
| Restart | `sudo systemctl restart mvc-api mvc-web` |
| Health check | `curl https://manacricket.duckdns.org/api/v1/health` |
| SMS problems | the API log shows "SMS gateway …"; check that the phone is online in the app |

## Security notes
* Only ports 22, 80 and 443 are open. The API and website listen on 127.0.0.1 only, behind Caddy.
* Secrets live in `/etc/mvc/*.env`, readable by root and the app only. **Never commit them.**
* Production refuses to start with development settings: OTP shown on screen, console SMS, weak secrets, or rate limits off.
* Keep the server updated: `sudo apt update && sudo apt upgrade` monthly.
