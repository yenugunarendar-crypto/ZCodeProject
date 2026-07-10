import { chromium } from "playwright";
import dotenv from "dotenv";
import fs from "fs";

dotenv.config();

// ── Config (all overridable via environment variables) ─────────────────────
const CHANNEL_NAME = process.env.YOUTUBE_CHANNEL_NAME;
const WATCH_DURATION_MS = parseInt(process.env.WATCH_DURATION_MS, 10) || 2 * 60 * 1000;
const LOGIN_WAIT_TIMEOUT = parseInt(process.env.LOGIN_WAIT_TIMEOUT, 10) || 120_000;

// CI mode: if HEADLESS env is set to "true", run in headless mode (no display)
const isHeadless = process.env.HEADLESS === "true";
const isCI = process.env.CI_MODE === "true";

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
 * Save a debug screenshot (only in CI mode or when debug env is set).
 */
async function debugScreenshot(page, name) {
  if (!isCI && process.env.DEBUG !== "true") return;
  try {
    const path = `debug-${name}.png`;
    await page.screenshot({ path, fullPage: false });
    console.log(`   📸 Debug screenshot saved: ${path}`);
  } catch {
    // ignore screenshot failures
  }
}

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
    'ytd-topbar-menu-button-renderer',
    'yt-multi-page-menu-renderer #avatar-btn',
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
 * Handles multiple Google sign-in flows with retry logic.
 */
