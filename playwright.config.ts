import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.DOD_PORT || 3100);
const BASE_URL = process.env.DOD_BASE_URL || `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./tests/dod",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]]
    : [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    colorScheme: "dark",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: process.env.DOD_BASE_URL
    ? undefined
    : {
        command:
          process.env.CI || process.env.DOD_USE_BUILD === "1"
            ? `node node_modules/next/dist/bin/next start -p ${PORT}`
            : `node node_modules/next/dist/bin/next dev -p ${PORT}`,
        url: BASE_URL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        env: {
          ...process.env,
          NEXT_PUBLIC_USE_MOCKS: "true",
          MAKERVERSE_OFFLINE_MOCKS: "1",
          NEXT_PUBLIC_OFFLINE_MOCKS: "1",
          NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
          NEXT_PUBLIC_SUPABASE_ANON_KEY: "local-anon-key-placeholder",
        },
      },
});
