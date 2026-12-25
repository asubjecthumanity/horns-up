let n = 0
/** Short unique ids: readable in the saved file and safe across merged shows. */
export const newId = (prefix: string): string =>
  `${prefix}_${Date.now().toString(36)}${(n++ % 1296).toString(36).padStart(2, '0')}${Math.floor(Math.random() * 46656).toString(36).padStart(3, '0')}`
