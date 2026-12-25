/** What was picked last time, kept with this person's settings so the next export starts where the last one ended. */
import { create } from 'zustand'
import type { CameraPreset, Mood } from '@app/stands/StandsEngine'
import type { CardSize } from '@share/cards'
import type { Paper } from '@share/page'

export type Sound = 'music' | 'clicks' | 'none'
export type What = 'cards' | 'charts' | 'storyboard' | 'countsheet' | 'pictures' | 'video' | 'data'

const DEFAULTS = {
  page: { what: 'cards' as What, paper: (/^(en-(US|CA|PH)|es-(MX|CO|CL|PR|US))$/.test(navigator.language) ? 'letter' : 'a4') as Paper },
  cards: { size: 'quarter' as CardSize, order: 'stack' as 'stack' | 'across', bars: true, steps: 'here' as 'next' | 'here' | 'off', mids: false, notes: true, blankRows: 0, changedOnly: false },
  charts: { split: 'together' as 'together' | 'caption', view: 'director' as 'director' | 'performer', zoom: 'field' as 'field' | 'people', labels: 'label' as 'label' | 'name' | 'none', paths: false, ghostNext: false, notes: true, ink: false, plain: false },
  storyboard: { across: '3' as '2' | '3' | '4' | '5', view: 'director' as 'director' | 'performer', notes: true, ink: false, plain: false },
  countsheet: { times: true, moves: true, roomy: false },
  /** Shared by video and pictures: both show the same scene. */
  scene: { view: 'chart' as 'chart' | 'stands', ground: 'day' as 'day' | 'lot', close: false, labels: true, paths: false, strip: true, camera: 'box' as Exclude<CameraPreset, 'free'>, mood: 'night' as Mood },
  video: { size: '1080' as '720' | '1080', fps: '30' as '30' | '60', sound: 'music' as Sound },
  pictures: { size: '1080' as '1080' | '2160' },
  data: { kind: 'csv' as 'csv' | 'om' },
  book: { names: true, notes: true, music: false },
}
export type Choices = typeof DEFAULTS
type Group = keyof Choices

interface Store extends Choices {
  loaded: boolean
  choose: <G extends Group>(group: G, patch: Partial<Choices[G]>) => void
}

export const useChoices = create<Store>((set, get) => ({
  ...DEFAULTS,
  loaded: false,
  choose: (group, patch) => {
    set({ [group]: { ...get()[group], ...patch } } as Partial<Store>)
    const { loaded: _loaded, choose: _choose, ...choices } = get()
    void window.desk.setSettings({ export: choices })
  },
}))

/** Anything a newer or older version saved that no longer fits is left out. */
export async function loadChoices(): Promise<void> {
  if (useChoices.getState().loaded) return
  const saved = ((await window.desk.getSettings()).export ?? {}) as Record<string, Record<string, unknown>>
  const next: Record<string, unknown> = {}
  for (const [group, defaults] of Object.entries(DEFAULTS) as [Group, Record<string, unknown>][]) {
    const known = Object.entries(saved[group] ?? {}).filter(([k, v]) => k in defaults && typeof v === typeof defaults[k])
    next[group] = { ...defaults, ...Object.fromEntries(known) }
  }
  useChoices.setState({ ...(next as Choices), loaded: true })
}
