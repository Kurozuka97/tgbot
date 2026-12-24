// Real weather via Open-Meteo (free, no API key, no rate-limit signup).
// The old /weather asked the LLM "what's typical weather in X" — that was
// model knowledge, i.e. often wrong and never current. This hits the actual
// geocoding + forecast endpoints instead.

export interface WeatherReport {
  place: string
  region?: string
  country?: string
  temperatureC: number
  feelsLikeC: number
  humidity: number
  windKmh: number
  description: string
  emoji: string
  observedAt: string
}

const GEO_TIMEOUT_MS = 10_000
const FORECAST_TIMEOUT_MS = 10_000

// WMO weather interpretation codes → human description.
// https://open-meteo.com/en/docs#weathercode
export function describeWeatherCode(code: number): { description: string; emoji: string } {
  const map: Record<number, { description: string; emoji: string }> = {
    0: { description: 'Clear sky', emoji: '☀️' },
    1: { description: 'Mainly clear', emoji: '🌤️' },
    2: { description: 'Partly cloudy', emoji: '⛅' },
    3: { description: 'Overcast', emoji: '☁️' },
    45: { description: 'Fog', emoji: '🌫️' },
    48: { description: 'Depositing rime fog', emoji: '🌫️' },
    51: { description: 'Light drizzle', emoji: '🌦️' },
    53: { description: 'Moderate drizzle', emoji: '🌦️' },
    55: { description: 'Dense drizzle', emoji: '🌦️' },
    56: { description: 'Light freezing drizzle', emoji: '🌧️' },
    57: { description: 'Dense freezing drizzle', emoji: '🌧️' },
    61: { description: 'Slight rain', emoji: '🌧️' },
    63: { description: 'Moderate rain', emoji: '🌧️' },
    65: { description: 'Heavy rain', emoji: '🌧️' },
    66: { description: 'Light freezing rain', emoji: '🌧️' },
    67: { description: 'Heavy freezing rain', emoji: '🌧️' },
    71: { description: 'Slight snowfall', emoji: '🌨️' },
    73: { description: 'Moderate snowfall', emoji: '🌨️' },
    75: { description: 'Heavy snowfall', emoji: '❄️' },
    77: { description: 'Snow grains', emoji: '❄️' },
    80: { description: 'Slight rain showers', emoji: '🌦️' },
    81: { description: 'Moderate rain showers', emoji: '🌦️' },
    82: { description: 'Violent rain showers', emoji: '⛈️' },
    85: { description: 'Slight snow showers', emoji: '🌨️' },
    86: { description: 'Heavy snow showers', emoji: '🌨️' },
    95: { description: 'Thunderstorm', emoji: '⛈️' },
    96: { description: 'Thunderstorm with hail', emoji: '⛈️' },
    99: { description: 'Thunderstorm with heavy hail', emoji: '⛈️' },
  }
  return map[code] ?? { description: 'Unknown conditions', emoji: '🌡️' }
}

interface GeoResult {
  name: string
  latitude: number
  longitude: number
  country?: string
  country_code?: string
  admin1?: string
}

export async function getWeather(city: string): Promise<WeatherReport> {
  const query = city.trim()
  if (!query) throw new Error('Please give a city name.')

  const geoUrl = new URL('https://geocoding-api.open-meteo.com/v1/search')
  geoUrl.searchParams.set('name', query)
  geoUrl.searchParams.set('count', '1')
  geoUrl.searchParams.set('language', 'en')
  geoUrl.searchParams.set('format', 'json')

  const geoRes = await fetch(geoUrl, { signal: AbortSignal.timeout(GEO_TIMEOUT_MS) })
  if (!geoRes.ok) throw new Error(`Geocoding failed (HTTP ${geoRes.status})`)
  const geoData = await geoRes.json()
  const place: GeoResult | undefined = geoData?.results?.[0]
  if (!place) throw new Error(`Couldn't find a place called "${query}".`)

  const forecastUrl = new URL('https://api.open-meteo.com/v1/forecast')
  forecastUrl.searchParams.set('latitude', String(place.latitude))
  forecastUrl.searchParams.set('longitude', String(place.longitude))
  forecastUrl.searchParams.set(
    'current',
    'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m'
  )
  forecastUrl.searchParams.set('timezone', 'auto')

  const fcRes = await fetch(forecastUrl, { signal: AbortSignal.timeout(FORECAST_TIMEOUT_MS) })
  if (!fcRes.ok) throw new Error(`Forecast failed (HTTP ${fcRes.status})`)
  const fc = await fcRes.json()
  const cur = fc?.current
  if (!cur || typeof cur.temperature_2m !== 'number') {
    throw new Error('Forecast data unavailable right now.')
  }

  const { description, emoji } = describeWeatherCode(Number(cur.weather_code))
  const parts = [place.admin1, place.country].filter(Boolean).join(', ')

  return {
    place: place.name,
    region: place.admin1,
    country: place.country,
    temperatureC: Math.round(cur.temperature_2m),
    feelsLikeC: Math.round(cur.apparent_temperature ?? cur.temperature_2m),
    humidity: Math.round(cur.relative_humidity_2m ?? 0),
    windKmh: Math.round(cur.wind_speed_10m ?? 0),
    description,
    emoji,
    observedAt: String(cur.time ?? ''),
  }
}

export function formatWeather(r: WeatherReport): string {
  const location = [r.place, r.region, r.country]
    .filter((v, i, arr) => v && arr.indexOf(v) === i)
    .join(', ')
  return (
    `${r.emoji} <b>Weather — ${escapeForTg(location)}</b>\n\n` +
    `🌡️ Temperature: <b>${r.temperatureC}°C</b> (feels like ${r.feelsLikeC}°C)\n` +
    `💧 Humidity: ${r.humidity}%\n` +
    `💨 Wind: ${r.windKmh} km/h\n` +
    `🔎 ${escapeForTg(r.description)}\n\n` +
    `<i>Current conditions via Open-Meteo${r.observedAt ? ` · ${escapeForTg(r.observedAt)} local time` : ''}</i>`
  )
}

// Local escape — html.ts's escapeHTML takes unknown and lives next to the
// sanitizer; this file stays dependency-light so it is trivially testable.
function escapeForTg(text: unknown): string {
  if (text === null || text === undefined) return ''
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
