# YouTube Shorts Viewer — Playwright Automation

A Playwright automation script that opens a browser, signs in to YouTube, then navigates to your channel's Shorts page and watches every Short for a configurable duration.

**Works both locally (headful, manual login) and on GitHub Actions (headless, auto-login).**

---

## How It Works

1. **Opens a browser** — your installed Chrome (local) or Playwright's Chromium (CI)
2. **Signs in to YouTube** — manual login (local) or auto-login with credentials (CI)
3. **Navigates directly** to `youtube.com/@yourchannel/shorts`
4. **Scrolls** to load all Shorts from your channel grid
5. **Opens each Short** and watches for the configured duration
6. **Clicks play** to ensure playback is active
7. **Moves on** to the next Short when done

---

## Run This Script In System Local

### Prerequisites

- **Node.js 18+** — download from [nodejs.org](https://nodejs.org/)
- **Google Chrome** installed (for local mode with real browser)
- A Google / YouTube account

### Step 1: Install dependencies

```bash
npm install
```

### Step 2: Install Playwright browsers

```bash
npx playwright install chromium
```

### Step 3: Configure your channel name

Open the `.env` file and replace the placeholder:

```env
YOUTUBE_CHANNEL_NAME=@yourchannelhandle
```

### Step 4: Run the script

```bash
npm start
```

### Step 5: Log in to YouTube

- A Chrome window will open automatically
- **Sign in with your Google account**
- The script will **auto-detect** when you're logged in and continue

### Step 6: Let it run

- You'll see a live countdown: `30s elapsed / 90s remaining`
- **Don't close the browser** while it's running!

---

## Run on GitHub Actions (CI)

### Prerequisites

- Your code pushed to a GitHub repository
- Your Google account credentials

### Step 1: Set up GitHub Secrets

Go to your repository → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**

Add these 3 secrets:

| Secret | Value | Example |
|--------|-------|---------|
| `YOUTUBE_CHANNEL_NAME` | Your channel handle | `@narendarreddy9464` |
| `GOOGLE_EMAIL` | Your Google account email | `you@gmail.com` |
| `GOOGLE_PASSWORD` | Your Google password (or App Password) | `your-password` |

> **💡 Tip:** If you have 2FA enabled, you may need to generate an [App Password](https://myaccount.google.com/apppasswords) instead of using your regular password.

### Step 2: Trigger the workflow

Go to your repository → **Actions** tab → Select **"YouTube Shorts Viewer"** → Click **"Run workflow"**

### Step 3: Monitor the run

- The workflow runs in **headless mode** (no visible browser)
- Each Short is watched for **1 minute** (configurable)
- Job timeout is **60 minutes** max
- Check the logs to see progress

### CI Configuration

You can customize the CI behavior by editing `.github/workflows/node-ci.yml`:

| Setting | Default | Description |
|---------|---------|-------------|
| `HEADLESS` | `"true"` | Always `"true"` in CI |
| `WATCH_DURATION_MS` | `"60000"` (1 min) | Milliseconds per Short |
| `timeout-minutes` | `60` | Max workflow runtime |

---

## Configuration

All settings can be overridden via environment variables:

| Variable | Default | Description |
|----------|---------|-------------|
| `YOUTUBE_CHANNEL_NAME` | (required) | Channel handle (e.g. `@narendarreddy9464`) |
| `WATCH_DURATION_MS` | `120000` (2 min) | Watch time per Short |
| `HEADLESS` | `"false"` | `"true"` for CI, `"false"` for local |
| `CHROME_PATH` | (none) | Custom Chrome path (local only) |
| `GOOGLE_EMAIL` | (none) | Auto-login email (CI mode) |
| `GOOGLE_PASSWORD` | (none) | Auto-login password (CI mode) |
| `LOGIN_WAIT_TIMEOUT` | `120000` (2 min) | Manual login timeout |

---

## File Structure

```
├── .github/workflows/
│   └── node-ci.yml          # GitHub Actions workflow
├── .env                     # Local config (not committed)
├── .gitignore
├── package.json
├── watch-channel.mjs        # Main script
└── README.md
```

---

## Troubleshooting

### "No Shorts found on the channel"
- Verify your `YOUTUBE_CHANNEL_NAME` is correct (including the `@`)
- Ensure your channel has Shorts uploaded

### "Auto-login failed" (CI)
- Check that `GOOGLE_EMAIL` and `GOOGLE_PASSWORD` secrets are set correctly
- If you use 2FA, generate an [App Password](https://myaccount.google.com/apppasswords)
- Google may block sign-in from new locations — check for a "suspicious activity" email

### "Timed out waiting for login" (Local)
- You have 2 minutes to complete login — increase `LOGIN_WAIT_TIMEOUT` if needed
- Complete the full sign-in including any 2FA

### Browser closes immediately
- Don't close the Chrome window manually
- If it crashes, just run `npm start` again

---

## Notes

- **Local mode**: Uses your installed Chrome to avoid YouTube's bot detection
- **CI mode**: Uses Playwright's bundled Chromium in headless mode
- The script does **not** click like/subscribe — it only watches
- Watch time counts toward YouTube's engagement metrics
