import {
  useCallback, useEffect, useId, useLayoutEffect, useRef, useState,
  type ButtonHTMLAttributes, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { Icon, type IconName } from './Icon'

/** Anything floating above an open dialog has to live inside it: the browser hides and disables the rest of the page. */
const floatHost = (near: Element | null | undefined): Element => near?.closest('dialog[open]') ?? document.body

// ───────────────────────── Tooltips

/** Shows after a pause, hides on press. Use on icon-only buttons and anything whose shortcut is worth learning. */
export function Tip({ text, keys, children, side = 'bottom' }: { text: string; keys?: string; side?: 'bottom' | 'right' | 'top'; children: ReactNode }): ReactNode {
  const ref = useRef<HTMLSpanElement>(null)
  const [at, setAt] = useState<CSSProperties | null>(null)
  const timer = useRef(0)
  const show = (delay: number): void => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      const r = ref.current?.firstElementChild?.getBoundingClientRect()
      if (!r) return
      const middle = Math.max(80, Math.min(window.innerWidth - 80, r.left + r.width / 2))
      setAt(
        side === 'right'
          ? { left: r.right + 8, top: r.top + r.height / 2, transform: 'translateY(-50%)' }
          : side === 'top'
            ? { left: middle, top: r.top - 6, transform: 'translate(-50%, -100%)' }
            : { left: middle, top: r.bottom + 6, transform: 'translateX(-50%)' },
      )
    }, delay)
  }
  const hide = (): void => {
    window.clearTimeout(timer.current)
    setAt(null)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return (
    <span ref={ref} style={{ display: 'contents' }} onPointerEnter={() => show(450)} onPointerLeave={hide} onPointerDown={hide} onFocus={(e) => e.target.matches(':focus-visible') && show(0)} onBlur={hide}>
      {children}
      {at && createPortal(<div className="tip" role="tooltip" style={at}>{text}{keys && <kbd>{shortcut(keys)}</kbd>}</div>, floatHost(ref.current))}
    </span>
  )
}

/** "Mod+Shift+S" → "⇧⌘S" on a Mac, "Ctrl+Shift+S" elsewhere. */
export function shortcut(keys: string): string {
  const mac = window.desk?.platform === 'darwin'
  if (!mac) return keys.replace('Mod', 'Ctrl')
  const parts = keys.split('+')
  const key = parts.pop()!
  const order: Record<string, string> = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Mod: '⌘' }
  return Object.keys(order).filter((k) => parts.includes(k)).map((k) => order[k]).join('') + key
}

// ───────────────────────── Buttons

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { icon?: IconName; look?: 'plain' | 'primary' | 'quiet' | 'danger'; big?: boolean; wide?: boolean }
export function Button({ icon, look = 'plain', big, wide, className = '', children, ...rest }: ButtonProps): ReactNode {
  return (
    <button type="button" {...rest} className={`btn ${look === 'plain' ? '' : look} ${big ? 'big' : ''} ${wide ? 'wide' : ''} ${className}`}>
      {icon && <Icon name={icon} size={16} />}
      {children}
    </button>
  )
}

type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & { icon: IconName; label: string; keys?: string; pressed?: boolean; tipSide?: 'bottom' | 'right' | 'top' }
export function IconButton({ icon, label, keys, pressed, tipSide, className = '', ...rest }: IconButtonProps): ReactNode {
  return (
    <Tip text={label} keys={keys} side={tipSide}>
      <button type="button" aria-label={label} aria-pressed={pressed} {...rest} className={`icon-btn ${className}`}>
        <Icon name={icon} />
      </button>
    </Tip>
  )
}

// ───────────────────────── Fields

export function Field({ label, help, row, children }: { label: string; help?: string; row?: boolean; children: ReactNode }): ReactNode {
  return (
    <label className={`field ${row ? 'row' : ''}`}>
      <span className="field-label">{label}</span>
      {children}
      {help && <span className="field-help">{help}</span>}
    </label>
  )
}

