import { describe, expect, it } from 'vitest'
import { decodeText, EXPLAINED, kindOfFile, READABLE } from '@core/import/kinds'

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text)
const advice = (name: string): string => {
  const kind = kindOfFile(name, new Uint8Array([1, 0, 2]))
  return kind.read ? `read as ${kind.read}` : kind.advice.title
}

describe('telling files apart', () => {
  it('goes by what is inside before the name', () => {
    expect(kindOfFile('sheets', bytes('%PDF-1.7'))).toEqual({ read: 'pdf' })
    expect(kindOfFile('sheets.txt', bytes('\r\n%PDF-1.4'))).toEqual({ read: 'pdf' })
    expect(kindOfFile('show.json', bytes('{"version":"0.4"}'))).toEqual({ read: 'openmarch' })
    expect(kindOfFile('Dots.CSV', bytes('a,b'))).toEqual({ read: 'text' })
    expect(kindOfFile('dots.txt', new Uint8Array([0xff, 0xfe, 65, 0]))).toEqual({ read: 'text' })
  })
  it('explains the way round for files that cannot be read', () => {
    expect(advice('My Show.3dj')).toMatch(/Pyware/)
    expect(advice('My Show.3DZ')).toMatch(/Pyware/)
    expect(advice('book.drl')).toMatch(/Pyware/)
    expect(advice('book.xlsx')).toMatch(/CSV/)
    expect(advice('song.mp3')).toMatch(/music/)
    expect(advice('what.bin')).toMatch(/cannot be read/)
    expect(kindOfFile('empty.csv', new Uint8Array()).read).toBeNull()
  })
  it('gives steps for the programs people print from', () => {
    const kind = kindOfFile('My Show.3dj', bytes('x'))
    expect(!kind.read && kind.advice.steps!.join(' ')).toMatch(/Print Coordinates.*PDF/)
  })
  it('lets every file it can read or explain be chosen', () => {
    for (const ext of READABLE) expect(kindOfFile(`a.${ext}`, bytes('a,b')).read).not.toBeNull()
    for (const ext of EXPLAINED) if (ext !== 'dots') expect(kindOfFile(`a.${ext}`, bytes('a,b')).read).toBeNull()
  })
})

describe('text from spreadsheets', () => {
  it('reads the alphabets they save in', () => {
    expect(decodeText(bytes('Núñez'))).toBe('Núñez')
    expect(decodeText(new Uint8Array([0x4e, 0xfa, 0xf1, 0x65, 0x7a]))).toBe('Núñez')
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x4e, 0, 0xfa, 0]))).toBe('Nú')
  })
})
