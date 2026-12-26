import {
  addTracks,
  dragFiles,
  expect,
  expectNotOnGlobe,
  expectOnGlobe,
  findOnGlobe,
  openGlobe,
  stat,
  test,
  trackNames,
  trackRow
} from './fixtures'
import {
  emptyTrack,
  eveningRun,
  malformed,
  morningHike,
  plainRoute,
  rejectedByCesium,
  textFile
} from './samples'

// First two colors of the palette in utils/tracks.ts
const YELLOW = '#ffd60a'
const PINK = '#ff5d8f'

test.beforeEach(async ({ app }) => {
  await openGlobe(app.page)
})

test('adds files with the button and shows their statistics', async ({ app: { page } }) => {
  await expect(page.getByText('Add GPX files, or drop them')).toBeVisible()

  await addTracks(page, morningHike, eveningRun, plainRoute, emptyTrack)

  await expect(trackNames(page)).toHaveText(['morning hike', 'evening run', 'plain route', 'empty'])
  await expect(page.locator('.track-list__meta')).toHaveText([
    '4.45 km',
    '2.22 km',
    '1.11 km',
    'No track data'
  ])
  await expect(page.locator('.count')).toHaveText('4')

  const details = page.locator('.track-details')
  await trackRow(page, 'morning hike').locator('.track-list__main').click()
  await expect(trackRow(page, 'morning hike')).toHaveClass(/track-list__item--selected/)
  await expect(stat(details, 'Distance')).toHaveText('4.45 km')
  await expect(stat(details, 'Duration')).toHaveText('4h 0m 0s')
  await expect(stat(details, 'Avg speed')).toHaveText('1.1 km/h')
  await expect(stat(details, 'Elevation gain')).toHaveText('130 m')
  await expect(stat(details, 'Elevation loss')).toHaveText('50 m')
  await expect(stat(details, 'Lowest')).toHaveText('100 m')
  await expect(stat(details, 'Highest')).toHaveText('200 m')
  await expect(stat(details, 'Track points')).toHaveText('5')

  await trackRow(page, 'plain route').locator('.track-list__main').click()
  await expect(stat(details, 'Track points')).toHaveText('2')
  await expect(stat(details, 'Duration')).toHaveCount(0)
  await expect(details.getByText('No elevation data in this file.')).toBeVisible()

  await trackRow(page, 'empty').locator('.track-list__main').click()
  await expect(details.getByText('This file has no track points to measure.')).toBeVisible()

  await page.getByTitle('Close details').click()
  await expect(details).toHaveCount(0)
})

test('adds files dropped on the window', async ({ app: { page } }) => {
  const overlay = page.getByText('Drop GPX files to add them')

  await dragFiles(page, ['dragover'], [morningHike])
  await expect(overlay).toBeVisible()
  await dragFiles(page, ['dragleave'], [morningHike])
  await expect(overlay).toHaveCount(0)

  await dragFiles(page, ['dragover', 'drop'], [morningHike, eveningRun])
  await expect(overlay).toHaveCount(0)
  await expect(trackNames(page)).toHaveText(['morning hike', 'evening run'])
})

