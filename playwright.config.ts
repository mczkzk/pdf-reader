import { defineConfig, devices } from "@playwright/test";

// End-to-end tests of the frontend in WebKit, the engine the macOS app runs in, against a
// harness that stands in for the Rust side and for Ollama. See tests/e2e/harness.
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  use: {
    baseURL: "http://localhost:5199",
    viewport: { width: 1500, height: 900 },
    trace: "retain-on-failure",
  },
  projects: [{ name: "webkit", use: { ...devices["Desktop Safari"], viewport: { width: 1500, height: 900 } } }],
  webServer: [
    {
      command: "npx vite --config tests/e2e/harness/vite.config.ts",
      url: "http://localhost:5199",
      reuseExistingServer: false,
    },
    {
      command: "node tests/e2e/fakeOllama.mjs",
      url: "http://127.0.0.1:11435/api/tags",
      reuseExistingServer: false,
    },
  ],
});
