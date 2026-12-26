import { Page } from '@playwright/test'
import {
  addTracks,
  expect,
  expectOnGlobe,
  findOnGlobe,
  openGlobe,
  stat,
  test,
  trackNames,
  trackRow
} from './fixtures'
import { morningHike, nightWalk } from './samples'

const openPreferences = (page: Page): Promise<void> => page.getByTitle('Preferences').click()
const save = (page: Page): Promise<void> => page.getByRole('button', { name: 'Save' }).click()

test.beforeEach(async ({ app }) => {
  await openGlobe(app.page)
})

test('switches units immediately and keeps them after a reload', async ({ app: { page } }) => {
  await addTracks(page, morningHike)
  await trackRow(page, 'morning hike').locator('.track-list__main').click()

  await openPreferences(page)
  await page.getByText('Imperial (mi, ft)').click()
  await save(page)

  const details = page.locator('.track-details')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.track-list__meta')).toHaveText('2.76 mi')
  await expect(stat(details, 'Avg speed')).toHaveText('0.7 mph')
  await expect(stat(details, 'Highest')).toHaveText('656 ft')

  await page.reload()
  await openPreferences(page)
  await expect(page.getByLabel('Imperial (mi, ft)')).toBeChecked()
})

test('discards changes on Cancel, Close and Escape', async ({ app: { page } }) => {
  const dismissals = [
    (): Promise<void> => page.getByRole('button', { name: 'Cancel' }).click(),
    (): Promise<void> => page.getByTitle('Close', { exact: true }).click(),
    (): Promise<void> => page.keyboard.press('Escape')
  ]
  for (const dismiss of dismissals) {
    await openPreferences(page)
    await expect(page.getByLabel('Metric (km, m)')).toBeChecked()
    await page.getByText('Imperial (mi, ft)').click()
    await dismiss()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
})

test('reloads the globe with a new token and keeps the tracks', async ({ app }) => {
  const { page, network } = app
  await addTracks(page, morningHike)
  await expectOnGlobe(page, '#ffd60a')

  await openPreferences(page)
  await page.getByLabel('Cesium ion access token').fill(' second-token ')
  await save(page)

  await expect.poll(() => network.ionTokens).toContain('second-token')
  await expect(page.locator('.cesium-viewer')).toHaveCount(1)
  await expect(trackNames(page)).toHaveText(['morning hike'])
  await expectOnGlobe(page, '#ffd60a')
})

test('turns sun lighting of the globe off', async ({ app: { page } }) => {
  // Inside the globe as the home view shows it, without the sky around it
  const center = await page.evaluate(() => ({
    x: window.innerWidth / 2,
    y: window.innerHeight / 2
  }))
  const middle = { x: center.x - 100, y: center.y - 100, width: 200, height: 200 }
  // Imagery color at the 30% brightness Cesium gives the night side
  const nightPixels = async (): Promise<number> =>
    (await findOnGlobe(page, '#222222', middle)).count

  // Moves the clock to the night. Cesium only shades the globe when it is seen from far away.
  await addTracks(page, nightWalk)
  await expectOnGlobe(page, '#ffd60a')
  await page.getByTitle('View Home').click()
  await expect.poll(nightPixels).toBeGreaterThan(30_000)

  const lighting = page.getByLabel(/Sun lighting/)
  await openPreferences(page)
  await expect(lighting).toBeChecked()
  await lighting.uncheck()
  await save(page)

  await expect.poll(nightPixels).toBeLessThan(1_000)
  await openPreferences(page)
  await expect(lighting).not.toBeChecked()
})
