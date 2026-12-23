import { defineConfig, devices } from '@playwright/test';

// Runs against the production build, served from a sub-path-safe static preview.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 180_000,
  workers: process.env.CI ? 1 : 2,
  retries: 0,
  use: { baseURL: 'http://localhost:4173', trace: 'off', actionTimeout: 15_000 },
  webServer: {
    command: 'npx vite build && npx vite preview --port 4173 --strictPort',
    port: 4173,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
