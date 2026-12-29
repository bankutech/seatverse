import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against the real FastAPI backend + PostgreSQL and the Vite dev server.
 * Both servers are started automatically unless they are already running on 8000 / 5173.
 * Chromium is launched with SwiftShader so WebGL works on machines without a discrete GPU.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.SEATVERSE_E2E_URL || "http://127.0.0.1:5173",
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: {
      args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--ignore-gpu-blocklist"],
    },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: process.env.SEATVERSE_E2E_URL ? undefined : [
    {
      command: '".venv/Scripts/python.exe" -m uvicorn app.main:app --host 127.0.0.1 --port 8000',
      cwd: "../backend",
      url: "http://127.0.0.1:8000/api/health",
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: "npm run dev",
      url: "http://127.0.0.1:5173",
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});
