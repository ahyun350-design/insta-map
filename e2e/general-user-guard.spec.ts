/**
 * General-user regression guard.
 * Flow: home → map tab → open expanded map → search once.
 * Captures request host/path patterns, injected <script src>, console errors;
 * fails if any NEW item appears vs e2e/baselines/general-user.json.
 *
 * Baseline source commit is recorded in the JSON (map-instant-2 이전 main = 00efae5…).
 * Refresh baseline only with explicit permission:
 *   GENERAL_USER_BASELINE_WRITE=1 PLAYWRIGHT_BASE_URL=… npx playwright test e2e/general-user-guard.spec.ts
 */
import { test, expect, type Page, type ConsoleMessage } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { ensureLoggedIn } from "./helpers/login";
import {
  gotoTab,
  suppressCoachmarks,
  dismissCoachmarks,
  safeClick,
  tabBar,
} from "./helpers/nav";

const ADMIN_USER_ID = "63772749-e01b-4396-a41c-c17a4d3acfe6";
const BASELINE_PATH = path.join(
  process.cwd(),
  "e2e/baselines/general-user.json",
);
const EXPECTED_BASELINE_COMMIT_PREFIX = "00efae5";

type GuardSnapshot = {
  sourceCommit: string;
  hosts: string[];
  pathPatterns: string[];
  scripts: string[];
  consoleErrors: string[];
};

function isAppHost(hostname: string): boolean {
  return (
    hostname === "127.0.0.1" ||
    hostname === "localhost" ||
    hostname === "pindmap.com" ||
    hostname.endsWith(".pindmap.com")
  );
}

function normalizePathPattern(url: string): string {
  try {
    const u = new URL(url);
    let pathname = u.pathname
      .replace(
        /\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
        "/:uuid",
      )
      .replace(/\/\d{6,}/g, "/:id");
    if (pathname.startsWith("/_next/")) {
      pathname = pathname.replace(/\/[^/]+\.(js|css)$/i, "/:asset");
      return `app:${pathname}`;
    }
    pathname = pathname.replace(
      /\/[^/]+\.(pbf|png|jpg|jpeg|webp|svg|js|css)$/i,
      "/:asset",
    );
    if (isAppHost(u.hostname)) return `app:${pathname}`;
    return `${u.origin}${pathname}`;
  } catch {
    return url;
  }
}

function normalizeScript(src: string): string {
  try {
    const u = new URL(src, "https://example.invalid");
    if (u.hostname === "dapi.kakao.com" && u.pathname.includes("/maps/sdk.js")) {
      return `kakao-maps-sdk?libraries=${u.searchParams.get("libraries") ?? ""}`;
    }
    if (isAppHost(u.hostname) || u.pathname.startsWith("/_next/")) {
      if (u.pathname.startsWith("/_next/")) return "app:/_next/static/:chunk";
      return `app:${u.pathname.replace(/\/[^/]+\.(js|css)$/i, "/:asset")}`;
    }
    return `${u.origin}${u.pathname}`;
  } catch {
    return src.split("?")[0] ?? src;
  }
}

function normalizeHost(hostname: string): string {
  return isAppHost(hostname) ? "app" : hostname;
}

function normalizeConsole(text: string): string {
  return text
    .replace(/\b\d+(\.\d+)?\b/g, "#")
    .replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
      ":uuid",
    )
    .trim()
    .slice(0, 200);
}

function sortedUnique(items: Iterable<string>): string[] {
  return [...new Set(items)].filter(Boolean).sort();
}

function diffNew(current: string[], baseline: string[]): string[] {
  const base = new Set(baseline);
  return current.filter((x) => !base.has(x));
}

async function readSessionUserId(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    for (const key of Object.keys(window.localStorage)) {
      if (!/auth-token|supabase/i.test(key)) continue;
      try {
        const raw = window.localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as {
          user?: { id?: string };
          currentSession?: { user?: { id?: string } };
        };
        const id =
          parsed?.user?.id ?? parsed?.currentSession?.user?.id ?? null;
        if (typeof id === "string" && id.length > 0) return id;
      } catch {
        /* keep scanning */
      }
    }
    return null;
  });
}