test.describe('unreadable files', () => {
  test.use({ expectedErrors: [[/Error (processing|loading) GPX file/], { scope: 'test' }] })

  test('are reported while the valid ones are added', async ({ app: { page } }) => {
    await addTracks(page, malformed, textFile('notes.txt', 'hello'), morningHike)
    await expect(page.getByRole('alert')).toHaveText('Could not read notes.txt, broken.gpx.')
    await expect(trackNames(page)).toHaveText(['morning hike'])

    await addTracks(page, eveningRun)
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('are removed again when Cesium cannot load them', async ({ app: { page } }) => {
    await addTracks(page, rejectedByCesium)
    await expect(page.getByRole('alert')).toHaveText('Could not display bad time.gpx.')
    await expect(trackNames(page)).toHaveCount(0)
  })
})

test('draws a track on the globe and applies color, visibility and removal', async ({
  app: { page }
}) => {
  await addTracks(page, morningHike)
  await expectOnGlobe(page, YELLOW)

  await page.getByLabel('Color of morning hike').fill('#00ff00')
  await expectOnGlobe(page, '#00ff00')
  await expectNotOnGlobe(page, YELLOW)

  await page.getByRole('button', { name: 'Hide morning hike' }).click()
  await expect(trackRow(page, 'morning hike')).toHaveClass(/track-list__item--hidden/)
  await expectNotOnGlobe(page, '#00ff00')

  await page.getByRole('button', { name: 'Show morning hike' }).click()
  await expectOnGlobe(page, '#00ff00')

  await page.getByRole('button', { name: 'Remove morning hike' }).click()
  await expect(trackNames(page)).toHaveCount(0)
  await expectNotOnGlobe(page, '#00ff00')
})

test('selects a track clicked on the globe', async ({ app: { page } }) => {
  await addTracks(page, morningHike)
  await expectOnGlobe(page, YELLOW)
  // Wait for the camera flight to end, so that the line is still there when clicked
  let previous = await findOnGlobe(page, YELLOW)
  await expect(async () => {
    const current = await findOnGlobe(page, YELLOW)
    const settled = current.x === previous.x && current.y === previous.y
    previous = current
    expect(settled).toBe(true)
  }).toPass({ intervals: [500] })

  await page.mouse.click(previous.x, previous.y)

  await expect(page.locator('.track-details__title')).toHaveText('morning hike')
})

test('flies to a track when it is selected and from its details', async ({ app: { page } }) => {
  await addTracks(page, morningHike)
  await expectOnGlobe(page, YELLOW)
  await addTracks(page, eveningRun)
  await expectOnGlobe(page, PINK)
  await expectNotOnGlobe(page, YELLOW)

  await trackRow(page, 'morning hike').locator('.track-list__main').click()
  await expectOnGlobe(page, YELLOW)

  await page.getByTitle('View Home').click()
  await expectNotOnGlobe(page, YELLOW)
  await page.getByTitle('Zoom to track').click()
  await expectOnGlobe(page, YELLOW)
})

test('reorders tracks with the arrow keys and by dragging', async ({ app: { page } }) => {
  await addTracks(page, morningHike, eveningRun, plainRoute)
  await expect(trackNames(page)).toHaveText(['morning hike', 'evening run', 'plain route'])

  const grip = page.getByRole('button', { name: 'Reorder morning hike' })
  await grip.press('ArrowDown')
  await expect(trackNames(page)).toHaveText(['evening run', 'morning hike', 'plain route'])
  await grip.press('ArrowUp')
  await grip.press('ArrowUp')
  await expect(trackNames(page)).toHaveText(['morning hike', 'evening run', 'plain route'])

  await trackRow(page, 'plain route').dragTo(trackRow(page, 'morning hike'), {
    targetPosition: { x: 100, y: 3 }
  })
  await expect(trackNames(page)).toHaveText(['plain route', 'morning hike', 'evening run'])

  const { height } = (await trackRow(page, 'evening run').boundingBox())!
  await trackRow(page, 'plain route').dragTo(trackRow(page, 'evening run'), {
    targetPosition: { x: 100, y: height - 3 }
  })
  await expect(trackNames(page)).toHaveText(['morning hike', 'evening run', 'plain route'])
})

test('draws the first track in the list on top', async ({ app: { page } }) => {
  // The same line twice, so only the top one is visible
  await addTracks(page, morningHike, { ...morningHike, name: 'copy.gpx' })
  await expectOnGlobe(page, YELLOW)
  await expectNotOnGlobe(page, PINK)

  await page.getByRole('button', { name: 'Reorder copy' }).press('ArrowUp')

  await expectOnGlobe(page, PINK)
  await expectNotOnGlobe(page, YELLOW)
})
