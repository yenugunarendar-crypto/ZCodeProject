import { chromium } from "playwright";
import dotenv from "dotenv";

dotenv.config();

const CHROME_PATH =
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe";

async function main() {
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

  console.log("Navigating to channel Shorts page...");
  await page.goto("https://www.youtube.com/@narendarreddy9464/shorts");
  await new Promise((r) => setTimeout(r, 8000));

  // Scroll down to trigger lazy loading
  await page.evaluate(() => window.scrollTo(0, 2000));
  await new Promise((r) => setTimeout(r, 3000));
  await page.evaluate(() => window.scrollTo(0, 4000));
  await new Promise((r) => setTimeout(r, 3000));

  // 1. Count various selectors to find the right one
  const selectorCounts = await page.evaluate(() => {
    const selectors = [
      'ytd-reel-item-renderer',
      'ytd-rich-item-renderer',
      'ytd-video-renderer',
      'ytd-grid-video-renderer',
      'ytd-channel-video-player-renderer',
      '[href*="/shorts/"]',
      'a[href*="/shorts/"]',
      'ytd-reel-shelf-renderer',
      'ytd-rich-shelf-renderer',
      'ytd-item-section-renderer',
      'ytd-grid-renderer',
      'div#contents',
    ];
    const counts = {};
    selectors.forEach((sel) => {
      try {
        counts[sel] = document.querySelectorAll(sel).length;
      } catch {
        counts[sel] = "error";
      }
    });
    return counts;
  });

  console.log("\n=== Selector Counts ===");
  console.log(JSON.stringify(selectorCounts, null, 2));

  // 2. List all anchor tags containing /shorts/ with their parent tag names
  const shortsAnchors = await page.evaluate(() => {
    const anchors = document.querySelectorAll('a[href*="/shorts/"]');
    return [...anchors].slice(0, 20).map((a) => ({
      href: a.href,
      parentTag: a.parentElement ? a.parentElement.tagName.toLowerCase() : null,
      grandparentTag:
        a.parentElement && a.parentElement.parentElement
          ? a.parentElement.parentElement.tagName.toLowerCase()
          : null,
    }));
  });

  console.log("\n=== First 20 /shorts/ Anchors ===");
  console.log(JSON.stringify(shortsAnchors, null, 2));

  // 3. Save a screenshot for reference
  await page.screenshot({ path: "debug-shorts-page.png", fullPage: false });
  console.log("\n📸 Screenshot saved to debug-shorts-page.png");

  await browser.close();
}

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
