import {
  _electron as electron,
  ElectronApplication,
  Locator,
  Page,
  expect,
  test as base
} from '@playwright/test'
import type { Preferences } from '../src/renderer/src/types/preferences'
import { MockNetwork, mockNetwork } from './network'
import type { SampleFile } from './samples'

// Tiles have to load and the camera has to arrive before a track can be seen
const GLOBE_TIMEOUT = process.env.CI ? 60_000 : 30_000
const STORAGE_KEY = 'cesium-gpx-viewer:preferences'

export interface RunningApp {
  electronApp: ElectronApplication
  page: Page
  network: MockNetwork
}

interface Fixtures {
  /** Start the app on this test's profile. Launching again after closing keeps the profile. */
  launch: () => Promise<RunningApp>
  /** The app on a fresh profile, showing the welcome screen */
  app: RunningApp
  /** Console errors a test provokes on purpose. Any other one fails the test. */
  expectedErrors: RegExp[]
}

export const test = base.extend<Fixtures>({
  // Playwright requires the first argument to be a destructuring pattern
  // eslint-disable-next-line no-empty-pattern
  expectedErrors: async ({}, use) => {
    await use([])
  },

  launch: async ({ expectedErrors }, use, testInfo) => {
    const errors: string[] = []
    const running: RunningApp[] = []

    const env = { ...process.env } as Record<string, string>
    // Set in VS Code terminals and agent shells, it makes Electron run as plain Node
    delete env.ELECTRON_RUN_AS_NODE
    // Would make the app load the dev server instead of the build
    delete env.ELECTRON_RENDERER_URL

    // Path of a packaged app to test instead of the build in out/
    const executablePath = process.env.E2E_EXECUTABLE

    await use(async () => {
      const electronApp = await electron.launch({
        executablePath,
        args: [
          `--user-data-dir=${testInfo.outputPath('profile')}`,
          // Requests that are not mocked must not reach the network
          '--host-resolver-rules=MAP * ~NOTFOUND',
          ...(executablePath ? [] : ['.'])
        ],
        env
      })
      const network = await mockNetwork(electronApp.context())
      const page = await electronApp.firstWindow()
      page.on('pageerror', (error) => errors.push(String(error)))
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text())
      })

      const app = { electronApp, page, network }
      running.push(app)
      return app
    })

    for (const { electronApp, page } of running) {
      if (page.isClosed()) continue
      if (testInfo.status !== testInfo.expectedStatus) {
        await testInfo.attach('window', { body: await page.screenshot(), contentType: 'image/png' })
      }
      await electronApp.close()
    }

    const unexpectedErrors = errors.filter(
      (error) => !expectedErrors.some((expected) => expected.test(error))
    )
    expect(unexpectedErrors, 'errors in the renderer console').toEqual([])
    expect(
      running.flatMap(({ network }) => network.unexpected),
      'requests to hosts that are not mocked'
    ).toEqual([])
  },

  app: async ({ launch }, use) => {
    await use(await launch())
  }
})

export { expect }

/** Skip the welcome screen by storing preferences, then wait for the globe */
export async function openGlobe(page: Page, preferences: Partial<Preferences> = {}): Promise<void> {
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [
    STORAGE_KEY,
    JSON.stringify({ cesiumToken: 'e2e-token', ...preferences })
  ] as const)
  await page.reload()
  await expect(page.locator('.cesium-widget canvas')).toBeVisible()
}

export const trackRow = (page: Page, name: string): Locator =>
  page.locator('.track-list__item').filter({ hasText: name })

export const trackNames = (page: Page): Locator => page.locator('.track-list__name')

/** Value shown for a labelled statistic */
export const stat = (container: Locator, label: string): Locator =>
  container
    .locator('.stat')
    .filter({ has: container.page().getByText(label, { exact: true }) })
    .locator('.stat__value')

export async function addTracks(page: Page, ...files: SampleFile[]): Promise<void> {
  await page.locator('input[type=file]').setInputFiles(files)
}

/** Drag files from outside the window over the app */
export async function dragFiles(
  page: Page,
  events: ('dragover' | 'dragleave' | 'drop')[],
  files: SampleFile[]
): Promise<void> {
  const contents = files.map(({ name, buffer }) => ({ name, text: buffer.toString() }))
  const dataTransfer = await page.evaluateHandle((entries) => {
    const transfer = new DataTransfer()
    for (const { name, text } of entries) transfer.items.add(new File([text], name))
    return transfer
  }, contents)
  for (const event of events) await page.dispatchEvent('.app', event, { dataTransfer })
}

export interface ColorMatch {
  count: number
  /** Window position of one matching pixel, in the middle of the matches */
  x: number
  y: number
}

interface Region {
  x: number
  y: number
  width: number
  height: number
}

/** Find the pixels of a color, by default right of the sidebar and above the timeline */
export async function findOnGlobe(page: Page, color: string, region?: Region): Promise<ColorMatch> {
  const clip =
    region ??
    (await page.evaluate(() => ({
      x: 360,
      y: 50,
      width: window.innerWidth - 360,
      height: window.innerHeight - 200
    })))
  const image = (await page.screenshot({ clip, scale: 'css' })).toString('base64')

  const match = await page.evaluate(
    async ([source, hex]) => {
      const img = new Image()
      img.src = `data:image/png;base64,${source}`
      await img.decode()
      const canvas = new OffscreenCanvas(img.width, img.height)
      const context = canvas.getContext('2d')!
      context.drawImage(img, 0, 0)
      const { data } = context.getImageData(0, 0, img.width, img.height)

      const target = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16))
      const matches: number[] = []
      for (let i = 0; i < data.length; i += 4) {
        if (target.every((value, channel) => Math.abs(data[i + channel] - value) < 24)) {
          matches.push(i / 4)
        }
      }
      const middle = matches[Math.floor(matches.length / 2)] ?? 0
      return {
        count: matches.length,
        x: middle % img.width,
        y: Math.floor(middle / img.width)
      }
    },
    [image, color] as const
  )
  return { count: match.count, x: match.x + clip.x, y: match.y + clip.y }
}

export async function expectOnGlobe(page: Page, color: string): Promise<void> {
  await expect
    .poll(async () => (await findOnGlobe(page, color)).count, { timeout: GLOBE_TIMEOUT })
    .toBeGreaterThan(100)
}

export async function expectNotOnGlobe(page: Page, color: string): Promise<void> {
  await expect
    .poll(async () => (await findOnGlobe(page, color)).count, { timeout: GLOBE_TIMEOUT })
    .toBe(0)
}
