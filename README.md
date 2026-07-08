# YouTube Shorts Viewer — Playwright Automation

A Playwright automation script that opens a real Chrome browser, lets you log in to YouTube manually, then navigates directly to your channel's Shorts page and watches **every Short for 2 minutes** each.

## How It Works

1. **Opens a real Chrome browser** (uses your installed Chrome to bypass YouTube's bot detection)
2. **You log in manually** — sign in with your Google account (up to 2 minutes)
3. **Navigates directly** to `youtube.com/@yourchannel/shorts`
4. **Scrolls** to load all Shorts from your channel grid
5. **Opens each Short** and watches for **2 minutes** with a live countdown
6. **Closes** when all Shorts are done

---

## Run This Script In System Local

### Prerequisites

- **Node.js 18+** — download from [nodejs.org](https://nodejs.org/)
- **Google Chrome** installed at the default path
- A Google / YouTube account

### Step-by-Step Instructions

#### Step 1: Install dependencies

Open a terminal (Command Prompt, PowerShell, or VS Code terminal) in the project folder and run:

```bash
npm install
```

This installs `playwright` and `dotenv`.

#### Step 2: Install Playwright browsers

```bash
npx playwright install chromium
```

This downloads the Playwright driver (the script uses your real Chrome, but this is still required).

#### Step 3: Configure your channel name

Open the `.env` file in any text editor and replace the placeholder with your channel handle:

```env
YOUTUBE_CHANNEL_NAME=@yourchannelhandle
```

> **Where to find your handle:** Open your channel on YouTube and look at the URL — it will look like `youtube.com/@YourHandle`. Use the part after `@`.

#### Step 4: Run the script

```bash
npm start
```

Or directly:

```bash
node watch-channel.mjs
```

#### Step 5: Log in to YouTube

- A Chrome window will open automatically
- **Sign in with your Google account** when prompted
- The script will **auto-detect** when you're logged in (within 2 minutes) and continue automatically

#### Step 6: Let it run

- The script will navigate to your channel's Shorts page
- It will open each Short and watch for 2 minutes
- You'll see a live countdown in the terminal like `30s elapsed / 90s remaining`
- Don't close the browser window while it's running!

---

## Configuration

All settings are in `watch-channel.mjs` at the top of the file:

| Setting | Default | Description |
|---------|---------|-------------|
| `WATCH_DURATION_MS` | `2 * 60 * 1000` (2 min) | How long each Short plays |
| `LOGIN_WAIT_TIMEOUT` | `120_000` (2 min) | Max time to wait for manual login |

To change how long each Short is watched, edit this line:

```javascript
const WATCH_DURATION_MS = 2 * 60 * 1000; // change to e.g. 5 * 60 * 1000 for 5 minutes
```

---

## File Structure

```
├── .env                  # Your channel name config
├── package.json          # Dependencies & npm scripts
├── watch-channel.mjs     # Main Playwright script
└── README.md             # This file
```

---

## Troubleshooting

### "No Shorts found on the channel"
- Check that your `YOUTUBE_CHANNEL_NAME` in `.env` is correct (including the `@`)
- Make sure your channel actually has Shorts uploaded

### "Timed out waiting for login"
- You have 2 minutes to complete login — if you need more time, increase `LOGIN_WAIT_TIMEOUT` in the script
- Make sure you fully complete the sign-in (including any 2FA)

### Browser closes immediately
- Don't close the Chrome window manually while the script is running
- If it crashes, just run `npm start` again

### YouTube shows "confirm you're not a bot"
- This happens occasionally — complete the captcha manually and the script will continue

---

## Notes

- The script uses your **installed Chrome** (not Playwright's Chromium) to avoid YouTube's automated-browser detection
- Watch time counts toward YouTube's engagement metrics naturally
- The script does **not** click like/subscribe — it only watches
