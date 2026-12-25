import { memo, useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react'
import { usualSlide } from '@core/counts'
import { compileShow } from '@core/motion'
import { addSet, deleteSet } from '@core/ops'
import type { Show } from '@core/types'
import { plural } from '@core/words'
import { run } from '@app/state/commands'
import { useStore } from '@app/state/store'
import { secondsOf } from '@app/track/draw'
import { barsOfSet, seconds, whoMoves } from '@app/track/words'
import { Button, Dialog, IconButton, Switch } from '@app/ui/kit'
import { cellText, COLUMNS, pasteCells, pasteRefusal, refusal, typeCell, type Column } from './countCells'
import './count-sheet.css'

const HEADS: Record<Column, string> = { name: 'Set', counts: 'Counts', hold: 'Hold', letter: 'Letter', note: 'What happens' }
interface Spot { row: number; column: Column }

/** The whole show as a table to type into, before or after anything is drawn. */
export function CountSheet({ onClose }: { onClose: () => void }): ReactNode {
  const show = useStore((s) => s.show)
  const body = useRef<HTMLTableSectionElement>(null)
  const [slides, setSlides] = useState(() => usualSlide(show) === 'slides')
  const row = useRef(useStore.getState().setIndex)
  /** After Tab across a row, Enter goes back to the column it started in, as in a spreadsheet. */
  const startColumn = useRef<Column>('counts')

  const focus = useCallback((to: Spot, keepStart = false): void => {
    const field = body.current?.querySelector<HTMLTextAreaElement>(`[data-row="${to.row}"] [data-column="${to.column}"]`)
    if (!field || field.disabled) return
    if (!keepStart) startColumn.current = to.column
    field.focus()
    field.select()
  }, [])
  // After the dialog has opened, which puts the focus on its close button.
  useEffect(() => {
    const at = useStore.getState().setIndex
    focus({ row: at, column: at === 0 ? 'hold' : 'counts' })
  }, [focus])

  const slide = slides ? 'slides' : 'stays'
  const type = useCallback((at: Spot, text: string): void => {
    const s = useStore.getState()
    const adding = at.row >= s.show.sets.length
    const refused = refusal(at.column, text)
    if (refused) {
      // The old number is back in the cell by now. Say why, and what was typed, in case it was a slip.
      if (text.trim() || !adding) s.toast(`${text.trim() ? `“${text.trim().slice(0, 20)}” changed nothing. ` : ''}${refused}`)
      return
    }
    s.apply(adding ? 'Add set' : `Change ${HEADS[at.column].toLowerCase()}`, (sh) => typeCell(sh, at.row, at.column, text, slide))
  }, [slide])
  const paste = useCallback((at: Spot, text: string): void => {
    const s = useStore.getState()
    s.apply('Paste into count sheet', (sh) => pasteCells(sh, at.row, at.column, text, slide))
    const refused = pasteRefusal(at.column, text)
    if (refused) s.toast(refused)
  }, [slide])
  const addAfter = useCallback((index: number): void => {
    useStore.getState().apply('Add set', (sh) => addSet(sh, Math.min(index, sh.sets.length - 1), sh.sets[index]?.counts || 16))
    requestAnimationFrame(() => focus({ row: index + 1, column: 'counts' }))
  }, [focus])
  const remove = useCallback((index: number): void => {
    const s = useStore.getState()
    if (index >= s.show.sets.length) return
    if (s.show.sets.length < 2) return s.toast('A show needs at least one set.')
    s.apply('Delete set', (sh) => deleteSet(sh, index))
    requestAnimationFrame(() => focus({ row: Math.min(index, s.show.sets.length - 2), column: startColumn.current }))
  }, [focus])
  const enter = useCallback((index: number): void => {
    row.current = index
  }, [])
  const leaveAt = useCallback((to: Spot, viaTab: boolean) => focus(to, viaTab), [focus])
  const startAgain = useCallback(() => startColumn.current, [])
  const pick = useCallback((column: Column): void => {
    startColumn.current = column
  }, [])

  const close = (): void => {
    // Keep what is still being typed, and stand on the set that was being worked on.
    ;(document.activeElement as HTMLElement | null)?.blur()
    const s = useStore.getState()
    s.goToSet(Math.min(row.current, s.show.sets.length - 1))
    onClose()
  }

  const compiled = compileShow(show)
  const length = secondsOf(show.music, { index: 0, start: 0, arrive: 0, end: compiled.total })
  const rows = useMemo(() => [...show.sets.map((_, i) => rowOf(show, i)), rowOf(show, show.sets.length)], [show])

  return (
    <Dialog title="Count sheet" width="min(94vw, 1080px)" onClose={close} foot={
      <>
        <span className="left quiet-text">{plural(show.sets.length, 'set')}, {plural(compiled.total, 'count')}, {seconds(length)}</span>
        <Button icon="print" onClick={() => {
          close()
          run('file.export')
        }}>Print…</Button>
        <Button look="primary" onClick={close}>Done</Button>
      </>
    }>
      <div className="cs-options">
        <p className="quiet-text">Type down a column or across a row. Enter moves down, Tab moves across. You can paste from a spreadsheet.</p>
        <label className="cs-slide">
          <span>Letters and tempo move with the sets</span>
          <Switch label="Letters and tempo move with the sets when counts change" on={slides} onChange={setSlides} />
        </label>
      </div>
      <table className="cs">
        <thead>
          <tr>
            <th scope="col" className="cs-name">Set</th>
            <th scope="col" className="cs-bars">Bars</th>
            <th scope="col" className="cs-num">Counts</th>
            <th scope="col" className="cs-num">Hold</th>
            <th scope="col" className="cs-letter">Letter</th>
            <th scope="col" className="cs-time">Length</th>
            <th scope="col">What happens</th>
            <th scope="col" className="cs-who">Who moves</th>
            <th scope="col" className="cs-act"><span className="visually-hidden">Add or delete</span></th>
          </tr>
        </thead>
        <tbody ref={body}>
          {rows.map((r, i) => (
            <Row key={i} index={i} {...r} rows={rows.length} onType={type} onPaste={paste} onGo={leaveAt} onEnter={enter} startColumn={startAgain} onPick={pick} onAdd={addAfter} onRemove={remove} />
          ))}
        </tbody>
      </table>
    </Dialog>
  )
}

interface RowText { name: string; counts: string; hold: string; letter: string; note: string; bars: string; time: string; who: string; subset: boolean; blank: boolean }

function rowOf(show: Show, i: number): RowText {
  const set = show.sets[i]
  const text = Object.fromEntries(COLUMNS.map((c) => [c, cellText(show, i, c)])) as Record<Column, string>
  const span = compileShow(show).spans[i]
  const lasts = !!span && span.end > span.start
  return { ...text, bars: lasts ? barsOfSet(show, i) : '', time: lasts ? seconds(secondsOf(show.music, span)) : '', who: set ? whoMoves(show, i) : '', subset: !!set?.subset, blank: !set }
}

interface RowProps extends RowText {
  index: number
  rows: number
  onType: (at: Spot, text: string) => void
  onPaste: (at: Spot, text: string) => void
  onGo: (to: Spot, viaTab: boolean) => void
  onEnter: (index: number) => void
  startColumn: () => Column
  onPick: (column: Column) => void
  onAdd: (index: number) => void
  onRemove: (index: number) => void
}

const Row = memo(function Row({ index, rows, onType, onPaste, onGo, onEnter, startColumn, onPick, onAdd, onRemove, blank, subset, bars, time, who, ...text }: RowProps): ReactNode {
  const cell = (column: Column): ReactNode => (
    <Cell
      column={column}
      label={blank ? `${HEADS[column]}, new set` : `${HEADS[column]}, set ${text.name}`}
      value={text[column]}
      disabled={index === 0 && column === 'counts'}
      placeholder={blank && column === 'name' ? 'New' : blank && column === 'note' ? 'Type here to add a set' : ''}
      onCommit={(value) => onType({ row: index, column }, value)}
      onPaste={(value) => onPaste({ row: index, column }, value)}
      onFocus={() => onEnter(index)}
      onPress={() => onPick(column)}
      onKey={(key, shift) => {
        const c = COLUMNS.indexOf(column)
        if (key === 'Enter') return onGo({ row: index + (shift ? -1 : 1), column: startColumn() }, false)
        if (key === 'ArrowDown' || key === 'ArrowUp') return onGo({ row: index + (key === 'ArrowDown' ? 1 : -1), column }, false)
        const to = COLUMNS[c + (key === 'ArrowRight' ? 1 : -1)]
        if (to) onGo({ row: index, column: to }, false)
      }}
      onInsert={() => onAdd(index)}
      onDelete={() => onRemove(index)}
    />
  )
  return (
    <tr data-row={index} data-subset={subset} data-blank={blank}>
      <td className="cs-name">{cell('name')}</td>
      <td className="cs-fixed cs-bars">{bars}</td>
      <td className="cs-num">{cell('counts')}</td>
      <td className="cs-num">{cell('hold')}</td>
      <td className="cs-letter">{cell('letter')}</td>
      <td className="cs-fixed cs-time">{time}</td>
      <td className="cs-note">{cell('note')}</td>
      <td className="cs-fixed cs-who">{who}</td>
      <td className="cs-act">
        {!blank && (
          <span>
            <IconButton icon="add" label={`Add a set after ${text.name}`} keys="Mod+Enter" tabIndex={-1} tipSide="top" onClick={() => onAdd(index)} />
            <IconButton icon="trash" label={`Delete set ${text.name}`} keys="Mod+Backspace" tabIndex={-1} tipSide="top" disabled={rows < 3} onClick={() => onRemove(index)} />
          </span>
        )}
      </td>
    </tr>
  )
})

interface CellProps {
  column: Column
  label: string
  value: string
  placeholder: string
  disabled: boolean
  onCommit: (value: string) => void
  onPaste: (value: string) => void
  onFocus: () => void
  onPress: () => void
  onKey: (key: string, shift: boolean) => void
  onInsert: () => void
  onDelete: () => void
}

/** Typing replaces, arrows move on, Escape puts the old text back. */
function Cell({ column, label, value, placeholder, disabled, onCommit, onPaste, onFocus, onPress, onKey, onInsert, onDelete }: CellProps): ReactNode {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (): void => {
    if (draft !== null && draft.trim() !== value) onCommit(draft)
    setDraft(null)
  }
  const key = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    const field = e.currentTarget
    const mod = e.metaKey || e.ctrlKey
    const all = field.selectionStart === 0 && field.selectionEnd === field.value.length
    const stop = (): void => {
      e.preventDefault()
      e.stopPropagation()
    }
    if (mod && e.key === 'Enter') {
      stop()
      commit()
      return onInsert()
    }
    if (mod && (e.key === 'Backspace' || e.key === 'Delete')) {
      stop()
      setDraft(null)
      return onDelete()
    }
    if (mod && e.key.toLowerCase() === 'z' && draft === null) {
      stop()
      return e.shiftKey ? useStore.getState().redo() : useStore.getState().undo()
    }
    if (mod || e.altKey || e.nativeEvent.isComposing) return
    if (e.key === 'Escape' && draft !== null) {
      stop()
      return setDraft(null)
    }
    const sideways = e.key === 'ArrowLeft' || e.key === 'ArrowRight'
    // In a sentence the arrows belong to the text until they reach its end.
    const atEnd = field.selectionStart === field.selectionEnd && field.selectionStart === (e.key === 'ArrowLeft' ? 0 : field.value.length)
    if (e.key === 'Enter' || e.key === 'ArrowUp' || e.key === 'ArrowDown' || (sideways && !e.shiftKey && (all || atEnd || (column !== 'note' && draft !== null)))) {
      stop()
      commit()
      // The new row has to be on the page before it can be stepped into.
      requestAnimationFrame(() => onKey(e.key, e.shiftKey))
    }
  }
  return (
    <textarea
      className="cs-cell"
      rows={1}
      data-column={column}
      aria-label={label}
      disabled={disabled}
      placeholder={placeholder}
      inputMode={column === 'counts' || column === 'hold' ? 'numeric' : undefined}
      spellCheck={column === 'note'}
      maxLength={column === 'name' ? 8 : undefined}
      value={draft ?? value}
      onFocus={(e) => {
        e.currentTarget.select()
        onFocus()
      }}
      onPointerDown={onPress}
      onChange={(e) => setDraft(e.target.value.replace(/\n/g, ' '))}
      onBlur={commit}
      onKeyDown={key}
      onPaste={(e: ClipboardEvent) => {
        const text = e.clipboardData.getData('text/plain')
        if (!/[\t\n]/.test(text.trim())) return
        e.preventDefault()
        setDraft(null)
        onPaste(text)
      }}
    />
  )
}