/** Types freely, commits on Enter or when focus leaves, so half-typed names never enter the undo list. */
export function TextInput({ value, onCommit, placeholder, label, lines, autoFocus, ...rest }: { value: string; onCommit: (v: string) => void; placeholder?: string; label?: string; lines?: number; autoFocus?: boolean; disabled?: boolean; spellCheck?: boolean; maxLength?: number }): ReactNode {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (): void => {
    if (draft !== null && draft !== value) onCommit(draft)
    setDraft(null)
  }
  const common = {
    className: 'input',
    value: draft ?? value,
    placeholder,
    'aria-label': label,
    onBlur: commit,
    autoFocus,
    // Inside a dialog autoFocus runs too early; the dialog looks for this instead.
    'data-autofocus': autoFocus || undefined,
    ...rest,
  }
  if (lines) return <textarea {...common} rows={lines} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setDraft(null)} />
  return (
    <input
      {...common}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          setDraft(null)
          requestAnimationFrame(() => (document.activeElement as HTMLElement | null)?.blur())
        }
      }}
    />
  )
}

interface NumberProps { value: number | null; onChange: (v: number) => void; min?: number; max?: number; step?: number; unit?: string; label?: string; decimals?: number; disabled?: boolean; placeholder?: string }
/** Arrow keys step, Shift steps by ten, simple sums like "12+4" work. `value` null shows a mixed selection. */
export function NumberInput({ value, onChange, min = -Infinity, max = Infinity, step = 1, unit, label, decimals = 2, disabled, placeholder = 'Mixed' }: NumberProps): ReactNode {
  const [draft, setDraft] = useState<string | null>(null)
  const clamp = (v: number): number => Math.max(min, Math.min(max, Number(v.toFixed(decimals))))
  const commit = (): void => {
    if (draft === null) return
    const v = evaluate(draft)
    setDraft(null)
    if (v !== null && clamp(v) !== value) onChange(clamp(v))
  }
  const bump = (by: number): void => {
    const base = draft !== null ? (evaluate(draft) ?? value ?? 0) : (value ?? 0)
    setDraft(null)
    onChange(clamp(base + by))
  }
  return (
    <span className={`number ${unit ? 'has-unit' : ''}`}>
      <input
        className="input"
        inputMode="decimal"
        aria-label={label}
        role="spinbutton"
        aria-valuenow={value ?? undefined}
        disabled={disabled}
        placeholder={value === null ? placeholder : undefined}
        value={draft ?? (value === null ? '' : String(Number(value.toFixed(decimals))))}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          else if (e.key === 'Escape') setDraft(null)
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            bump((e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1))
          }
        }}
      />
      {unit && <span className="unit">{unit}</span>}
      <span className="steps" aria-hidden="true">
        <button type="button" tabIndex={-1} disabled={disabled} onClick={() => bump(step)}><Icon name="up" size={10} /></button>
        <button type="button" tabIndex={-1} disabled={disabled} onClick={() => bump(-step)}><Icon name="down" size={10} /></button>
      </span>
    </span>
  )
}

function evaluate(text: string): number | null {
  const parts = text.replace(/\s+/g, '').match(/^-?\d*\.?\d+(?:[+\-*/]-?\d*\.?\d+)*$/)?.[0].match(/(^-?\d*\.?\d+)|([+\-*/])(-?\d*\.?\d+)/g)
  if (!parts) return null
  let v = Number(parts[0])
  for (const p of parts.slice(1)) {
    const n = Number(p.slice(1))
    v = p[0] === '+' ? v + n : p[0] === '-' ? v - n : p[0] === '*' ? v * n : v / n
  }
  return Number.isFinite(v) ? v : null
}

