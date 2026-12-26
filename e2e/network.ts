import { deflateSync, crc32 } from 'node:zlib'
import { BrowserContext, Route } from '@playwright/test'
import type { WeatherData } from '../src/renderer/src/types/weather'

/**
 * Stand-ins for every remote service the app talks to, so that the tests are deterministic and
 * need no API keys. Cesium ion serves a flat gray world, which is enough for the globe to load
 * and for track lines to be clamped to terrain.
 */
export interface MockNetwork {
  /** Tokens sent to Cesium ion, in request order */
  ionTokens: string[]
  /** Requests received by the weather API */
  weatherRequests: WeatherRequest[]
  /** Replace the weather response, for example to fail or to wait */
  onWeather: (handler: (route: Route, request: WeatherRequest) => Promise<void>) => void
  /** Requests to a host that is not mocked. Always a test failure. */
  unexpected: string[]
}

export interface WeatherRequest {
  latitude: number
  longitude: number
  day: string
  params: Record<string, string>
}

const ION_ASSETS = 'https://assets.ion.cesium.com/e2e'

const layerJson = {
  tilejson: '2.1.0',
  format: 'heightmap-1.0',
  version: '1.0.0',
  scheme: 'tms',
  minzoom: 0,
  maxzoom: 14,
  tiles: ['{z}/{x}/{y}.terrain']
}

const tileMapResource = `<?xml version="1.0" encoding="utf-8"?>
<TileMap version="1.0.0">
  <SRS>EPSG:4326</SRS>
  <BoundingBox minx="-180" miny="-90" maxx="180" maxy="90"/>
  <Origin x="-180" y="-90"/>
  <TileFormat width="256" height="256" mime-type="image/png" extension="png"/>
  <TileSets profile="geodetic"><TileSet href="0" units-per-pixel="0.703125" order="0"/></TileSets>
</TileMap>`

/** 65 x 65 heights of 0 m, then the "all children exist" mask and an "all land" water mask */
function flatTerrainTile(): Buffer {
  const samples = 65 * 65
  const tile = Buffer.alloc(samples * 2 + 2)
  for (let i = 0; i < samples; i++) tile.writeUInt16LE(5000, i * 2)
  tile[samples * 2] = 15
  return tile
}

function grayImage(size: number): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type), data])
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const checksum = Buffer.alloc(4)
    checksum.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, checksum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // bits per sample, the other fields stay 0: grayscale, no interlacing
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(size, 0x70)])
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array<Buffer>(size).fill(row)))),
    chunk('IEND', Buffer.alloc(0))
  ])
}

const terrainTile = flatTerrainTile()
const imageryTile = grayImage(256)

/** Temperature of each hour equals the hour, so tests can tell which one is shown */
export function weatherFor(request: WeatherRequest): WeatherData {
  return {
    latitude: request.latitude,
    longitude: request.longitude,
    resolvedAddress: 'Test',
    address: 'Test',
    timezone: 'Europe/Paris',
    tzoffset: 2,
    days: [
      {
        datetime: request.day,
        tempmax: 25,
        tempmin: 5,
        temp: 15,
        feelslikemax: 26,
        feelslikemin: 4,
        humidity: 61.6,
        precipprob: 0,
        windspeed: 10,
        conditions: 'Clear',
        description: 'Clear conditions throughout the day.',
        icon: 'clear-day',
        hours: Array.from({ length: 24 }, (_, hour) => ({
          datetime: `${String(hour).padStart(2, '0')}:00:00`,
          temp: hour,
          feelslike: hour,
          humidity: 60,
          precipprob: 0,
          windspeed: 10,
          conditions: 'Clear',
          icon: 'clear-day'
        }))
      }
    ]
  }
}

const cors = { 'Access-Control-Allow-Origin': '*' }

async function serveIon(route: Route, url: URL, network: MockNetwork): Promise<void> {
  if (url.hostname === 'api.cesium.com') {
    network.ionTokens.push(url.searchParams.get('access_token') ?? '')
    const terrain = url.pathname === '/v1/assets/1/endpoint'
    return route.fulfill({
      headers: cors,
      json: {
        type: terrain ? 'TERRAIN' : 'IMAGERY',
        url: `${ION_ASSETS}/${terrain ? 'terrain' : 'imagery'}/`,
        accessToken: 'e2e-asset-token',
        attributions: []
      }
    })
  }
  if (url.pathname.endsWith('/layer.json')) return route.fulfill({ headers: cors, json: layerJson })
  if (url.pathname.endsWith('.terrain')) {
    return route.fulfill({
      headers: cors,
      contentType: 'application/octet-stream',
      body: terrainTile
    })
  }
  if (url.pathname.endsWith('/tilemapresource.xml')) {
    return route.fulfill({ headers: cors, contentType: 'text/xml', body: tileMapResource })
  }
  return route.fulfill({ headers: cors, contentType: 'image/png', body: imageryTile })
}

export async function mockNetwork(context: BrowserContext): Promise<MockNetwork> {
  let weatherHandler = (route: Route, request: WeatherRequest): Promise<void> =>
    route.fulfill({ headers: cors, json: weatherFor(request) })

  const network: MockNetwork = {
    ionTokens: [],
    weatherRequests: [],
    unexpected: [],
    onWeather: (handler) => {
      weatherHandler = handler
    }
  }

  await context.route(/^https?:/, async (route) => {
    const url = new URL(route.request().url())

    if (url.hostname === 'api.cesium.com' || url.hostname === 'assets.ion.cesium.com') {
      return serveIon(route, url, network)
    }
    if (url.hostname === 'weather.visualcrossing.com') {
      // .../timeline/<latitude>,<longitude>/<day>/<day>
      const [position, day] = url.pathname.split('/').slice(-3)
      const [latitude, longitude] = position.split(',').map(Number)
      const params = Object.fromEntries(url.searchParams)
      const request = { latitude, longitude, day, params }
      network.weatherRequests.push(request)
      return weatherHandler(route, request)
    }

    network.unexpected.push(url.href)
    return route.abort()
  })

  return network
}
