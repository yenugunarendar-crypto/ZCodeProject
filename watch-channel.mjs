import { chromium } from "playwright";
import dotenv from "dotenv";

dotenv.config();

// ── Config ──────────────────────────────────────────────────────────────────
const CHANNEL_NAME = process.env.YOUTUBE_CHANNEL_NAME;
const WATCH_DURATION_MS = 2 * 60 * 1000; // 2 minutes per short
const LOGIN_WAIT_TIMEOUT = 120_000; // 2 min to complete manual login

if (!CHANNEL_NAME || CHANNEL_NAME === "YOUR_CHANNEL_NAME_HERE") {
  console.error(
    '❌  Set YOUTUBE_CHANNEL_NAME in .env first (currently "YOUR_CHANNEL_NAME_HERE").'
  );
  process.exit(1);
}

// ── Helpers ────────────────────────────────────────────────────────────────

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Wait until the user has signed in to YouTube.
 */
async function waitForManualLogin(page) {
  console.log("\n🚀  A Chrome browser has opened.");
  console.log("   → Sign in to YouTube with your Google account.");
  console.log("   → The script will automatically continue once it detects you're logged in.");
  console.log(`   → You have ${LOGIN_WAIT_TIMEOUT / 1000}s to complete login.\n`);

  const loginSelectors = [
    '[data-identifier="avatar"]',
    '#avatar-btn',
    'img#img',
    'button[aria-label*="account"]',
    'button[aria-label*="Account"]',
    'a[href*="https://accounts.google.com/SignOutOptions"]',
    '#topbar #end img',
  ];

  let loggedIn = false;
  const checkInterval = 3000;
  const deadline = Date.now() + LOGIN_WAIT_TIMEOUT;

  while (!loggedIn && Date.now() < deadline) {
    for (const sel of loginSelectors) {
      try {
        const el = page.locator(sel).first();
        if (await el.isVisible({ timeout: 1000 })) {
          loggedIn = true;
          console.log("✅  Login detected — continuing.\n");
          break;
        }
      } catch {
        // selector not found, try next
      }
    }
    if (!loggedIn) await sleep(checkInterval);
  }

  if (!loggedIn) {
    console.error("⏰  Timed out waiting for login. Please try again.");
    process.exit(1);
  }
}

/**
 * Navigate directly to the channel's Shorts page and collect all shorts.
 * Goes to youtube.com/@handle/shorts — bypassing search and tab-clicking entirely.
 * Collects shorts ONLY from the channel's own Shorts grid (the thumbnails with view counts).
 * @param {import('playwright').Page} page
 * @returns {string[]} Array of Shorts video IDs
 */
async function collectChannelShorts(page) {
  // Build the direct Shorts URL for this channel
  const handle = CHANNEL_NAME.startsWith("@") ? CHANNEL_NAME : `@${CHANNEL_NAME}`;
  const shortsUrl = `https://www.youtube.com/${handle}/shorts`;

  console.log(`📂  Navigating directly to: ${shortsUrl}`);
  await page.goto(shortsUrl);
  await sleep(6000); // wait for the Shorts grid to fully render
  console.log(`   → Current URL: ${page.url()}\n`);

  // Scroll down to lazy-load all shorts in the grid
  console.log("⏳  Scrolling to load all Shorts from the channel …");
  let lastCount = 0;
  let sameCount = 0;
  let scrollAttempts = 0;
  const maxScrolls = 30; // safety limit

  while (sameCount < 3 && scrollAttempts < maxScrolls) {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await sleep(2000);
    scrollAttempts++;

    // Count shorts ONLY in the channel grid (ytd-rich-item-renderer)
    const currentCount = await page.evaluate(() => {
      return document.querySelectorAll(
        'ytd-rich-item-renderer a[href*="/shorts/"]'
      ).length;
    });

    if (currentCount === lastCount) {
      sameCount++;
    } else {
      sameCount = 0;
      lastCount = currentCount;
    }
  }

  // Collect shorts video IDs from the channel grid ONLY
  // The channel Shorts page uses ytd-rich-item-renderer with
  // ytm-shorts-lockup-view-model containers (NOT ytd-reel-item-renderer)
  const videoIds = await page.evaluate(() => {
    const items = document.querySelectorAll(
      'ytd-rich-item-renderer a[href*="/shorts/"]'
    );
    const ids = new Set();
    items.forEach((a) => {
      const href = a.getAttribute("href") || "";
      const match = href.match(/\/shorts\/([\w-]+)/);
      if (match && match[1]) ids.add(match[1]);
    });
    return [...ids];
  });

  console.log(`🎬  Found ${videoIds.length} Shorts from your channel.\n`);
  return videoIds;
}

/**
 * Watch a single Short for the configured duration.
 *
 * Strategy: YouTube Shorts are short (< 60s typically). When they end, the
 * player auto-advances to the next short in the feed. We keep the browser
 * on the Shorts player and just count time — the video plays naturally.
 * We do NOT navigate away during playback (that was causing the browser to close).
 *
 * After 2 minutes, we move on to the next short from our list.
 *
 * @param {import('playwright').Page} page
 * @param {string} videoId
 * @param {number} index
 * @param {number} total
 */
