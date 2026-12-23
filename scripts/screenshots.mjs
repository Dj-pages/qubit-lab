import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const root = path.resolve(import.meta.dirname, "..");
const outDir = path.join(root, "docs/screenshots");
mkdirSync(outDir, { recursive: true });

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
  ? process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
  : existsSync("/usr/bin/chromium")
    ? "/usr/bin/chromium"
    : undefined;

const port = 4174;
const base = `http://127.0.0.1:${port}`;
const server = spawn(
  "npm",
  ["run", "preview", "--", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
  { cwd: root, stdio: ["ignore", "pipe", "pipe"] },
);

async function waitForServer() {
  const start = Date.now();
  while (Date.now() - start < 30_000) {
    try {
      const response = await fetch(base);
      if (response.ok) return;
    } catch {
      // Server not ready yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("preview server did not start");
}

let browser;
try {
  await waitForServer();
  browser = await chromium.launch({
    headless: true,
    executablePath,
    args: ["--no-sandbox"],
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();

  await page.goto(base);
  await page.locator("#search-canvas").waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(outDir, "search.png"), fullPage: true });

  await page.click("#tab-builder");
  await page.locator('.preset-btn[data-preset="bell"]').click();
  await page.locator("#builder-bars .prob-bar").first().waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, "builder.png"), fullPage: true });

  await page.click("#tab-race");
  await page.selectOption("#race-qubits", "12");
  await page.selectOption("#race-depth", "32");
  await page.selectOption("#race-reps", "4");
  await page.selectOption("#race-runs", "7");
  await page.click("#race-run");
  await page.locator("#race-result").waitFor({ timeout: 60_000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(450);
  await page.screenshot({ path: path.join(outDir, "race.png"), fullPage: true });

  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
  });
  const mobilePage = await mobile.newPage();
  await mobilePage.goto(base);
  await mobilePage.locator("#search-canvas").waitFor();
  await mobilePage.evaluate(() => window.scrollTo(0, 0));
  await mobilePage.waitForTimeout(300);
  await mobilePage.screenshot({ path: path.join(outDir, "mobile-search.png"), fullPage: true });
  await mobile.close();

  await context.close();
  console.log(`Screenshots written to ${outDir}`);
} finally {
  if (browser) await browser.close();
  server.kill("SIGTERM");
}