async function autoLogin(page) {
  const email = process.env.GOOGLE_EMAIL;
  const password = process.env.GOOGLE_PASSWORD;

  if (!email || !password) {
    console.error(
      "❌  GOOGLE_EMAIL and GOOGLE_PASSWORD must be set for auto-login."
    );
    console.error("   For CI: add them as GitHub Secrets.");
    console.error("   For local: add them to your .env file.");
    process.exit(1);
  }

  console.log("🔑  Auto-login mode — signing in with Google credentials …");
  console.log(`   Email: ${email.replace(/(.{2})(.*)(@.*)/, "$1***$3")}`);

  // Navigate to YouTube first, then click Sign In (more reliable than direct accounts.google.com)
  console.log("   → Navigating to YouTube …");
  await page.goto("https://www.youtube.com", { waitUntil: "domcontentloaded" });
  await sleep(4000);
  await debugScreenshot(page, "01-youtube-home");

  // Click the Sign In button on YouTube
  let signInClicked = false;
  const signInSelectors = [
    'a[href*="accounts.google.com/ServiceLogin"]',
    'button[aria-label="Sign in"]',
    'ytd-button-renderer:has-text("Sign in") a',
    'a:has-text("Sign in")',
    '#signin-button',
    'paper-button:has-text("Sign in")',
  ];

  for (const sel of signInSelectors) {
    try {
      const btn = page.locator(sel).first();
      if (await btn.isVisible({ timeout: 2000 })) {
        console.log(`   → Found sign-in button (${sel}), clicking …`);
        await btn.click();
        signInClicked = true;
        await sleep(5000);
        await debugScreenshot(page, "02-after-signin-click");
        break;
      }
    } catch {
      continue;
    }
  }

  // If sign-in button not found, try navigating directly to accounts.google.com
  if (!signInClicked) {
    console.log("   → Sign-in button not found on YouTube, navigating directly to Google sign-in …");
    await page.goto("https://accounts.google.com/ServiceLogin?service=youtube&passive=true&continue=https%3A%2F%2Fwww.youtube.com%2Fsignin%3Fnext%3D%252F&hl=en");
    await sleep(5000);
    await debugScreenshot(page, "02-google-signin-page");
  }

  // ── Step 1: Enter email ──
  console.log("   → Looking for email input …");
  const emailSelectors = [
    'input[type="email"]',
    'input[name="identifier"]',
    'input[name="Email"]',
    '#identifierId',
  ];

  let emailEntered = false;
  for (const sel of emailSelectors) {
    try {
      const input = page.locator(sel).first();
      await input.waitFor({ state: "visible", timeout: 10000 });
      console.log(`   → Found email input (${sel}), filling …`);
      await input.click();
      await sleep(500);
      await input.fill("");
      await input.type(email, { delay: 50 });
      await sleep(800);
      emailEntered = true;
      break;
    } catch {
      continue;
    }
  }

  if (!emailEntered) {
    console.error("   ❌  Could not find email input field.");
    await debugScreenshot(page, "error-no-email-input");
    console.error("   → Google may be showing a CAPTCHA or the page layout changed.");
    console.error("   → Check the uploaded debug screenshots in the GitHub Actions artifacts.");
    process.exit(1);
  }

  await debugScreenshot(page, "03-email-filled");

  // Click Next after email
  const emailNextSelectors = [
    '#identifierNext',
    'button:has-text("Next")',
    'div#identifierNext button',
  ];

  for (const sel of emailNextSelectors) {
    try {
      const btn = page.locator(sel).first();
      if (await btn.isVisible({ timeout: 2000 })) {
        await btn.click();
        console.log("   → Clicked Next (email step)");
        break;
      }
    } catch {
      continue;
    }
  }

  await sleep(5000);
  await debugScreenshot(page, "04-after-email-next");

  // ── Step 2: Enter password ──
  console.log("   → Looking for password input …");
  const passwordSelectors = [
    'input[type="password"]',
    'input[name="Passwd"]',
    'input[name="password"]',
  ];

  let passwordEntered = false;
  for (const sel of passwordSelectors) {
    try {
      const input = page.locator(sel).first();
      await input.waitFor({ state: "visible", timeout: 10000 });
      console.log(`   → Found password input (${sel}), filling …`);
      await input.click();
      await sleep(500);
      await input.fill("");
      await input.type(password, { delay: 50 });
      await sleep(800);
      passwordEntered = true;
      break;
    } catch {
      continue;
    }
  }

  if (!passwordEntered) {
    console.error("   ❌  Could not find password input field.");
    await debugScreenshot(page, "error-no-password-input");
    console.error("   → Possible reasons:");
    console.error("     - Wrong email (Google shows error before password step)");
    console.error("     - CAPTCHA / phone verification required");
    console.error("     - Google blocked automated sign-in from this IP");
    console.error("   → Check the uploaded debug screenshots.");
    process.exit(1);
  }

  await debugScreenshot(page, "05-password-filled");

  // Click Next after password
  const passwordNextSelectors = [
    '#passwordNext',
    'button:has-text("Next")',
    'div#passwordNext button',
  ];

  for (const sel of passwordNextSelectors) {
    try {
      const btn = page.locator(sel).first();
      if (await btn.isVisible({ timeout: 2000 })) {
        await btn.click();
        console.log("   → Clicked Next (password step)");
        break;
      }
    } catch {
      continue;
    }
  }

  await sleep(6000);
  await debugScreenshot(page, "06-after-password-next");

  // ── Step 3: Handle post-login screens ──

  // Check for various post-login states
  for (let attempt = 0; attempt < 5; attempt++) {
    const currentUrl = page.url();

    // If we're already on YouTube, check for logged-in state
    if (currentUrl.includes("youtube.com")) {
      if (await detectLogin(page)) {
        console.log("✅  Auto-login successful.\n");
        return;
      }
    }

    await debugScreenshot(page, `07-postlogin-check-${attempt}`);

    // Handle "Stay signed in?" prompt
    try {
      const staySignedBtn = page.locator('#dWYA9bO9 button, button:has-text("Next")').first();
      if (await staySignedBtn.isVisible({ timeout: 2000 })) {
        console.log("   → Handling 'Stay signed in' prompt …");
        // Uncheck "Stay signed in" for security
        try {
          const checkbox = page.locator('#dWYA9bO9 input[type="checkbox"]');
          if (await checkbox.isVisible({ timeout: 1000 })) {
            await checkbox.uncheck();
          }
        } catch {}
        await staySignedBtn.click();
        await sleep(4000);
        continue;
      }
    } catch {}

    // Handle "Use your Google Account"
    try {
      const useAccountBtn = page.locator('button:has-text("Use your Google Account"), a:has-text("Use your Google Account")');
      if (await useAccountBtn.isVisible({ timeout: 2000 })) {
        console.log("   → Clicking 'Use your Google Account' …");
        await useAccountBtn.first().click();
        await sleep(4000);
        continue;
      }
    } catch {}

    // Handle "Verify it's you" / phone verification
    try {
      const verifyText = page.locator('text=/verify.*you/i');
      if (await verifyText.isVisible({ timeout: 2000 })) {
        console.error("   ❌  Google is asking for additional verification (phone/CAPTCHA).");
        console.error("   → Automated login cannot proceed. You may need to:");
        console.error("     1. Use an App Password if 2FA is enabled");
        console.error("     2. Allow less secure sign-in for this account");
        console.error("     3. Use a different Google account without 2FA");
        await debugScreenshot(page, "error-verification-required");
        process.exit(1);
      }
    } catch {}

    // Handle account selection page (multiple accounts on same browser)
    try {
      const accountList = page.locator('ul[role="listbox"] li, div[role="listbox"] li, .bDFQbe li');
      if (await accountList.first().isVisible({ timeout: 2000 })) {
        console.log("   → Account selection page detected, selecting first account …");
        await accountList.first().click();
        await sleep(4000);
        continue;
      }
    } catch {}

    await sleep(3000);
  }

  // Step 4: Navigate to YouTube and wait for login to take effect
  console.log("   → Navigating to YouTube to verify login …");
  await page.goto("https://www.youtube.com", { waitUntil: "domcontentloaded" });
  await sleep(5000);
  await debugScreenshot(page, "08-youtube-verify");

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
  console.error("   Current URL: " + page.url());
  console.error("   Check your GOOGLE_EMAIL and GOOGLE_PASSWORD credentials.");
  await debugScreenshot(page, "error-login-failed");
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
  await page.goto(shortsUrl, { waitUntil: "domcontentloaded" });
  await sleep(6000);
  console.log(`   → Current URL: ${page.url()}\n`);
  await debugScreenshot(page, "shorts-page");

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
  await debugScreenshot(page, `short-${index + 1}-loaded`);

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
      "--disable-extensions",
      "--disable-component-extensions-with-background-pages",
      "--disable-background-networking",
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
    locale: "en-US",
    timezoneId: "America/New_York",
  });
  const page = await context.newPage();

  // Set default timeouts
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(60000);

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
