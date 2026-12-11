import { defineConfig, devices } from "@playwright/test";

// E2E_PORT: use another port when 4173 is taken by a different build (reuseExistingServer would test that build).
const PORT = Number(process.env.E2E_PORT ?? 4173);
// 127.0.0.1, not localhost: Vite binds localhost to ::1 only, Firefox tries 127.0.0.1 first, and on Windows a refused
// loopback connect takes ~2 s before the fallback, which the first-paint test then counts as page load.
const ORIGIN = `http://127.0.0.1:${PORT}`;
// Playwright's WebKit on Windows commits ~1 GB per browser (four processes of ~260 MB, page or not) and its trace
// screencast keeps ~0.4 core busy per test. With the default 8 workers all on WebKit, free commit fell to 1.4 GB and CPU
// sat at 100%, so WebKit tests timed out or crashed ("insufficient memory"). At most 2 workers per WebKit project
// (4 browsers: free commit stayed above 3 GB); Chromium keeps the full worker pool.
const WEBKIT_WORKERS = 2;
// Playwright's Firefox makes a fresh profile per browser, and Windows Defender scans each start (MsMpEng used as much
// CPU as Firefox itself while the disk sat idle): one launch takes ~5 s, eight at once 15-71 s each, past the 30 s test
// timeout. Two at a time keeps every launch near the solo time (measured 2026-12-11).
const FIREFOX_WORKERS = 2;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: [["list"]],
  use: {
    baseURL: ORIGIN,
    trace: "retain-on-failure",
  },
  // Run one engine with --project=<name>, e.g. `npx playwright test --project=chromium`.
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
    {
      name: "firefox",
      workers: FIREFOX_WORKERS,
      use: { ...devices["Desktop Firefox"], viewport: { width: 1280, height: 800 } },
    },
    {
      name: "webkit",
      workers: WEBKIT_WORKERS,
      use: { ...devices["Desktop Safari"], viewport: { width: 1280, height: 800 } },
    },
    { name: "mobile-pixel7", use: { ...devices["Pixel 7"] } },
    { name: "mobile-iphone14", workers: WEBKIT_WORKERS, use: { ...devices["iPhone 14"] } },
  ],
  webServer: {
    // Tests run against the production build, not the dev server.
    // --bypass-lock: Vite refuses a second preview of this project while another one runs on 4173.
    command: `npm run build && npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort${PORT === 4173 ? "" : " --bypass-lock"}`,
    url: ORIGIN,
    // The e2e build is the demo build on purpose; release builds are live unless told otherwise (src/config/env.ts).
    env: { VITE_API_MODE: "mock" },
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
});
