import { chromium } from "playwright";
import dotenv from "dotenv";

dotenv.config();

// ── Config (all overridable via environment variables) ─────────────────────
const CHANNEL_NAME = process.env.YOUTUBE_CHANNEL_NAME;
const WATCH_DURATION_MS = parseInt(process.env.WATCH_DURATION_MS, 10) || 2 * 60 * 1000;
const LOGIN_WAIT_TIMEOUT = parseInt(process.env.LOGIN_WAIT_TIMEOUT, 10) || 120_000;

// CI mode: if HEADLESS env is set to "true", run in headless mode (no display)
const isHeadless = process.env.HEADLESS === "true";

// Browser: use custom Chrome path only if explicitly set (local Windows),
// otherwise use Playwright's bundled Chromium (works on Linux CI)
const CHROME_PATH = process.env.CHROME_PATH || null;

if (!CHANNEL_NAME || CHANNEL_NAME === "YOUR_CHANNEL_NAME_HERE") {
  console.error(
    '❌  Set YOUTUBE_CHANNEL_NAME in .env (local) or GitHub Secrets (CI).'
  );
  process.exit(1);
}

// ── Helpers ────────────────────────────────────────────────────────────────

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Wait until the user is signed in (checks for avatar/profile indicators).
 */
async function detectLogin(page) {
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
  for (const sel of loginSelectors) {
    try {
      const el = page.locator(sel).first();
      if (await el.isVisible({ timeout: 1500 })) {
        loggedIn = true;
        break;
      }
    } catch {
      continue;
    }
  }
  return loggedIn;
}

/**
 * Auto-login using GOOGLE_EMAIL and GOOGLE_PASSWORD env vars.
 * Fills in the Google sign-in form automatically.
 */
async function autoLogin(page) {
  const email = process.env.GOOGLE_EMAIL;
  const password = process.env.GOOGLE_PASSWORD;

  if (!email || !password) {
    console.error(
      "❌  GOOGLE_EMAIL and GOOGLE_PASSWORD must be set for auto-login."
    );
    process.exit(1);
  }

  console.log("🔑  Auto-login mode — signing in with Google credentials …");

  // Navigate to YouTube sign-in page
  await page.goto("https://accounts.google.com/ServiceLogin?service=youtube");
  await sleep(3000);

  // Step 1: Enter email
  const emailInput = page.locator('input[type="email"], input[name="Email"]');
  await emailInput.waitFor({ state: "visible", timeout: 15000 });
  await emailInput.fill(email);
  await sleep(500);
  await page.locator('input[type="email"] ~ div button, #identifierNext, button:has-text("Next")').click();
  await sleep(4000);

  // Step 2: Enter password
  const passwordInput = page.locator('input[type="password"], input[name="Passwd"]');
  await passwordInput.waitFor({ state: "visible", timeout: 15000 });
  await passwordInput.fill(password);
  await sleep(500);
  await page.locator('#passwordNext, button:has-text("Next")').click();
  await sleep(6000);

  // Step 3: Handle "Stay signed in?" prompt if it appears
  try {
    const staySignedIn = page.locator('#dWYA9bO9 input[type="checkbox"]');
    if (await staySignedIn.isVisible({ timeout: 3000 })) {
      // Uncheck "Stay signed in" for security
      await staySignedIn.uncheck();
    }
    const nextBtn = page.locator('button:has-text("Next"), #submit');
    if (await nextBtn.isVisible({ timeout: 2000 })) {
      await nextBtn.click();
      await sleep(4000);
    }
  } catch {
    // No "Stay signed in" prompt — that's fine
  }

  // Step 4: Handle "Use your Google Account" transition if shown
  try {
    const useAccount = page.locator('button:has-text("Use your Google Account"), a:has-text("Use your Google Account")');
    if (await useAccount.isVisible({ timeout: 3000 })) {
      await useAccount.click();
      await sleep(4000);
    }
  } catch {
    // Not shown
  }

  // Step 5: Navigate to YouTube and wait for login to take effect
  await page.goto("https://www.youtube.com");
  await sleep(5000);

  // Verify login worked
  if (await detectLogin(page)) {
    console.log("✅  Auto-login successful.\n");
    return;
  }

  // Give it more time — Google may need extra redirects
  console.log("   ⏳  Waiting for login to finalize …");
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    if (await detectLogin(page)) {
      console.log("✅  Auto-login successful.\n");
      return;
    }
    await sleep(3000);
  }

  console.error("❌  Auto-login failed — could not detect logged-in state.");
  console.error("   Check your GOOGLE_EMAIL and GOOGLE_PASSWORD credentials.");
  process.exit(1);
}

/**
 * Wait for manual login (local/headful mode only).
 * Polls for avatar/login indicators every 3 seconds.
 */
