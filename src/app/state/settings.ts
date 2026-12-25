import { create } from 'zustand'
import type { Rounding } from '@core/coords'

/** Preferences that belong to the person, not the show. */
export interface Settings {
  theme: 'day' | 'lot' | 'system'
  rounding: Rounding
  /** The short tour has been offered. */
  toured: boolean
  trackHeight: number
  /** Clicks heard before playback starts. */
  countOff: 0 | 4 | 8
  /** How large the interface is drawn. 1 is normal. */
  size: 1 | 1.15 | 1.3 | 1.5
}

const DEFAULTS: Settings = { theme: 'day', rounding: 0.25, toured: false, trackHeight: 172, countOff: 0, size: 1 }

export const useSettings = create<Settings & { set: (patch: Partial<Settings>) => void }>((set) => ({
  ...DEFAULTS,
  set: (patch) => {
    set(patch)
    void window.desk.setSettings(patch)
  },
}))

export async function loadSettings(): Promise<void> {
  const saved = await window.desk.getSettings()
  useSettings.setState(Object.fromEntries(Object.entries(saved).filter(([k]) => k in DEFAULTS)))
}

/** Applies the theme and the interface size now, and keeps the theme right when the system switches. */
export function startLooks(): () => void {
  const dark = window.matchMedia('(prefers-color-scheme: dark)')
  const apply = (): void => {
    const { theme } = useSettings.getState()
    document.documentElement.dataset.theme = theme === 'system' ? (dark.matches ? 'lot' : 'day') : theme
  }
  let size = 1
  const resize = (): void => {
    const wanted = useSettings.getState().size
    if (wanted !== size) window.desk.setSize((size = wanted))
  }
  apply()
  resize()
  dark.addEventListener('change', apply)
  const stop = useSettings.subscribe(() => {
    apply()
    resize()
  })
  return () => {
    dark.removeEventListener('change', apply)
    stop()
  }
}
