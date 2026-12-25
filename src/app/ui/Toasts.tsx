import type { ReactNode } from 'react'
import { Icon } from './Icon'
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
          {t.tone === 'bad' && <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => dismiss(t.id)}><Icon name="close" size={14} /></button>}
        </div>
      ))}
    </div>
  )
}
