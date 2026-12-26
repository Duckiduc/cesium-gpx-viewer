import { expect, openGlobe, test } from './fixtures'

test('opens one window with the expected title and size limits', async ({ app }) => {
  await expect(app.page).toHaveTitle('Cesium GPX Viewer')

  await expect
    .poll(() =>
      app.electronApp.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().map((window) => ({
          minimumSize: window.getMinimumSize(),
          visible: window.isVisible()
        }))
      )
    )
    .toEqual([{ minimumSize: [800, 600], visible: true }])
})

test('exposes the electron-toolkit API through the preload script', async ({ app }) => {
  const versions = await app.page.evaluate(() => window.electron.process.versions)
  const electronVersion = await app.electronApp.evaluate(() => process.versions.electron)
  expect(versions.electron).toBe(electronVersion)
})

test('opens links in the system browser, not in the app', async ({ app }) => {
  await app.electronApp.evaluate(({ shell }) => {
    const opened: string[] = []
    Object.assign(globalThis, { opened })
    shell.openExternal = async (url): Promise<void> => {
      opened.push(url)
    }
  })

  await app.page.getByRole('link', { name: 'ion.cesium.com/tokens' }).click()

  await expect
    .poll(() =>
      app.electronApp.evaluate(() => (globalThis as unknown as { opened: string[] }).opened)
    )
    .toEqual(['https://ion.cesium.com/tokens'])
  expect(app.electronApp.windows()).toHaveLength(1)
})

test('asks for a token first and remembers it after a restart', async ({ launch }) => {
  const first = await launch()
  const submit = first.page.getByRole('button', { name: 'Open the globe' })
  await expect(submit).toBeDisabled()
  await expect(first.page.locator('.sidebar')).toHaveCount(0)

  await first.page.getByLabel('Cesium ion access token').fill('  my-token  ')
  await submit.click()

  await expect(first.page.getByRole('heading', { name: 'GPX Viewer', exact: true })).toBeVisible()
  await expect(first.page.locator('.cesium-widget canvas')).toBeVisible()
  await expect.poll(() => first.network.ionTokens).toContain('my-token')
  expect(new Set(first.network.ionTokens)).toEqual(new Set(['my-token']))
  await first.electronApp.close()

  const second = await launch()
  await expect(second.page.locator('.cesium-widget canvas')).toBeVisible()
  await expect(second.page.getByRole('button', { name: 'Open the globe' })).toHaveCount(0)
})

test('falls back to the welcome screen when stored preferences are corrupt', async ({ app }) => {
  await app.page.evaluate(() => localStorage.setItem('cesium-gpx-viewer:preferences', '{oops'))
  await app.page.reload()
  await expect(app.page.getByRole('button', { name: 'Open the globe' })).toBeVisible()
})

test('renders the globe with the Cesium widgets', async ({ app }) => {
  await openGlobe(app.page)
  await expect(app.page.locator('.cesium-viewer-animationContainer')).toBeVisible()
  await expect(app.page.locator('.cesium-viewer-timelineContainer')).toBeVisible()
  await expect(app.page.locator('.cesium-viewer-toolbar')).toBeVisible()
  await expect(app.page.locator('.cesium-widget-errorPanel')).toHaveCount(0)
})
