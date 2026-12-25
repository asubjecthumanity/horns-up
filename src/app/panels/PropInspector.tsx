import { useEffect, useMemo, type ReactNode } from 'react'
import { coordinateOf, describeX, describeY } from '@core/coords'
import { newId } from '@core/ids'
import * as ops from '@core/ops'
import type { PropDef, PropPlacement, Show } from '@core/types'
import { tidy } from '@core/words'
import { useSettings } from '@app/state/settings'
import { useStore } from '@app/state/store'
import { Button, ColorInput, Field, NumberInput, Segmented, Switch, TextInput } from '@app/ui/kit'
import { undoThis } from '@app/state/undo'
import { edit } from './actions'
import { Block } from './parts'

const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }

export function PropInspector({ show, index, prop }: { show: Show; index: number; prop: PropDef }): ReactNode {
  const at = show.sets[index]!.props[prop.id]
  const rounding = useSettings((s) => s.rounding)
  const define = (label: string, patch: Partial<PropDef>, merge?: string): void => edit(label, (s) => ops.updateProp(s, prop.id, patch), merge && `${merge}:${prop.id}`)
  const place = (label: string, patch: Partial<PropPlacement>, merge?: string): void => edit(label, (s, i) => ops.placeProp(s, i, prop.id, patch), merge && `${merge}:${prop.id}`)
  const later = index < show.sets.length - 1
  return (
    <>
      <Block title="Prop">
        <TextInput label="Prop name" value={prop.name} onCommit={(v) => v.trim() && define('Rename prop', { name: v.trim() })} />
        <Segmented label="Outline" value={prop.shape} onChange={(shape) => define('Change prop', { shape })} options={[{ value: 'rect', label: 'Rectangle' }, { value: 'ellipse', label: 'Round' }]} />
        <div className="triple">
          <Field label="Wide"><NumberInput label="Steps wide" value={prop.width} min={0.25} max={160} step={0.5} onChange={(width) => define('Resize prop', { width }, 'width')} /></Field>
          <Field label="Deep"><NumberInput label="Steps deep" value={prop.depth} min={0.1} max={90} step={0.5} onChange={(depth) => define('Resize prop', { depth }, 'depth')} /></Field>
          <Field label="Tall"><NumberInput label="Steps tall" value={prop.height} min={0} max={30} step={0.5} onChange={(height) => define('Resize prop', { height }, 'height')} /></Field>
        </div>
        <p className="quiet-text">{`In steps. That is ${feet(prop.width)} wide, ${feet(prop.depth)} deep and ${feet(prop.height)} tall.`}</p>
        <Field label="Colour" row><ColorInput label="Prop colour" value={prop.color} onChange={(color) => define('Change prop colour', { color }, 'color')} /></Field>
        <Picture prop={prop} />
        <Field label="People may stand on it" row><Switch label="People may stand on it" on={prop.walkable} onChange={(walkable) => define(walkable ? 'Allow people on prop' : 'Keep people off prop', { walkable })} /></Field>
      </Block>

      <Block title={`In set ${show.sets[index]!.name}`}>
        {at ? (
          <>
            <Field label="Hidden" row><Switch label="Hidden from this set on" on={!!at.hidden} onChange={(hidden) => place(hidden ? 'Hide prop' : 'Show prop', { hidden: hidden || undefined })} /></Field>
            {!at.hidden && (
              <>
                <p className="quiet-text">{`${describeX(coordinateOf(at, show.field, rounding), show.field)}, ${describeY(coordinateOf(at, show.field, rounding))}`}</p>
                <div className="triple">
                  <Field label="Across"><NumberInput label="Steps across, side 2 is positive" value={at.x} step={0.5} onChange={(x) => place('Move prop', { x }, 'x')} /></Field>
                  <Field label="Back"><NumberInput label="Steps back from the front" value={at.y} step={0.5} onChange={(y) => place('Move prop', { y }, 'y')} /></Field>
                  <Field label="Turn"><NumberInput label="Degrees turned" unit="°" value={at.rotation} step={15} onChange={(r) => place('Turn prop', { rotation: ((r % 360) + 360) % 360 }, 'turn')} /></Field>
                </div>
              </>
            )}
            {later && <p className="quiet-text">Later sets follow until the next one where it was moved.</p>}
          </>
        ) : (
          <>
            <p className="quiet-text">This prop is not in this set.</p>
            <Button icon="add" onClick={() => edit('Place prop', (s, i) => ops.mapSet(s, i, (set) => ({ ...set, props: { ...set.props, [prop.id]: { x: 0, y: s.field.depth / 2, rotation: 0 } } })))}>Put it on the field</Button>
          </>
        )}
      </Block>
      <div className="section">
        <Button icon="trash" look="danger" onClick={() => {
          edit('Delete prop', (s) => ops.removeProp(s, prop.id))
          const s = useStore.getState()
          s.toast(`Deleted ${prop.name} from every set.`, 'info', undoThis())
        }}>Delete from the show</Button>
      </div>
    </>
  )
}

const feet = (steps: number): string => `${tidy(Math.round(steps * 1.875 * 10) / 10)} ft`

function Picture({ prop }: { prop: PropDef }): ReactNode {
  const media = useStore((s) => (prop.imageId ? s.media[prop.imageId] : undefined))
  const url = useMemo(() => (media ? URL.createObjectURL(new Blob([media.data as BlobPart], { type: media.type })) : null), [media])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  const choose = async (): Promise<void> => {
    const { toast, addMedia } = useStore.getState()
    try {
      const file = await window.desk.openFile({ title: 'Choose a picture', filters: [{ name: 'Pictures', extensions: Object.keys(TYPES) }] })
      if (!file) return
      const type = TYPES[file.name.split('.').pop()?.toLowerCase() ?? '']
      if (!type) return toast('That file is not a picture. Choose a PNG or JPEG.', 'bad')
      // Checked before it goes in the show, so a broken file never becomes a blank prop.
      await createImageBitmap(new Blob([file.data as BlobPart], { type })).then((b) => b.close())
      const id = newId('img')
      addMedia(id, { name: file.name, type, data: file.data })
      edit('Prop picture', (s) => ops.updateProp(s, prop.id, { imageId: id }))
    } catch {
      toast('That picture could not be opened. Try saving it as a PNG or JPEG first.', 'bad')
    }
  }
  return (
    <div className="line">
      {url && <img className="sp-thumb" src={url} alt="" />}
      <span className="grow truncate">{media?.name ?? 'No picture'}</span>
      <Button onClick={() => void choose()}>{prop.imageId ? 'Change' : 'Add picture'}</Button>
      {prop.imageId && <Button look="quiet" onClick={() => edit('Remove picture', (s) => ops.updateProp(s, prop.id, { imageId: undefined }))}>Remove</Button>}
    </div>
  )
}
