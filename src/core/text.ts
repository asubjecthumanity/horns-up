/** Letters that are not a plain letter with a mark on it, so taking the marks off leaves them as they were. */
const PLAIN: Record<string, string> = { ł: 'l', đ: 'd', ð: 'd', ø: 'o', æ: 'ae', œ: 'oe', ß: 'ss', þ: 'th', ı: 'i', ħ: 'h', ŧ: 't', ŋ: 'n', ŀ: 'l', ĸ: 'k' }

/** A name the way someone types it in a hurry: "Łukasz O’Núñez-Lee" becomes "lukasz onunez lee". Only for comparing. */
export const plainLetters = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[łđðøæœßþıħŧŋŀĸ]/g, (c) => PLAIN[c]!).replace(/['’‘ʼ`]/g, '').replace(/[-‐‑–]/g, ' ')

/** Every word of what was typed is somewhere in the text, in any order. */
export function hasWords(text: string, typed: string): boolean {
  const plain = plainLetters(text)
  return plainLetters(typed).split(/\s+/).every((w) => plain.includes(w))
}
