import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const webDir = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.E2E_PAGES_PORT ?? 8798);
const localBaseURL = `http://127.0.0.1:${port}/remontik/`;

/**
 * Те же проверки можно прогнать против задеплоенного GitHub Pages:
 *   PAGES_URL=https://acomocode.github.io/remontik/ npx playwright test -c playwright.pages.config.ts
 */
const remoteBaseURL = process.env.PAGES_URL?.trim();
const baseURL = remoteBaseURL || localBaseURL;
const runLocalServer = !remoteBaseURL;

export default defineConfig({
  testDir: './tests/static-pages',
  outputDir: './test-results/pages-artifacts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: {
    timeout: 10_000,
  },
  reporter: [['list']],
  use: {
    baseURL,
    locale: 'ru-RU',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    {
      name: 'mobile-chromium',
      use: {
        ...devices['Pixel 7'],
      },
    },
  ],
  webServer: !runLocalServer
    ? undefined
    : {
        command: 'node tests/static-pages/start-static-server.mjs',
        url: `${localBaseURL}manifest.webmanifest`,
        cwd: webDir,
        reuseExistingServer: false,
        timeout: 30_000,
        env: {
          E2E_PAGES_PORT: String(port),
        },
      },
});
