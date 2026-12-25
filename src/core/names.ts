/** Student names as they should be printed. Class lists shout, and some put the last name first. */

const SUFFIX = /^(jr|sr|ii|iii|iv)\.?$/i
const WORD = /^[\p{L}(][\p{L}'’.\-)]*$/u
const wordy = (s: string): boolean => s.split(/\s+/).every((w) => WORD.test(w))

/** "Lopez, Ava" → "Ava Lopez". `isName` says whether what follows the comma can be a first name at all. */
export function firstLast(text: string, isName: (s: string) => boolean = () => true): string {
  const parts = text.split(',').map((s) => s.trim()).filter(Boolean)
  const suffix = parts.filter((p, i) => i > 0 && SUFFIX.test(p))
  const [last, first, ...more] = parts.filter((p, i) => i === 0 || !SUFFIX.test(p))
  if (!last || more.length || !parts.every(wordy) || (first && !isName(first))) return text
  // The ending goes last whichever half it was written in: "Smith Jr., John" and "Smith, John Jr."
  const halves = [first ?? '', last].map((half) => {
    const words = half.split(/\s+/)
    if (first && words.length > 1 && SUFFIX.test(words.at(-1)!)) suffix.unshift(words.pop()!)
    return words.join(' ')
  })
  return [...halves, ...suffix].filter(Boolean).join(' ')
}

const LOWER = /^(de|del|della|der|den|da|das|dos|von|y|bin)$/
const MAC = /^mac(donald|arthur|gregor|leod|intyre|pherson|millan|dougall?|neill?|farlane|intosh|kinnon|kinley|lachlan)$/
/** Two letters that are a name and not initials: a consonant and a vowel, as in Li, Ty and Jo, or one of these. */
const SHORT = /^([^aeiou][aeiouy]|al|ed|em|an|ng|st)$/

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

function calmWord(shouted: string, before: string[], isLast: boolean): string {
  const low = shouted.toLowerCase()
  const first = !before.length
  if (/^(jr|sr)$/.test(low)) return cap(low)
  if (!first && /^(ii|iii|iv|vi|vii|viii)$/.test(low)) return low.toUpperCase()
  if (!first && !isLast && (LOWER.test(low) || (/^(la|las|los)$/.test(low) && before.at(-1) === 'de'))) return low
  if (low.length === 1 || (low.length === 2 && !SHORT.test(low)) || (low.length === 3 && !/[aeiouy]/.test(low))) return low.toUpperCase()
  if (/^mc..+/.test(low)) return `Mc${cap(low.slice(2))}`
  if (MAC.test(low)) return `Mac${cap(low.slice(3))}`
  return cap(low)
}

const SHOUTED = /^\P{Ll}*$/u
const HUSHED = /^\P{Lu}*$/u

/**
 * Turns "ABIGAIL MCDONALD" into "Abigail McDonald". Words typed in both cases are left as they are, and so are initials
 * like JT. A name typed all in small letters gets its capitals.
 */
export function calmName(name: string): string {
  const words = name.trim().split(/\s+/)
  const hushed = HUSHED.test(name)
  const done: string[] = []
  words.forEach((word, i) => {
    if ((!hushed && !SHOUTED.test(word)) || /^(\p{L}\.)+$/u.test(word)) done.push(word)
    else {
      const parts = word.split(/([-'’])/)
      done.push(
        parts
          .map((part, k) => {
            const after = parts[k - 1]
            // "Ta'von" but "O'Brien": a short ending after an apostrophe is not a name of its own.
            if (after && /['’]/.test(after) && part.length < 3) return part.toLowerCase()
            // One letter before an apostrophe or hyphen is part of the name, not somebody's initial.
            return part.replace(/\p{L}+/gu, (run) => (parts.length > 1 && run.length < 3 ? cap(run.toLowerCase()) : calmWord(run, done, i === words.length - 1)))
          })
          .join(''),
      )
    }
  })
  return done.join(' ')
}
