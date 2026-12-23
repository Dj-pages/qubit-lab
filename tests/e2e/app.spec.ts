import { expect, test, type Page } from "@playwright/test";

async function collectErrors(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
  return errors;
}

test.describe("quantum search", () => {
  test("hides a box, steps through 50 rounds, and reaches high probability", async ({ page }) => {
    const errors = await collectErrors(page);
    await page.goto("/");
    await expect(page.locator("#screen-search")).toBeVisible();
    await expect(page.locator("#search-prompt")).toContainText("hide an item");

    await page.click("#search-random");
    await expect(page.locator("#search-prob")).not.toHaveText("—", { timeout: 30_000 });
    await expect(page.locator("#search-engine")).toContainText("engine:");
    await expect(page.locator("#search-play")).toBeEnabled();

    await page.click("#search-step");
    await expect(page.locator("#search-round")).toHaveText("1");
    for (let round = 2; round <= 50; round++) {
      await page.click("#search-step");
    }
    await expect(page.locator("#search-round")).toHaveText("50");
    const probability = Number((await page.locator("#search-prob").textContent())?.replace("%", ""));
    expect(probability).toBeGreaterThan(99);
    await expect(page.locator("#search-status")).toContainText("After 50 rounds");
    expect(errors).toEqual([]);
  });

  test("selects a box directly on the grid and supports reset and playback", async ({ page }) => {
    await page.goto("/");
    const canvas = page.locator("#search-canvas");
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.click(
      box.x + (32.5 / 64) * box.width,
      box.y + (32.5 / 64) * box.height,
    );
    await expect(page.locator("#search-prob")).not.toHaveText("—", { timeout: 30_000 });
    await expect(page.locator("#search-classical")).toHaveText("2,081");

    await page.locator("#search-speed").fill("16");
    await page.locator("#search-speed").dispatchEvent("input");
    await expect(page.locator("#search-speed-out")).toHaveText("16 rounds/s");
    await page.click("#search-play");
    await expect(page.locator("#search-play")).toHaveText("Pause");
    await expect(page.locator("#search-round")).toHaveText("50", { timeout: 15_000 });
    await expect(page.locator("#search-play")).toHaveText("Play");

    await page.click("#search-reset");
    await expect(page.locator("#search-round")).toHaveText("0");
    await expect(page.locator("#search-prob")).toHaveText("—");
    await expect(page.locator("#search-prompt")).toBeVisible();
  });
});

