import { describe, it, expect } from 'vitest'
import { parseDuration, formatDuration, validatePublicHttpUrl } from '../util'

describe('parseDuration', () => {
  it('parses single units', () => {
    expect(parseDuration('45s')).toBe(45_000)
    expect(parseDuration('10m')).toBe(600_000)
    expect(parseDuration('2h')).toBe(7_200_000)
    expect(parseDuration('1d')).toBe(86_400_000)
  })

  it('parses combined units and tolerates spacing/case', () => {
    expect(parseDuration('1h30m')).toBe(5_400_000)
    expect(parseDuration('2d 6h')).toBe(2 * 86_400_000 + 6 * 3_600_000)
    expect(parseDuration(' 10M ')).toBe(600_000)
  })

  it('rejects invalid input', () => {
    expect(parseDuration('soon')).toBeNull()
    expect(parseDuration('10')).toBeNull()
    expect(parseDuration('0m')).toBeNull()
    expect(parseDuration('-5m')).toBeNull()
    expect(parseDuration('')).toBeNull()
    expect(parseDuration('m')).toBeNull()
  })
})

describe('formatDuration', () => {
  it('formats positive durations', () => {
    expect(formatDuration(90_000)).toBe('1m')
    expect(formatDuration(3_600_000)).toBe('1h 0m')
  })

  it('guards invalid values', () => {
    expect(formatDuration(0)).toBe('a while')
    expect(formatDuration(-1)).toBe('a while')
    expect(formatDuration(NaN)).toBe('a while')
  })
})

describe('validatePublicHttpUrl', () => {
  it('accepts public http(s) URLs', () => {
    expect(validatePublicHttpUrl('https://example.com/path').hostname).toBe('example.com')
    expect(validatePublicHttpUrl('  http://open-meteo.com  ').hostname).toBe('open-meteo.com')
  })

  it('rejects non-http schemes', () => {
    expect(() => validatePublicHttpUrl('file:///etc/passwd')).toThrow()
    expect(() => validatePublicHttpUrl('ftp://example.com')).toThrow()
    expect(() => validatePublicHttpUrl('javascript:alert(1)')).toThrow()
  })

  it('rejects localhost, private and metadata hosts', () => {
    expect(() => validatePublicHttpUrl('http://localhost:3000')).toThrow()
    expect(() => validatePublicHttpUrl('http://127.0.0.1')).toThrow()
    expect(() => validatePublicHttpUrl('http://10.0.0.5')).toThrow()
    expect(() => validatePublicHttpUrl('http://192.168.1.1')).toThrow()
    expect(() => validatePublicHttpUrl('http://172.16.0.1')).toThrow()
    expect(() => validatePublicHttpUrl('http://169.254.169.254')).toThrow() // cloud metadata
    expect(() => validatePublicHttpUrl('http://[::1]/')).toThrow()
    expect(() => validatePublicHttpUrl('http://metadata.google.internal')).toThrow()
  })

  it('rejects things that are not URLs at all', () => {
    expect(() => validatePublicHttpUrl('not a url')).toThrow()
    expect(() => validatePublicHttpUrl('')).toThrow()
  })
})
