/** A GPX file held in memory, in the shape `setInputFiles` accepts (`*.gpx` is gitignored) */
export interface SampleFile {
  name: string
  mimeType: string
  buffer: Buffer
}

interface SamplePoint {
  latitude: number
  longitude: number
  elevation?: number
  time?: string
}

export const textFile = (name: string, content: string): SampleFile => ({
  name,
  mimeType: 'application/gpx+xml',
  buffer: Buffer.from(content)
})

function gpxFile(name: string, points: SamplePoint[]): SampleFile {
  const trackPoints = points.map(({ latitude, longitude, elevation, time }) => {
    const ele = elevation === undefined ? '' : `<ele>${elevation}</ele>`
    return `<trkpt lat="${latitude}" lon="${longitude}">${ele}${time ? `<time>${time}</time>` : ''}</trkpt>`
  })
  return textFile(
    name,
    `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="e2e" xmlns="http://www.topografix.com/GPX/1/1">
<trk><trkseg>${trackPoints.join('')}</trkseg></trk></gpx>`
  )
}

/** 4.45 km north over 4 hours on 2021-06-15, with elevation */
export const morningHike = gpxFile(
  'morning_hike.gpx',
  [100, 150, 120, 200, 180].map((elevation, index) => ({
    latitude: 45 + index * 0.01,
    longitude: 6,
    elevation,
    time: `2021-06-15T${String(8 + index).padStart(2, '0')}:00:00Z`
  }))
)

/** 2.22 km north on another day and place, with times but no elevation */
export const eveningRun = gpxFile('evening-run.gpx', [
  { latitude: 48, longitude: 2, time: '2019-03-02T18:00:00Z' },
  { latitude: 48.02, longitude: 2, time: '2019-03-02T18:20:00Z' }
])

/** During the night in North America, which the home view of the globe looks at */
export const nightWalk = gpxFile('night walk.gpx', [
  { latitude: 40, longitude: -95, time: '2021-01-15T06:00:00Z' },
  { latitude: 40.02, longitude: -95, time: '2021-01-15T06:20:00Z' }
])

/** 1.11 km north, coordinates only */
export const plainRoute = gpxFile('plain route.gpx', [
  { latitude: 10, longitude: 20 },
  { latitude: 10.01, longitude: 20 }
])

/** Valid GPX without anything to measure */
export const emptyTrack = gpxFile('empty.gpx', [])

export const malformed = textFile('broken.gpx', '<gpx><trk>')

/** The app's parser tolerates the bad time, Cesium's GPX loader rejects it */
export const rejectedByCesium = gpxFile('bad time.gpx', [
  { latitude: 1, longitude: 1, time: 'not a date' },
  { latitude: 1.01, longitude: 1, time: 'not a date' }
])
