import { useState, type ReactNode } from 'react'
import { SECTION_LIBRARY } from '@core/create'
import * as ops from '@core/ops'
import { freeCode } from '@core/roster'
import type { DotSymbol, Equipment, Id, Section } from '@core/types'
import { useStore } from '@app/state/store'
import { Button, ColorInput, Dialog, Field, Select } from '@app/ui/kit'
import { SymbolMark } from './SymbolMark'
import './people.css'

const SYMBOLS: [DotSymbol, string][] = [
  ['circle', 'Circle'], ['ring', 'Ring'], ['square', 'Square'], ['diamond', 'Diamond'], ['triangle', 'Triangle'], ['triangleDown', 'Triangle, point down'],
  ['hex', 'Hexagon'], ['pentagon', 'Pentagon'], ['star', 'Star'], ['cross', 'X'], ['plus', 'Plus'], ['flag', 'Flag'],
]
const EQUIPMENT: [Equipment, string][] = [
  ['flute', 'Flute'], ['clarinet', 'Clarinet'], ['sax', 'Saxophone'], ['trumpet', 'Trumpet'], ['mellophone', 'Mellophone'], ['trombone', 'Trombone'], ['baritone', 'Baritone'],
  ['sousaphone', 'Sousaphone'], ['tuba', 'Tuba, on the shoulder'], ['snare', 'Snare'], ['tenors', 'Tenors'], ['bass', 'Bass drum'], ['cymbals', 'Cymbals'],
  ['flag', 'Flag'], ['rifle', 'Rifle'], ['sabre', 'Sabre'], ['mace', 'Mace'], ['none', 'Nothing'],
]
const FAMILIES: [Section['family'], string][] = [
  ['woodwind', 'Woodwinds'], ['brass', 'Brass'], ['percussion', 'Percussion'], ['guard', 'Color guard'], ['lead', 'Drum majors'], ['other', 'Something else'],
]
const COLORS = [...new Set(SECTION_LIBRARY.map((s) => s.color)), '#2f8a3c', '#b8860b', '#6b6b76']

/** Makes a section, or changes how one is named and drawn. */
export function SectionDialog({ sectionId, onClose, onMade }: { sectionId?: Id; onClose: () => void; onMade?: (id: Id) => void }): ReactNode {
  const sections = useStore((s) => s.show.sections)
  const apply = useStore((s) => s.apply)
  const old = sections.find((s) => s.id === sectionId)
  const [draft, setDraft] = useState<Omit<Section, 'id'>>(() => old ?? { name: '', code: '', family: 'other', color: '#2f8a3c', symbol: 'circle', equipment: 'none' })
  const patch = (p: Partial<Section>): void => setDraft((d) => ({ ...d, ...p }))
  const name = draft.name.trim()
  const code = (draft.code.trim() || freeCode(sections.filter((s) => s !== old), name.slice(0, 1).toUpperCase())).slice(0, 4)
  const clash = sections.find((s) => s !== old && s.code.toUpperCase() === code.toUpperCase())
  const twin = sections.find((s) => s !== old && s.symbol === draft.symbol && s.color.toLowerCase() === draft.color.toLowerCase())

  const save = (): void => {
    const next = { ...draft, name, code }
    if (old) apply(`Edit ${old.name}`, (show) => ops.updateSection(show, old.id, next))
    else {
      let id = ''
      apply(`Add section ${name}`, (show) => {
        const made = ops.addSection(show, next)
        id = made.sections.at(-1)!.id
        return made
      })
      onMade?.(id)
    }
    onClose()
  }
  return (
    <Dialog
      title={old ? `Edit ${old.name}` : 'New section'}
      onClose={onClose}
      width={500}
      foot={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button look="primary" disabled={!name || !code || !!clash} onClick={save}>{old ? 'Save section' : 'Add section'}</Button>
        </>
      }
    >
      <div className="sd">
        <div className="sd-names">
          <Field label="Name"><input className="input" data-autofocus value={draft.name} maxLength={40} placeholder="Bass clarinet" onChange={(e) => patch({ name: e.target.value })} /></Field>
          <Field label="Label letters"><input className="input" value={draft.code} maxLength={4} placeholder={code || 'BC'} onChange={(e) => patch({ code: e.target.value.replace(/[^\p{L}\d]/gu, '') })} /></Field>
          <p className="sd-sample" aria-label="How they look on the chart">
            {[1, 2, 3].map((n) => <span key={n}><SymbolMark symbol={draft.symbol} color={draft.color} size={22} />{code || '?'}{n}</span>)}
          </p>
        </div>
        {clash && <p className="sd-note" role="alert">{clash.name} already uses {clash.code}. Choose other letters so nobody shares a label.</p>}
        <div className="field">
          <span className="field-label" id="sd-symbol">Symbol</span>
          <div className="sd-symbols" role="radiogroup" aria-labelledby="sd-symbol">
            {SYMBOLS.map(([symbol, label]) => (
              <label key={symbol} title={label}>
                <input type="radio" name="symbol" aria-label={label} checked={draft.symbol === symbol} onChange={() => patch({ symbol })} />
                <SymbolMark symbol={symbol} color={draft.color} size={24} />
              </label>
            ))}
          </div>
        </div>
        <div className="field">
          <span className="field-label" id="sd-color">Color</span>
          <div className="sd-colors" role="radiogroup" aria-labelledby="sd-color">
            {COLORS.map((c) => (
              <label key={c}>
                <input type="radio" name="color" aria-label={`Color ${c}`} checked={draft.color.toLowerCase() === c} onChange={() => patch({ color: c })} />
                <span style={{ background: c }} />
              </label>
            ))}
            <ColorInput label="Any other color" value={draft.color} onChange={(color) => patch({ color })} />
          </div>
          {twin && <span className="field-help">{twin.name} looks the same. A different symbol or color keeps them apart on paper.</span>}
        </div>
        <div className="pair">
          <Field label="Carries, in the stands view"><Select label="Carries" value={draft.equipment} options={EQUIPMENT.map(([value, label]) => ({ value, label }))} onChange={(equipment) => patch({ equipment })} /></Field>
          <Field label="Belongs with"><Select label="Belongs with" value={draft.family} options={FAMILIES.map(([value, label]) => ({ value, label }))} onChange={(family) => patch({ family })} /></Field>
        </div>
      </div>
    </Dialog>
  )
}