async function collectSnapshot(page: Page): Promise<Omit<GuardSnapshot, "sourceCommit">> {
  const hosts = new Set<string>();
  const pathPatterns = new Set<string>();
  const consoleErrors: string[] = [];

  const onConsole = (msg: ConsoleMessage) => {
    if (msg.type() !== "error") return;
    const t = normalizeConsole(msg.text());
    if (t) consoleErrors.push(t);
  };
  page.on("console", onConsole);
  page.on("pageerror", (err) => {
    const t = normalizeConsole(String(err?.message ?? err));
    if (t) consoleErrors.push(t);
  });
  page.on("request", (req) => {
    try {
      const u = new URL(req.url());
      hosts.add(normalizeHost(u.hostname));
      pathPatterns.add(normalizePathPattern(req.url()));
    } catch {
      /* ignore */
    }
  });

  await ensureLoggedIn(page);
  const uid = await readSessionUserId(page);
  expect(uid, "session user id").toBeTruthy();
  expect(uid, "E2E_EMAIL must be a general (non-admin) account").not.toBe(
    ADMIN_USER_ID,
  );

  await dismissCoachmarks(page);
  await expect(tabBar(page)).toBeVisible({ timeout: 15_000 });

  // Home already after login; re-assert home tab.
  await gotoTab(page, "home");
  await page.waitForTimeout(500);

  await gotoTab(page, "map");
  const compact = page.locator(".kakaoMap.mapCompactMap");
  await expect(compact).toBeVisible({ timeout: 45_000 });
  await page.waitForTimeout(1500);

  await safeClick(page.locator(".mapCompactTapLayer"));
  const dialog = page.locator('[aria-label="전체 지도"]');
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await expect(dialog.locator(".kakaoMap")).toBeVisible({ timeout: 20_000 });

  const search = dialog
    .locator(
      'input[data-testid="expanded-maplibre-search-input"], input[placeholder*="검색"], input[type="search"]',
    )
    .first();
  if (await search.isVisible().catch(() => false)) {
    await search.fill("강남역");
    await search.press("Enter");
    await page.waitForTimeout(3000);
  } else {
    // Localhost often blocks Kakao Maps JS — still record hosts/scripts from the attempt.
    await page.waitForTimeout(1000);
  }

  const scripts = await page.evaluate(() =>
    [...document.querySelectorAll("script[src]")].map(
      (el) => (el as HTMLScriptElement).src,
    ),
  );

  page.off("console", onConsole);

  return {
    hosts: sortedUnique(hosts),
    pathPatterns: sortedUnique(pathPatterns),
    scripts: sortedUnique(scripts.map(normalizeScript)),
    consoleErrors: sortedUnique(consoleErrors),
  };
}

test("general-user guard vs baseline", async ({ browser }) => {
  const writeBaseline = process.env.GENERAL_USER_BASELINE_WRITE === "1";
  const sourceCommit = (
    process.env.GENERAL_USER_BASELINE_COMMIT ||
    "00efae5d544066fbf75bacdc64d41ecbee6239b3"
  ).trim();

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: "ko-KR",
  });
  await suppressCoachmarks(context);
  await context.addInitScript(() => {
    (
      window as unknown as { __PINDMAP_E2E_MAP_GL_REMOTE__?: boolean | null }
    ).__PINDMAP_E2E_MAP_GL_REMOTE__ = false;
    try {
      window.localStorage.removeItem("pindmap_admin_compact_maplibre");
      window.localStorage.removeItem("pindmap_admin_expanded_maplibre");
    } catch {
      /* ignore */
    }
  });
  const page = await context.newPage();
  const snap = await collectSnapshot(page);
  await context.close();

  if (writeBaseline) {
    const out: GuardSnapshot = { sourceCommit, ...snap };
    fs.mkdirSync(path.dirname(BASELINE_PATH), { recursive: true });
    fs.writeFileSync(BASELINE_PATH, `${JSON.stringify(out, null, 2)}\n`, "utf8");
    // eslint-disable-next-line no-console
    console.log(`[general-user-guard] wrote baseline → ${BASELINE_PATH}`);
    // eslint-disable-next-line no-console
    console.log(`[general-user-guard] sourceCommit=${sourceCommit}`);
    return;
  }

  expect(
    fs.existsSync(BASELINE_PATH),
    `missing baseline ${BASELINE_PATH}`,
  ).toBe(true);
  const baseline = JSON.parse(
    fs.readFileSync(BASELINE_PATH, "utf8"),
  ) as GuardSnapshot;
  expect(
    baseline.sourceCommit.startsWith(EXPECTED_BASELINE_COMMIT_PREFIX),
    `baseline sourceCommit should be map-instant-2 이전 main (${EXPECTED_BASELINE_COMMIT_PREFIX}…)`,
  ).toBe(true);

  const newHosts = diffNew(snap.hosts, baseline.hosts);
  const newPaths = diffNew(snap.pathPatterns, baseline.pathPatterns);
  const newScripts = diffNew(snap.scripts, baseline.scripts);
  const newErrors = diffNew(snap.consoleErrors, baseline.consoleErrors);

  const report: string[] = [];
  if (newHosts.length) report.push(`hosts: ${newHosts.join(", ")}`);
  if (newPaths.length) report.push(`pathPatterns: ${newPaths.join(", ")}`);
  if (newScripts.length) report.push(`scripts: ${newScripts.join(", ")}`);
  if (newErrors.length) report.push(`consoleErrors: ${newErrors.join(" | ")}`);

  expect(report, `new general-user surface items:\n${report.join("\n")}`).toEqual(
    [],
  );
});
