import { defineConfig, devices } from "@playwright/test";
import { loadEnvLocal } from "../e2e/helpers/env";

loadEnvLocal();

/** One-off UI audit config (measurement only). */
export default defineConfig({
  testDir: ".",
  testMatch: /audit-admin-search-ui\.spec\.ts$/,
  timeout: 240_000,
  expect: { timeout: 25_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["line"]],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000",
    ...devices["iPhone 13"],
    browserName: "chromium",
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    geolocation: { latitude: 37.5563, longitude: 126.9236 },
    permissions: ["geolocation"],
    trace: "retain-on-failure",
  },
});
