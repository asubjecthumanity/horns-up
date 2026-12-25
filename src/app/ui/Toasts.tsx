import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { Icon } from './Icon'
import { useStore } from '@app/state/store'

export function Toasts(): ReactNode {
  const toasts = useStore((s) => s.toasts)
  const dismiss = useStore((s) => s.dismissToast)
  const box = useRef<HTMLDivElement>(null)
  // Opening it again puts it in front of a dialog that opened since.
  useLayoutEffect(() => {
    if (box.current?.matches(':popover-open')) box.current.hidePopover()
    if (toasts.length) box.current?.showPopover()
  }, [toasts.length])
  return (
    <div className="toasts" role="status" aria-live="polite" popover="manual" ref={box}>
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