export function Select<T extends string>({ value, options, onChange, label, disabled }: { value: T | ''; options: { value: T; label: string }[]; onChange: (v: T) => void; label?: string; disabled?: boolean }): ReactNode {
  return (
    <select className="input" aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)}>
      {value === '' && <option value="">Mixed</option>}
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  )
}

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }): ReactNode {
  return <button type="button" role="switch" className="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} />
}

/** One of a few choices, all visible. Arrow keys move between them. */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string; icon?: IconName; hint?: string }[]; onChange: (v: T) => void; label: string }): ReactNode {
  const move = (e: KeyboardEvent, i: number): void => {
    const by = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!by) return
    e.preventDefault()
    e.stopPropagation()
    const next = options[(i + by + options.length) % options.length]!
    onChange(next.value)
    ;(e.currentTarget.parentElement!.querySelectorAll('button')[options.indexOf(next)] as HTMLElement).focus()
  }
  return (
    <span className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o, i) => {
        const button = (
          <button key={o.value} type="button" role="radio" aria-checked={o.value === value} tabIndex={o.value === value ? 0 : -1} onClick={() => onChange(o.value)} onKeyDown={(e) => move(e, i)}>
            {o.icon && <Icon name={o.icon} size={15} />}
            {o.label}
          </button>
        )
        return o.hint ? <Tip key={o.value} text={o.hint}>{button}</Tip> : button
      })}
    </span>
  )
}

export function ColorInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }): ReactNode {
  return <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} style={{ width: 34, height: 28, padding: 2, border: '1px solid var(--control-line)', borderRadius: 'var(--r-s)', background: 'var(--paper)' }} />
}

// ───────────────────────── Popovers and menus

/** Opens beside its button and stays on screen. Closes on outside press, Escape or blur of the window. */
export function Popover({ anchor, onClose, children, width, label }: { anchor: RefObject<HTMLElement | null> | { x: number; y: number }; onClose: () => void; children: ReactNode; width?: number; label: string }): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden', width })
  useLayoutEffect(() => {
    const el = ref.current!
    const a = 'current' in anchor ? anchor.current!.getBoundingClientRect() : new DOMRect(anchor.x, anchor.y, 0, 0)
    const w = el.offsetWidth
    const h = el.offsetHeight
    const below = a.bottom + 4 + h <= window.innerHeight - 8
    setStyle({
      left: Math.max(8, Math.min(window.innerWidth - w - 8, a.left)),
      top: below ? a.bottom + 4 : Math.max(8, a.top - h - 4),
      width,
    })
  }, [anchor, width])
  // Focus waits for the popover to be placed: nothing hidden can take it.
  const placed = style.visibility !== 'hidden'
  useLayoutEffect(() => {
    if (!placed) return
    const el = ref.current!
    const restore = document.activeElement as HTMLElement | null
    ;(el.querySelector<HTMLElement>('[autofocus], button:not(:disabled), input') ?? el).focus()
    return () => restore?.focus()
  }, [placed])
  useEffect(() => {
    const down = (e: PointerEvent): void => {
      const inAnchor = 'current' in anchor && anchor.current?.contains(e.target as Node)
      if (!ref.current?.contains(e.target as Node) && !inAnchor) onClose()
    }
    // Escape closes the top popover wherever focus is, and nothing under it hears the key.
    const escape = (e: globalThis.KeyboardEvent): void => {
      if (e.key !== 'Escape' || [...document.querySelectorAll('.pop')].at(-1) !== ref.current) return
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', escape, true)
    window.addEventListener('blur', onClose)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', onClose)
    }
  }, [anchor, onClose])
  return createPortal(
    <div ref={ref} className="pop" role="dialog" aria-label={label} tabIndex={-1} style={style} onKeyDown={(e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = [...ref.current!.querySelectorAll<HTMLElement>('.menu-item:not(:disabled)')]
        if (!items.length) return
        e.preventDefault()
        const i = items.indexOf(document.activeElement as HTMLElement)
        items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]!.focus()
      }
    }}>
      {children}
    </div>,
    floatHost('current' in anchor ? anchor.current : document.activeElement),
  )
}

