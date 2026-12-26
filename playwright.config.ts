import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  // CI runners are several times slower than a computer with its own GPU
  timeout: process.env.CI ? 180_000 : 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  // Each test runs its own app and globe. CI runners have fewer cores.
  workers: process.env.CI ? 2 : 4,
  forbidOnly: !!process.env.CI,
  // Retries keep a slow runner from blocking, the report still lists the test as flaky
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list'
})