async function waitForManualLogin(page) {
  console.log("\n🚀  A Chrome browser has opened.");
  console.log("   → Sign in to YouTube with your Google account.");
  console.log("   → The script will auto-detect when you're logged in.");
  console.log(`   → You have ${LOGIN_WAIT_TIMEOUT / 1000}s to complete login.\n`);

  const deadline = Date.now() + LOGIN_WAIT_TIMEOUT;

  while (Date.now() < deadline) {
    if (await detectLogin(page)) {
      console.log("✅  Login detected — continuing.\n");
      return;
    }
    await sleep(3000);
  }

  console.error("⏰  Timed out waiting for login. Please try again.");
  process.exit(1);
}

/**
 * Navigate directly to the channel's Shorts page and collect all shorts.
 */
async function collectChannelShorts(page) {
  const handle = CHANNEL_NAME.startsWith("@") ? CHANNEL_NAME : `@${CHANNEL_NAME}`;
  const shortsUrl = `https://www.youtube.com/${handle}/shorts`;

  console.log(`📂  Navigating directly to: ${shortsUrl}`);
  await page.goto(shortsUrl);
  await sleep(6000);
  console.log(`   → Current URL: ${page.url()}\n`);

  // Scroll to load all shorts in the grid
  console.log("⏳  Scrolling to load all Shorts from the channel …");
  let lastCount = 0;
  let sameCount = 0;
  let scrollAttempts = 0;
  const maxScrolls = 30;

  while (sameCount < 3 && scrollAttempts < maxScrolls) {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await sleep(2000);
    scrollAttempts++;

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

  // Collect shorts video IDs from channel grid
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
 */
async function watchShort(page, videoId, index, total) {
  const url = `https://www.youtube.com/shorts/${videoId}`;
  console.log(`▶️   [${index + 1}/${total}] Opening: ${url}`);

  await page.goto(url, { waitUntil: "domcontentloaded" });
  await sleep(4000);

  // Dismiss popups
  try {
    const rejectAll = page.locator('button:has-text("Reject all")');
    if (await rejectAll.isVisible({ timeout: 2000 })) {
      await rejectAll.click();
      await sleep(1000);
    }
  } catch {
    // no popup
  }

  // ── Start playback ──
  let playbackStarted = false;

  const playStrategies = [
    async () => {
      const btn = page.locator('button.ytp-large-play-button').first();
      if (await btn.isVisible({ timeout: 3000 }).catch(() => false)) {
        await btn.click();
        return true;
      }
      return false;
    },
    async () => {
      const btn = page.locator('button[aria-label="Play"].ytp-button').first();
      if (await btn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await btn.click();
        return true;
      }
      return false;
    },
    async () => {
      const btn = page.locator('button[aria-label="Play (k)"]').first();
      if (await btn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await btn.click();
        return true;
      }
      return false;
    },
    async () => {
      await page.keyboard.press("k");
      return true;
    },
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

  // Watch for the configured duration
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

    // Every ~30s, resume playback if paused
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
        // keep watching
      }
    }

    // Mouse movement to keep session active
    if (checkCount % 2 === 0) {
      await page.mouse.move(
        640 + (Math.random() * 200 - 100),
        360 + (Math.random() * 200 - 100)
      );
    }

    await sleep(10_000);
  }

  console.log(`\n    ✅  Done watching Short ${index + 1}/${total}.\n`);
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main() {
  console.log("══════════════════════════════════════════════════════");
  console.log("  YouTube Shorts Viewer — Playwright Automation");
  console.log(`  Mode: ${isHeadless ? "🖥️  CI Headless" : "💻  Local Headful"}`);
  console.log(`  Channel: ${CHANNEL_NAME}`);
  console.log(`  Watch duration: ${WATCH_DURATION_MS / 1000}s per Short`);
  console.log("══════════════════════════════════════════════════════\n");

  // Launch browser — use Playwright's bundled Chromium unless CHROME_PATH is set
  const launchOptions = {
    headless: isHeadless,
    args: [
      "--disable-blink-features=AutomationControlled",
      "--no-first-run",
      "--no-default-browser-check",
    ],
  };

  if (CHROME_PATH) {
    launchOptions.executablePath = CHROME_PATH;
  }

  const browser = await chromium.launch(launchOptions);
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  });
  const page = await context.newPage();

  // ── Step 1: Login ──
  if (process.env.GOOGLE_EMAIL && process.env.GOOGLE_PASSWORD) {
    // Auto-login mode (CI or credential-based)
    await autoLogin(page);
  } else {
    // Manual login mode (local/headful only)
    await page.goto("https://www.youtube.com");
    await sleep(3000);
    await waitForManualLogin(page);
  }

  // ── Step 2: Collect Shorts ──
  const videoIds = await collectChannelShorts(page);

  if (videoIds.length === 0) {
    console.log("⚠️  No Shorts found on the channel. Exiting.");
    await browser.close();
    return;
  }

  // ── Step 3: Watch each Short ──
  console.log("▶️  Starting Shorts playback sequence …\n");
  for (let i = 0; i < videoIds.length; i++) {
    try {
      await watchShort(page, videoIds[i], i, videoIds.length);
    } catch (err) {
      console.error(`    ⚠️  Error on Short ${i + 1}: ${err.message}`);
      console.log("    → Skipping to next Short.\n");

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
