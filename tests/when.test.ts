import { describe, expect, it } from 'vitest'
import { whenInSentence, whenWords } from '../src/app/screens/when'

const now = new Date(2026, 11, 25, 9, 0)
const at = (y: number, m: number, d: number, h = 23): string => new Date(y, m - 1, d, h, 30).toISOString()

describe('dates on the start screen', () => {
  it('counts calendar days, not blocks of 24 hours', () => {
    expect(whenWords(at(2026, 12, 25, 0), now)).toMatch(/^Today at /)
    expect(whenWords(at(2026, 12, 24), now)).toBe('Yesterday')
  })
  it('names the day for a week, then the date, and the year only when it is another one', () => {
    const day = (iso: string, o: Intl.DateTimeFormatOptions): string => new Date(iso).toLocaleDateString([], o)
    expect(whenWords(at(2026, 12, 19), now)).toBe(day(at(2026, 12, 19), { weekday: 'long' }))
    expect(whenWords(at(2026, 12, 18), now)).toBe(day(at(2026, 12, 18), { month: 'short', day: 'numeric' }))
    expect(whenWords(at(2025, 12, 18), now)).toContain('2025')
  })
  it('keeps the capital on days and months inside a sentence', () => {
    expect(whenInSentence(at(2026, 12, 25, 0), now)).toMatch(/^today at /)
    expect(whenInSentence(at(2026, 12, 24), now)).toBe('yesterday')
    expect(whenInSentence(at(2026, 12, 21), now)).toBe(`on ${whenWords(at(2026, 12, 21), now)}`)
  })
  it('says nothing about a date it cannot read', () => {
    expect(whenWords('nonsense', now)).toBe('')
    expect(whenInSentence('nonsense', now)).toBe('')
  })
})
