/**
 * Admin MapLibre search UI behaviour audit (local server). Measurement only.
 *
 *   PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000 npx tsx scripts/audit-admin-search-ui.mts
 *
 * Writes e2e/artifacts/search-audit/ui-report.json (OK/문제 only — no secrets).
 */
import fs from "node:fs";
import path from "node:path";
import { chromium, devices } from "@playwright/test";
import { createHash } from "node:crypto";

/** Keep in sync with lib/mapSurface/expandedMapLibreFlag.ts — avoid importing app modules here. */
const EXPANDED_MAPLIBRE_STORAGE_KEY = "pindmap_admin_expanded_maplibre";

const ROOT = process.cwd();
const BASE = (process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const OUT = path.join(ROOT, "e2e/artifacts/search-audit");
fs.mkdirSync(OUT, { recursive: true });

const env: Record<string, string> = {};
for (const line of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split("\n")) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m) env[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
}
const raw = (env.EXTRACT_INTERNAL_SECRET || env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
const token = createHash("sha256").update(`pindmap-map-preview-e2e:v1:${raw}`).digest("hex").slice(0, 32);

type Check = { id: string; status: "OK" | "문제"; note: string };
const checks: Check[] = [];
const add = (id: string, ok: boolean, note: string) => checks.push({ id, status: ok ? "OK" : "문제", note });

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    ...devices["iPhone 13"],
    locale: "ko-KR",
    geolocation: { latitude: 37.5563, longitude: 126.9236 },
    permissions: ["geolocation"],
    baseURL: BASE,
  });
  await context.addInitScript(
    ({ k }) => {
      const w = window as unknown as Record<string, unknown>;
      w.__PINDMAP_E2E_FORCE_MAPLIBRE__ = true;
      w.__PINDMAP_E2E_MAP_GL_REMOTE__ = true;
      window.localStorage.setItem(k, "1");
      window.localStorage.setItem("pindmap_coachmarks_done_v1", "1");
    },
    { k: EXPANDED_MAPLIBRE_STORAGE_KEY },
  );
  const page = await context.newPage();
  for (const p of [
    "**/api/admin/map-place",
    "**/api/admin/map-search", "**/api/admin/map-search-kf",
    "**/api/admin/map-geocode",
    "**/api/admin/map-kakao-search",
  ]) {
    await page.route(p, (route) =>
      route.continue({ headers: { ...route.request().headers(), "x-pindmap-e2e": token } }),
    );
  }

  // Login (email/password from e2e helpers env — never logged)
  const { loadEnvLocal } = await import("../e2e/helpers/env");
  loadEnvLocal();
  const { ensureLoggedIn } = await import("../e2e/helpers/login");
  const { gotoTab, dismissCoachmarks } = await import("../e2e/helpers/nav");
  await ensureLoggedIn(page);
  await dismissCoachmarks(page);
  await gotoTab(page, "map");
  await page.locator(".kakaoMap.mapCompactMap").waitFor({ timeout: 45_000 });
  await page.waitForTimeout(1500);

  // Open expanded map
  await page.locator(".mapCompactTapLayer").click({ force: true });
  const dialog = page.locator('[aria-label="전체 지도"]');
  await dialog.locator(".is-maplibre-expanded").waitFor({ timeout: 60_000 });
  await page.waitForTimeout(2000);
  await page.evaluate(() => {
    const d = (window as unknown as { __PINDMAP_EXPANDED_GL__?: { jumpToZoom?: (a: number, b: number, c: number) => void } })
      .__PINDMAP_EXPANDED_GL__;
    d?.jumpToZoom?.(37.5563, 126.9236, 15);
  });
  await page.waitForTimeout(1500);

  const input = dialog.getByTestId("expanded-maplibre-search-input");
  const sheet = dialog.locator(".mapSearchResultsSheet");
  const rows = sheet.locator(".mapSearchResultsSheetItem");
  const loading = dialog.getByTestId("map-search-loading");

  // 1) Query persistence + re-search
  await input.click();
  await input.fill("스타벅스 홍대");
  await input.press("Enter");
  await loading.waitFor({ state: "hidden", timeout: 30_000 }).catch(() => {});
  await sheet.waitFor({ timeout: 20_000 });
  const kept = (await input.inputValue()) === "스타벅스 홍대";
  add("search_query_kept", kept, kept ? "검색 후 검색어 유지" : `검색어=${JSON.stringify(await input.inputValue())}`);
  await input.fill("메가커피 성수");
  await input.press("Enter");
  await loading.waitFor({ state: "hidden", timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(800);
  const reOk = (await input.inputValue()) === "메가커피 성수" && (await rows.count()) > 0;
  add("re_search", reOk, reOk ? "재검색 후 목록 갱신" : "재검색 실패");

  // 2) Empty results copy
  await input.fill("asdfghjklzxcvbnmqq");
  await input.press("Enter");
  await page.waitForTimeout(2500);
  const toastOrEmpty =
    (await page.getByText(/검색 결과가 없어요|결과.*없/).count()) > 0 ||
    !(await sheet.isVisible().catch(() => false));
  add("empty_message", toastOrEmpty, toastOrEmpty ? "0건 안내 확인" : "0건 안내 미확인");

  // 3) Very long query (API max 40 — UI should not crash)
  const longQ = "가".repeat(80);
  await input.fill(longQ);
  await input.press("Enter");
  await page.waitForTimeout(2000);
  const longOk = await input.isVisible();
  add("long_query", longOk, longOk ? "긴 검색어 처리(크래시 없음)" : "긴 검색어 문제");

  // 4) Emoji / special chars
  await input.fill("카페✨@@@");
  await input.press("Enter");
  await page.waitForTimeout(2500);
  add("emoji_special", await input.isVisible(), "이모지·특수문자 후 UI 유지");

  // 5) Rapid consecutive searches — last query should win
  await input.fill("스타벅스");
  await input.press("Enter");
  await input.fill("이디야 강남");
  await input.press("Enter");
  await loading.waitFor({ state: "hidden", timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const label = ((await sheet.locator("text=/검색 결과/").first().textContent().catch(() => "")) || "").replace(/\s+/g, "");
  const raceOk = label.includes("이디야") || (await input.inputValue()) === "이디야 강남";
  // Also check first row isn't stuck on 스타벅스-only if 이디야 results exist
  const first = ((await rows.first().innerText().catch(() => "")) || "").replace(/\s+/g, " ");
  const raceNote = `label=${label.slice(0, 40)} first=${first.slice(0, 40)}`;
  add("rapid_search_race", raceOk && !/^스타벅스/.test(first), raceNote);

  // 6) Result tap → card → back → list kept
  await input.fill("경복궁");
  await input.press("Enter");
  await loading.waitFor({ state: "hidden", timeout: 30_000 }).catch(() => {});
  await sheet.waitFor({ timeout: 20_000 });
  const beforeCount = await rows.count();
  await rows.first().click();
  await page.waitForTimeout(1200);
  const card = page.locator('[data-testid="expanded-place-detail-sheet"]');
  const cardOpen = await card.isVisible().catch(() => false);
  // Close card / go back
  const closeBtn = card.getByRole("button", { name: /닫기|뒤로|close/i }).first();
  if (await closeBtn.count()) await closeBtn.click().catch(() => {});
  else await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(800);
  // Sheet list still there
  const listBack = (await sheet.isVisible().catch(() => false)) && (await rows.count()) >= Math.min(1, beforeCount);
  add("tap_card_back_list", cardOpen && listBack, `card=${cardOpen} list=${listBack} n=${await rows.count()}`);

  await browser.close();
  const report = { base: BASE, at: new Date().toISOString(), checks };
  fs.writeFileSync(path.join(OUT, "ui-report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  const bad = checks.filter((c) => c.status === "문제").length;
  process.exitCode = bad ? 1 : 0;
}

main().catch((e) => {
  console.error(String(e));
  fs.writeFileSync(path.join(OUT, "ui-report.json"), JSON.stringify({ error: String(e) }, null, 2));
  process.exit(1);
});
