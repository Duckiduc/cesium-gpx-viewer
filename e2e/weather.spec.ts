import {
  addTracks,
  expect,
  expectOnGlobe,
  openGlobe,
  stat,
  test,
  trackNames,
  trackRow
} from './fixtures'
import { weatherFor } from './network'
import { emptyTrack, eveningRun, morningHike, plainRoute } from './samples'

const withKey = { weatherApiKey: 'weather-key' }

test('asks for an API key, then for a track', async ({ app: { page } }) => {
  await openGlobe(page)
  const weather = page.locator('.weather')
  await expect(weather.getByRole('button', { name: 'Get weather' })).toHaveCount(0)

  await weather.getByRole('button', { name: 'Preferences' }).click()
  await page.getByLabel('Visual Crossing weather API key').fill('weather-key')
  await page.getByRole('button', { name: 'Save' }).click()

  await expect(weather.getByText('Add a track to look up its weather.')).toBeVisible()
  await expect(weather.getByRole('button', { name: 'Get weather' })).toBeDisabled()
})

test('shows the weather at the start of the track, in the chosen units', async ({ app }) => {
  const { page, network } = app
  await openGlobe(page, withKey)
  await addTracks(page, morningHike)
  await expectOnGlobe(page, '#ffd60a')

  await page.getByRole('button', { name: 'Get weather' }).click()

  const weather = page.locator('.weather')
  // The clock is at 08:00 UTC, which is 10:00 at the track
  await expect(weather.locator('.weather__temp')).toHaveText('10°C')
  await expect(weather.locator('.weather__time')).toHaveText(/^10:00/)
  await expect(weather.locator('.weather__hour--current')).toHaveText('1010°C')
  await expect(weather.locator('.weather__hour')).toHaveCount(24)
  await expect(weather.getByText('Europe/Paris (UTC+2)')).toBeVisible()
  await expect(weather.getByText('morning hike')).toBeVisible()
  await expect(weather.getByText('Clear conditions throughout the day.')).toBeVisible()
  await expect(stat(weather, 'Low / high')).toHaveText('5°C / 25°C')
  await expect(stat(weather, 'Feels like')).toHaveText('4°C / 26°C')
  await expect(stat(weather, 'Humidity')).toHaveText('62 %')
  await expect(stat(weather, 'Wind')).toHaveText('10.0 km/h')

  const [request] = network.weatherRequests
  expect(request.day).toBe('2021-06-15')
  expect(request.latitude).toBeCloseTo(45, 4)
  expect(request.longitude).toBeCloseTo(6, 4)
  expect(request.params).toMatchObject({ key: 'weather-key', unitGroup: 'metric' })

  await page.getByTitle('Preferences').click()
  await page.getByText('Imperial (mi, ft)').click()
  await page.getByText('°F', { exact: true }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(weather.locator('.weather__temp')).toHaveText('50°F')
  await expect(stat(weather, 'Wind')).toHaveText('6.2 mph')

  await page.getByTitle('Preferences').click()
  await page.getByText('K', { exact: true }).click()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(weather.locator('.weather__temp')).toHaveText('283 K')
})

test('follows the timeline and the selected track', async ({ app }) => {
  const { page, network } = app
  await openGlobe(page, withKey)
  await addTracks(page, morningHike)
  await expectOnGlobe(page, '#ffd60a')

  // Halfway through the timeline is halfway along the track
  const timeline = (await page.locator('.cesium-timeline-main').boundingBox())!
  await page.mouse.click(timeline.x + timeline.width / 2, timeline.y + 5)
  await page.getByRole('button', { name: 'Get weather' }).click()
  await expect(page.locator('.weather__temp')).toHaveText(/^1[12]°C$/)
  expect(network.weatherRequests[0].latitude).toBeCloseTo(45.02, 2)

  await addTracks(page, eveningRun)
  await expectOnGlobe(page, '#ff5d8f')
  await trackRow(page, 'evening run').locator('.track-list__main').click()
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.locator('.weather').getByText('evening run')).toBeVisible()
  expect(network.weatherRequests[1].day).toBe('2019-03-02')
  expect(network.weatherRequests[1].latitude).toBeCloseTo(48, 4)
})

test('uses the track start when the track has no timestamps', async ({ app }) => {
  const { page, network } = app
  await openGlobe(page, withKey)
  await addTracks(page, plainRoute)
  await expect(trackNames(page)).toHaveText(['plain route'])
  await page.getByRole('button', { name: 'Get weather' }).click()
  await expect(page.locator('.weather__now')).toBeVisible()
  expect(network.weatherRequests[0]).toMatchObject({ latitude: 10, longitude: 20 })
})

test('explains that a track without points has no position', async ({ app }) => {
  const { page, network } = app
  await openGlobe(page, withKey)
  await addTracks(page, emptyTrack)
  await page.getByRole('button', { name: 'Get weather' }).click()
  await expect(page.getByText('This track has no position to look up.')).toBeVisible()
  expect(network.weatherRequests).toEqual([])
})

test('disables the button while loading', async ({ app: { page, network } }) => {
  let respond = (): void => {}
  const released = new Promise<void>((resolve) => {
    respond = resolve
  })
  network.onWeather(async (route, request) => {
    await released
    await route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: weatherFor(request)
    })
  })
  await openGlobe(page, withKey)
  await addTracks(page, morningHike)
  await page.getByRole('button', { name: 'Get weather' }).click()

  await expect(page.getByText('Loading weather…')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Get weather' })).toBeDisabled()
  respond()
  await expect(page.getByRole('button', { name: 'Refresh' })).toBeEnabled()
})

test.describe('failures', () => {
  test.use({
    expectedErrors: [[/Error fetching weather/, /Failed to load resource/], { scope: 'test' }]
  })

  test('explains a rejected key and other API errors', async ({ app: { page, network } }) => {
    const headers = { 'Access-Control-Allow-Origin': '*' }
    await openGlobe(page, withKey)
    await addTracks(page, morningHike)

    network.onWeather((route) => route.fulfill({ status: 401, headers }))
    await page.getByRole('button', { name: 'Get weather' }).click()
    await expect(page.locator('.weather .empty--error')).toHaveText(
      'Failed to fetch weather data: the API key was rejected'
    )

    network.onWeather((route) => route.fulfill({ status: 429, headers, body: 'Too many requests' }))
    await page.getByRole('button', { name: 'Get weather' }).click()
    await expect(page.locator('.weather .empty--error')).toHaveText(
      'Failed to fetch weather data: Too many requests'
    )
  })
})
