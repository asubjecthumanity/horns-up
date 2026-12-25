/** Finding people by typing: "T4", "T1-T8", "trumpets", "T1, T4, sam". */
import { labelOf } from './ops'
import { plainLetters } from './text'
import type { PerformerId, Section, Show } from './types'
import { peopleWords, sectionNoun } from './words'

export interface Match { title: string; ids: PerformerId[] }

const FAMILY_WORDS: Record<string, (s: Section) => boolean> = {
  winds: (s) => s.family === 'woodwind' || s.family === 'brass',
  woodwinds: (s) => s.family === 'woodwind',
  brass: (s) => s.family === 'brass',
  percussion: (s) => s.family === 'percussion',
  drumline: (s) => s.family === 'percussion',
  battery: (s) => s.family === 'percussion',
  drums: (s) => s.family === 'percussion',
  guard: (s) => s.family === 'guard',
}

/** What was typed as a whole comes first; single people it could mean come after. */
export function findPeople(show: Show, query: string): Match[] {
  const text = query.trim().toLowerCase()
  if (!text) return []
  const people = show.performers.map((p) => ({ id: p.id, label: labelOf(show, p), name: p.name ?? '', section: p.sectionId }))
  const byLabel = new Map(people.map((p) => [p.label.toLowerCase(), p]))

  const exact = (term: string): PerformerId[] => {
    const range = term.match(/^([a-z]+)\s*(\d+)\s*(?:-|–|to)\s*([a-z]*)\s*(\d+)$/)
    if (range && (!range[3] || range[3] === range[1])) {
      const [a, b] = [Number(range[2]), Number(range[4])].sort((x, y) => x - y) as [number, number]
      return people.filter((p) => { const m = p.label.toLowerCase().match(/^([a-z]+)(\d+)$/); return !!m && m[1] === range[1] && Number(m[2]) >= a && Number(m[2]) <= b }).map((p) => p.id)
    }
    const one = byLabel.get(term.replace(/\s+/g, ''))
    if (one) return [one.id]
    if (term === 'everyone' || term === 'all') return people.map((p) => p.id)
    const family = FAMILY_WORDS[term]
    const sections = show.sections.filter((s) => (family ? family(s) : [s.name, sectionNoun(s.name, 2), s.code].some((n) => n.toLowerCase() === term)))
    if (sections.length) return people.filter((p) => sections.some((s) => s.id === p.section)).map((p) => p.id)
    return []
  }
  const loose = (term: string): PerformerId[] => {
    const typed = plainLetters(term)
    const named = people.filter((p) => { const name = plainLetters(p.name); return name.startsWith(typed) || name.split(/\s+/).some((w) => w.startsWith(typed)) })
    if (named.length) return named.map((p) => p.id)
    const sections = show.sections.filter((s) => s.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(term)))
    if (term.length > 1 && sections.length) return people.filter((p) => sections.some((s) => s.id === p.section)).map((p) => p.id)
    return people.filter((p) => p.label.toLowerCase().startsWith(term)).map((p) => p.id)
  }

  const terms = text.split(/\s*(?:[,;&]|\band\b)\s*/).filter(Boolean)
  const found = new Set<PerformerId>()
  for (const term of terms) {
    let ids = exact(term)
    if (!ids.length) {
      // "t1 t4" without commas, unless it is somebody's full name.
      const words = term.split(/\s+/)
      const each = words.map(exact)
      ids = words.length > 1 && each.every((e) => e.length) ? each.flat() : loose(term)
    }
    ids.forEach((id) => found.add(id))
  }
  const ids = people.filter((p) => found.has(p.id)).map((p) => p.id)
  const single = (id: PerformerId): Match => { const p = people.find((q) => q.id === id)!; return { title: p.name ? `${p.label}  ${p.name}` : p.label, ids: [id] } }
  return ids.length > 1 ? [{ title: peopleWords(show, ids), ids }, ...ids.map(single)] : ids.map(single)
}