async function watchShort(page, videoId, index, total) {
  const url = `https://www.youtube.com/shorts/${videoId}`;
  console.log(`▶️   [${index + 1}/${total}] Opening: ${url}`);

  await page.goto(url, { waitUntil: "domcontentloaded" });
  await sleep(4000); // let the Shorts player initialise

  // Dismiss popups if they appear
  try {
    const rejectAll = page.locator('button:has-text("Reject all")');
    if (await rejectAll.isVisible({ timeout: 2000 })) {
      await rejectAll.click();
      await sleep(1000);
    }
  } catch {
    // no popup
  }

  // ── CRITICAL: Start playback ──
  // YouTube Shorts load in a paused state (video.paused === true).
  // The large play button is: button.ytp-large-play-button (aria-label="Play")
  // We try multiple strategies to click it, then verify playback started.
  let playbackStarted = false;

  const playStrategies = [
    // Strategy 1: The big center play button (most reliable)
    async () => {
      const btn = page.locator('button.ytp-large-play-button').first();
      if (await btn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await btn.click();
        return true;
      }
      return false;
    },
    // Strategy 2: Play button by aria-label
    async () => {
      const btn = page.locator('button[aria-label="Play"].ytp-button').first();
      if (await btn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await btn.click();
        return true;
      }
      return false;
    },
    // Strategy 3: "Play (k)" button in the controls
    async () => {
      const btn = page.locator('button[aria-label="Play (k)"]').first();
      if (await btn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await btn.click();
        return true;
      }
      return false;
    },
    // Strategy 4: Keyboard "k" shortcut to toggle play/pause
    async () => {
      await page.keyboard.press("k");
      return true;
    },
    // Strategy 5: Click directly on the video element
    async () => {
      await page.locator("#shorts-player video").click({ timeout: 2000 }).catch(() => {});
      return true;
    },
  ];

  for (const strategy of playStrategies) {
    try {
      const clicked = await strategy();
      if (clicked) {
        await sleep(1500);
        // Verify the video is actually playing now
        const isPlaying = await page.evaluate(() => {
          const v = document.querySelector("#shorts-player video, video");
          return v ? !v.paused : false;
        });
        if (isPlaying) {
          playbackStarted = true;
          console.log(`    ▶️  Playback started.`);
          break;
        }
      }
    } catch {
      continue;
    }
  }

  if (!playbackStarted) {
    console.log(`    ⚠️  Could not verify playback — continuing anyway.`);
  }

  await sleep(1000);

  // Simply wait on this page for the configured duration
  // The Shorts player auto-plays content — we just stay on the page
  console.log(`    ⏱️   Watching for ${WATCH_DURATION_MS / 1000}s …`);
  const startTime = Date.now();
  let checkCount = 0;

  while (Date.now() - startTime < WATCH_DURATION_MS) {
    checkCount++;
    const elapsed = Math.floor((Date.now() - startTime) / 1000);
    const remaining = Math.floor((WATCH_DURATION_MS - (Date.now() - startTime)) / 1000);
    process.stdout.write(
      `    \r   ${elapsed}s elapsed / ${remaining}s remaining     `
    );

    // Every ~30s, verify playback is still active; resume if paused
    if (checkCount % 3 === 0) {
      try {
        const isPaused = await page.evaluate(() => {
          const v = document.querySelector("#shorts-player video, video");
          return v ? v.paused : true;
        });
        if (isPaused) {
          await page
            .locator("button.ytp-large-play-button, button[aria-label='Play']")
            .first()
            .click({ timeout: 2000 })
            .catch(() => {});
          await page.keyboard.press("k").catch(() => {});
        }
      } catch {
        // ignore — keep watching
      }
    }

    // Light mouse movement every other check to keep the session alive
    if (checkCount % 2 === 0) {
      await page.mouse.move(
        640 + (Math.random() * 200 - 100),
        360 + (Math.random() * 200 - 100)
      );
    }

    await sleep(10_000); // check every 10s
  }

  console.log(`\n    ✅  Done watching Short ${index + 1}/${total}.\n`);
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main() {
  console.log("══════════════════════════════════════════════════════");
  console.log("  YouTube Shorts Viewer — Playwright Automation");
  console.log("══════════════════════════════════════════════════════\n");

  const CHROME_PATH =
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";

  const browser = await chromium.launch({
    headless: false,
    executablePath: CHROME_PATH,
    args: [
      "--disable-blink-features=AutomationControlled",
      "--no-first-run",
      "--no-default-browser-check",
    ],
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  });
  const page = await context.newPage();

  // ── Step 1: Open YouTube and wait for manual login ──
  await page.goto("https://www.youtube.com");
  await sleep(3000);
  await waitForManualLogin(page);

  // ── Step 2: Go directly to channel's Shorts page and collect video IDs ──
  const videoIds = await collectChannelShorts(page);

  if (videoIds.length === 0) {
    console.log("⚠️  No Shorts found on the channel. Exiting.");
    await browser.close();
    return;
  }

  // ── Step 3: Watch each Short for 2 minutes ──
  console.log("▶️  Starting Shorts playback sequence …\n");
  for (let i = 0; i < videoIds.length; i++) {
    try {
      await watchShort(page, videoIds[i], i, videoIds.length);
    } catch (err) {
      console.error(`    ⚠️  Error on Short ${i + 1}: ${err.message}`);
      console.log("    → Skipping to next Short.\n");

      // If the page/browser is lost, try to create a fresh page
      if (err.message.includes("closed") || err.message.includes("Target")) {
        console.log("    🔄  Browser was closed. Cannot continue. Exiting.");
        break;
      }
    }
  }

  // ── Done ──
  console.log("══════════════════════════════════════════════════════");
  console.log("  ✅  All done! All Shorts have been watched.");
  console.log("══════════════════════════════════════════════════════\n");

  try {
    await browser.close();
  } catch {
    // browser may already be closed
  }
}

main().catch((err) => {
  console.error("❌  Fatal error:", err);
  process.exit(1);
});
