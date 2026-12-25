/** For the start of a line: "Today at 4:12 PM", "Yesterday", "Tuesday", "Dec 3", "Dec 3, 2025" */
export function whenWords(iso: string, now = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const day = (x: Date): number => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const ago = Math.round((day(now) - day(d)) / 86_400_000)
  if (ago <= 0) return `Today at ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
  if (ago === 1) return 'Yesterday'
  if (ago < 7) return d.toLocaleDateString([], { weekday: 'long' })
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })
}

/** The same moment inside a sentence: "today at 4:12 PM", "on Tuesday", "on Dec 3" */
export function whenInSentence(iso: string, now = new Date()): string {
  const words = whenWords(iso, now)
  return /^(Today|Yesterday)/.test(words) ? words.charAt(0).toLowerCase() + words.slice(1) : words && `on ${words}`
}