export type MenuEntry = 'line' | { label: string; run: () => void; icon?: IconName; keys?: string; disabled?: boolean; checked?: boolean; danger?: boolean }
export function MenuList({ items, onDone }: { items: MenuEntry[]; onDone: () => void }): ReactNode {
  const entries = items.map((it, i) =>
    it === 'line' ? (
      <div key={i} className="menu-line" role="separator" />
    ) : (
      <button key={i} type="button" className="menu-item" role={it.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={it.checked} disabled={it.disabled} style={it.danger ? { color: 'var(--stop)' } : undefined} onClick={() => {
        onDone()
        it.run()
      }}>
        {it.icon && <Icon name={it.icon} size={16} />}
        {it.label}
        {it.keys && <span className="key">{shortcut(it.keys)}</span>}
      </button>
    ),
  )
  return <div role="menu">{entries}</div>
}

/** A button that opens a menu. */
export function MenuButton({ label, icon, items, text, look = 'quiet' }: { label: string; icon?: IconName; items: MenuEntry[]; text?: string; look?: 'plain' | 'quiet' | 'primary' }): ReactNode {
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return (
    <>
      <button ref={ref} type="button" aria-haspopup="menu" aria-expanded={open} aria-label={label} className={text ? `btn ${look === 'plain' ? '' : look}` : 'icon-btn'} onClick={() => setOpen(!open)}>
        {icon && <Icon name={icon} size={text ? 16 : 18} />}
        {text}
        {text && <Icon name="down" size={12} />}
      </button>
      {open && <Popover anchor={ref} onClose={close} label={label}><MenuList items={items} onDone={close} /></Popover>}
    </>
  )
}

// ───────────────────────── Dialog

export function Dialog({ title, onClose, children, foot, width = 520 }: { title: string; onClose: () => void; children: ReactNode; foot?: ReactNode; width?: number | string }): ReactNode {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  // A layout effect, because closing hands focus back to where it was only while the dialog is still on the page.
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    // Opening focuses the close button, which is nearly never where someone wants to start.
    const start = el.querySelector<HTMLElement>('[data-autofocus]') ?? el.querySelector<HTMLElement>(':is(.dialog-body, .dialog-foot) :is(button, input, select, textarea, [tabindex="0"]):not(:disabled, [tabindex="-1"])')
    start?.focus()
    return () => el.close()
  }, [])
  return (
    <dialog ref={ref} className="dialog" aria-labelledby={id} style={{ width }} onCancel={(e) => {
      e.preventDefault()
      onClose()
    }} onKeyDown={(e) => e.stopPropagation()}>
      <div className="dialog-head">
        <h2 id={id}>{title}</h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
      </div>
      <div className="dialog-body">{children}</div>
      {foot && <div className="dialog-foot">{foot}</div>}
    </dialog>
  )
}

/** Follows the pointer until release. Returns a handler for onPointerDown. */
export function useDrag(handlers: { start?: (e: ReactPointerEvent) => boolean | void; move: (dx: number, dy: number, e: PointerEvent) => void; end?: (e: PointerEvent, moved: boolean) => void }): (e: ReactPointerEvent) => void {
  const latest = useRef(handlers)
  latest.current = handlers
  return useCallback((down: ReactPointerEvent) => {
    if (down.button !== 0 || latest.current.start?.(down) === false) return
    const { clientX: x, clientY: y, pointerId } = down
    let moved = false
    const move = (e: PointerEvent): void => {
      if (e.pointerId !== pointerId) return
      if (!moved && Math.hypot(e.clientX - x, e.clientY - y) < 3) return
      moved = true
      latest.current.move(e.clientX - x, e.clientY - y, e)
    }
    const up = (e: PointerEvent): void => {
      if (e.pointerId !== pointerId) return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      latest.current.end?.(e, moved)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }, [])
}
