import { defineConfig, devices } from '@playwright/test';

// E2E_BASE_URL: another address for the app under test, for when port 5173 is taken.
const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:5173';

export default defineConfig({
    testDir: './tests/e2e',
    globalSetup: './tests/e2e/global-setup.ts',
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 1,
    // 50% leaves CPU room for the browser processes
    workers: process.env.CI ? 4 : '50%',
    reporter: 'html',
    use: {
        baseURL: BASE_URL,
        trace: 'on-first-retry',
        video: 'on-first-retry',
        acceptDownloads: true,
        actionTimeout: 15000,
        navigationTimeout: 30000,
        storageState: undefined,
    },
    timeout: 90000,
    expect: {
        timeout: 30000,
    },
    projects: [
        // Installed Google Chrome instead of Playwright's bundled browsers; select it with --project=chrome.
        ...(process.env.E2E_CHROME
            ? [
                  {
                      name: 'chrome',
                      use: { ...devices['Desktop Chrome'], channel: 'chrome' },
                  },
              ]
            : []),
        {
            name: 'chromium',
            use: { ...devices['Desktop Chrome'] },
        },
        {
            name: 'firefox',
            use: {
                ...devices['Desktop Firefox'],
                launchOptions: {
                    firefoxUserPrefs: {
                        'webgl.disabled': false,
                        'webgl.force-enabled': true,
                        'layers.acceleration.force-enabled': true,
                    },
                },
            },
        },
        {
            name: 'webkit',
            use: { ...devices['Desktop Safari'] },
        },
    ],
    webServer: {
        command: 'npm run dev --prefix ..',
        url: BASE_URL,
        reuseExistingServer: !process.env.CI,
        timeout: 120 * 1000,
    },
});
