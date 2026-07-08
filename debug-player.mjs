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

  console.log("Opening a Short to inspect the player...");
  await page.goto("https://www.youtube.com/shorts/1G-y4CFwtTU");
  await new Promise((r) => setTimeout(r, 8000));

  // 1. Inspect video element state and controls
  const playerInfo = await page.evaluate(() => {
    const video = document.querySelector("video");
    const playBtns = document.querySelectorAll(
      'button[aria-label*="Play" i], .ytp-play-button, #play-button, [aria-label*="play" i]'
    );
    const allBtns = document.querySelectorAll("button");

    // Get video element details
    const videoInfo = video
      ? {
          paused: video.paused,
          currentTime: video.currentTime,
          duration: video.duration,
          readyState: video.readyState,
          muted: video.muted,
        }
      : null;

    // Get play-like buttons
    const playBtnInfo = [...playBtns].map((b) => ({
      tag: b.tagName,
      ariaLabel: b.getAttribute("aria-label"),
      className: b.className,
      id: b.id,
      text: b.textContent.trim().substring(0, 50),
    }));

    // Get ALL buttons with their labels (to find the right one)
    const allBtnInfo = [...allBtns]
      .filter((b) => {
        const label = b.getAttribute("aria-label") || "";
        return /play|pause|resume/i.test(label);
      })
      .map((b) => ({
        ariaLabel: b.getAttribute("aria-label"),
        className: b.className,
        id: b.id,
      }));

    return { videoInfo, playBtnInfo, allBtnInfo };
  });

  console.log("\n=== Video Element State ===");
  console.log(JSON.stringify(playerInfo.videoInfo, null, 2));

  console.log("\n=== Play-like Buttons Found ===");
  console.log(JSON.stringify(playerInfo.playBtnInfo, null, 2));

  console.log("\n=== All Play/Pause Buttons ===");
  console.log(JSON.stringify(playerInfo.allBtnInfo, null, 2));

  // 2. Check the Shorts-specific player container
  const shortsPlayerInfo = await page.evaluate(() => {
    const selectors = [
      "#shorts-player",
      "#player-container",
      "ytd-reel-video-renderer",
      "ytd-shorts",
      "#player",
      ".video-stream",
    ];
    const result = {};
    selectors.forEach((sel) => {
      const el = document.querySelector(sel);
      result[sel] = el ? "FOUND" : "not found";
    });
    return result;
  });

  console.log("\n=== Shorts Player Containers ===");
  console.log(JSON.stringify(shortsPlayerInfo, null, 2));

  await page.screenshot({ path: "debug-player.png", fullPage: false });
  console.log("\n📸 Screenshot saved to debug-player.png");

  await browser.close();
}

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