test.describe("circuit builder", () => {
  test("loads presets, computes probabilities, and exposes phase as text", async ({ page }) => {
    const errors = await collectErrors(page);
    await page.goto("/");
    await page.click("#tab-builder");
    await expect(page.locator("#screen-builder")).toBeVisible();
    await expect(page.locator("#builder-bars .prob-bar")).toHaveCount(4);
    await expect(page.locator('.preset-btn[data-preset="superposition"]')).toHaveClass(/active/);

    await page.locator('.prob-bar[data-index="3"]').click();
    await expect(page.locator("#builder-readout")).toContainText("|11⟩");
    await expect(page.locator("#builder-readout")).toContainText("p = 0.2500");
    await expect(page.locator("#builder-readout")).toContainText("phase = +0.000 rad");

    await page.locator('.preset-btn[data-preset="bell"]').click();
    await expect(page.locator('.preset-btn[data-preset="bell"]')).toHaveClass(/active/);
    await expect(page.locator("#builder-bars .prob-bar")).toHaveCount(4);
    await page.locator('.prob-bar[data-index="3"]').click();
    await expect(page.locator("#builder-readout")).toContainText("p = 0.5000");
    await page.locator('.prob-bar[data-index="1"]').click();
    await expect(page.locator("#builder-readout")).toContainText("p = 0 ");

    await page.locator('.preset-btn[data-preset="ghz"]').click();
    await expect(page.locator("#builder-bars .prob-bar")).toHaveCount(8);
    await expect(page.locator("#builder-bars")).toHaveAttribute("aria-label", /8 basis states/);

    await page.selectOption("#builder-qubits", "4");
    await expect(page.locator("#builder-bars .prob-bar")).toHaveCount(16);
    expect(errors).toEqual([]);
  });

  test("places and deletes gates with undo and controlled-gate clicks", async ({ page }) => {
    await page.goto("/#builder");
    await expect(page.locator("#screen-builder")).toBeVisible();
    await page.locator('.preset-btn[data-preset="bell"]').click();
    await expect(page.locator("#builder-bars .prob-bar")).toHaveCount(4);
    await expect(page.locator('.prob-bar[data-index="3"]')).toHaveClass(/prob-bar/);

    await page.locator('.palette-btn[data-tool="x"]').click();
    await page.locator('.circuit-cell[data-row="0"][data-col="0"]').click();
    await page.locator('.prob-bar[data-index="3"]').click();
    await expect(page.locator("#builder-readout")).toContainText("p = 1.0000");

    await page.locator("#builder-undo").click();
    await page.locator('.prob-bar[data-index="3"]').click();
    await expect(page.locator("#builder-readout")).toContainText("p = 0.5000");

    await page.locator("#builder-clear").click();
    await page.locator('.prob-bar[data-index="0"]').click();
    await expect(page.locator("#builder-readout")).toContainText("p = 1.0000");

    await page.locator('.palette-btn[data-tool="cx"]').click();
    await page.locator('.circuit-cell[data-row="0"][data-col="0"]').click();
    await expect(page.locator('.circuit-cell[data-row="0"][data-col="0"]')).toHaveClass(/pending-control/);
    await page.locator('.circuit-cell[data-row="1"][data-col="0"]').click();
    await expect(page.locator('.circuit-cell[data-row="0"][data-col="0"] .control-dot')).toBeVisible();
    await expect(page.locator('.circuit-cell[data-row="1"][data-col="0"] .target-chip')).toBeVisible();
    await expect(page.locator("#builder-status")).toContainText("CNOT");

    await page.locator("#builder-clear").click();
    await page.locator(".palette-btn[data-tool='rx']").click();
    await page.locator("#builder-theta").evaluate((input: HTMLInputElement) => {
      input.value = "3.14";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.locator('.circuit-cell[data-row="0"][data-col="0"]').click();
    await expect(page.locator("#builder-bars .prob-bar")).toHaveCount(4);
    await page.locator('.prob-bar[data-index="1"]').click();
    await expect(page.locator("#builder-readout")).toContainText("p = 1.0000");
  });

  test("measures 1,000 shots, shares a link, and restores the circuit from its hash", async ({ page }) => {
    await page.goto("/#builder");
    await page.locator('.preset-btn[data-preset="bell"]').click();
    await expect(page.locator("#builder-bars .prob-bar")).toHaveCount(4);

    await page.locator("#builder-measure").click();
    await expect(page.locator("#builder-shots")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("#builder-shots")).toHaveAttribute("data-total-shots", "1000");
    const rows = page.locator("#builder-shots .shot-row");
    await expect(rows.first()).toBeVisible();
    const counts = await rows.evaluateAll((nodes) =>
      nodes.map((node) => Number((node as HTMLElement).dataset.count)),
    );
    expect(counts.reduce((sum, value) => sum + value, 0)).toBe(1000);
    expect(counts.length).toBeLessThanOrEqual(2);
    const kets = await page.locator("#builder-shots .shot-ket").allTextContents();
    for (const ket of kets) {
      expect(["|00⟩", "|11⟩"]).toContain(ket);
    }

    await page.locator("#builder-share").click();
    const shareInput = page.locator("#builder-share-url");
    await expect(shareInput).toBeVisible();
    const sharedUrl = await shareInput.inputValue();
    expect(sharedUrl).toContain("#c=");

    await page.goto(sharedUrl);
    await expect(page.locator("#screen-builder")).toBeVisible();
    await expect(page.locator("#builder-bars .prob-bar")).toHaveCount(4);
    await expect(page.locator('.preset-btn[data-preset="bell"]')).toHaveClass(/active/);
  });

  test("adds columns and rejects malformed shared links gracefully", async ({ page }) => {
    await page.goto("/#builder");
    await expect(page.locator("#builder-grid .grid-step")).toHaveCount(8);
    await page.locator("#builder-add-col").click();
    await expect(page.locator("#builder-grid .grid-step")).toHaveCount(9);
    await expect(page.locator("#builder-grid")).toHaveCSS("--cols", "9");

    await page.goto("/#c=not-valid");
    await expect(page.locator("#builder-notice")).toBeVisible();
    await expect(page.locator("#builder-notice")).toContainText("Shared link ignored");
    await expect(page.locator('.preset-btn[data-preset="superposition"]')).toHaveClass(/active/);
  });
});

test.describe("speed race", () => {
  test("races baseline and strict optimized builds and compares checksums", async ({ page }) => {
    const errors = await collectErrors(page);
    await page.goto("/#race");
    await expect(page.locator("#screen-race")).toBeVisible();
    await page.selectOption("#race-qubits", "10");
    await page.selectOption("#race-depth", "16");
    await page.selectOption("#race-reps", "2");
    await page.selectOption("#race-runs", "5");
    await page.locator("#race-run").click();
    await expect(page.locator("#race-run")).toBeDisabled();
    await expect(page.locator("#race-result")).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("#race-status")).toHaveAttribute("data-state", "done");
    await expect(page.locator("#race-baseline-time")).not.toHaveText("—");
    await expect(page.locator("#race-optimized-time")).not.toHaveText("—");
    await expect(page.locator("#race-engine")).toContainText("Optimized build:");
    const repeatCount = Number(
      await page.locator("#race-repeat").getAttribute("data-repeat-count"),
    );
    expect(Number.isInteger(repeatCount)).toBe(true);
    expect(repeatCount).toBeGreaterThanOrEqual(1);
    await expect(page.locator("#race-repeat")).toHaveText(
      `×${repeatCount.toLocaleString("en-US")}`,
    );
    await expect(page.locator("#race-engine")).toContainText(
      `repeat count ×${repeatCount.toLocaleString("en-US")}`,
    );
    const baselineMinMs = Number(
      await page.locator("#race-baseline-time").getAttribute("data-min-ms"),
    );
    const optimizedMinMs = Number(
      await page.locator("#race-optimized-time").getAttribute("data-min-ms"),
    );
    expect(baselineMinMs).toBeGreaterThanOrEqual(50);
    expect(optimizedMinMs).toBeGreaterThanOrEqual(50);
    await expect(page.locator("#race-checksum")).toHaveAttribute("data-match", "true");
    await expect(page.locator("#race-checksum")).toContainText("Checksums agree");
    const speedup = Number(await page.locator("#race-speedup").getAttribute("data-speedup"));
    expect(speedup).toBeGreaterThan(1);
    await expect(page.locator("#race-run")).toBeEnabled();
    await expect(page.locator(".race-notes")).toContainText("Not a quantum speedup");
    expect(errors).toEqual([]);
  });
});

test.describe("navigation and layout", () => {
  test("switches tabs, restores tab from hash, and keeps a mobile layout usable", async ({ page }) => {
    await page.goto("/");
    await page.click("#tab-builder");
    await expect(page.locator("#screen-builder")).toBeVisible();
    await expect(page.locator("#screen-search")).toBeHidden();
    await page.click("#tab-race");
    await expect(page.locator("#screen-race")).toBeVisible();
    await page.goto("/#builder");
    await expect(page.locator("#screen-builder")).toBeVisible();
    await expect(page.locator("#tab-builder")).toHaveClass(/active/);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.locator("body")).not.toHaveCSS("overflow-x", "scroll");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await expect(page.locator("#search-canvas")).toBeVisible();
  });
});
