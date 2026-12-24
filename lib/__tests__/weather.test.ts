import { describe, it, expect } from 'vitest'
import { describeWeatherCode } from '../weather'

describe('describeWeatherCode', () => {
  it('maps common WMO codes', () => {
    expect(describeWeatherCode(0)).toEqual({ description: 'Clear sky', emoji: '☀️' })
    expect(describeWeatherCode(3).description).toBe('Overcast')
    expect(describeWeatherCode(63).description).toBe('Moderate rain')
    expect(describeWeatherCode(95).emoji).toBe('⛈️')
    expect(describeWeatherCode(71).emoji).toBe('🌨️')
  })

  it('falls back for unknown codes', () => {
    const unknown = describeWeatherCode(42)
    expect(unknown.description).toBe('Unknown conditions')
    expect(unknown.emoji).toBe('🌡️')
  })
})
