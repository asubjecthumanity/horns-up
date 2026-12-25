import { useState, type ReactNode } from 'react'
import { menus, type MenuItem } from '@core/menus'
import { TOOL_KEYS } from '@app/state/commands'
import { Dialog, shortcut } from '@app/ui/kit'
import { REHEARSAL_KEYS, TOOL_NAMES } from './keyLists'
import './keys.css'

interface Key { does: string; keys: string[] }
interface Group { name: string; list: Key[] }

/** "CmdOrCtrl+Return" as Electron writes it → "Mod+Return" as the kit does. */
const fromMenu = (accelerator: string): string => accelerator.replace('CmdOrCtrl', 'Mod').replace('PageDown', 'Page Down').replace('PageUp', 'Page Up').replace('=', 'Plus')

const fromMenus = (items: MenuItem[]): Key[] => items.flatMap((i) => (i !== 'line' && i[2] ? [{ does: i[0].replace('…', ''), keys: [fromMenu(i[2])] }] : []))

function allKeys(): Group[] {
  const mac = window.desk.platform === 'darwin'
  const menu = menus(mac)
  const [, , ...choosing] = menu.Edit
  return [
    {
      name: 'Playing',
      list: [
        { does: 'Play or pause', keys: ['Space'] },
        { does: 'One count back or on, with nobody selected', keys: ['←', '→'] },
        { does: 'Previous or next set, with nobody selected', keys: ['↑', '↓'] },
        { does: 'The same while people are selected', keys: ['Alt+←', 'Alt+→', 'Alt+↑', 'Alt+↓'] },
        { does: 'First set, last set', keys: ['Home', 'End'] },
      ],
    },
    { name: 'Sets', list: fromMenus(menu.Set) },
    {
      name: 'Moving people',
      list: [
        { does: 'Move the selection one grid step', keys: ['←', '→', '↑', '↓'] },
        { does: 'Move it four steps', keys: ['Shift+←', 'Shift+→', 'Shift+↑', 'Shift+↓'] },
        { does: 'Copy spots, then paste them in another set', keys: ['Mod+C', 'Mod+V'] },
        ...fromMenus(menu.Arrange),
      ],
    },
    {
      name: 'Choosing people',
      list: [...fromMenus(choosing), { does: 'Put the tool away, or let go of the selection', keys: ['Esc'] }],
    },
    {
      name: 'Tools',
      list: Object.keys(TOOL_KEYS).map((k) => ({ does: TOOL_NAMES[k] ?? k, keys: [k.toUpperCase()] })),
    },
    { name: 'View', list: fromMenus(menu.View) },
    { name: 'Files and undo', list: [...fromMenus(menu.File), ...fromMenus(menu.Edit.slice(0, 2)), ...fromMenus(menu.Help)] },
    { name: 'In rehearsal mode', list: REHEARSAL_KEYS },
  ]
}

const MAC_SIGNS: Record<string, string> = { Return: '↩', Backspace: '⌫', Plus: '+' }
const PC_SIGNS: Record<string, string> = { Return: 'Enter', Plus: '+' }

/** One keycap's worth of text, in the platform's own signs. */
function sign(keys: string): string {
  const signs = window.desk.platform === 'darwin' ? MAC_SIGNS : PC_SIGNS
  const parts = keys.split('+')
  const last = parts.pop()!
  // The sign goes on after, because the kit splits at every plus.
  return shortcut([...parts, ''].join('+')) + (signs[last] ?? last)
}

const plain = (s: string): string => s.toLowerCase().replaceAll(/\s+/g, ' ').trim()

export function KeysDialog({ onClose }: { onClose: () => void }): ReactNode {
  const [query, setQuery] = useState('')
  const words = plain(query).split(' ').filter(Boolean)
  const groups = allKeys()
    .map((g) => ({
      ...g,
      list: g.list.filter((k) => {
        const text = plain(`${g.name} ${k.does} ${k.keys.join(' ')} ${k.keys.map(sign).join(' ')}`)
        return words.every((w) => text.includes(w))
      }),
    }))
    .filter((g) => g.list.length)
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose} width="min(880px, 92vw)">
      <input className="input keys-search" type="search" data-autofocus aria-label="Search shortcuts" placeholder="Search, for example “mirror”" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="keys-groups">
        {groups.map((g) => (
          <section key={g.name} aria-label={g.name}>
            <h3>{g.name}</h3>
            <dl>
              {g.list.map((k) => (
                <div key={k.does}>
                  <dt>{k.does}</dt>
                  <dd>{k.keys.map((x) => <kbd key={x}>{sign(x)}</kbd>)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        {!groups.length && <p className="quiet-text">No shortcut matches “{query.trim()}”. It may still be on a menu.</p>}
      </div>
    </Dialog>
  )
}
