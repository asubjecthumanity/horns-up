import type { ReactNode } from 'react'
import { useStore } from '@app/state/store'

export function Toasts(): ReactNode {
  const toasts = useStore((s) => s.toasts)
  const dismiss = useStore((s) => s.dismissToast)
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`}>
          <span>{t.text}</span>
          {t.action && (
            <button type="button" onClick={() => {
              t.action!.run()
              dismiss(t.id)
            }}>{t.action.label}</button>
          )}
        </div>
      ))}
    </div>
  )
}
