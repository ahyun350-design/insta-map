/**
 * Share guide card screenshots — 390x844 → e2e/artifacts/reengage/
 */
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const OUT = path.join(process.cwd(), "e2e/artifacts/reengage");

test.use({
  viewport: { width: 390, height: 844 },
});

test("reengage share guide open + dismissed shots", async ({ page }) => {
  fs.mkdirSync(OUT, { recursive: true });

  await page.goto("/reengage-preview", {
    waitUntil: "domcontentloaded",
    timeout: 60_000,
  });
  await expect(page.getByTestId("share-guide-card")).toBeVisible({
    timeout: 15_000,
  });
  await page.waitForTimeout(400);
  await page.screenshot({
    path: path.join(OUT, "01-share-guide-open.png"),
    fullPage: false,
  });

  await page.getByTestId("share-guide-dismiss").click();
  await expect(page.getByTestId("share-guide-card")).toHaveCount(0);
  await page.waitForTimeout(200);
  await page.screenshot({
    path: path.join(OUT, "02-share-guide-dismissed.png"),
    fullPage: false,
  });
});
